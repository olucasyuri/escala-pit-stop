import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { auditPauseEventsWithRhid } from "@/lib/pausePointAudit";
import { auditShiftLatenessForDate } from "@/lib/shiftLatenessAudit";
import { checkSameDayReturnsFromTv } from "@/lib/rechamadoReturnWatcher";
import {
  dispatchShiftLateBatchDiscordAlert,
  evaluateAndDispatchDiscordAlerts,
  loadDiscordConfig,
  runScheduledPevDiscordChecks,
} from "@/lib/discordVoldemort";
import {
  WORKDESK_CAPTURE_RULE_LABEL,
  WORKDESK_SYNC_SECRET,
  fetchWorkdeskChatRequesters,
  fetchWorkdeskLiveSnapshot,
  getBrtClockInfo,
  persistWorkdeskSnapshotIfAllowed,
  syncWorkdeskPauseEvents,
} from "@/lib/workdeskTv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

function isAuthorized(request: NextRequest): boolean {
  const headerKey = request.headers.get("x-workdesk-sync-key")?.trim();
  if (headerKey && headerKey === WORKDESK_SYNC_SECRET) {
    return true;
  }
  const user = getServerSessionUser();
  return Boolean(user);
}

async function handleSync(request: NextRequest) {
  noStore();
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  let mode: "pauses" | "full" = "full";
  if (request.method === "POST") {
    try {
      const body = (await request.json()) as { mode?: string };
      if (body?.mode === "pauses") mode = "pauses";
    } catch {
      // sem body JSON -> modo full
    }
  } else {
    const qMode = request.nextUrl.searchParams.get("mode");
    if (qMode === "pauses") mode = "pauses";
  }

  const clock = getBrtClockInfo();
  if (!clock.isWithinWindow) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: `Fora da janela de captura (${WORKDESK_CAPTURE_RULE_LABEL}). Agora: ${clock.weekdayLabel} ${clock.timeHHMM} BRT.`,
      brtDate: clock.dateIso,
      brtTime: clock.timeHHMM,
    });
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado no servidor." },
      { status: 500 }
    );
  }

  try {
    const live = await fetchWorkdeskLiveSnapshot();
    const capture = await persistWorkdeskSnapshotIfAllowed(supabase, live, {
      alwaysInsertSample: mode !== "pauses",
      skipIntradaySample: mode === "pauses",
    });

    let pauseEvents = {
      brtDate: clock.dateIso,
      openCount: 0,
      closedNowCount: 0,
      touchedOperatorKeys: [] as string[],
    };
    try {
      pauseEvents = await syncWorkdeskPauseEvents(supabase, live);
    } catch {
      // mantém sync da TV mesmo se tabela de pausas oscilar
    }

    let pauseAudit = {
      checkedCount: 0,
      alertsSent: 0,
      rhidError: null as string | null,
    };
    try {
      pauseAudit = await auditPauseEventsWithRhid(supabase, pauseEvents.brtDate, {
        sendAlerts: true,
        onlyRecentMinutes: mode === "pauses" ? 30 : undefined,
      });
    } catch (auditErr) {
      pauseAudit.rhidError =
        auditErr instanceof Error ? auditErr.message : "Erro na auditoria RHiD.";
    }

    let shiftLateness = {
      checkedCount: 0,
      lateFound: 0,
      alertsSent: 0,
      skippedCount: 0,
      rhidError: null as string | null,
    };
    try {
      const dCfg = await loadDiscordConfig(supabase);
      shiftLateness = await auditShiftLatenessForDate(supabase, clock.dateIso, {
        sendAlerts: true,
        toleranceMin: dCfg.shiftLateToleranceMin,
        alertsAllowed: dCfg.enabled && dCfg.alertShiftLateEnabled,
        onLateBatch: (items) => dispatchShiftLateBatchDiscordAlert(supabase, items),
      });
    } catch (lateErr) {
      shiftLateness.rhidError =
        lateErr instanceof Error ? lateErr.message : "Erro na auditoria de atrasos.";
    }

    let discordAlerts = { checked: false, sentCount: 0, skippedCount: 0 };
    try {
      discordAlerts = await evaluateAndDispatchDiscordAlerts(supabase, live);
    } catch {
      // Discord nunca bloqueia sync da TV
    }

    let rechamadoReturns = { checked: 0, returnedFound: 0, alertsSent: 0 };
    try {
      const chatRequesters = await fetchWorkdeskChatRequesters().catch(() => []);
      rechamadoReturns = await checkSameDayReturnsFromTv(
        supabase,
        live,
        chatRequesters
      );
    } catch {
      // detector de retorno nunca bloqueia sync da TV
    }

    let pevChecks = { vacationsSent: false, dayoffsSent: false, pointGapsSent: 0 };
    if (mode === "full") {
      try {
        pevChecks = await runScheduledPevDiscordChecks(supabase, clock);
      } catch {
        // checks PEV nunca bloqueiam sync da TV
      }
    }

    return NextResponse.json({
      ok: true,
      skipped: false,
      mode,
      capture,
      pauseEvents: {
        openCount: pauseEvents.openCount,
        closedNowCount: pauseEvents.closedNowCount,
      },
      pauseAudit,
      shiftLateness,
      discordAlerts,
      rechamadoReturns,
      pevChecks,
      summary: {
        received: live.telephony.received,
        answered: live.telephony.answered,
        abandoned: live.telephony.abandoned,
        operatorsCount: live.telephony.operators.length,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao sincronizar snapshot da TV Workdesk.",
      },
      { status: 502 }
    );
  }
}

export async function POST(request: NextRequest) {
  return handleSync(request);
}

export async function GET(request: NextRequest) {
  return handleSync(request);
}
