import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  dispatchShiftLateBatchDiscordAlert,
  evaluateAndDispatchDiscordAlerts,
  extractDiscordDmChannelId,
  getDiscordDashboard,
  loadDiscordConfig,
  normalizeDiscordManagerList,
  normalizeRechamadoActionRecipients,
  sendAgendaEodReportToDiscord,
  sendAllRecipientsDiscordTest,
  sendDailyMapToDiscord,
  sendSaturdayScaleToControlDesk,
  sendSingleUserDiscordTest,
  sendVoldemortDiscordTest,
  sendWatchlistReportToDiscord,
  sendWeeklyLatenessReportToDiscord,
  upsertLivePanelsToDiscord,
} from "@/lib/discordVoldemort";
import { auditShiftLatenessForDate } from "@/lib/shiftLatenessAudit";
import { buildWatchedOperatorDossiers } from "@/lib/watchlistMonitor";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import {
  fetchWorkdeskLiveSnapshot,
  normalizeWorkdeskOperatorKey,
} from "@/lib/workdeskTv";
import type { DiscordOperatorLink } from "@/types/discord";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

export async function GET() {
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
    const dashboard = await getDiscordDashboard(supabase);
    return NextResponse.json(dashboard, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar Bot Discord." },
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
      { error: "Apenas administradores podem alterar o Bot Discord." },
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
      deliveryMode?: "dm" | "channel" | "both";
      livePanelEnabled?: boolean;
      botToken?: string;
      clearBotToken?: boolean;
      webhookUrl?: string;
      clearWebhookUrl?: boolean;
      defaultChannelId?: string;
      pauseChannelId?: string;
      queueChannelId?: string;
      summaryChannelId?: string;
      managerDiscordIds?: unknown;
      alert7minEnabled?: boolean;
      alert9minEnabled?: boolean;
      alertQueueEnabled?: boolean;
      alertRechamadoEnabled?: boolean;
      alertPauseOverrunEnabled?: boolean;
      alertPauseAuditEnabled?: boolean;
      pauseAuditReturnOnly?: boolean;
      alertShiftLateEnabled?: boolean;
      shiftLateToleranceMin?: number;
      alertWeeklyLateReportEnabled?: boolean;
      weeklyLateReportTime?: string;
      alertSaturdayScaleCdEnabled?: boolean;
      saturdayScaleCdTime?: string;
      alertDailyMapEnabled?: boolean;
      queueMinWaiting?: number;
      queueCooldownMin?: number;
      talkWarnMin?: number;
      talkCritMin?: number;
      pauseOverrunGraceMin?: number;
      rechamadoMinCount?: number;
      rechamadoCooldownMin?: number;
      watchlistEnabled?: boolean;
      watchlistAgents?: string[];
      watchlistDeliveryMode?: "dm" | "channel" | "both";
      watchlistChannelId?: string;
      watchlistRecipientIds?: string[];
      watchlistReportTimes?: string[];
      watchlistRealtimePauses?: boolean;
      rechamadoActionRecipients?: unknown;
      rechamadoActionChannelId?: string;
      operatorLinks?: DiscordOperatorLink[];
    };

    const existingRes = await supabase
      .from("discord_bot_config")
      .select("bot_token,webhook_url,rechamado_action_recipients,rechamado_action_channel_id")
      .eq("id", "default")
      .maybeSingle();
    const existing = (existingRes.data || null) as {
      bot_token?: string | null;
      webhook_url?: string | null;
      rechamado_action_recipients?: unknown;
      rechamado_action_channel_id?: string | null;
    } | null;

    const nextBotToken = body.clearBotToken
      ? null
      : body.botToken && body.botToken.trim()
        ? body.botToken.trim()
        : existing?.bot_token ?? null;

    const nextWebhookUrl = body.clearWebhookUrl
      ? null
      : body.webhookUrl && body.webhookUrl.trim()
        ? body.webhookUrl.trim()
        : existing?.webhook_url ?? null;

    const deliveryMode =
      body.deliveryMode === "channel" || body.deliveryMode === "both"
        ? body.deliveryMode
        : "dm";

    const parsedWatchlistTimes = Array.isArray(body.watchlistReportTimes)
      ? Array.from(
          new Set(
            body.watchlistReportTimes
              .map((t) => String(t || "").trim())
              .filter((t) => /^\d{2}:\d{2}$/.test(t))
          )
        )
      : [];

    const payload = {
      id: "default",
      enabled: Boolean(body.enabled),
      delivery_mode: deliveryMode,
      live_panel_enabled: body.livePanelEnabled !== false,
      bot_token: nextBotToken,
      webhook_url: nextWebhookUrl,
      default_channel_id: (body.defaultChannelId || "").trim() || null,
      pause_channel_id: (body.pauseChannelId || "").trim() || null,
      queue_channel_id: (body.queueChannelId || "").trim() || null,
      summary_channel_id: (body.summaryChannelId || "").trim() || null,
      manager_discord_ids: normalizeDiscordManagerList(body.managerDiscordIds),
      alert_7min_enabled: Boolean(body.alert7minEnabled),
      alert_9min_enabled: Boolean(body.alert9minEnabled),
      alert_queue_enabled: Boolean(body.alertQueueEnabled),
      alert_rechamado_enabled: Boolean(body.alertRechamadoEnabled),
      alert_pause_overrun_enabled: body.alertPauseOverrunEnabled !== false,
      alert_pause_audit_enabled: body.alertPauseAuditEnabled !== false,
      pause_audit_return_only: body.pauseAuditReturnOnly !== false,
      alert_shift_late_enabled: body.alertShiftLateEnabled !== false,
      shift_late_tolerance_min: Math.max(
        1,
        Math.min(60, Number(body.shiftLateToleranceMin ?? 5))
      ),
      alert_weekly_late_report_enabled: body.alertWeeklyLateReportEnabled !== false,
      weekly_late_report_time: /^\d{2}:\d{2}$/.test(
        String(body.weeklyLateReportTime || "").trim()
      )
        ? String(body.weeklyLateReportTime).trim()
        : "18:30",
      alert_saturday_scale_cd_enabled: body.alertSaturdayScaleCdEnabled !== false,
      saturday_scale_cd_time: /^\d{2}:\d{2}$/.test(
        String(body.saturdayScaleCdTime || "").trim()
      )
        ? String(body.saturdayScaleCdTime).trim()
        : "09:00",
      alert_daily_map_enabled: Boolean(body.alertDailyMapEnabled),
      queue_min_waiting: Math.max(1, Math.min(20, Number(body.queueMinWaiting ?? 3))),
      queue_cooldown_min: Math.max(1, Math.min(60, Number(body.queueCooldownMin ?? 15))),
      talk_warn_min: Math.max(1, Math.min(30, Number(body.talkWarnMin ?? 7))),
      talk_crit_min: Math.max(2, Math.min(60, Number(body.talkCritMin ?? 9))),
      pause_overrun_grace_min: Math.max(
        0,
        Math.min(15, Number(body.pauseOverrunGraceMin ?? 1))
      ),
      rechamado_min_count: Math.max(
        2,
        Math.min(10, Number(body.rechamadoMinCount ?? 3))
      ),
      rechamado_cooldown_min: Math.max(
        5,
        Math.min(180, Number(body.rechamadoCooldownMin ?? 60))
      ),
      watchlist_enabled: Boolean(body.watchlistEnabled),
      watchlist_agents: Array.isArray(body.watchlistAgents)
        ? Array.from(
            new Set(
              body.watchlistAgents
                .map((id) => String(id || "").trim())
                .filter(Boolean)
            )
          )
        : [],
      watchlist_delivery_mode:
        body.watchlistDeliveryMode === "channel" ||
        body.watchlistDeliveryMode === "both"
          ? body.watchlistDeliveryMode
          : "dm",
      watchlist_channel_id: (body.watchlistChannelId || "").trim() || null,
      watchlist_recipient_ids: Array.isArray(body.watchlistRecipientIds)
        ? Array.from(
            new Set(
              body.watchlistRecipientIds
                .map((id) => String(id || "").trim())
                .filter((id) => /^\d{15,22}$/.test(id))
            )
          )
        : [],
      watchlist_report_times:
        parsedWatchlistTimes.length > 0 ? parsedWatchlistTimes : ["15:30", "19:05"],
      watchlist_realtime_pauses: Boolean(body.watchlistRealtimePauses),
      rechamado_action_recipients:
        body.rechamadoActionRecipients !== undefined
          ? normalizeRechamadoActionRecipients(body.rechamadoActionRecipients)
          : normalizeRechamadoActionRecipients(
              existing?.rechamado_action_recipients
            ),
      rechamado_action_channel_id:
        body.rechamadoActionChannelId !== undefined
          ? (body.rechamadoActionChannelId || "").trim() || null
          : existing?.rechamado_action_channel_id ?? null,
      updated_at: new Date().toISOString(),
    };

    const up = await supabase
      .from("discord_bot_config")
      .upsert(payload, { onConflict: "id" });
    if (up.error) {
      return NextResponse.json({ error: up.error.message }, { status: 500 });
    }

    if (Array.isArray(body.operatorLinks)) {
      const nowIso = new Date().toISOString();
      const normalized = body.operatorLinks
        .filter((l) => Boolean(l.operatorName && l.operatorName.trim()))
        .map((l) => {
          const cleanUserId = (l.discordUserId || "").trim();
          const cleanDmId = extractDiscordDmChannelId(l.dmChannelId);
          return {
            operator_key:
              l.operatorKey || normalizeWorkdeskOperatorKey(l.operatorName),
            operator_name: l.operatorName.trim(),
            discord_user_id: cleanUserId,
            dm_channel_id: cleanDmId || null,
            discord_handle: (l.discordHandle || "").trim() || null,
            updated_at: nowIso,
          };
        });

      const rows = normalized.filter(
        (r) => Boolean(r.discord_user_id) || Boolean(r.dm_channel_id)
      );

      // Remove vínculos que o usuário deixou totalmente em branco
      const submittedEmptyKeys = normalized
        .filter((r) => !r.discord_user_id && !r.dm_channel_id)
        .map((r) => r.operator_key);

      if (submittedEmptyKeys.length > 0) {
        await supabase
          .from("discord_operator_links")
          .delete()
          .in("operator_key", submittedEmptyKeys);
      }

      if (rows.length > 0) {
        await supabase
          .from("discord_operator_links")
          .upsert(rows, { onConflict: "operator_key" });
      }
    }

    const dashboard = await getDiscordDashboard(supabase);
    return NextResponse.json(dashboard, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao salvar configuração." },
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
      { error: "Apenas administradores podem acionar ações do Bot Discord." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      action?: string;
      date?: string;
      agentIds?: string[];
      name?: string;
      discordUserId?: string;
    };

    if (body?.action === "test") {
      const res = await sendVoldemortDiscordTest(supabase, user.displayName);
      if (!res.ok) {
        return NextResponse.json(
          { error: res.error || "Falha ao enviar teste no Discord." },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "test_single") {
      const res = await sendSingleUserDiscordTest(supabase, {
        name: String(body.name || "").trim(),
        discordUserId: String(body.discordUserId || "").trim(),
        triggeredByName: user.displayName,
      });
      return NextResponse.json(
        { ok: res.ok, result: res, error: res.error },
        { status: res.ok ? 200 : 400 }
      );
    }

    if (body?.action === "test_all_recipients") {
      const res = await sendAllRecipientsDiscordTest(supabase, user.displayName);
      return NextResponse.json(res, { status: 200 });
    }

    if (body?.action === "scan_now") {
      const live = await fetchWorkdeskLiveSnapshot();
      const res = await evaluateAndDispatchDiscordAlerts(supabase, live);
      return NextResponse.json({ ok: true, result: res });
    }

    if (body?.action === "send_daily_map") {
      const live = await fetchWorkdeskLiveSnapshot();
      const res = await sendDailyMapToDiscord(supabase, live, true);
      if (!res.sent) {
        return NextResponse.json(
          { error: res.error || "Falha ao enviar Mapa do Dia." },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "refresh_live_panel") {
      const live = await fetchWorkdeskLiveSnapshot();
      const res = await upsertLivePanelsToDiscord(supabase, live, {
        forceRecreate: true,
      });
      if (res.updated === 0 && res.created === 0) {
        return NextResponse.json(
          {
            error:
              res.errors.join(" | ") ||
              "Não foi possível criar/atualizar o Painel Vivo no Discord.",
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true, result: res });
    }

    if (body?.action === "check_lateness_now") {
      const dCfg = await loadDiscordConfig(supabase);
      const res = await auditShiftLatenessForDate(supabase, getSaoPauloTodayIso(), {
        sendAlerts: true,
        forceRecheck: true,
        toleranceMin: dCfg.shiftLateToleranceMin,
        alertsAllowed: dCfg.enabled && dCfg.alertShiftLateEnabled,
        onLateBatch: (items) => dispatchShiftLateBatchDiscordAlert(supabase, items),
      });
      if (res.rhidError && res.checkedCount === 0) {
        return NextResponse.json({ error: res.rhidError }, { status: 400 });
      }
      return NextResponse.json({ ok: true, result: res });
    }

    if (body?.action === "send_weekly_late_report") {
      const res = await sendWeeklyLatenessReportToDiscord(
        supabase,
        getSaoPauloTodayIso(),
        { manual: true }
      );
      if (!res.sent) {
        return NextResponse.json(
          { error: res.error || "Falha ao enviar Relatório Semanal de Atrasos." },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "send_saturday_scale_cd") {
      const res = await sendSaturdayScaleToControlDesk(supabase, {
        saturdayDateIso:
          body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
            ? body.date
            : undefined,
        manual: true,
      });
      if (!res.sent) {
        return NextResponse.json(
          {
            error:
              res.error ||
              "Falha ao enviar Escala de Sábado para Control Desk.",
          },
          { status: 400 }
        );
      }
      return NextResponse.json({
        ok: true,
        saturdayDate: res.saturdayDate,
        recipients: res.recipients,
      });
    }

    if (body?.action === "agenda_eod_report") {
      const res = await sendAgendaEodReportToDiscord(
        supabase,
        getSaoPauloTodayIso(),
        { manual: true }
      );
      if (!res.sent) {
        return NextResponse.json(
          { error: res.error || "Falha ao enviar Fechamento da Agenda." },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "preview_watchlist") {
      const dateIso =
        body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : getSaoPauloTodayIso();
      const dCfg = await loadDiscordConfig(supabase);
      const ids =
        Array.isArray(body.agentIds) && body.agentIds.length > 0
          ? body.agentIds
          : dCfg.watchlistAgents;
      const dossiers = await buildWatchedOperatorDossiers(supabase, dateIso, ids);
      return NextResponse.json({ ok: true, dossiers });
    }

    if (body?.action === "send_watchlist_report") {
      const dateIso =
        body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : getSaoPauloTodayIso();
      const res = await sendWatchlistReportToDiscord(supabase, dateIso, {
        manual: true,
        agentIds:
          Array.isArray(body.agentIds) && body.agentIds.length > 0
            ? body.agentIds
            : undefined,
      });
      if (!res.sent) {
        return NextResponse.json(
          {
            error:
              res.error || "Falha ao enviar Dossiê de Vigilância no Discord.",
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true, dossiers: res.dossiers });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao executar ação." },
      { status: 500 }
    );
  }
}
