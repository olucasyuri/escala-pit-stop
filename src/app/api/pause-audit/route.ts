import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import {
  auditPauseEventsWithRhid,
  getPauseAuditReport,
} from "@/lib/pausePointAudit";
import {
  fetchWorkdeskLiveSnapshot,
  getBrtClockInfo,
  syncWorkdeskPauseEvents,
} from "@/lib/workdeskTv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sessão expirada. Faça login novamente." },
      { status: 401 }
    );
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado no servidor." },
      { status: 500 }
    );
  }

  const todayIso = getSaoPauloTodayIso();
  const dateParam = request.nextUrl.searchParams.get("date");
  const selectedDate =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayIso;
  const shouldRefresh = request.nextUrl.searchParams.get("refresh") === "1";

  let rhidError: string | null = null;

  if (shouldRefresh) {
    if (selectedDate === todayIso) {
      const clock = getBrtClockInfo();
      if (clock.isWithinWindow) {
        try {
          const live = await fetchWorkdeskLiveSnapshot();
          await syncWorkdeskPauseEvents(supabase, live);
        } catch {
          // segue auditoria com o que já está gravado no banco
        }
      }
      const res = await auditPauseEventsWithRhid(supabase, selectedDate, {
        sendAlerts: true,
      });
      rhidError = res.rhidError;
    } else {
      const res = await auditPauseEventsWithRhid(supabase, selectedDate, {
        sendAlerts: false,
      });
      rhidError = res.rhidError;
    }
  }

  try {
    const report = await getPauseAuditReport(supabase, selectedDate, rhidError);
    return NextResponse.json(report, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Falha ao carregar relatório de auditoria Pausa × Ponto.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas administradores podem enviar alerta de teste." },
      { status: 403 }
    );
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado." },
      { status: 500 }
    );
  }

  try {
    const body = (await request.json()) as { action?: string };
    if (body?.action === "test_voldemort") {
      const clock = getBrtClockInfo();
      const testMsg = [
        `🐍 TESTE DE CONEXÃO — LORD VOLDEMORT ATIVO`,
        `• Disparado por: ${user.displayName} (${clock.weekdayLabel} ${clock.timeHHMM} BRT)`,
        `• Canal oficial: Pausa × Ponto (TV Workdesk × RHiD)`,
        `• Regra ativa: tolerância máxima de 2 min na saída e na volta para a cabine`,
        `• Destinatários: @Yuri @Zenaide @Fernanda @Jannekeli`,
      ].join("\n");

      const rpcRes = await supabase.rpc("chat_post_voldemort_alert", {
        p_body: testMsg,
        p_category: "operacao",
      });

      if (rpcRes.error) {
        return NextResponse.json(
          { error: rpcRes.error.message },
          { status: 500 }
        );
      }

      return NextResponse.json({
        ok: true,
        messageId: String(rpcRes.data || ""),
      });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar ação." },
      { status: 500 }
    );
  }
}
