import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { parseTelephonyUpload } from "@/lib/telephonyParser";
import type { TelephonyCallType } from "@/types/telephony";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB por arquivo

export async function POST(request: NextRequest) {
  noStore();
  const user = await getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado no servidor." },
      { status: 500 }
    );
  }

  try {
    const formData = await request.formData();
    const callTypeRaw = String(formData.get("callType") || "auto").toLowerCase();
    const overrideCallType: TelephonyCallType | "auto" =
      callTypeRaw === "answered" || callTypeRaw === "abandoned" ? callTypeRaw : "auto";

    const files: File[] = [];
    for (const entry of formData.getAll("files")) {
      if (entry instanceof File && entry.size > 0) files.push(entry);
    }
    const singleFile = formData.get("file");
    if (singleFile instanceof File && singleFile.size > 0) {
      files.push(singleFile);
    }

    if (files.length === 0) {
      return NextResponse.json(
        { error: "Envie ao menos um arquivo (.pdf, .xlsx ou .csv)." },
        { status: 400 }
      );
    }

    const results: Array<{
      fileName: string;
      callType: string;
      totalRows: number;
      validRowsGe10: number;
      shortRowsLt10: number;
      periodStart: string | null;
      periodEnd: string | null;
      importId: string;
    }> = [];

    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: `Arquivo "${file.name}" excede o limite de 15 MB.` },
          { status: 400 }
        );
      }

      const buf = Buffer.from(await file.arrayBuffer());
      const parsed = await parseTelephonyUpload(file.name, buf, overrideCallType);

      if (parsed.rows.length === 0) {
        return NextResponse.json(
          {
            error: `Nenhuma chamada válida encontrada em "${file.name}". Verifique se é o relatório padrão de Atendidas ou Desistentes do Sistema Call Center.`,
          },
          { status: 400 }
        );
      }

      const dates = parsed.rows.map((r) => r.callDate).sort();
      const periodStart = dates[0] || null;
      const periodEnd = dates[dates.length - 1] || null;
      const validRowsGe10 = parsed.rows.filter((r) => r.durationSec >= 10).length;
      const shortRowsLt10 = parsed.rows.length - validRowsGe10;

      const impInsert = await supabase
        .from("telephony_imports")
        .insert({
          file_name: file.name,
          file_type: parsed.fileType,
          call_type: parsed.detectedCallType,
          period_start: periodStart,
          period_end: periodEnd,
          total_rows: parsed.rows.length,
          valid_rows_ge10: validRowsGe10,
          short_rows_lt10: shortRowsLt10,
          inserted_rows: parsed.rows.length,
          uploaded_by: user.displayName || user.username,
        })
        .select("id")
        .single();

      if (impInsert.error || !impInsert.data) {
        return NextResponse.json(
          { error: `Erro ao registrar importação: ${impInsert.error?.message}` },
          { status: 500 }
        );
      }

      const importId = String(impInsert.data.id);

      // Upsert em lotes de 500 ignorando duplicados (protocolo + tipo)
      const BATCH_SIZE = 500;
      for (let i = 0; i < parsed.rows.length; i += BATCH_SIZE) {
        const batch = parsed.rows.slice(i, i + BATCH_SIZE).map((r) => ({
          protocol: r.protocol,
          call_type: r.callType,
          call_at: r.callAt,
          call_date: r.callDate,
          call_hour: r.callHour,
          weekday: r.weekday,
          queue_name: r.queueName,
          agent_raw: r.agentRaw,
          agent_name: r.agentName,
          agent_category: r.agentCategory,
          ramal: r.ramal,
          phone: r.phone,
          duration_sec: r.durationSec,
          disconnect_by: r.disconnectBy,
          import_id: importId,
        }));

        const { error: upsertErr } = await supabase
          .from("telephony_calls")
          .upsert(batch, {
            onConflict: "call_type,protocol",
            ignoreDuplicates: true,
          });

        if (upsertErr) {
          return NextResponse.json(
            { error: `Erro ao gravar chamadas de "${file.name}": ${upsertErr.message}` },
            { status: 500 }
          );
        }
      }

      results.push({
        fileName: file.name,
        callType: parsed.detectedCallType,
        totalRows: parsed.rows.length,
        validRowsGe10,
        shortRowsLt10,
        periodStart,
        periodEnd,
        importId,
      });
    }

    return NextResponse.json({
      ok: true,
      imports: results,
      totalRows: results.reduce((s, r) => s + r.totalRows, 0),
      validRowsGe10: results.reduce((s, r) => s + r.validRowsGe10, 0),
      shortRowsLt10: results.reduce((s, r) => s + r.shortRowsLt10, 0),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro inesperado ao importar o relatório de telefonia.",
      },
      { status: 500 }
    );
  }
}
