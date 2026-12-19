import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  WORKDESK_CAPTURE_RULE_LABEL,
  WORKDESK_SYNC_SECRET,
  fetchWorkdeskLiveSnapshot,
  getBrtClockInfo,
  persistWorkdeskSnapshotIfAllowed,
} from "@/lib/workdeskTv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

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
      alwaysInsertSample: true,
    });

    return NextResponse.json({
      ok: true,
      skipped: false,
      capture,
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
