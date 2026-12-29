import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { buildPevAgendaDashboard } from "@/lib/pevMonitor";
import type { PevAgendaPeriod } from "@/types/pev";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 45;

const VALID_PERIODS = new Set<PevAgendaPeriod>([
  "today",
  "yesterday",
  "7d",
  "month",
  "date",
]);

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const rawPeriod = (request.nextUrl.searchParams.get("period") || "today") as PevAgendaPeriod;
    const period: PevAgendaPeriod = VALID_PERIODS.has(rawPeriod) ? rawPeriod : "today";
    const dateIso = request.nextUrl.searchParams.get("date") || undefined;
    const region = request.nextUrl.searchParams.get("region") || "all";
    const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";

    const data = await buildPevAgendaDashboard(supabase, {
      period,
      dateIso,
      region,
      forceRefresh,
    });
    return NextResponse.json(data, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao consultar dashboard da Agenda PEV.",
      },
      { status: 500 }
    );
  }
}
