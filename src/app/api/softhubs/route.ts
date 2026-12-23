import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  buildSofthubsDashboard,
  loadSofthubsConfig,
  toPublicSofthubsConfig,
} from "@/lib/softhubsClient";
import { sendAgendaEodReportToDiscord } from "@/lib/discordVoldemort";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import type { SofthubsPeriod } from "@/types/softhubs";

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
    const rawPeriod = request.nextUrl.searchParams.get("period") || "today";
    const period: SofthubsPeriod =
      rawPeriod === "week" || rawPeriod === "month" ? rawPeriod : "today";
    const dateParam = request.nextUrl.searchParams.get("date") || undefined;
    const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";

    const dashboard = await buildSofthubsDashboard(supabase, {
      period,
      referenceDate: dateParam,
      forceRefresh,
    });
    return NextResponse.json(dashboard, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao carregar Agenda & OCs (Softhubs).",
      },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas administradores podem alterar a configuração Softhubs." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      enabled?: boolean;
      sectorName?: string;
      dailyOcGoalPerAgent?: number;
      eodReportEnabled?: boolean;
      eodReportTime?: string;
      username?: string;
      password?: string;
    };

    const current = await loadSofthubsConfig(supabase);
    const nextUsername =
      body.username && body.username.trim()
        ? body.username.trim()
        : current.username;
    const nextPassword =
      body.password && body.password.trim()
        ? body.password.trim()
        : current.password;
    const nextTime =
      body.eodReportTime && /^\d{2}:\d{2}$/.test(body.eodReportTime.trim())
        ? body.eodReportTime.trim()
        : current.eodReportTime;

    const up = await supabase.from("softhubs_config").upsert(
      {
        id: "default",
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
        api_url: current.apiUrl,
        database_name: current.databaseName,
        username: nextUsername || null,
        password: nextPassword || null,
        sector_name: (body.sectorName || current.sectorName || "PITSTOP")
          .trim()
          .toUpperCase(),
        daily_oc_goal_per_agent: Math.max(
          1,
          Math.min(
            100,
            Number(body.dailyOcGoalPerAgent ?? current.dailyOcGoalPerAgent)
          )
        ),
        eod_report_enabled:
          body.eodReportEnabled !== undefined
            ? Boolean(body.eodReportEnabled)
            : current.eodReportEnabled,
        eod_report_time: nextTime,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (up.error) {
      return NextResponse.json({ error: up.error.message }, { status: 500 });
    }

    const updated = await loadSofthubsConfig(supabase);
    return NextResponse.json(
      { ok: true, config: toPublicSofthubsConfig(updated) },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao salvar configuração Softhubs.",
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
      { error: "Apenas administradores podem disparar relatórios." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as { action?: string; date?: string };
    if (body?.action === "send_eod_report") {
      const dateIso =
        body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : getSaoPauloTodayIso();
      const res = await sendAgendaEodReportToDiscord(supabase, dateIso, {
        manual: true,
      });
      if (!res.sent) {
        return NextResponse.json(
          { error: res.error || "Não foi possível enviar o fechamento no Discord." },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true, sent: true }, { status: 200 });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar ação." },
      { status: 500 }
    );
  }
}
