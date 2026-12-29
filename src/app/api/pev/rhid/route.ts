import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { getSaoPauloTodayIso, shiftIsoDate } from "@/lib/rhidClient";
import {
  fetchPevRhidApuracaoRange,
  loadPevRhidConfig,
  toPublicPevRhidConfig,
} from "@/lib/pevRhidClient";
import { buildPevPointAuditDashboard } from "@/lib/pevMonitor";
import { sendPevPointGapAlertsToDiscord } from "@/lib/discordVoldemort";
import type { RhidDetailResponse } from "@/types/rhid";
import type { PevRhidMode } from "@/types/pev";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 45;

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

  const todayIso = getSaoPauloTodayIso();
  const mode = request.nextUrl.searchParams.get("mode") || "overview";

  try {
    if (mode === "detail") {
      const personId = Number(request.nextUrl.searchParams.get("personId"));
      const personName =
        request.nextUrl.searchParams.get("personName") || `ID ${personId}`;
      if (!personId || Number.isNaN(personId)) {
        return NextResponse.json(
          { error: "Informe o personId do colaborador PEV." },
          { status: 400 }
        );
      }

      const endParam = request.nextUrl.searchParams.get("endDate");
      const startParam = request.nextUrl.searchParams.get("startDate");
      const endDate =
        endParam && /^\d{4}-\d{2}-\d{2}$/.test(endParam) ? endParam : todayIso;
      const startDate =
        startParam && /^\d{4}-\d{2}-\d{2}$/.test(startParam)
          ? startParam
          : shiftIsoDate(endDate, -14);

      const cfg = await loadPevRhidConfig(supabase);
      const days = await fetchPevRhidApuracaoRange(cfg, personId, startDate, endDate);
      const closed = days.filter((d) => d.date < todayIso);
      const latestConsolidated = closed[closed.length - 1] || days[days.length - 1];

      const detail: RhidDetailResponse = {
        personId,
        personName,
        startDate,
        endDate,
        syncedAt: new Date().toISOString(),
        latestConsolidatedBhMinutes: latestConsolidated?.bhBalanceMinutes || 0,
        totalWorkedMinutes: days.reduce((acc, d) => acc + d.workedMinutes, 0),
        totalExtraMinutes: days.reduce((acc, d) => acc + d.extraMinutes, 0),
        totalDelayMinutes: days.reduce((acc, d) => acc + d.absenceDelayMinutes, 0),
        days: [...days].reverse(),
      };
      return NextResponse.json(detail, { status: 200 });
    }

    const dateParam = request.nextUrl.searchParams.get("date") || todayIso;
    const region = request.nextUrl.searchParams.get("region") || "all";
    const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";

    const data = await buildPevPointAuditDashboard(supabase, {
      dateIso: dateParam,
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
            : "Erro ao consultar Ponto & Auditoria PEV.",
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
      { error: "Apenas administradores podem configurar o RHiD do PEV." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      rhidMode?: PevRhidMode;
      rhidEmail?: string;
      rhidPassword?: string;
      clearPassword?: boolean;
      firstResponseGapMin?: number;
      idleGapBetweenOcsMin?: number;
      discordNotifyEnabled?: boolean;
      notifyVacationDay1?: boolean;
      notifyDayoffDaily?: boolean;
      notifyPointGapAlert?: boolean;
    };

    const existing = await loadPevRhidConfig(supabase);
    const nextMode: PevRhidMode =
      body.rhidMode === "dedicated" || body.rhidMode === "disabled"
        ? body.rhidMode
        : "same_env";

    const nextEmail =
      body.rhidEmail !== undefined
        ? String(body.rhidEmail).trim()
        : existing.rhidEmail;
    const nextPassword = body.clearPassword
      ? ""
      : body.rhidPassword && body.rhidPassword.trim()
        ? body.rhidPassword.trim()
        : existing.rhidPassword;

    const up = await supabase
      .from("pev_rhid_config")
      .upsert(
        {
          id: "default",
          rhid_mode: nextMode,
          rhid_email: nextEmail || null,
          rhid_password: nextPassword || null,
          first_response_gap_min: Math.max(
            5,
            Math.min(240, Number(body.firstResponseGapMin ?? existing.firstResponseGapMin))
          ),
          idle_gap_between_ocs_min: Math.max(
            15,
            Math.min(360, Number(body.idleGapBetweenOcsMin ?? existing.idleGapBetweenOcsMin))
          ),
          discord_notify_enabled:
            body.discordNotifyEnabled !== undefined
              ? Boolean(body.discordNotifyEnabled)
              : existing.discordNotifyEnabled,
          notify_vacation_day1:
            body.notifyVacationDay1 !== undefined
              ? Boolean(body.notifyVacationDay1)
              : existing.notifyVacationDay1,
          notify_dayoff_daily:
            body.notifyDayoffDaily !== undefined
              ? Boolean(body.notifyDayoffDaily)
              : existing.notifyDayoffDaily,
          notify_point_gap_alert:
            body.notifyPointGapAlert !== undefined
              ? Boolean(body.notifyPointGapAlert)
              : existing.notifyPointGapAlert,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

    if (up.error) {
      return NextResponse.json({ error: up.error.message }, { status: 500 });
    }

    const updated = await loadPevRhidConfig(supabase);
    return NextResponse.json({ ok: true, config: toPublicPevRhidConfig(updated) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao salvar configuração RHiD PEV." },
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
      { error: "Apenas administradores podem disparar a checagem de ponto PEV." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as { action?: string; dateIso?: string };
    if (body.action === "check_point_gaps_now") {
      const res = await sendPevPointGapAlertsToDiscord(supabase, {
        dateIso: body.dateIso,
        manual: true,
      });
      return NextResponse.json({ ok: true, result: res });
    }
    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao checar ponto PEV." },
      { status: 500 }
    );
  }
}
