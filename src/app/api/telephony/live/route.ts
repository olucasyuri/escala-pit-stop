import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { evaluateAndDispatchDiscordAlerts } from "@/lib/discordVoldemort";
import {
  WORKDESK_CAPTURE_RULE_LABEL,
  fetchWorkdeskLiveSnapshot,
  getBrtClockInfo,
  persistWorkdeskSnapshotIfAllowed,
  syncWorkdeskPauseEvents,
} from "@/lib/workdeskTv";
import type { WorkdeskTvLiveResponse } from "@/types/workdesk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

export async function GET() {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  try {
    const live = await fetchWorkdeskLiveSnapshot();
    const supabase = createNoStoreSupabaseClient();

    let capture;
    if (supabase) {
      try {
        capture = await persistWorkdeskSnapshotIfAllowed(supabase, live, {
          alwaysInsertSample: false,
        });
        if (capture.isWithinWindow) {
          try {
            await syncWorkdeskPauseEvents(supabase, live);
          } catch {
            // silencioso para não interromper painel ao vivo
          }
          try {
            await evaluateAndDispatchDiscordAlerts(supabase, live);
          } catch {
            // silencioso para não interromper painel ao vivo
          }
        }
      } catch {
        const clock = getBrtClockInfo();
        capture = {
          brtDate: clock.dateIso,
          brtTime: clock.timeHHMM,
          weekday: clock.weekday,
          weekdayLabel: clock.weekdayLabel,
          isWithinWindow: clock.isWithinWindow,
          ruleLabel: WORKDESK_CAPTURE_RULE_LABEL,
          savedToHistory: false,
        };
      }
    } else {
      const clock = getBrtClockInfo();
      capture = {
        brtDate: clock.dateIso,
        brtTime: clock.timeHHMM,
        weekday: clock.weekday,
        weekdayLabel: clock.weekdayLabel,
        isWithinWindow: clock.isWithinWindow,
        ruleLabel: WORKDESK_CAPTURE_RULE_LABEL,
        savedToHistory: false,
      };
    }

    const payload: WorkdeskTvLiveResponse = { live, capture };
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Falha ao consultar o painel da TV Workdesk.",
      },
      { status: 502 }
    );
  }
}
