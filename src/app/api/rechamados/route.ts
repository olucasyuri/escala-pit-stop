import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { buildSameDayRechamadosReport } from "@/lib/rechamadosMonitor";
import type { RechamadoScope } from "@/types/rechamados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 60;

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
    const dateParam = request.nextUrl.searchParams.get("date") || undefined;
    const rawScope = request.nextUrl.searchParams.get("scope") || "pitstop_involved";
    const scope: RechamadoScope =
      rawScope === "all" ? "all" : "pitstop_involved";
    const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";
    const fastOnly = request.nextUrl.searchParams.get("mode") === "fast";

    const report = await buildSameDayRechamadosReport(supabase, {
      dateIso: dateParam,
      scope,
      forceRefresh,
      fastOnly,
    });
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
            : "Erro ao consultar monitor de rechamados do dia.",
      },
      { status: 500 }
    );
  }
}
