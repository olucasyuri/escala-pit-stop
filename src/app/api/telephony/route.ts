import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { computeTelephonyAnalytics } from "@/lib/telephonyAnalytics";
import type {
  TelephonyAgentCategory,
  TelephonyCallRow,
  TelephonyCallType,
  TelephonyFileType,
  TelephonyImportItem,
} from "@/types/telephony";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

interface RawCallDbRow {
  protocol: string;
  call_type: string;
  call_at: string;
  call_date: string;
  call_hour: number;
  weekday: number;
  queue_name: string;
  agent_raw: string;
  agent_name: string;
  agent_category: string;
  ramal: string;
  phone: string;
  duration_sec: number;
  disconnect_by: string;
}

interface RawImportDbRow {
  id: string;
  file_name: string;
  file_type: string;
  call_type: string;
  period_start: string | null;
  period_end: string | null;
  total_rows: number;
  valid_rows_ge10: number;
  short_rows_lt10: number;
  inserted_rows: number;
  uploaded_by: string;
  created_at: string;
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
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

  const sp = request.nextUrl.searchParams;
  const fromParam = sp.get("from")?.trim() || null;
  const toParam = sp.get("to")?.trim() || null;
  const queueParam = sp.get("queue")?.trim() || "ALL";
  const minSecRaw = sp.get("minSec");
  const minDurationSec =
    minSecRaw !== null && Number.isFinite(Number(minSecRaw))
      ? Math.max(0, Math.min(300, Math.round(Number(minSecRaw))))
      : 10; // Padrão do setor: desconsidera chamadas < 10 segundos

  try {
    const [importsRes, minDateRes, maxDateRes] = await Promise.all([
      supabase
        .from("telephony_imports")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("telephony_calls")
        .select("call_date")
        .order("call_date", { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("telephony_calls")
        .select("call_date")
        .order("call_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (importsRes.error) {
      return NextResponse.json(
        { error: `Erro ao consultar importações: ${importsRes.error.message}` },
        { status: 500 }
      );
    }

    const imports: TelephonyImportItem[] = (
      (importsRes.data || []) as unknown as RawImportDbRow[]
    ).map(
      (r) => ({
        id: r.id,
        fileName: r.file_name,
        fileType: (r.file_type as TelephonyFileType) || "pdf",
        callType:
          r.call_type === "abandoned" || r.call_type === "mixed" ? r.call_type : "answered",
        periodStart: r.period_start,
        periodEnd: r.period_end,
        totalRows: Number(r.total_rows ?? 0),
        validRowsGe10: Number(r.valid_rows_ge10 ?? 0),
        shortRowsLt10: Number(r.short_rows_lt10 ?? 0),
        insertedRows: Number(r.inserted_rows ?? 0),
        uploadedBy: r.uploaded_by || "Yuri",
        createdAt: r.created_at,
      })
    );

    const availableFrom = minDateRes.data?.call_date
      ? String(minDateRes.data.call_date)
      : null;
    const availableTo = maxDateRes.data?.call_date
      ? String(maxDateRes.data.call_date)
      : null;

    // Paginar chamadas em blocos de 1000 (limite padrão PostgREST)
    const allRows: TelephonyCallRow[] = [];
    const PAGE_SIZE = 1000;
    let offset = 0;
    const MAX_PAGES = 30; // até 30.000 chamadas por consulta

    for (let page = 0; page < MAX_PAGES; page++) {
      let query = supabase
        .from("telephony_calls")
        .select(
          "protocol,call_type,call_at,call_date,call_hour,weekday,queue_name,agent_raw,agent_name,agent_category,ramal,phone,duration_sec,disconnect_by"
        )
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (fromParam) query = query.gte("call_date", fromParam);
      if (toParam) query = query.lte("call_date", toParam);
      if (queueParam && queueParam !== "ALL") query = query.eq("queue_name", queueParam);

      const { data, error } = await query;
      if (error) {
        return NextResponse.json(
          { error: `Erro ao consultar chamadas: ${error.message}` },
          { status: 500 }
        );
      }
      const chunk = (data || []) as unknown as RawCallDbRow[];
      for (const r of chunk) {
        allRows.push({
          protocol: r.protocol,
          callType: r.call_type === "abandoned" ? ("abandoned" as TelephonyCallType) : "answered",
          callAt: r.call_at,
          callDate: r.call_date,
          callHour: Number(r.call_hour),
          weekday: Number(r.weekday),
          queueName: r.queue_name,
          agentRaw: r.agent_raw,
          agentName: r.agent_name,
          agentCategory: (r.agent_category as TelephonyAgentCategory) || "other",
          ramal: r.ramal || "",
          phone: r.phone || "",
          durationSec: Number(r.duration_sec ?? 0),
          disconnectBy: r.disconnect_by || "",
        });
      }
      if (chunk.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    const summary = computeTelephonyAnalytics({
      allRows,
      imports,
      minDurationSec,
      dateFrom: fromParam,
      dateTo: toParam,
      availableFrom,
      availableTo,
      tmaTargetMinutes: 10,
    });

    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar análise de telefonia." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas a gerência pode remover importações de telefonia." },
      { status: 403 }
    );
  }

  const importId = request.nextUrl.searchParams.get("importId")?.trim();
  if (!importId) {
    return NextResponse.json({ error: "importId obrigatório." }, { status: 400 });
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  const delCalls = await supabase
    .from("telephony_calls")
    .delete()
    .eq("import_id", importId);
  if (delCalls.error) {
    return NextResponse.json({ error: delCalls.error.message }, { status: 500 });
  }

  const delImp = await supabase
    .from("telephony_imports")
    .delete()
    .eq("id", importId);
  if (delImp.error) {
    return NextResponse.json({ error: delImp.error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
