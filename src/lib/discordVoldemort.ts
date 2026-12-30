import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrtClockInfo, normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import {
  backfillWeekLatenessWithRhid,
  getWeeklyLatenessSummary,
} from "@/lib/shiftLatenessAudit";
import { buildWatchedOperatorDossiers } from "@/lib/watchlistMonitor";
import {
  buildSofthubsDashboard,
  loadSofthubsConfig,
} from "@/lib/softhubsClient";
import {
  buildPevPointAuditDashboard,
  loadPevAbsences,
  loadPevMembers,
} from "@/lib/pevMonitor";
import { loadPevRhidConfig } from "@/lib/pevRhidClient";
import {
  ABSENCE_REASON_META,
  addDays,
  buildShiftMap,
  findAbsenceForPersonOnDate,
  formatBrDate,
  formatDayMonth,
  getAbsolutePauseWindows,
  getDefaultCompOffMonday,
  getWeekday,
  resolveAgentShiftForDate,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import type {
  AbsenceReasonType,
  CallCenterAgent,
  CallCenterShift,
  PauseBlock,
  SectorType,
  ShiftPeriod,
  TeamAbsence,
} from "@/types/schedule";
import {
  ALL_ROUTABLE_ALERT_TYPES,
  VOLDEMORT_BOT_DESCRIPTION,
  type DiscordAlertLogItem,
  type DiscordAlertSeverity,
  type DiscordAlertType,
  type DiscordBotConfigPublic,
  type DiscordDashboardResponse,
  type DiscordDeliveryMode,
  type DiscordManagerLink,
  type DiscordOperatorLink,
  type DiscordRechamadoActionRecipient,
  type DiscordRoutableAlertType,
  type WatchlistOperatorDossier,
} from "@/types/discord";
import type {
  RechamadoChannel,
  RechamadoTratativa,
  RechamadoTratativaStatus,
} from "@/types/rechamados";
import {
  WORKDESK_TV_PUBLIC_URL,
  type WorkdeskLiveSnapshot,
} from "@/types/workdesk";

const MAPA_DO_MAROTO_URL = "https://escala-pit-stop.vercel.app";
const DISCORD_API_BASE = "https://discord.com/api/v10";

const COLORS: Record<DiscordAlertType | "emerald", number> = {
  talk_7m: 0xea580c, // laranja-avermelhado (telefone vermelho 7 min)
  talk_9m: 0xdc2626, // vermelho crítico (9+ min)
  queue: 0xd97706, // âmbar (fila)
  rechamado: 0x7c3aed, // roxo (rechamado em linha)
  rechamado_action: 0x059669, // esmeralda (tratativa control desk -> diretoria)
  rechamado_returned: 0xe11d48, // crimson (cliente retornou apos tratativa)
  pause_overrun: 0xe11d48, // rosa-crimson (estouro de pausa)
  pause_audit: 0x059669, // verde Sonserina
  shift_late: 0xeab308, // âmbar-ouro (atraso na entrada)
  weekly_late_report: 0x4f46e5, // índigo executivo (relatório semanal)
  watchlist_report: 0x0f766e, // teal escuro (vigilância individual)
  watchlist_pause: 0xbe123c, // carmesim (pausa extra de vigiado)
  agenda_eod_report: 0x0284c7, // azul-céu (fechamento diário da agenda)
  daily_map: 0x0d9488, // teal executivo
  pev_vacation_month: 0x0284c7, // azul-oceano (férias PEV do mês)
  pev_dayoff_daily: 0xd97706, // âmbar (folgas/faltas PEV do dia)
  pev_point_gap: 0xe11d48, // crimson (ociosidade pós-ponto PEV)
  saturday_scale_cd: 0x059669, // esmeralda (escala sábado -> Control Desk)
  test: 0x10b981, // esmeralda vivo
  emerald: 0x059669,
};

const dmChannelCache = new Map<string, string>();

export interface DiscordBotConfigInternal {
  enabled: boolean;
  deliveryMode: DiscordDeliveryMode;
  livePanelEnabled: boolean;
  botToken: string | null;
  webhookUrl: string | null;
  defaultChannelId: string;
  pauseChannelId: string;
  queueChannelId: string;
  summaryChannelId: string;
  managerDiscordIds: DiscordManagerLink[];
  alert7minEnabled: boolean;
  alert9minEnabled: boolean;
  alertQueueEnabled: boolean;
  alertRechamadoEnabled: boolean;
  alertPauseOverrunEnabled: boolean;
  alertPauseAuditEnabled: boolean;
  pauseAuditReturnOnly: boolean;
  alertShiftLateEnabled: boolean;
  shiftLateToleranceMin: number;
  alertWeeklyLateReportEnabled: boolean;
  weeklyLateReportTime: string;
  alertSaturdayScaleCdEnabled: boolean;
  saturdayScaleCdTime: string;
  alertDailyMapEnabled: boolean;
  queueMinWaiting: number;
  queueCooldownMin: number;
  talkWarnMin: number;
  talkCritMin: number;
  pauseOverrunGraceMin: number;
  rechamadoMinCount: number;
  rechamadoCooldownMin: number;
  watchlistEnabled: boolean;
  watchlistAgents: string[];
  watchlistDeliveryMode: DiscordDeliveryMode;
  watchlistChannelId: string;
  watchlistRecipientIds: string[];
  watchlistReportTimes: string[];
  watchlistRealtimePauses: boolean;
  rechamadoActionRecipients: DiscordRechamadoActionRecipient[];
  rechamadoActionChannelId: string;
  updatedAt: string | null;
}

interface RawConfigRow {
  id: string;
  enabled: boolean;
  delivery_mode?: string | null;
  live_panel_enabled?: boolean | null;
  bot_token: string | null;
  webhook_url: string | null;
  default_channel_id: string | null;
  pause_channel_id: string | null;
  queue_channel_id: string | null;
  summary_channel_id: string | null;
  manager_discord_ids: unknown;
  alert_7min_enabled: boolean;
  alert_9min_enabled: boolean;
  alert_queue_enabled: boolean;
  alert_rechamado_enabled: boolean;
  alert_pause_overrun_enabled?: boolean | null;
  alert_pause_audit_enabled: boolean;
  pause_audit_return_only?: boolean | null;
  alert_shift_late_enabled?: boolean | null;
  shift_late_tolerance_min?: number | null;
  alert_weekly_late_report_enabled?: boolean | null;
  weekly_late_report_time?: string | null;
  alert_saturday_scale_cd_enabled?: boolean | null;
  saturday_scale_cd_time?: string | null;
  alert_daily_map_enabled: boolean;
  queue_min_waiting: number;
  queue_cooldown_min: number;
  talk_warn_min: number;
  talk_crit_min: number;
  pause_overrun_grace_min?: number | null;
  rechamado_min_count?: number | null;
  rechamado_cooldown_min?: number | null;
  watchlist_enabled?: boolean | null;
  watchlist_agents?: unknown;
  watchlist_delivery_mode?: string | null;
  watchlist_channel_id?: string | null;
  watchlist_recipient_ids?: unknown;
  watchlist_report_times?: unknown;
  watchlist_realtime_pauses?: boolean | null;
  rechamado_action_recipients?: unknown;
  rechamado_action_channel_id?: string | null;
  updated_at: string | null;
}

interface RawLivePanelRow {
  target_key: string;
  target_type: string;
  recipient_user_id: string | null;
  channel_id: string;
  message_id: string;
  updated_at: string | null;
}

interface RecentAlertEvent {
  alertType: string;
  operatorKey: string;
  clientKey: string;
  createdAtMs: number;
}

interface RawOperatorLinkRow {
  operator_key: string;
  operator_name: string;
  discord_user_id: string;
  dm_channel_id?: string | null;
  discord_handle: string | null;
  updated_at: string | null;
}

interface RawLogRow {
  id: string;
  snapshot_date: string;
  dedup_key: string;
  alert_type: string;
  severity: string;
  title: string;
  summary: string;
  operator_name: string | null;
  client_name: string | null;
  channel_id: string | null;
  discord_message_id: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
}

interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

interface DiscordEmbed {
  title?: string;
  description?: string;
  color: number;
  fields?: DiscordEmbedField[];
  footer?: { text: string };
  timestamp?: string;
}

interface DiscordButton {
  type: 2;
  style: 5;
  label: string;
  url: string;
}

function isValidSnowflake(id: string | null | undefined): boolean {
  return Boolean(id && /^\d{15,22}$/.test(id.trim()));
}

function maskSecret(val: string | null | undefined): string | null {
  const s = (val || "").trim();
  if (!s) return null;
  if (s.length <= 10) return "••••••";
  return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function normalizeDiscordManagerList(raw: unknown): DiscordManagerLink[] {
  if (!Array.isArray(raw)) return [];
  const validSet = new Set<string>(ALL_ROUTABLE_ALERT_TYPES);
  const out: DiscordManagerLink[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || "").trim();
    const discordUserId = String(obj.discordUserId || "").trim();
    if (!name && !discordUserId) continue;

    let alerts: DiscordRoutableAlertType[] | undefined = undefined;
    if (Array.isArray(obj.alerts)) {
      const cleaned = Array.from(
        new Set(
          obj.alerts
            .map((a) => String(a || "").trim())
            .filter((a): a is DiscordRoutableAlertType => validSet.has(a))
        )
      );
      alerts = cleaned;
    }

    out.push({
      name: name || "Gestor",
      discordUserId,
      ...(alerts !== undefined ? { alerts } : {}),
    });
  }
  return out;
}

export function normalizeRechamadoActionRecipients(
  raw: unknown
): DiscordRechamadoActionRecipient[] {
  if (!Array.isArray(raw)) return [];
  const out: DiscordRechamadoActionRecipient[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || "").trim();
    const role = String(obj.role || "").trim();
    const discordUserId = String(obj.discordUserId || "").trim();
    if (!name && !discordUserId) continue;
    out.push({
      name: name || "Destinatário",
      role: role || "Gestão",
      discordUserId,
    });
  }
  return out;
}

export async function loadDiscordConfig(
  supabase: SupabaseClient
): Promise<DiscordBotConfigInternal> {
  const res = await supabase
    .from("discord_bot_config")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  const row = (res.data || null) as RawConfigRow | null;
  const envToken = process.env.DISCORD_BOT_TOKEN?.trim() || null;
  const envWebhook = process.env.DISCORD_WEBHOOK_URL?.trim() || null;
  const envChannel = process.env.DISCORD_DEFAULT_CHANNEL_ID?.trim() || "";

  const rawMode = String(row?.delivery_mode || "dm").toLowerCase();
  const deliveryMode: DiscordDeliveryMode =
    rawMode === "channel" || rawMode === "both" ? rawMode : "dm";

  const rawWlMode = String(row?.watchlist_delivery_mode || "dm").toLowerCase();
  const watchlistDeliveryMode: DiscordDeliveryMode =
    rawWlMode === "channel" || rawWlMode === "both" ? rawWlMode : "dm";

  const rawWlAgents = row?.watchlist_agents;
  const watchlistAgents = Array.isArray(rawWlAgents)
    ? Array.from(
        new Set(
          rawWlAgents
            .map((id) => String(id || "").trim())
            .filter(Boolean)
        )
      )
    : [];

  const rawWlRecipients = row?.watchlist_recipient_ids;
  const watchlistRecipientIds = Array.isArray(rawWlRecipients)
    ? Array.from(
        new Set(
          rawWlRecipients
            .map((id) => String(id || "").trim())
            .filter((id) => isValidSnowflake(id))
        )
      )
    : [];

  const rawWlTimes = row?.watchlist_report_times;
  const rawTimes = Array.isArray(rawWlTimes)
    ? rawWlTimes
        .map((t) => String(t || "").trim())
        .filter((t) => /^\d{2}:\d{2}$/.test(t))
    : [];
  const watchlistReportTimes =
    rawTimes.length > 0 ? Array.from(new Set(rawTimes)) : ["15:30", "19:05"];

  return {
    enabled: Boolean(row?.enabled ?? false),
    deliveryMode,
    livePanelEnabled: row?.live_panel_enabled ?? false,
    botToken: (row?.bot_token || "").trim() || envToken,
    webhookUrl: (row?.webhook_url || "").trim() || envWebhook,
    defaultChannelId: (row?.default_channel_id || "").trim() || envChannel,
    pauseChannelId: (row?.pause_channel_id || "").trim(),
    queueChannelId: (row?.queue_channel_id || "").trim(),
    summaryChannelId: (row?.summary_channel_id || "").trim(),
    managerDiscordIds: normalizeDiscordManagerList(row?.manager_discord_ids),
    alert7minEnabled: row?.alert_7min_enabled ?? true,
    alert9minEnabled: row?.alert_9min_enabled ?? false,
    alertQueueEnabled: row?.alert_queue_enabled ?? false,
    alertRechamadoEnabled: row?.alert_rechamado_enabled ?? false,
    alertPauseOverrunEnabled: row?.alert_pause_overrun_enabled ?? true,
    alertPauseAuditEnabled: row?.alert_pause_audit_enabled ?? true,
    pauseAuditReturnOnly: row?.pause_audit_return_only ?? true,
    alertShiftLateEnabled: row?.alert_shift_late_enabled ?? true,
    shiftLateToleranceMin: Math.max(1, Number(row?.shift_late_tolerance_min ?? 5)),
    alertWeeklyLateReportEnabled: row?.alert_weekly_late_report_enabled ?? true,
    weeklyLateReportTime: /^\d{2}:\d{2}$/.test(String(row?.weekly_late_report_time || ""))
      ? String(row?.weekly_late_report_time)
      : "18:30",
    alertSaturdayScaleCdEnabled: row?.alert_saturday_scale_cd_enabled ?? true,
    saturdayScaleCdTime: /^\d{2}:\d{2}$/.test(String(row?.saturday_scale_cd_time || ""))
      ? String(row?.saturday_scale_cd_time)
      : "09:00",
    alertDailyMapEnabled: row?.alert_daily_map_enabled ?? false,
    queueMinWaiting: Math.max(1, Number(row?.queue_min_waiting ?? 3)),
    queueCooldownMin: Math.max(1, Number(row?.queue_cooldown_min ?? 15)),
    talkWarnMin: Math.max(1, Number(row?.talk_warn_min ?? 7)),
    talkCritMin: Math.max(2, Number(row?.talk_crit_min ?? 9)),
    pauseOverrunGraceMin: Math.max(0, Number(row?.pause_overrun_grace_min ?? 1)),
    rechamadoMinCount: Math.max(2, Number(row?.rechamado_min_count ?? 3)),
    rechamadoCooldownMin: Math.max(5, Number(row?.rechamado_cooldown_min ?? 60)),
    watchlistEnabled: Boolean(row?.watchlist_enabled ?? false),
    watchlistAgents,
    watchlistDeliveryMode,
    watchlistChannelId: (row?.watchlist_channel_id || "").trim(),
    watchlistRecipientIds,
    watchlistReportTimes,
    watchlistRealtimePauses: Boolean(row?.watchlist_realtime_pauses ?? false),
    rechamadoActionRecipients: normalizeRechamadoActionRecipients(
      row?.rechamado_action_recipients
    ),
    rechamadoActionChannelId: (row?.rechamado_action_channel_id || "").trim(),
    updatedAt: row?.updated_at ?? null,
  };
}

export function toPublicDiscordConfig(
  cfg: DiscordBotConfigInternal
): DiscordBotConfigPublic {
  return {
    enabled: cfg.enabled,
    deliveryMode: cfg.deliveryMode,
    livePanelEnabled: cfg.livePanelEnabled,
    hasBotToken: Boolean(cfg.botToken),
    botTokenHint: maskSecret(cfg.botToken),
    hasWebhookUrl: Boolean(cfg.webhookUrl),
    webhookHint: maskSecret(cfg.webhookUrl),
    defaultChannelId: cfg.defaultChannelId,
    pauseChannelId: cfg.pauseChannelId,
    queueChannelId: cfg.queueChannelId,
    summaryChannelId: cfg.summaryChannelId,
    managerDiscordIds: cfg.managerDiscordIds,
    alert7minEnabled: cfg.alert7minEnabled,
    alert9minEnabled: cfg.alert9minEnabled,
    alertQueueEnabled: cfg.alertQueueEnabled,
    alertRechamadoEnabled: cfg.alertRechamadoEnabled,
    alertPauseOverrunEnabled: cfg.alertPauseOverrunEnabled,
    alertPauseAuditEnabled: cfg.alertPauseAuditEnabled,
    pauseAuditReturnOnly: cfg.pauseAuditReturnOnly,
    alertShiftLateEnabled: cfg.alertShiftLateEnabled,
    shiftLateToleranceMin: cfg.shiftLateToleranceMin,
    alertWeeklyLateReportEnabled: cfg.alertWeeklyLateReportEnabled,
    weeklyLateReportTime: cfg.weeklyLateReportTime,
    alertSaturdayScaleCdEnabled: cfg.alertSaturdayScaleCdEnabled,
    saturdayScaleCdTime: cfg.saturdayScaleCdTime,
    alertDailyMapEnabled: cfg.alertDailyMapEnabled,
    queueMinWaiting: cfg.queueMinWaiting,
    queueCooldownMin: cfg.queueCooldownMin,
    talkWarnMin: cfg.talkWarnMin,
    talkCritMin: cfg.talkCritMin,
    pauseOverrunGraceMin: cfg.pauseOverrunGraceMin,
    rechamadoMinCount: cfg.rechamadoMinCount,
    rechamadoCooldownMin: cfg.rechamadoCooldownMin,
    watchlistEnabled: cfg.watchlistEnabled,
    watchlistAgents: cfg.watchlistAgents,
    watchlistDeliveryMode: cfg.watchlistDeliveryMode,
    watchlistChannelId: cfg.watchlistChannelId,
    watchlistRecipientIds: cfg.watchlistRecipientIds,
    watchlistReportTimes: cfg.watchlistReportTimes,
    watchlistRealtimePauses: cfg.watchlistRealtimePauses,
    rechamadoActionRecipients: cfg.rechamadoActionRecipients,
    rechamadoActionChannelId: cfg.rechamadoActionChannelId,
    updatedAt: cfg.updatedAt,
  };
}

export async function loadOperatorLinksList(
  supabase: SupabaseClient
): Promise<DiscordOperatorLink[]> {
  const res = await supabase
    .from("discord_operator_links")
    .select("*")
    .order("operator_name", { ascending: true });
  const rows = (res.data || []) as RawOperatorLinkRow[];
  return rows.map((r) => ({
    operatorKey: r.operator_key,
    operatorName: r.operator_name,
    discordUserId: r.discord_user_id || "",
    dmChannelId: r.dm_channel_id || "",
    discordHandle: r.discord_handle || "",
    updatedAt: r.updated_at || undefined,
  }));
}

export async function loadOperatorLinksMap(
  supabase: SupabaseClient
): Promise<Map<string, DiscordOperatorLink>> {
  const list = await loadOperatorLinksList(supabase);
  const map = new Map<string, DiscordOperatorLink>();
  for (const item of list) {
    map.set(item.operatorKey, item);
  }
  return map;
}

export function matchDiscordOperatorLink(
  operatorName: string,
  linksMap: Map<string, DiscordOperatorLink>
): DiscordOperatorLink | null {
  const key = normalizeWorkdeskOperatorKey(operatorName);
  if (!key) return null;
  const exact = linksMap.get(key);
  if (
    exact &&
    (isValidSnowflake(exact.discordUserId) || isValidSnowflake(exact.dmChannelId))
  ) {
    return exact;
  }

  for (const [k, val] of Array.from(linksMap.entries())) {
    if (!isValidSnowflake(val.discordUserId) && !isValidSnowflake(val.dmChannelId)) {
      continue;
    }
    if (k.includes(key) || key.includes(k)) return val;
  }
  return null;
}

function buildManagerPingString(cfg: DiscordBotConfigInternal): string {
  const pings = cfg.managerDiscordIds
    .filter((m) => isValidSnowflake(m.discordUserId))
    .map((m) => `<@${m.discordUserId.trim()}>`);
  return pings.join(" ");
}

function resolveChannelForType(
  cfg: DiscordBotConfigInternal,
  alertType: DiscordAlertType
): string {
  if (
    (alertType === "pause_audit" || alertType === "pause_overrun") &&
    isValidSnowflake(cfg.pauseChannelId)
  ) {
    return cfg.pauseChannelId.trim();
  }
  if (
    (alertType === "queue" || alertType === "rechamado") &&
    isValidSnowflake(cfg.queueChannelId)
  ) {
    return cfg.queueChannelId.trim();
  }
  if (alertType === "daily_map" && isValidSnowflake(cfg.summaryChannelId)) {
    return cfg.summaryChannelId.trim();
  }
  return cfg.defaultChannelId.trim();
}

function getValidManagerRecipientIds(cfg: DiscordBotConfigInternal): string[] {
  return Array.from(
    new Set(
      cfg.managerDiscordIds
        .map((m) => m.discordUserId.trim())
        .filter((id) => isValidSnowflake(id))
    )
  );
}

function getValidManagerRecipientIdsForAlert(
  cfg: DiscordBotConfigInternal,
  alertType: DiscordAlertType
): string[] {
  if (alertType === "test") {
    return getValidManagerRecipientIds(cfg);
  }
  if (alertType === "agenda_eod_report") {
    const chosen = Array.from(
      new Set(
        cfg.managerDiscordIds
          .filter((m) => {
            if (!isValidSnowflake(m.discordUserId)) return false;
            if (m.alerts === undefined) return true;
            return (
              m.alerts.includes("weekly_late_report") ||
              m.alerts.includes("daily_map")
            );
          })
          .map((m) => m.discordUserId.trim())
      )
    );
    return chosen.length > 0 ? chosen : getValidManagerRecipientIds(cfg);
  }
  return Array.from(
    new Set(
      cfg.managerDiscordIds
        .filter((m) => {
          if (!isValidSnowflake(m.discordUserId)) return false;
          if (m.alerts === undefined) return true;
          return m.alerts.includes(alertType as DiscordRoutableAlertType);
        })
        .map((m) => m.discordUserId.trim())
    )
  );
}

function hasAnyTransport(
  cfg: DiscordBotConfigInternal,
  channelId: string,
  alertType?: DiscordAlertType
): boolean {
  const dmRecipients = alertType
    ? getValidManagerRecipientIdsForAlert(cfg, alertType)
    : getValidManagerRecipientIds(cfg);
  const canDm =
    (cfg.deliveryMode === "dm" || cfg.deliveryMode === "both") &&
    Boolean(cfg.botToken) &&
    dmRecipients.length > 0;
  const canChannel =
    (cfg.deliveryMode === "channel" || cfg.deliveryMode === "both") &&
    Boolean(
      (cfg.botToken && isValidSnowflake(channelId)) ||
        (cfg.webhookUrl && cfg.webhookUrl.startsWith("https://"))
    );
  return canDm || canChannel;
}

function formatDiscordApiError(status: number, rawText: string, prefix = "Discord API HTTP"): string {
  const txt = String(rawText || "");
  let friendlyHint = "";
  if (txt.includes("50278")) {
    friendlyHint =
      " — Sem servidor em comum com o bot Lord Voldemort (convide a pessoa para o servidor do bot ou adicione o bot ao servidor da empresa).";
  } else if (txt.includes("50007")) {
    friendlyHint =
      " — DMs bloqueadas nas configurações de privacidade do Discord.";
  }
  return `${prefix} ${status}${friendlyHint}: ${txt.slice(0, 220)}`;
}

async function openDiscordDmChannel(
  botToken: string,
  recipientUserId: string
): Promise<{ ok: boolean; channelId: string | null; error: string | null }> {
  const cached = dmChannelCache.get(recipientUserId);
  if (cached) return { ok: true, channelId: cached, error: null };

  try {
    const res = await fetch(`${DISCORD_API_BASE}/users/@me/channels`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bot ${botToken}`,
        "User-Agent": "MapaDoMarotoOps-Voldemort (https://escala-pit-stop.vercel.app, 1.0)",
      },
      body: JSON.stringify({ recipient_id: recipientUserId }),
      signal: AbortSignal.timeout(10000),
    });
    const txt = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        channelId: null,
        error: formatDiscordApiError(
          res.status,
          txt,
          `Falha ao abrir DM para ${recipientUserId} (HTTP`
        ),
      };
    }
    const json = JSON.parse(txt) as { id?: string };
    if (!json.id) {
      return { ok: false, channelId: null, error: "Discord não retornou ID da DM." };
    }
    dmChannelCache.set(recipientUserId, String(json.id));
    return { ok: true, channelId: String(json.id), error: null };
  } catch (err) {
    return {
      ok: false,
      channelId: null,
      error: err instanceof Error ? err.message : "Erro ao abrir canal DM no Discord.",
    };
  }
}

function getPauseLimitInfo(
  pauseName: string | null | undefined,
  graceMin: number
): { nominalMin: number; triggerSec: number; label: string } {
  const norm = String(pauseName || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  if (norm.includes("20") || norm.includes("lanche") || norm.includes("intervalo")) {
    return {
      nominalMin: 20,
      triggerSec: (20 + graceMin) * 60,
      label: pauseName || "Lanche (20m)",
    };
  }
  if (norm.includes("15") || norm.includes("estag")) {
    return {
      nominalMin: 15,
      triggerSec: (15 + graceMin) * 60,
      label: pauseName || "Pausa 15m",
    };
  }
  if (norm.includes("10")) {
    return {
      nominalMin: 10,
      triggerSec: (10 + graceMin) * 60,
      label: pauseName || "Pausa 10m",
    };
  }
  // Banheiro / Água / extra: limite padrão 7 min + tolerância
  return {
    nominalMin: 7,
    triggerSec: (7 + graceMin) * 60,
    label: pauseName || "Pausa Extra",
  };
}

export function extractDiscordDmChannelId(raw: string | null | undefined): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/discord\.com\/channels\/@me\/(\d{15,22})/i);
  if (urlMatch) return urlMatch[1];
  if (isValidSnowflake(s)) return s;
  return "";
}

function resolveOperatorDmUrl(link: DiscordOperatorLink | null | undefined): string | null {
  const dmId = extractDiscordDmChannelId(link?.dmChannelId);
  if (isValidSnowflake(dmId)) {
    return `https://discord.com/channels/@me/${dmId}`;
  }
  return null;
}

function formatOperatorMention(
  name: string,
  link: DiscordOperatorLink | null | undefined
): string {
  if (link && isValidSnowflake(link.discordUserId)) {
    return `<@${link.discordUserId.trim()}>`;
  }
  return `**${name}**`;
}

function cleanPauseReasonLabel(raw: string): string {
  let s = (raw || "Em pausa").replace(/\s+/g, " ").trim();
  const emPausaNum = s.match(/^em\s+pausa\s*\|\s*(\d+)$/i);
  if (emPausaNum) return `Pausa ${emPausaNum[1]}`;
  const emPausaText = s.match(/^em\s+pausa\s*\|\s*(.+)$/i);
  if (emPausaText) return emPausaText[1].replace(/\|/g, " ").replace(/\s+/g, " ").trim();
  const pipeNum = s.match(/^([^|]+?)\s*\|\s*(\d+)$/);
  if (pipeNum) return `${pipeNum[1].trim()} ${pipeNum[2]}`;
  s = s.replace(/\|/g, " ").replace(/\s+/g, " ").trim();
  return s || "Pausa";
}

function buildCompactOperatorButtons(
  items: Array<{ name: string; link: DiscordOperatorLink | null }>
): Array<{ type: 1; components: DiscordButton[] }> {
  const buttons: DiscordButton[] = [];
  const seenUrls = new Set<string>();
  for (const item of items) {
    const dmUrl = resolveOperatorDmUrl(item.link);
    if (!dmUrl || seenUrls.has(dmUrl)) continue;
    seenUrls.add(dmUrl);
    const shortName = (item.name || item.link?.operatorName || "Chat")
      .split(" ")[0]
      .slice(0, 18);
    buttons.push({
      type: 2,
      style: 5,
      label: `💬 Chat ${shortName}`,
      url: dmUrl,
    });
    if (buttons.length >= 10) break;
  }
  if (buttons.length === 0) return [];
  const rows: Array<{ type: 1; components: DiscordButton[] }> = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push({ type: 1, components: buttons.slice(i, i + 5) });
  }
  return rows;
}

function buildActionButtons(options: {
  operatorName?: string | null;
  operatorLink?: DiscordOperatorLink | null;
}): Array<{ type: 1; components: DiscordButton[] }> {
  const buttons: DiscordButton[] = [];
  const dmUrl = resolveOperatorDmUrl(options.operatorLink);
  if (dmUrl) {
    const shortName = (options.operatorName || options.operatorLink?.operatorName || "Chat")
      .split(" ")[0]
      .slice(0, 20);
    buttons.push({
      type: 2,
      style: 5,
      label: `💬 Abrir Chat de ${shortName}`,
      url: dmUrl,
    });
  }
  buttons.push({
    type: 2,
    style: 5,
    label: "📺 Abrir TV ao Vivo",
    url: WORKDESK_TV_PUBLIC_URL,
  });
  buttons.push({
    type: 2,
    style: 5,
    label: "🗺️ Mapa do Maroto",
    url: MAPA_DO_MAROTO_URL,
  });

  return [{ type: 1, components: buttons.slice(0, 5) }];
}

async function postToDiscordBotChannel(params: {
  botToken: string;
  targetChannelId: string;
  content?: string;
  embed: DiscordEmbed;
  buttons?: Array<{ type: 1; components: DiscordButton[] }>;
}): Promise<{ ok: boolean; messageId: string | null; error: string | null }> {
  const { botToken, targetChannelId, content, embed, buttons } = params;
  try {
    const payload: Record<string, unknown> = {
      embeds: [embed],
    };
    if (content && content.trim()) payload.content = content.trim();
    if (buttons && buttons.length > 0) payload.components = buttons;

    const res = await fetch(`${DISCORD_API_BASE}/channels/${targetChannelId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bot ${botToken}`,
        "User-Agent": "MapaDoMarotoOps-Voldemort (https://escala-pit-stop.vercel.app, 1.0)",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });

    const txt = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        messageId: null,
        error: formatDiscordApiError(res.status, txt),
      };
    }
    let messageId: string | null = null;
    try {
      const json = JSON.parse(txt) as { id?: string };
      if (json.id) messageId = String(json.id);
    } catch {
      // ignore parse failure
    }
    return { ok: true, messageId, error: null };
  } catch (err) {
    return {
      ok: false,
      messageId: null,
      error: err instanceof Error ? err.message : "Erro de rede ao enviar via Bot Token.",
    };
  }
}

export async function sendDiscordMessage(params: {
  cfg: DiscordBotConfigInternal;
  channelId: string;
  alertType?: DiscordAlertType;
  content?: string;
  embed: DiscordEmbed;
  buttons?: Array<{ type: 1; components: DiscordButton[] }>;
  compact?: boolean;
}): Promise<{ ok: boolean; messageId: string | null; error: string | null }> {
  const { cfg, channelId, alertType, content, embed, buttons, compact = false } = params;

  const finalEmbed: DiscordEmbed = compact
    ? embed
    : {
        ...embed,
        footer: embed.footer || {
          text: "Lord Voldemort · Eu estou sempre observando... 🐍",
        },
        timestamp: embed.timestamp || new Date().toISOString(),
      };

  let anyOk = false;
  let lastMessageId: string | null = null;
  const errors: string[] = [];

  // 1) Envio no PRIVADO (DM) filtrando pelas preferências individuais de cada gestor
  if ((cfg.deliveryMode === "dm" || cfg.deliveryMode === "both") && cfg.botToken) {
    const recipients = alertType
      ? getValidManagerRecipientIdsForAlert(cfg, alertType)
      : getValidManagerRecipientIds(cfg);
    for (const userId of recipients) {
      const dm = await openDiscordDmChannel(cfg.botToken, userId);
      if (!dm.ok || !dm.channelId) {
        errors.push(dm.error || `Erro ao abrir DM para ${userId}`);
        continue;
      }
      const dmSend = await postToDiscordBotChannel({
        botToken: cfg.botToken,
        targetChannelId: dm.channelId,
        // No privado não precisa poluir com @ping
        embed: finalEmbed,
        buttons,
      });
      if (dmSend.ok) {
        anyOk = true;
        lastMessageId = dmSend.messageId;
      } else if (dmSend.error) {
        errors.push(dmSend.error);
      }
    }
  }

  // 2) Envio em Canal no Servidor (se modo "channel" ou "both")
  if (cfg.deliveryMode === "channel" || cfg.deliveryMode === "both") {
    if (cfg.botToken && isValidSnowflake(channelId)) {
      const chSend = await postToDiscordBotChannel({
        botToken: cfg.botToken,
        targetChannelId: channelId,
        content,
        embed: finalEmbed,
        buttons,
      });
      if (chSend.ok) {
        anyOk = true;
        lastMessageId = chSend.messageId;
      } else if (chSend.error) {
        errors.push(chSend.error);
      }
    } else if (cfg.webhookUrl && cfg.webhookUrl.startsWith("https://")) {
      try {
        const webhookUrlWithWait = cfg.webhookUrl.includes("?")
          ? `${cfg.webhookUrl}&wait=true`
          : `${cfg.webhookUrl}?wait=true`;
        const payload: Record<string, unknown> = {
          username: "Lord Voldemort",
          embeds: [finalEmbed],
        };
        if (content && content.trim()) payload.content = content.trim();

        const res = await fetch(webhookUrlWithWait, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        });
        const txt = await res.text();
        if (!res.ok) {
          errors.push(`Webhook HTTP ${res.status}: ${txt.slice(0, 220)}`);
        } else {
          anyOk = true;
          try {
            const json = JSON.parse(txt) as { id?: string };
            if (json.id) lastMessageId = String(json.id);
          } catch {
            // ignore
          }
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : "Erro de rede ao enviar via Webhook.");
      }
    }
  }

  if (anyOk) {
    return {
      ok: true,
      messageId: lastMessageId,
      error: errors.length > 0 ? errors.join(" | ").slice(0, 300) : null,
    };
  }

  return {
    ok: false,
    messageId: null,
    error:
      errors.join(" | ").slice(0, 300) ||
      "Configure o Bot Token + seu Discord User ID (modo Privado/DM) ou Canal/Webhook.",
  };
}

async function claimAndSendAlert(params: {
  supabase: SupabaseClient;
  cfg: DiscordBotConfigInternal;
  snapshotDate: string;
  dedupKey: string;
  alertType: DiscordAlertType;
  severity: DiscordAlertSeverity;
  title: string;
  summary: string;
  operatorName?: string | null;
  clientName?: string | null;
  embed: DiscordEmbed;
  content?: string;
  operatorLink?: DiscordOperatorLink | null;
  skipDedup?: boolean;
  compact?: boolean;
}): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const {
    supabase,
    cfg,
    snapshotDate,
    dedupKey,
    alertType,
    severity,
    title,
    summary,
    operatorName = null,
    clientName = null,
    embed,
    content,
    operatorLink = null,
    skipDedup = false,
    compact = false,
  } = params;

  const channelId = resolveChannelForType(cfg, alertType);
  if (!hasAnyTransport(cfg, channelId, alertType)) {
    return { sent: false, skipped: true, error: null };
  }

  const logId = `dsc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const effectiveDedup = skipDedup ? `${dedupKey}:${Date.now()}` : dedupKey;

  const ins = await supabase.from("discord_alert_log").insert({
    id: logId,
    snapshot_date: snapshotDate,
    dedup_key: effectiveDedup,
    alert_type: alertType,
    severity,
    title: title.slice(0, 200),
    summary: summary.slice(0, 500),
    operator_name: operatorName,
    client_name: clientName,
    channel_id: channelId || null,
    status: "sending",
  });

  if (ins.error) {
    // Unique constraint violation -> already dispatched by concurrent tick
    if (
      ins.error.code === "23505" ||
      String(ins.error.message || "").toLowerCase().includes("duplicate")
    ) {
      return { sent: false, skipped: true, error: null };
    }
    return { sent: false, skipped: false, error: ins.error.message };
  }

  const buttons = compact
    ? buildCompactOperatorButtons(
        operatorName ? [{ name: operatorName, link: operatorLink }] : []
      )
    : buildActionButtons({ operatorName, operatorLink });

  const sendRes = await sendDiscordMessage({
    cfg,
    channelId,
    alertType,
    content,
    embed,
    buttons,
    compact,
  });

  await supabase
    .from("discord_alert_log")
    .update({
      status: sendRes.ok ? "sent" : "failed",
      discord_message_id: sendRes.messageId,
      error_message: sendRes.error,
    })
    .eq("id", logId);

  return { sent: sendRes.ok, skipped: false, error: sendRes.error };
}

interface BatchAlertItem {
  key: string;
  dedupKey: string;
  title: string;
  summary: string;
  operatorName: string;
  clientName?: string | null;
  operatorLink?: DiscordOperatorLink | null;
}

async function claimBatchAndSendCompactAlert<T extends BatchAlertItem>(params: {
  supabase: SupabaseClient;
  cfg: DiscordBotConfigInternal;
  snapshotDate: string;
  alertType: DiscordAlertType;
  severity: DiscordAlertSeverity;
  items: T[];
  buildEmbed: (claimed: T[]) => DiscordEmbed;
  content?: string;
}): Promise<{ sentCount: number; skippedCount: number; sentKeys: Set<string> }> {
  const {
    supabase,
    cfg,
    snapshotDate,
    alertType,
    severity,
    items,
    buildEmbed,
    content,
  } = params;

  const sentKeys = new Set<string>();
  if (items.length === 0) {
    return { sentCount: 0, skippedCount: 0, sentKeys };
  }

  const channelId = resolveChannelForType(cfg, alertType);
  if (!hasAnyTransport(cfg, channelId, alertType)) {
    return { sentCount: 0, skippedCount: items.length, sentKeys };
  }

  const claimed: T[] = [];
  const claimedIds: string[] = [];
  let skippedCount = 0;

  for (const item of items) {
    const logId = `dsc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ins = await supabase.from("discord_alert_log").insert({
      id: logId,
      snapshot_date: snapshotDate,
      dedup_key: item.dedupKey,
      alert_type: alertType,
      severity,
      title: item.title.slice(0, 200),
      summary: item.summary.slice(0, 500),
      operator_name: item.operatorName,
      client_name: item.clientName ?? null,
      channel_id: channelId || null,
      status: "sending",
    });

    if (ins.error) {
      if (
        ins.error.code === "23505" ||
        String(ins.error.message || "").toLowerCase().includes("duplicate")
      ) {
        skippedCount += 1;
      }
      continue;
    }

    claimed.push(item);
    claimedIds.push(logId);
  }

  if (claimed.length === 0) {
    return { sentCount: 0, skippedCount, sentKeys };
  }

  const buttons = buildCompactOperatorButtons(
    claimed.map((c) => ({ name: c.operatorName, link: c.operatorLink ?? null }))
  );

  const sendRes = await sendDiscordMessage({
    cfg,
    channelId,
    alertType,
    content,
    embed: buildEmbed(claimed),
    buttons,
    compact: true,
  });

  await supabase
    .from("discord_alert_log")
    .update({
      status: sendRes.ok ? "sent" : "failed",
      discord_message_id: sendRes.messageId,
      error_message: sendRes.error,
    })
    .in("id", claimedIds);

  if (sendRes.ok) {
    for (const c of claimed) sentKeys.add(c.key);
    return { sentCount: claimed.length, skippedCount, sentKeys };
  }

  return { sentCount: 0, skippedCount, sentKeys };
}

function buildDailyMapEmbed(live: WorkdeskLiveSnapshot, label: string): DiscordEmbed {
  const clock = getBrtClockInfo();
  const topOps = [...live.telephony.operators]
    .filter((o) => o.answered > 0)
    .sort((a, b) => b.answered - a.answered)
    .slice(0, 6)
    .map(
      (o, idx) =>
        `${idx + 1}. **${o.name}** — ${o.answered} atend. · ${o.overdue} (>9m) · ${o.pausesToday} pausas`
    )
    .join("\n");

  const activeRechamados = live.requestersList
    .filter((r) => (r.count >= 2 || r.callsToday >= 2) && r.activeOperators.some((o) => o.inCall))
    .slice(0, 3)
    .map((r) => {
      const op = r.activeOperators.find((o) => o.inCall);
      return `• **${r.name}** (${r.count}x) — em linha com ${op?.name || "—"}`;
    })
    .join("\n");

  const pausedNow = live.telephony.operators
    .filter((o) => o.status === "paused")
    .map((o) => `${o.name}${o.pauseName ? ` (${o.pauseName})` : ""}`)
    .join(", ");

  const fields: DiscordEmbedField[] = [
    {
      name: "📞 Recebidas / Atendidas",
      value: `**${live.telephony.received}** rec. · **${live.telephony.answered}** atend.`,
      inline: true,
    },
    {
      name: "❌ Abandono",
      value: `**${live.telephony.abandoned}** (${live.telephony.abandonRate}%)`,
      inline: true,
    },
    {
      name: "⏳ Fila Atual / Pico",
      value: `**${live.telephony.waiting}** agora · pico **${live.metrics.peakQueueToday}**`,
      inline: true,
    },
    {
      name: "⏱️ TMA / Fila Média",
      value: `TMA **${formatMmSs(live.telephony.averageTalkSeconds)}** · Fila **${formatMmSs(live.telephony.averageQueueSeconds)}**`,
      inline: true,
    },
    {
      name: "🟢 Equipe Agora",
      value: `Online **${live.metrics.onlineCount}** · Falando **${live.telephony.talking}** · Livres **${live.metrics.freeCount}** · Pausa **${live.metrics.pausedCount}**`,
      inline: true,
    },
    {
      name: "🚨 >9 min Ativos",
      value: `**${live.overdueOperators.length}** operador(es)`,
      inline: true,
    },
  ];

  if (pausedNow) {
    fields.push({
      name: "⏸️ Em Pausa Agora",
      value: pausedNow.slice(0, 500),
      inline: false,
    });
  }
  if (topOps) {
    fields.push({
      name: "📊 Ligações por Atendente (Top 6)",
      value: topOps.slice(0, 900),
      inline: false,
    });
  }
  if (activeRechamados) {
    fields.push({
      name: "🟣 Rechamados em Linha Agora",
      value: activeRechamados.slice(0, 600),
      inline: false,
    });
  }

  return {
    title: `🗺️ MAPA DO DIA — ${label} (${clock.timeHHMM} BRT)`,
    description: `Painel **${live.panelName}** · ${live.unitName}`,
    color: COLORS.daily_map,
    fields,
  };
}

export async function sendDailyMapToDiscord(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot,
  manual = true
): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const cfg = await loadDiscordConfig(supabase);
  const clock = getBrtClockInfo();
  const label = manual ? "Relatório Manual" : `Checkpoint ${clock.timeHHMM}`;
  const embed = buildDailyMapEmbed(live, label);
  const ping = manual ? undefined : buildManagerPingString(cfg) || undefined;

  return claimAndSendAlert({
    supabase,
    cfg,
    snapshotDate: clock.dateIso,
    dedupKey: `dailymap:${clock.dateIso}:${manual ? "manual" : `${clock.hour}:${Math.floor(clock.minute / 10)}`}`,
    alertType: "daily_map",
    severity: "info",
    title: embed.title || "Mapa do Dia",
    summary: `${live.telephony.received} rec · ${live.telephony.answered} atend · ${live.telephony.abandoned} abd (${live.telephony.abandonRate}%)`,
    embed,
    content: ping,
    skipDedup: manual,
  });
}

async function patchDiscordBotMessage(params: {
  botToken: string;
  targetChannelId: string;
  messageId: string;
  embed: DiscordEmbed;
  buttons?: Array<{ type: 1; components: DiscordButton[] }>;
}): Promise<{ ok: boolean; notFound: boolean; error: string | null }> {
  const { botToken, targetChannelId, messageId, embed, buttons } = params;
  try {
    const payload: Record<string, unknown> = {
      embeds: [embed],
      components: buttons ?? [],
    };
    const res = await fetch(
      `${DISCORD_API_BASE}/channels/${targetChannelId}/messages/${messageId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bot ${botToken}`,
          "User-Agent": "MapaDoMarotoOps-Voldemort (https://escala-pit-stop.vercel.app, 1.0)",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      }
    );
    const txt = await res.text();
    if (!res.ok) {
      const notFound = res.status === 404 || txt.includes("10008");
      return {
        ok: false,
        notFound,
        error: `Discord PATCH HTTP ${res.status}: ${txt.slice(0, 220)}`,
      };
    }
    return { ok: true, notFound: false, error: null };
  } catch (err) {
    return {
      ok: false,
      notFound: false,
      error: err instanceof Error ? err.message : "Erro de rede ao editar mensagem.",
    };
  }
}

function buildLivePanelPayload(
  live: WorkdeskLiveSnapshot,
  cfg: DiscordBotConfigInternal,
  linksMap: Map<string, DiscordOperatorLink>
): { embed: DiscordEmbed; buttons: Array<{ type: 1; components: DiscordButton[] }> } {
  const clock = getBrtClockInfo();
  const nowMs = Date.now();
  const warnSec = cfg.talkWarnMin * 60;
  const critSec = Math.max(warnSec + 60, cfg.talkCritMin * 60);

  const longCalls = live.telephony.operators
    .filter((o) => o.status === "talking" && (o.liveTalkSeconds ?? 0) >= warnSec)
    .sort((a, b) => (b.liveTalkSeconds ?? 0) - (a.liveTalkSeconds ?? 0));

  const activeRechamados: Array<{
    clientName: string;
    count: number;
    callsToday: number;
    operatorName: string;
    operatorKey: string;
    liveTalkSeconds: number | null;
  }> = [];
  for (const req of live.requestersList) {
    if (req.count < 2 && req.callsToday < 2) continue;
    for (const op of req.activeOperators) {
      if (!op.inCall) continue;
      activeRechamados.push({
        clientName: req.name,
        count: req.count,
        callsToday: req.callsToday,
        operatorName: op.name,
        operatorKey: op.normalizedKey,
        liveTalkSeconds: op.liveTalkSeconds,
      });
    }
  }

  const overrunPauses: Array<{
    name: string;
    normalizedKey: string;
    pauseLabel: string;
    elapsedSec: number;
    overSec: number;
    nominalMin: number;
  }> = [];
  for (const op of live.telephony.operators) {
    if (op.status !== "paused" || !op.pauseStartedAt) continue;
    const startMs = Date.parse(op.pauseStartedAt);
    if (!Number.isFinite(startMs)) continue;
    const elapsedSec = Math.max(0, Math.round((nowMs - startMs) / 1000));
    const limit = getPauseLimitInfo(op.pauseName, cfg.pauseOverrunGraceMin);
    if (elapsedSec < limit.triggerSec) continue;
    overrunPauses.push({
      name: op.name,
      normalizedKey: op.normalizedKey,
      pauseLabel: limit.label,
      elapsedSec,
      overSec: Math.max(0, elapsedSec - limit.nominalMin * 60),
      nominalMin: limit.nominalMin,
    });
  }
  overrunPauses.sort((a, b) => b.overSec - a.overSec);

  const waiting = live.telephony.waiting;
  const maxWait = live.metrics.maxCurrentQueueSeconds;
  const hasCriticalCall = longCalls.some((o) => (o.liveTalkSeconds ?? 0) >= critSec);
  const totalIssues =
    overrunPauses.length +
    longCalls.length +
    activeRechamados.length +
    (waiting >= 3 ? 1 : 0);

  const isCritical = overrunPauses.length > 0 || hasCriticalCall || waiting >= 3;
  const isAttention = longCalls.length > 0 || activeRechamados.length > 0 || waiting > 0;

  let color = COLORS.emerald;
  let title = "🟢 PAINEL AO VIVO — OPERAÇÃO LIMPA";
  if (isCritical) {
    color = COLORS.talk_9m;
    title = `🔴 PAINEL AO VIVO — ${totalIssues} DESVIO(S) ATIVO(S)`;
  } else if (isAttention) {
    color = COLORS.queue;
    title = "🟡 PAINEL AO VIVO — ATENÇÃO NA OPERAÇÃO";
  }

  const statusLine =
    waiting > 0
      ? `⏳ **${waiting} na fila** (maior espera \`${formatMmSs(maxWait)}\`) · 🗣️ ${live.telephony.talking} falando · 🟢 ${live.metrics.freeCount} livres · ⏸️ ${live.metrics.pausedCount} pausa`
      : `✅ **Fila zerada** · 🗣️ ${live.telephony.talking} falando · 🟢 ${live.metrics.freeCount} livres · ⏸️ ${live.metrics.pausedCount} pausa`;

  const dayLine = `📞 ${live.telephony.received} rec · ✅ ${live.telephony.answered} atend · ❌ ${live.telephony.abandoned} abd (${live.telephony.abandonRate}%) · ⏱️ TMA ${formatMmSs(live.telephony.averageTalkSeconds)}`;

  const descriptionLines = [statusLine, dayLine];
  if (!isCritical && !isAttention) {
    descriptionLines.push(
      "\nNenhum desvio ativo no momento. Lord Voldemort segue observando... 🐍"
    );
  }

  const fields: DiscordEmbedField[] = [];
  if (overrunPauses.length > 0) {
    const val = overrunPauses
      .slice(0, 6)
      .map(
        (p) =>
          `⏰ **${p.name}** — ${p.pauseLabel}: \`${formatMmSs(p.elapsedSec)}\` (+${formatMmSs(p.overSec)} sobre ${p.nominalMin}m)`
      )
      .join("\n")
      .slice(0, 1000);
    fields.push({
      name: `⏰ Pausas Estouradas Agora (${overrunPauses.length})`,
      value: val,
      inline: false,
    });
  }

  if (longCalls.length > 0) {
    const val = longCalls
      .slice(0, 8)
      .map((o) => {
        const talkSec = o.liveTalkSeconds ?? 0;
        const icon = talkSec >= critSec ? "🚨" : "🔴";
        return `${icon} **${o.name}** — \`${formatMmSs(talkSec)}\` (atend: ${o.answered})`;
      })
      .join("\n")
      .slice(0, 1000);
    fields.push({
      name: `📞 Ligações ≥ ${cfg.talkWarnMin} min Agora (${longCalls.length})`,
      value: val,
      inline: false,
    });
  }

  if (activeRechamados.length > 0) {
    const val = activeRechamados
      .slice(0, 6)
      .map((r) => {
        const talkStr =
          r.liveTalkSeconds !== null ? ` · \`${formatMmSs(r.liveTalkSeconds)}\`` : "";
        return `🟣 **${r.clientName}** (${r.count}x / ${r.callsToday} hoje) — ${r.operatorName}${talkStr}`;
      })
      .join("\n")
      .slice(0, 1000);
    fields.push({
      name: `🟣 Rechamados em Linha Agora (${activeRechamados.length})`,
      value: val,
      inline: false,
    });
  }

  const embed: DiscordEmbed = {
    title,
    description: descriptionLines.join("\n").slice(0, 3900),
    color,
    fields: fields.length > 0 ? fields : undefined,
    footer: {
      text: `Painel Vivo · Atualizado às ${clock.timeHHMM} BRT (1 msg editada — zero spam) 🐍`,
    },
    timestamp: new Date(nowMs).toISOString(),
  };

  // Dynamic action buttons for unique operators currently in alert
  const orderedAlertOps: string[] = [];
  const seenOpKeys = new Set<string>();
  const pushOp = (name: string, key: string) => {
    if (!key || seenOpKeys.has(key)) return;
    seenOpKeys.add(key);
    orderedAlertOps.push(name);
  };
  for (const p of overrunPauses) pushOp(p.name, p.normalizedKey);
  for (const o of longCalls) {
    if ((o.liveTalkSeconds ?? 0) >= critSec) pushOp(o.name, o.normalizedKey);
  }
  for (const r of activeRechamados) pushOp(r.operatorName, r.operatorKey);
  for (const o of longCalls) {
    if ((o.liveTalkSeconds ?? 0) < critSec) pushOp(o.name, o.normalizedKey);
  }

  const opButtons: DiscordButton[] = [];
  const seenOpDmUrls = new Set<string>();
  for (const opName of orderedAlertOps) {
    const link = matchDiscordOperatorLink(opName, linksMap);
    const dmUrl = resolveOperatorDmUrl(link);
    if (!dmUrl || seenOpDmUrls.has(dmUrl)) continue;
    seenOpDmUrls.add(dmUrl);
    const shortName = opName.split(" ")[0].slice(0, 18);
    opButtons.push({
      type: 2,
      style: 5,
      label: `💬 Chat ${shortName}`,
      url: dmUrl,
    });
    if (opButtons.length >= 8) break;
  }

  const tvButton: DiscordButton = {
    type: 2,
    style: 5,
    label: "📺 TV ao Vivo",
    url: WORKDESK_TV_PUBLIC_URL,
  };
  const mapButton: DiscordButton = {
    type: 2,
    style: 5,
    label: "🗺️ Mapa do Maroto",
    url: MAPA_DO_MAROTO_URL,
  };

  const rows: Array<{ type: 1; components: DiscordButton[] }> = [];
  if (opButtons.length === 0) {
    rows.push({ type: 1, components: [tvButton, mapButton] });
  } else if (opButtons.length <= 4) {
    rows.push({ type: 1, components: [...opButtons, tvButton] });
  } else {
    rows.push({ type: 1, components: opButtons.slice(0, 5) });
    const row2 = [...opButtons.slice(5, 8), tvButton, mapButton].slice(0, 5);
    rows.push({ type: 1, components: row2 });
  }

  return { embed, buttons: rows };
}

export async function upsertLivePanelsToDiscord(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot,
  options?: { forceRecreate?: boolean }
): Promise<{ updated: number; created: number; errors: string[] }> {
  const forceRecreate = Boolean(options?.forceRecreate);
  const cfg = await loadDiscordConfig(supabase);
  if (!cfg.botToken) {
    return {
      updated: 0,
      created: 0,
      errors: ["Bot Token não configurado para o Painel Vivo."],
    };
  }

  const targets: Array<{
    targetKey: string;
    targetType: "dm" | "channel";
    recipientUserId: string | null;
    channelId: string;
  }> = [];

  if (cfg.deliveryMode === "dm" || cfg.deliveryMode === "both") {
    for (const userId of getValidManagerRecipientIds(cfg)) {
      targets.push({
        targetKey: `dm:${userId}`,
        targetType: "dm",
        recipientUserId: userId,
        channelId: "",
      });
    }
  }
  if (
    (cfg.deliveryMode === "channel" || cfg.deliveryMode === "both") &&
    isValidSnowflake(cfg.defaultChannelId)
  ) {
    const chId = cfg.defaultChannelId.trim();
    targets.push({
      targetKey: `ch:${chId}`,
      targetType: "channel",
      recipientUserId: null,
      channelId: chId,
    });
  }

  if (targets.length === 0) {
    return {
      updated: 0,
      created: 0,
      errors: ["Nenhum destinatário DM ou canal configurado para o Painel Vivo."],
    };
  }

  const [linksMap, existingRes] = await Promise.all([
    loadOperatorLinksMap(supabase),
    supabase.from("discord_live_panels").select("*"),
  ]);

  const existingByKey = new Map<string, RawLivePanelRow>();
  for (const row of (existingRes.data || []) as RawLivePanelRow[]) {
    existingByKey.set(row.target_key, row);
  }

  const { embed, buttons } = buildLivePanelPayload(live, cfg, linksMap);
  let updated = 0;
  let created = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  for (const t of targets) {
    const existing = existingByKey.get(t.targetKey);

    if (existing && !forceRecreate && existing.channel_id && existing.message_id) {
      const patchRes = await patchDiscordBotMessage({
        botToken: cfg.botToken,
        targetChannelId: existing.channel_id,
        messageId: existing.message_id,
        embed,
        buttons,
      });
      if (patchRes.ok) {
        await supabase
          .from("discord_live_panels")
          .update({ updated_at: nowIso })
          .eq("target_key", t.targetKey);
        updated += 1;
        continue;
      }
      if (!patchRes.notFound) {
        errors.push(`${t.targetKey}: ${patchRes.error || "Falha ao editar painel."}`);
        continue;
      }
    }

    let resolvedChannelId = t.channelId;
    if (t.targetType === "dm" && t.recipientUserId) {
      const dm = await openDiscordDmChannel(cfg.botToken, t.recipientUserId);
      if (!dm.ok || !dm.channelId) {
        errors.push(`${t.targetKey}: ${dm.error || "Erro ao abrir DM."}`);
        continue;
      }
      resolvedChannelId = dm.channelId;
    }

    const sendRes = await postToDiscordBotChannel({
      botToken: cfg.botToken,
      targetChannelId: resolvedChannelId,
      embed,
      buttons,
    });
    if (!sendRes.ok || !sendRes.messageId) {
      errors.push(`${t.targetKey}: ${sendRes.error || "Falha ao criar painel."}`);
      continue;
    }

    await supabase.from("discord_live_panels").upsert(
      {
        target_key: t.targetKey,
        target_type: t.targetType,
        recipient_user_id: t.recipientUserId,
        channel_id: resolvedChannelId,
        message_id: sendRes.messageId,
        updated_at: nowIso,
      },
      { onConflict: "target_key" }
    );
    created += 1;
  }

  return { updated, created, errors };
}

export async function evaluateAndDispatchDiscordAlerts(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot
): Promise<{
  checked: boolean;
  sentCount: number;
  skippedCount: number;
  livePanelUpdated?: number;
  livePanelCreated?: number;
}> {
  const clock = getBrtClockInfo();
  if (!clock.isWithinWindow) {
    return { checked: false, sentCount: 0, skippedCount: 0 };
  }

  const cfg = await loadDiscordConfig(supabase);
  if (!cfg.enabled) {
    return { checked: false, sentCount: 0, skippedCount: 0 };
  }

  const defaultCh = resolveChannelForType(cfg, "queue");
  if (!hasAnyTransport(cfg, defaultCh)) {
    return { checked: false, sentCount: 0, skippedCount: 0 };
  }

  let livePanelUpdated = 0;
  let livePanelCreated = 0;
  if (cfg.livePanelEnabled) {
    try {
      const lpRes = await upsertLivePanelsToDiscord(supabase, live, {
        forceRecreate: false,
      });
      livePanelUpdated = lpRes.updated;
      livePanelCreated = lpRes.created;
    } catch {
      // Painel Vivo nunca bloqueia alertas críticos
    }
  }

  const nowMs = Date.now();
  const [linksMap, recentRes] = await Promise.all([
    loadOperatorLinksMap(supabase),
    supabase
      .from("discord_alert_log")
      .select("alert_type,operator_name,client_name,created_at")
      .in("status", ["sent", "sending"])
      .gte("created_at", new Date(nowMs - 90 * 60_000).toISOString()),
  ]);

  const recentEvents: RecentAlertEvent[] = (
    (recentRes.data || []) as Array<{
      alert_type: string;
      operator_name: string | null;
      client_name: string | null;
      created_at: string;
    }>
  ).map((r) => ({
    alertType: String(r.alert_type || ""),
    operatorKey: normalizeWorkdeskOperatorKey(r.operator_name || ""),
    clientKey: normalizeWorkdeskOperatorKey(r.client_name || "").slice(0, 32),
    createdAtMs: Date.parse(r.created_at) || 0,
  }));

  const hasRecentEvent = (params: {
    types: string[];
    operatorKey?: string;
    clientKey?: string;
    withinMinutes?: number;
    afterMs?: number;
  }): boolean => {
    const cutoffMs =
      params.afterMs !== undefined
        ? params.afterMs
        : nowMs - (params.withinMinutes ?? 15) * 60_000;
    return recentEvents.some((ev) => {
      if (!params.types.includes(ev.alertType)) return false;
      if (ev.createdAtMs < cutoffMs) return false;
      if (params.operatorKey && ev.operatorKey !== params.operatorKey) return false;
      if (params.clientKey && ev.clientKey !== params.clientKey) return false;
      return true;
    });
  };

  const recordSentEvent = (
    alertType: string,
    operatorKey = "",
    clientKey = ""
  ) => {
    recentEvents.push({
      alertType,
      operatorKey,
      clientKey,
      createdAtMs: nowMs,
    });
  };

  const pings = buildManagerPingString(cfg);
  const nowSec = Math.floor(nowMs / 1000);
  let sentCount = 0;
  let skippedCount = 0;

  const warnSec = cfg.talkWarnMin * 60;
  const critSec = Math.max(warnSec + 60, cfg.talkCritMin * 60);

  // 1) Telefone Vermelho (>= 7 min) e Ligação Crítica (>= 9 min) — MÁXIMO 1 ping por ligação, agrupados em 1 msg compacta
  const pendingTalk7: Array<
    BatchAlertItem & {
      normalizedKey: string;
      liveTalk: number;
      answered: number;
      overdue: number;
    }
  > = [];
  const pendingTalk9: Array<
    BatchAlertItem & {
      normalizedKey: string;
      liveTalk: number;
      answered: number;
      overdue: number;
    }
  > = [];

  for (const op of live.telephony.operators) {
    if (op.status !== "talking") continue;
    const liveTalk = op.liveTalkSeconds ?? 0;
    if (liveTalk < warnSec) continue;

    const callStartMs = nowMs - liveTalk * 1000;
    if (
      hasRecentEvent({
        types: ["talk_7m", "talk_9m"],
        operatorKey: op.normalizedKey,
        afterMs: callStartMs - 120_000,
      })
    ) {
      skippedCount += 1;
      continue;
    }

    const callBucket = Math.floor((nowSec - liveTalk) / 180);
    const opLink = matchDiscordOperatorLink(op.name, linksMap);

    if (liveTalk >= critSec && cfg.alert9minEnabled) {
      pendingTalk9.push({
        key: op.normalizedKey,
        normalizedKey: op.normalizedKey,
        dedupKey: `talk9:${clock.dateIso}:${op.normalizedKey}:${callBucket}`,
        title: `🚨 ${cfg.talkCritMin}+ min — ${op.name}`,
        summary: `${op.name} atingiu ${formatMmSs(liveTalk)} em ligação (atend: ${op.answered}, >9m: ${op.overdue}).`,
        operatorName: op.name,
        operatorLink: opLink,
        liveTalk,
        answered: op.answered,
        overdue: op.overdue,
      });
    } else if (
      liveTalk >= warnSec &&
      (!cfg.alert9minEnabled || liveTalk < critSec) &&
      cfg.alert7minEnabled
    ) {
      pendingTalk7.push({
        key: op.normalizedKey,
        normalizedKey: op.normalizedKey,
        dedupKey: `talk7:${clock.dateIso}:${op.normalizedKey}:${callBucket}`,
        title: `🔴 Tel. Vermelho (${cfg.talkWarnMin}m+) — ${op.name}`,
        summary: `${op.name} atingiu ${formatMmSs(liveTalk)} em ligação.`,
        operatorName: op.name,
        operatorLink: opLink,
        liveTalk,
        answered: op.answered,
        overdue: op.overdue,
      });
    }
  }

  // Fallback overdueOperators (caso algum operador >9m venha listado apenas em overdueOperators)
  if (cfg.alert9minEnabled) {
    for (const ov of live.overdueOperators) {
      const ovKey = normalizeWorkdeskOperatorKey(ov.name);
      const alreadyTalking = live.telephony.operators.some(
        (o) =>
          o.normalizedKey === ovKey &&
          o.status === "talking" &&
          (o.liveTalkSeconds ?? 0) >= critSec
      );
      if (alreadyTalking) continue;

      if (
        hasRecentEvent({
          types: ["talk_7m", "talk_9m"],
          operatorKey: ovKey,
          withinMinutes: 20,
        })
      ) {
        skippedCount += 1;
        continue;
      }

      const talkMin = ov.talkMinutes ?? Math.round((ov.seconds ?? 540) / 60);
      const slot20 = Math.floor(nowMs / (20 * 60_000));
      const opLink = matchDiscordOperatorLink(ov.name, linksMap);
      pendingTalk9.push({
        key: ovKey,
        normalizedKey: ovKey,
        dedupKey: `talk9_ov:${clock.dateIso}:${ovKey}:${slot20}`,
        title: `🚨 ${cfg.talkCritMin}+ min — ${ov.name}`,
        summary: `${ov.name} sinalizado no bloco Ligações > 9 min (${talkMin} min em linha).`,
        operatorName: ov.name,
        operatorLink: opLink,
        liveTalk: talkMin * 60,
        answered: 0,
        overdue: ov.count ?? 1,
      });
    }
  }

  if (pendingTalk7.length > 0) {
    const batchRes = await claimBatchAndSendCompactAlert({
      supabase,
      cfg,
      snapshotDate: clock.dateIso,
      alertType: "talk_7m",
      severity: "warning",
      items: pendingTalk7,
      buildEmbed: (claimed) => ({
        color: COLORS.talk_7m,
        description:
          claimed.length === 1
            ? `🔴 **${claimed[0].operatorName}** · ligação em \`${formatMmSs(claimed[0].liveTalk)}\` *(atend: ${claimed[0].answered} · >9m: ${claimed[0].overdue})*`
            : [
                `🔴 **Telefone Vermelho (${cfg.talkWarnMin}m+)**`,
                ...claimed.map(
                  (c) =>
                    `• **${c.operatorName}** — \`${formatMmSs(c.liveTalk)}\` *(atend: ${c.answered})*`
                ),
              ]
                .join("\n")
                .slice(0, 3900),
      }),
    });
    sentCount += batchRes.sentCount;
    skippedCount += batchRes.skippedCount;
    for (const k of Array.from(batchRes.sentKeys)) {
      recordSentEvent("talk_7m", k);
    }
  }

  if (pendingTalk9.length > 0) {
    const batchRes = await claimBatchAndSendCompactAlert({
      supabase,
      cfg,
      snapshotDate: clock.dateIso,
      alertType: "talk_9m",
      severity: "critical",
      items: pendingTalk9,
      buildEmbed: (claimed) => ({
        color: COLORS.talk_9m,
        description:
          claimed.length === 1
            ? `🚨 **${claimed[0].operatorName}** · ligação crítica em \`${formatMmSs(claimed[0].liveTalk)}\` *(atend: ${claimed[0].answered} · >9m: ${claimed[0].overdue})*`
            : [
                `🚨 **Ligações Críticas (${cfg.talkCritMin}m+)**`,
                ...claimed.map(
                  (c) =>
                    `• **${c.operatorName}** — \`${formatMmSs(c.liveTalk)}\` *(>9m: ${c.overdue})*`
                ),
              ]
                .join("\n")
                .slice(0, 3900),
      }),
    });
    sentCount += batchRes.sentCount;
    skippedCount += batchRes.skippedCount;
    for (const k of Array.from(batchRes.sentKeys)) {
      recordSentEvent("talk_9m", k);
    }
  }

  // 2) Clientes em Fila — cooldown rolling unificado (sem colisão queue / queue_surge)
  if (cfg.alertQueueEnabled && live.telephony.waiting >= cfg.queueMinWaiting) {
    if (
      hasRecentEvent({
        types: ["queue"],
        withinMinutes: cfg.queueCooldownMin,
      })
    ) {
      skippedCount += 1;
    } else {
      const cooldownMs = cfg.queueCooldownMin * 60_000;
      const slot = Math.floor(nowMs / cooldownMs);
      const isSurge =
        live.telephony.waiting >= 3 || live.metrics.maxCurrentQueueSeconds >= 180;
      const dedupKey = `queue:${clock.dateIso}:${slot}`;

      const pausedNames = live.telephony.operators
        .filter((o) => o.status === "paused")
        .map((o) => o.name)
        .join(", ");

      const res = await claimAndSendAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        dedupKey,
        alertType: "queue",
        severity: isSurge ? "critical" : "warning",
        title: `⏳ ${live.telephony.waiting} CLIENTE(S) EM FILA NA TV`,
        summary: `Fila: ${live.telephony.waiting} | Maior espera: ${formatMmSs(live.metrics.maxCurrentQueueSeconds)} | Falando: ${live.telephony.talking} | Livres: ${live.metrics.freeCount}.`,
        content: isSurge && pings ? pings : undefined,
        embed: {
          title: `⏳ ${live.telephony.waiting} CLIENTE(S) EM FILA`,
          description: isSurge
            ? "**Atenção imediata:** fila elevada detectada na TV Workdesk."
            : "Há clientes aguardando atendimento na fila agora.",
          color: isSurge ? COLORS.talk_9m : COLORS.queue,
          fields: [
            { name: "Na Fila", value: `**${live.telephony.waiting}**`, inline: true },
            {
              name: "Maior Espera",
              value: `**${formatMmSs(live.metrics.maxCurrentQueueSeconds)}**`,
              inline: true,
            },
            {
              name: "Falando / Livres / Pausa",
              value: `${live.telephony.talking} / ${live.metrics.freeCount} / ${live.metrics.pausedCount}`,
              inline: true,
            },
            ...(pausedNames
              ? [{ name: "⏸️ Em Pausa Agora", value: pausedNames.slice(0, 400), inline: false }]
              : []),
          ],
        },
      });
      if (res.sent) {
        sentCount += 1;
        recordSentEvent("queue");
      } else if (res.skipped) skippedCount += 1;
    }
  }

  // 3) Rechamados EM LINHA AGORA — filtro mínimo (rechamadoMinCount) + cooldown rolling (60m padrão)
  if (cfg.alertRechamadoEnabled && live.requestersList.length > 0) {
    const cooldownMs = cfg.rechamadoCooldownMin * 60_000;
    const slotRech = Math.floor(nowMs / cooldownMs);
    for (const req of live.requestersList) {
      if (
        req.count < cfg.rechamadoMinCount &&
        req.callsToday < cfg.rechamadoMinCount
      ) {
        continue;
      }
      for (const op of req.activeOperators) {
        if (!op.inCall) continue;
        const normClient = normalizeWorkdeskOperatorKey(req.name).slice(0, 32);
        if (
          hasRecentEvent({
            types: ["rechamado"],
            operatorKey: op.normalizedKey,
            clientKey: normClient,
            withinMinutes: cfg.rechamadoCooldownMin,
          })
        ) {
          skippedCount += 1;
          continue;
        }
        const opLink = matchDiscordOperatorLink(op.name, linksMap);
        const res = await claimAndSendAlert({
          supabase,
          cfg,
          snapshotDate: clock.dateIso,
          dedupKey: `rechamado:${clock.dateIso}:${normClient}:${op.normalizedKey}:${slotRech}`,
          alertType: "rechamado",
          severity: "warning",
          title: `🟣 RECHAMADO EM LINHA — ${req.name}`,
          summary: `${req.name} (${req.count}x / ${req.callsToday} hoje) está em linha agora com ${op.name}.`,
          operatorName: op.name,
          clientName: req.name,
          operatorLink: opLink,
          embed: {
            title: `🟣 RECHAMADO EM LINHA — ${req.name}`,
            description: `Cliente com histórico de rechamado está **em atendimento por voz agora**.`,
            color: COLORS.rechamado,
            fields: [
              { name: "Cliente", value: `**${req.name}**`, inline: false },
              { name: "Rechamados / Hoje", value: `${req.count}x / ${req.callsToday} lig.`, inline: true },
              { name: "Operador em Linha", value: `**${op.name}**`, inline: true },
              {
                name: "Tempo em Linha",
                value:
                  op.liveTalkSeconds !== null ? formatMmSs(op.liveTalkSeconds) : "Em andamento",
                inline: true,
              },
            ],
          },
        });
        if (res.sent) {
          sentCount += 1;
          recordSentEvent("rechamado", op.normalizedKey, normClient);
        } else if (res.skipped) skippedCount += 1;
      }
    }
  }

  // 3b) Estouro de Pausas AO VIVO (10m / 20m / 15m / Banheiro) — agrupado em 1 msg compacta
  if (cfg.alertPauseOverrunEnabled) {
    const pendingOverruns: Array<
      BatchAlertItem & {
        pauseLabel: string;
        elapsedSec: number;
        overSec: number;
      }
    > = [];

    for (const op of live.telephony.operators) {
      if (op.status !== "paused" || !op.pauseStartedAt) continue;
      const startMs = Date.parse(op.pauseStartedAt);
      if (!Number.isFinite(startMs)) continue;
      const elapsedSec = Math.max(0, Math.round((nowMs - startMs) / 1000));
      const limit = getPauseLimitInfo(op.pauseName, cfg.pauseOverrunGraceMin);
      if (elapsedSec < limit.triggerSec) continue;

      const overSec = Math.max(0, elapsedSec - limit.nominalMin * 60);
      const opLink = matchDiscordOperatorLink(op.name, linksMap);
      pendingOverruns.push({
        key: `${op.normalizedKey}:${op.pauseStartedAt}`,
        dedupKey: `pause_overrun:${clock.dateIso}:${op.normalizedKey}:${op.pauseStartedAt}`,
        title: `⏰ Estouro de Pausa — ${op.name}`,
        summary: `${op.name} estourou ${limit.label}: ${formatMmSs(elapsedSec)} (+${formatMmSs(overSec)}).`,
        operatorName: op.name,
        operatorLink: opLink,
        pauseLabel: limit.label,
        elapsedSec,
        overSec,
      });
    }

    if (pendingOverruns.length > 0) {
      const batchRes = await claimBatchAndSendCompactAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        alertType: "pause_overrun",
        severity: "critical",
        items: pendingOverruns,
        buildEmbed: (claimed) => ({
          color: COLORS.pause_overrun,
          description:
            claimed.length === 1
              ? `⏰ **${claimed[0].operatorName}** · **${claimed[0].pauseLabel}** estourada: \`${formatMmSs(claimed[0].elapsedSec)}\` (**+${formatMmSs(claimed[0].overSec)}**)`
              : [
                  `⏰ **Pausas Estouradas**`,
                  ...claimed.map(
                    (c) =>
                      `• **${c.operatorName}** — ${c.pauseLabel}: \`${formatMmSs(c.elapsedSec)}\` (**+${formatMmSs(c.overSec)}**)`
                  ),
                ]
                  .join("\n")
                  .slice(0, 3900),
        }),
      });
      sentCount += batchRes.sentCount;
      skippedCount += batchRes.skippedCount;
    }
  }

  // 4) Mapa do Dia (Checkpoints 12:00, 15:00 e 18:30 BRT + Abandono Alto >= 18%)
  if (cfg.alertDailyMapEnabled) {
    const hm = clock.hour * 60 + clock.minute;
    const checkpoints = [
      { key: "1200", min: 12 * 60, max: 12 * 60 + 5, label: "Parcial 12:00" },
      { key: "1500", min: 15 * 60, max: 15 * 60 + 5, label: "Parcial 15:00" },
      { key: "1830", min: 18 * 60 + 30, max: 18 * 60 + 35, label: "Fechamento 18:30" },
    ];
    for (const cp of checkpoints) {
      if (hm >= cp.min && hm <= cp.max) {
        const embed = buildDailyMapEmbed(live, cp.label);
        const res = await claimAndSendAlert({
          supabase,
          cfg,
          snapshotDate: clock.dateIso,
          dedupKey: `dailymap:${clock.dateIso}:${cp.key}`,
          alertType: "daily_map",
          severity: "info",
          title: embed.title || "Mapa do Dia",
          summary: `${live.telephony.received} rec · ${live.telephony.answered} atend · ${live.telephony.abandoned} abd (${live.telephony.abandonRate}%)`,
          embed,
        });
        if (res.sent) sentCount += 1;
        else if (res.skipped) skippedCount += 1;
      }
    }

    if (live.telephony.received >= 20 && live.telephony.abandonRate >= 18) {
      const hourBucket = `${clock.dateIso}:${clock.hour}`;
      const res = await claimAndSendAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        dedupKey: `abandon_high:${hourBucket}`,
        alertType: "daily_map",
        severity: "critical",
        title: `🚨 ABANDONO ALTO NA TV: ${live.telephony.abandonRate}%`,
        summary: `${live.telephony.abandoned} desistências em ${live.telephony.received} ligações recebidas.`,
        content: pings || undefined,
        embed: buildDailyMapEmbed(live, `Alerta Abandono ${live.telephony.abandonRate}%`),
      });
      if (res.sent) sentCount += 1;
      else if (res.skipped) skippedCount += 1;
    }
  }

  // 5) Relatório semanal de atrasos toda sexta-feira no horário configurado (padrão 18:30 BRT)
  if (cfg.alertWeeklyLateReportEnabled && clock.weekday === 5) {
    const [rh, rm] = cfg.weeklyLateReportTime.split(":").map(Number);
    const targetMin = (rh || 18) * 60 + (rm || 30);
    const nowMin = clock.hour * 60 + clock.minute;
    if (nowMin >= targetMin) {
      try {
        const repRes = await sendWeeklyLatenessReportToDiscord(supabase, clock.dateIso, {
          manual: false,
        });
        if (repRes.sent) sentCount += 1;
        else if (repRes.skipped) skippedCount += 1;
      } catch {
        // relatório semanal nunca bloqueia sync
      }
    }
  }

  // 5b) Escala do Sábado para a Control Desk escalada (toda quinta e sexta no horário configurado, padrão 09:00 BRT)
  if (
    cfg.alertSaturdayScaleCdEnabled &&
    (clock.weekday === 4 || clock.weekday === 5)
  ) {
    const [sh, sm] = cfg.saturdayScaleCdTime.split(":").map(Number);
    const targetMin = (sh || 9) * 60 + (sm || 0);
    const nowMin = clock.hour * 60 + clock.minute;
    if (nowMin >= targetMin) {
      try {
        const satRes = await sendSaturdayScaleToControlDesk(supabase, {
          referenceDateIso: clock.dateIso,
          manual: false,
        });
        if (satRes.sent) sentCount += 1;
        else if (satRes.skipped) skippedCount += 1;
      } catch {
        // rotina da escala de sábado nunca bloqueia sync
      }
    }
  }

  // 6) Vigilância Individual — checkpoints diários e alerta em tempo real de pausa extra
  if (cfg.watchlistEnabled && cfg.watchlistAgents.length > 0) {
    const nowMin = clock.hour * 60 + clock.minute;
    for (const hhmm of cfg.watchlistReportTimes) {
      const [wh, wm] = hhmm.split(":").map(Number);
      const targetMin = (wh || 0) * 60 + (wm || 0);
      if (nowMin >= targetMin && nowMin <= targetMin + 10) {
        try {
          const wlRes = await sendWatchlistReportToDiscord(supabase, clock.dateIso, {
            manual: false,
            checkpointKey: hhmm,
          });
          if (wlRes.sent) sentCount += 1;
          else if (wlRes.skipped) skippedCount += 1;
        } catch {
          // vigilância nunca bloqueia sync
        }
      }
    }

    if (cfg.watchlistRealtimePauses) {
      try {
        const wlAgentsRes = await supabase
          .from("cc_agents")
          .select("id,name")
          .in("id", cfg.watchlistAgents);
        const wlAgentRows = (wlAgentsRes.data || []) as Array<{ id: string; name: string }>;
        const wlKeySet = new Set(wlAgentRows.map((a) => normalizeWorkdeskOperatorKey(a.name)));
        const linksMapWl = await loadOperatorLinksMap(supabase);

        for (const op of live.telephony.operators) {
          if (op.status !== "paused" || !op.pauseStartedAt) continue;
          const matchesWl = Array.from(wlKeySet).some(
            (wk) =>
              wk === op.normalizedKey ||
              (wk.length >= 4 &&
                (op.normalizedKey.startsWith(wk) || wk.startsWith(op.normalizedKey)))
          );
          if (!matchesWl) continue;
          const pName = (op.pauseName || "Extra").replace(/\s+/g, " ").trim();
          const isStdNr17 = /(10|15|20|lanche|intervalo)/i.test(pName);
          if (isStdNr17) continue;

          const dedupKey = `watchlist_pause:${clock.dateIso}:${op.normalizedKey}:${op.pauseStartedAt}`;
          const logId = `dsc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const startBrt = new Intl.DateTimeFormat("pt-BR", {
            timeZone: "America/Sao_Paulo",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(new Date(op.pauseStartedAt));

          const ins = await supabase.from("discord_alert_log").insert({
            id: logId,
            snapshot_date: clock.dateIso,
            dedup_key: dedupKey,
            alert_type: "watchlist_pause",
            severity: "warning",
            title: `🐍 Pausa Extra (Vigiado) — ${op.name}`,
            summary: `${op.name} entrou em "${pName}" às ${startBrt}.`,
            operator_name: op.name,
            channel_id: cfg.watchlistChannelId || cfg.defaultChannelId || null,
            status: "sending",
          });
          if (ins.error) {
            if (
              ins.error.code === "23505" ||
              String(ins.error.message || "").toLowerCase().includes("duplicate")
            ) {
              skippedCount += 1;
            }
            continue;
          }

          const opLink = matchDiscordOperatorLink(op.name, linksMapWl);
          const cleanReason = cleanPauseReasonLabel(pName);
          const opMention = formatOperatorMention(op.name, opLink);
          const sendRes = await sendToWatchlistTarget({
            cfg,
            embed: {
              color: COLORS.watchlist_pause,
              description: `🐍 ${opMention} *(vigiado)* entrou em pausa **${cleanReason}** às \`${startBrt}\``,
            },
            buttons: buildCompactOperatorButtons([{ name: op.name, link: opLink }]),
            compact: true,
          });
          await supabase
            .from("discord_alert_log")
            .update({
              status: sendRes.ok ? "sent" : "failed",
              discord_message_id: sendRes.messageId,
              error_message: sendRes.error,
            })
            .eq("id", logId);
          if (sendRes.ok) sentCount += 1;
        }
      } catch {
        // silencioso
      }
    }
  }

  // 7) Fechamento diário automático da Agenda PITSTOP (Softhubs) Seg–Sex no horário configurado (padrão 19:05 BRT)
  if (clock.weekday >= 1 && clock.weekday <= 5) {
    try {
      const shCfg = await loadSofthubsConfig(supabase);
      if (shCfg.enabled && shCfg.eodReportEnabled) {
        const [eh, em] = shCfg.eodReportTime.split(":").map(Number);
        const targetMin = (eh || 19) * 60 + (em || 5);
        const nowMin = clock.hour * 60 + clock.minute;
        if (nowMin >= targetMin && nowMin <= targetMin + 15) {
          const eodRes = await sendAgendaEodReportToDiscord(supabase, clock.dateIso, {
            manual: false,
          });
          if (eodRes.sent) sentCount += 1;
          else if (eodRes.skipped) skippedCount += 1;
        }
      }
    } catch {
      // fechamento da agenda nunca bloqueia sync da TV
    }
  }

  return {
    checked: true,
    sentCount,
    skippedCount,
    livePanelUpdated,
    livePanelCreated,
  };
}

function formatDurationCompact(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  if (m === 0) return `${s}s`;
  return s > 0 ? `${m}m${String(s).padStart(2, "0")}s` : `${m}m`;
}

async function sendToWatchlistTarget(params: {
  cfg: DiscordBotConfigInternal;
  embed: DiscordEmbed;
  buttons?: Array<{ type: 1; components: DiscordButton[] }>;
  compact?: boolean;
}): Promise<{ ok: boolean; messageId: string | null; error: string | null }> {
  const { cfg, embed, buttons, compact = true } = params;
  const finalEmbed: DiscordEmbed = compact
    ? embed
    : {
        ...embed,
        footer: embed.footer || { text: "Lord Voldemort · Vigilância Especial 🐍" },
        timestamp: embed.timestamp || new Date().toISOString(),
      };

  let anyOk = false;
  let lastMessageId: string | null = null;
  const errors: string[] = [];

  if (
    (cfg.watchlistDeliveryMode === "dm" || cfg.watchlistDeliveryMode === "both") &&
    cfg.botToken
  ) {
    const recipients =
      cfg.watchlistRecipientIds.length > 0
        ? cfg.watchlistRecipientIds
        : getValidManagerRecipientIds(cfg);
    for (const userId of recipients) {
      const dm = await openDiscordDmChannel(cfg.botToken, userId);
      if (!dm.ok || !dm.channelId) {
        errors.push(dm.error || `Erro ao abrir DM para ${userId}`);
        continue;
      }
      const res = await postToDiscordBotChannel({
        botToken: cfg.botToken,
        targetChannelId: dm.channelId,
        embed: finalEmbed,
        buttons,
      });
      if (res.ok) {
        anyOk = true;
        lastMessageId = res.messageId;
      } else if (res.error) {
        errors.push(res.error);
      }
    }
  }

  if (cfg.watchlistDeliveryMode === "channel" || cfg.watchlistDeliveryMode === "both") {
    const chId = isValidSnowflake(cfg.watchlistChannelId)
      ? cfg.watchlistChannelId.trim()
      : cfg.defaultChannelId.trim();
    if (cfg.botToken && isValidSnowflake(chId)) {
      const res = await postToDiscordBotChannel({
        botToken: cfg.botToken,
        targetChannelId: chId,
        embed: finalEmbed,
        buttons,
      });
      if (res.ok) {
        anyOk = true;
        lastMessageId = res.messageId;
      } else if (res.error) {
        errors.push(res.error);
      }
    } else if (cfg.webhookUrl && cfg.webhookUrl.startsWith("https://")) {
      try {
        const url = cfg.webhookUrl.includes("?")
          ? `${cfg.webhookUrl}&wait=true`
          : `${cfg.webhookUrl}?wait=true`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "Lord Voldemort", embeds: [finalEmbed] }),
          signal: AbortSignal.timeout(10000),
        });
        const txt = await res.text();
        if (!res.ok) errors.push(`Webhook HTTP ${res.status}`);
        else {
          anyOk = true;
          try {
            const j = JSON.parse(txt) as { id?: string };
            if (j.id) lastMessageId = String(j.id);
          } catch {
            // ignore
          }
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : "Erro de webhook.");
      }
    }
  }

  if (anyOk) {
    return { ok: true, messageId: lastMessageId, error: null };
  }
  return {
    ok: false,
    messageId: null,
    error:
      errors.join(" | ").slice(0, 260) ||
      "Configure o canal ou destinatário DM da Vigilância Individual.",
  };
}

export async function sendWatchlistReportToDiscord(
  supabase: SupabaseClient,
  dateIso: string,
  options: { manual?: boolean; checkpointKey?: string; agentIds?: string[] } = {}
): Promise<{
  sent: boolean;
  skipped: boolean;
  error: string | null;
  dossiers: WatchlistOperatorDossier[];
}> {
  const cfg = await loadDiscordConfig(supabase);
  const targetAgentIds =
    options.agentIds && options.agentIds.length > 0
      ? options.agentIds
      : cfg.watchlistAgents;

  if (!options.manual && (!cfg.enabled || !cfg.watchlistEnabled)) {
    return { sent: false, skipped: true, error: null, dossiers: [] };
  }
  if (targetAgentIds.length === 0) {
    return {
      sent: false,
      skipped: true,
      error: "Selecione pelo menos 1 colaborador para a Vigilância Individual.",
      dossiers: [],
    };
  }

  const dedupBase = `watchlist_report:${dateIso}:${options.checkpointKey || "manual"}`;
  const effectiveDedup = options.manual ? `${dedupBase}:${Date.now()}` : dedupBase;
  const logId = `dsc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const ins = await supabase.from("discord_alert_log").insert({
    id: logId,
    snapshot_date: dateIso,
    dedup_key: effectiveDedup,
    alert_type: "watchlist_report",
    severity: "info",
    title: `🐍 Vigilância Individual — ${formatBrDate(dateIso)}`,
    summary: `Dossiê de ${targetAgentIds.length} colaborador(es).`,
    channel_id: cfg.watchlistChannelId || cfg.defaultChannelId || null,
    status: "sending",
  });
  if (ins.error) {
    if (
      ins.error.code === "23505" ||
      String(ins.error.message || "").toLowerCase().includes("duplicate")
    ) {
      return { sent: false, skipped: true, error: null, dossiers: [] };
    }
    return { sent: false, skipped: false, error: ins.error.message, dossiers: [] };
  }

  const [dossiers, linksMap] = await Promise.all([
    buildWatchedOperatorDossiers(supabase, dateIso, targetAgentIds),
    loadOperatorLinksMap(supabase),
  ]);

  const clock = getBrtClockInfo();
  const brDate = formatBrDate(dateIso).slice(0, 5);
  let anySent = false;
  let lastMessageId: string | null = null;
  let lastError: string | null = null;

  // Envia 1 card estruturado e limpo por colaborador (com botão direto do chat DM embaixo)
  for (const d of dossiers) {
    const opLink = matchDiscordOperatorLink(d.agentName, linksMap);

    // Agrupa motivos já limpos (ex: "Em pausa |  10" -> "Pausa 10")
    const cleanedReasonMap = new Map<
      string,
      { reason: string; count: number; totalSec: number; isNr17: boolean }
    >();
    let extraCount = 0;
    for (const r of d.byReason) {
      const cleanName = cleanPauseReasonLabel(r.reason);
      if (!r.isNr17) extraCount += r.count;
      const existing = cleanedReasonMap.get(cleanName);
      if (existing) {
        existing.count += r.count;
        existing.totalSec += r.totalSec;
        existing.isNr17 = existing.isNr17 && r.isNr17;
      } else {
        cleanedReasonMap.set(cleanName, {
          reason: cleanName,
          count: r.count,
          totalSec: r.totalSec,
          isNr17: r.isNr17,
        });
      }
    }
    const cleanedReasons = Array.from(cleanedReasonMap.values()).sort(
      (a, b) => b.totalSec - a.totalSec
    );

    const isCritical =
      extraCount >= 3 ||
      d.tvPausesCount >= 6 ||
      (d.entryDelayMinutes !== null && d.entryDelayMinutes > 5);
    const isWarning = !isCritical && (extraCount >= 1 || d.tvPausesCount >= 4);

    const cardColor = isCritical
      ? 0xe11d48
      : isWarning
        ? 0xd97706
        : COLORS.emerald;
    const statusBadge = isCritical
      ? "🔴 **Atenção Crítica**"
      : isWarning
        ? "🟡 **Em Observação**"
        : "🟢 **Dentro do Padrão**";

    const mentionLine =
      opLink && isValidSnowflake(opLink.discordUserId)
        ? `${statusBadge}  ·  💬 Chamar: <@${opLink.discordUserId.trim()}>`
        : statusBadge;

    // Bloco 1: Escala & Ponto
    const schedStr = d.isOffToday
      ? `*${d.offReason || "Folga"}*`
      : d.scheduledStart && d.scheduledEnd
        ? `\`${d.scheduledStart}–${d.scheduledEnd}\``
        : "`—`";
    let shiftPointValue = `Escala: ${schedStr}`;
    if (d.entryPunch) {
      const delayTag =
        d.entryDelayMinutes !== null
          ? d.entryDelayMinutes > 5
            ? ` *(+${d.entryDelayMinutes}m)*`
            : d.entryDelayMinutes <= 0
              ? " *(pontual)*"
              : ` *(+${d.entryDelayMinutes}m tol.)*`
          : "";
      const exitTag =
        d.exitPunch && d.exitDiffMinutes !== null
          ? d.exitDiffMinutes < -5
            ? ` *(${d.exitDiffMinutes}m)*`
            : d.exitDiffMinutes > 10
              ? ` *(+${d.exitDiffMinutes}m)*`
              : ""
          : "";
      shiftPointValue += `\nEntrada: \`${d.entryPunch}\`${delayTag}\nSaída: \`${d.exitPunch || d.exitStatusLabel}\`${exitTag}`;
    } else if (!d.rhidPersonName) {
      shiftPointValue += `\nPonto: *sem vínculo ativo no RHiD*`;
    } else {
      shiftPointValue += `\nPonto: *sem batida hoje*`;
    }

    // Bloco 2: Pausas na TV
    const pausesValue = [
      `Total: **${d.tvPausesCount} pausas** (${formatDurationCompact(d.totalPauseSec)})`,
      `NR-17: \`${formatDurationCompact(d.nr17PauseSec)}\``,
      `Extras: \`${formatDurationCompact(d.nonNr17PauseSec)}\` (${extraCount}x)`,
    ].join("\n");

    // Bloco 3: Voz Hoje (+ OCs da Agenda PITSTOP quando disponível)
    const voiceLines = [
      `Atendidas: **${d.answeredToday}**`,
      `Acima 9m: **${d.overdueToday}**`,
    ];
    if (d.avgTalkSec > 0) {
      voiceLines.push(`TMA: \`${formatDurationCompact(d.avgTalkSec)}\``);
    }
    if (d.ocsAvailable) {
      voiceLines.push(
        `OCs: **${d.ocsClosedToday}** fech. · **${d.ocsOpenNow}** ab.` +
          (d.ocsAvgMin > 0 ? ` (\`${d.ocsAvgMin}m\`)` : "")
      );
    }

    // Bloco 4: Resumo por Motivo (1 linha por motivo)
    const reasonsValue =
      cleanedReasons.length > 0
        ? cleanedReasons
            .map(
              (r) =>
                `${r.isNr17 ? "🔹" : "🔸"} **${r.reason}** — ${r.count}x · \`${formatDurationCompact(r.totalSec)}\``
            )
            .join("\n")
            .slice(0, 1000)
        : "*Nenhuma pausa capturada hoje*";

    const fields: DiscordEmbedField[] = [
      { name: "⏰ Escala & Ponto", value: shiftPointValue.slice(0, 1000), inline: true },
      { name: "⏸️ Pausas na TV", value: pausesValue.slice(0, 1000), inline: true },
      {
        name: d.ocsAvailable ? "📞 Voz & OCs" : "📞 Voz Hoje",
        value: voiceLines.join("\n").slice(0, 1000),
        inline: true,
      },
      { name: "📋 Resumo por Motivo", value: reasonsValue, inline: false },
    ];

    // Bloco 5: Linha do Tempo alinhada (1 pausa por linha)
    if (d.pauses.length > 0) {
      const visible = d.pauses.slice(-12);
      const hiddenCount = d.pauses.length - visible.length;
      const timelineLines: string[] = [];
      if (hiddenCount > 0) {
        timelineLines.push(`... +${hiddenCount} pausa(s) anterior(es)`);
      }
      for (const p of visible) {
        const rangeStr = `${p.startHHMM}–${p.endHHMM || "agora"}`.padEnd(11, " ");
        const durStr = formatDurationCompact(p.durationSec).padStart(7, " ");
        const reasonStr = cleanPauseReasonLabel(p.pauseName).slice(0, 24);
        timelineLines.push(`${rangeStr}  ${durStr}  ${reasonStr}`);
      }
      const timelineBlock = `\`\`\`text\n${timelineLines.join("\n").slice(0, 960)}\n\`\`\``;
      fields.push({
        name: `🕒 Linha do Tempo (${d.pauses.length} capturadas)`,
        value: timelineBlock,
        inline: false,
      });
    }

    const buttons = buildCompactOperatorButtons([{ name: d.agentName, link: opLink }]);

    const res = await sendToWatchlistTarget({
      cfg,
      embed: {
        title: `🐍 ${d.agentName} · Dossiê ${brDate} (${clock.timeHHMM})`,
        description: mentionLine,
        color: cardColor,
        fields,
        footer: { text: "Lord Voldemort · Vigilância Especial" },
      },
      buttons,
      compact: true,
    });
    if (res.ok) {
      anySent = true;
      lastMessageId = res.messageId;
    } else if (res.error) {
      lastError = res.error;
    }
  }

  await supabase
    .from("discord_alert_log")
    .update({
      status: anySent ? "sent" : "failed",
      discord_message_id: lastMessageId,
      error_message: anySent ? null : lastError,
      summary: dossiers
        .map((d) => `${d.agentName}: ${d.tvPausesCount}p (${formatDurationCompact(d.totalPauseSec)})`)
        .join(" · ")
        .slice(0, 480),
    })
    .eq("id", logId);

  return { sent: anySent, skipped: false, error: lastError, dossiers };
}

export async function sendAgendaEodReportToDiscord(
  supabase: SupabaseClient,
  dateIso: string,
  options: { manual?: boolean } = {}
): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const [cfg, shCfg] = await Promise.all([
    loadDiscordConfig(supabase),
    loadSofthubsConfig(supabase),
  ]);

  if (!options.manual && (!cfg.enabled || !shCfg.enabled || !shCfg.eodReportEnabled)) {
    return { sent: false, skipped: true, error: null };
  }
  if (!shCfg.username || !shCfg.password) {
    return {
      sent: false,
      skipped: true,
      error: "Credenciais do Softhubs não configuradas.",
    };
  }

  const ch = resolveChannelForType(cfg, "agenda_eod_report");
  if (!hasAnyTransport(cfg, ch, "agenda_eod_report")) {
    return {
      sent: false,
      skipped: true,
      error: "Transporte Discord não configurado.",
    };
  }

  const dedupBase = `agenda_eod_report:${dateIso}`;
  const effectiveDedup = options.manual ? `${dedupBase}:${Date.now()}` : dedupBase;
  const logId = `dsc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const brDate = formatBrDate(dateIso).slice(0, 5);

  const ins = await supabase.from("discord_alert_log").insert({
    id: logId,
    snapshot_date: dateIso,
    dedup_key: effectiveDedup,
    alert_type: "agenda_eod_report",
    severity: "info",
    title: `📋 Fechamento Agenda PITSTOP — ${brDate}`,
    summary: "Resumo diário de OCs fechadas e filas em aberto na virada.",
    channel_id: ch || null,
    status: "sending",
  });
  if (ins.error) {
    if (
      ins.error.code === "23505" ||
      String(ins.error.message || "").toLowerCase().includes("duplicate")
    ) {
      return { sent: false, skipped: true, error: null };
    }
    return { sent: false, skipped: false, error: ins.error.message };
  }

  const dash = await buildSofthubsDashboard(supabase, {
    period: "today",
    referenceDate: dateIso,
  });
  if (dash.warning && dash.kpis.totalPeriodOcs === 0) {
    await supabase
      .from("discord_alert_log")
      .update({ status: "failed", error_message: dash.warning })
      .eq("id", logId);
    return { sent: false, skipped: false, error: dash.warning };
  }

  const clock = getBrtClockInfo();
  const topRanking = dash.agentRanking
    .filter((a) => a.closedCount > 0 || a.openCount > 0)
    .slice(0, 15);
  const rankingLines = [
    "Operador         Fech  Ab  TMA",
    "------------------------------",
  ];
  for (const a of topRanking) {
    const nm = a.name.slice(0, 15).padEnd(15, " ");
    const cl = String(a.closedCount).padStart(4, " ");
    const op = String(a.openCount).padStart(4, " ");
    const tm = (a.avgDurationMin > 0 ? `${a.avgDurationMin}m` : "—").padStart(4, " ");
    rankingLines.push(`${nm}  ${cl} ${op} ${tm}`);
  }

  const topQueues = dash.queues.filter((q) => q.openCount > 0).slice(0, 8);
  const queuesText =
    topQueues.length > 0
      ? topQueues.map((q) => `• **${q.queueName}**: \`${q.openCount}\``).join("\n")
      : "*Nenhuma fila com OCs abertas*";

  const embed: DiscordEmbed = {
    title: `📋 Fechamento da Agenda ${shCfg.sectorName} — ${brDate} (${clock.timeHHMM})`,
    description:
      dash.kpis.openTotalNow > 0
        ? `Virada do dia com **${dash.kpis.closedInPeriod} OCs fechadas** e **${dash.kpis.openTotalNow} em aberto**.`
        : `Dia encerrado com **${dash.kpis.closedInPeriod} OCs fechadas** e fila zerada!`,
    color: COLORS.agenda_eod_report,
    fields: [
      {
        name: "✅ Fechadas Hoje",
        value: `**${dash.kpis.closedInPeriod}** OCs\nEquipe: \`${dash.kpis.teamOcsClosed}\` (${dash.kpis.goalPct}% meta)`,
        inline: true,
      },
      {
        name: "📂 Em Aberto (Virada)",
        value: `**${dash.kpis.openTotalNow}** OCs\nFilas: \`${dash.kpis.openQueuesNow}\` · Eq: \`${dash.kpis.openAgentsNow}\``,
        inline: true,
      },
      {
        name: "🚨 Atenção",
        value: `Urgentes: \`${dash.kpis.urgentOpenNow}\`\nFalta cont.: \`${dash.kpis.faltaContatoOpenNow}\`\nRecham. 15d: \`${dash.kpis.rechamadoClientsCount}\``,
        inline: true,
      },
      {
        name: "🏆 Ranking da Equipe (OCs)",
        value:
          topRanking.length > 0
            ? `\`\`\`text\n${rankingLines.join("\n").slice(0, 960)}\n\`\`\``
            : "*Sem OCs registradas para a equipe hoje*",
        inline: false,
      },
      {
        name: "📦 Filas em Aberto na Virada",
        value: queuesText.slice(0, 1000),
        inline: false,
      },
    ],
    footer: { text: "Lord Voldemort · Agenda PITSTOP (Softhubs)" },
  };

  const sendRes = await sendDiscordMessage({
    cfg,
    channelId: ch,
    alertType: "agenda_eod_report",
    embed,
    compact: true,
  });

  await supabase
    .from("discord_alert_log")
    .update({
      status: sendRes.ok ? "sent" : "failed",
      discord_message_id: sendRes.messageId,
      error_message: sendRes.error,
      summary: `${dash.kpis.closedInPeriod} fech. · ${dash.kpis.openTotalNow} ab. (${dash.kpis.openQueuesNow} filas)`,
    })
    .eq("id", logId);

  return { sent: sendRes.ok, skipped: false, error: sendRes.error };
}

export async function dispatchPauseAuditDiscordAlert(params: {
  supabase: SupabaseClient;
  snapshotDate: string;
  eventId: string;
  kind: "exit" | "return" | "nopunch";
  operatorName: string;
  title: string;
  bodyText: string;
}): Promise<void> {
  const { supabase, snapshotDate, eventId, kind, operatorName, title, bodyText } = params;
  const cfg = await loadDiscordConfig(supabase);
  if (!cfg.enabled || !cfg.alertPauseAuditEnabled) return;
  if (cfg.pauseAuditReturnOnly && kind !== "return") return;

  const ch = resolveChannelForType(cfg, "pause_audit");
  if (!hasAnyTransport(cfg, ch)) return;

  const linksMap = await loadOperatorLinksMap(supabase);
  const opLink = matchDiscordOperatorLink(operatorName, linksMap);
  const pings = buildManagerPingString(cfg);

  await claimAndSendAlert({
    supabase,
    cfg,
    snapshotDate,
    dedupKey: `pause_${kind}:${eventId}`,
    alertType: "pause_audit",
    severity: "critical",
    title,
    summary: bodyText.slice(0, 300),
    operatorName,
    operatorLink: opLink,
    content: pings || undefined,
    compact: true,
    embed: {
      description: bodyText.slice(0, 1800),
      color: COLORS.pause_audit,
    },
  });
}

export async function dispatchShiftLateBatchDiscordAlert(
  supabase: SupabaseClient,
  items: Array<{
    snapshotDate: string;
    agentId: string;
    agentName: string;
    operatorKey: string;
    scheduledStart: string;
    firstPunch: string;
    delayMinutes: number;
    toleranceMin: number;
  }>
): Promise<Set<string>> {
  const sentAgentIds = new Set<string>();
  if (items.length === 0) return sentAgentIds;

  const cfg = await loadDiscordConfig(supabase);
  if (!cfg.enabled || !cfg.alertShiftLateEnabled) return sentAgentIds;

  const linksMap = await loadOperatorLinksMap(supabase);
  const snapshotDate = items[0].snapshotDate;
  const hasCritical = items.some((i) => i.delayMinutes >= 15);
  const toleranceMin = items[0].toleranceMin;

  const batchItems = items.map((item) => ({
    key: item.agentId,
    dedupKey: `shift_late:${item.snapshotDate}:${item.operatorKey}`,
    title: `🕐 Atraso — ${item.agentName} (+${item.delayMinutes}m)`,
    summary: `${item.agentName} bateu às ${item.firstPunch} (escala ${item.scheduledStart}, +${item.delayMinutes}m).`,
    operatorName: item.agentName,
    operatorLink: matchDiscordOperatorLink(item.agentName, linksMap),
    scheduledStart: item.scheduledStart,
    firstPunch: item.firstPunch,
    delayMinutes: item.delayMinutes,
  }));

  const batchRes = await claimBatchAndSendCompactAlert({
    supabase,
    cfg,
    snapshotDate,
    alertType: "shift_late",
    severity: hasCritical ? "critical" : "warning",
    items: batchItems,
    buildEmbed: (claimed) => ({
      color: claimed.some((c) => c.delayMinutes >= 15)
        ? COLORS.talk_9m
        : COLORS.shift_late,
      description:
        claimed.length === 1
          ? `🕐 **${claimed[0].operatorName}** · atraso **+${claimed[0].delayMinutes}m** *(escala \`${claimed[0].scheduledStart}\` → ponto \`${claimed[0].firstPunch}\`)*`
          : [
              `🕐 **Atrasos na Entrada (> ${toleranceMin}m)**`,
              ...claimed.map(
                (c) =>
                  `• **${c.operatorName}** — **+${c.delayMinutes}m** *(\`${c.scheduledStart}\` → \`${c.firstPunch}\`)*`
              ),
            ]
              .join("\n")
              .slice(0, 3900),
    }),
  });

  return batchRes.sentKeys;
}

export async function dispatchShiftLateDiscordAlert(params: {
  supabase: SupabaseClient;
  snapshotDate: string;
  agentId: string;
  agentName: string;
  operatorKey: string;
  scheduledStart: string;
  firstPunch: string;
  delayMinutes: number;
  toleranceMin: number;
}): Promise<boolean> {
  const sent = await dispatchShiftLateBatchDiscordAlert(params.supabase, [params]);
  return sent.has(params.agentId);
}

export async function sendWeeklyLatenessReportToDiscord(
  supabase: SupabaseClient,
  referenceDateIso: string,
  options: { manual?: boolean } = {}
): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const cfg = await loadDiscordConfig(supabase);
  if (!options.manual && (!cfg.enabled || !cfg.alertWeeklyLateReportEnabled)) {
    return { sent: false, skipped: true, error: null };
  }

  const ch = resolveChannelForType(cfg, "weekly_late_report");
  if (!hasAnyTransport(cfg, ch)) {
    return {
      sent: false,
      skipped: true,
      error: "Transporte Discord não configurado.",
    };
  }

  try {
    await backfillWeekLatenessWithRhid(
      supabase,
      referenceDateIso,
      cfg.shiftLateToleranceMin
    );
  } catch {
    // continua com os registros já salvos no banco
  }

  const summary = await getWeeklyLatenessSummary(supabase, referenceDateIso);
  const startLabel = formatBrDate(summary.weekStart).slice(0, 5);
  const endLabel = formatBrDate(summary.weekEnd).slice(0, 5);
  const title = `📊 RELATÓRIO SEMANAL DE ATRASOS (${startLabel} a ${endLabel})`;

  const medals = ["🥇", "🥈", "🥉"];
  let embed: DiscordEmbed;

  if (summary.ranking.length === 0) {
    embed = {
      title,
      description: `✅ Nenhum colaborador registrou atraso acima da tolerância (**${cfg.shiftLateToleranceMin} min**) nesta semana!`,
      color: COLORS.emerald,
      fields: [
        { name: "Total de atrasos", value: "**0**", inline: true },
        { name: "100% pontuais", value: `**${summary.punctualCount}**`, inline: true },
      ],
    };
  } else {
    const lines = summary.ranking.slice(0, 15).map((item, idx) => {
      const rankIcon = idx < 3 ? medals[idx] : `${idx + 1}.`;
      const occ = item.occurrences
        .slice(0, 6)
        .map((o) => `${o.weekdayShort} ${o.firstPunch} (+${o.delayMinutes}m)`)
        .join(" · ");
      return `${rankIcon} **${item.agentName}** — **${item.lateCount} atraso(s)** · total **+${item.totalDelayMinutes} min**\n   ↳ ${occ}`;
    });

    embed = {
      title,
      description: lines.join("\n").slice(0, 3900),
      color: COLORS.weekly_late_report,
      fields: [
        { name: "Total de atrasos", value: `**${summary.totalEvents}**`, inline: true },
        {
          name: "Minutos acumulados",
          value: `**+${summary.totalDelayMinutes} min**`,
          inline: true,
        },
        { name: "100% pontuais", value: `**${summary.punctualCount}**`, inline: true },
      ],
    };
  }

  return claimAndSendAlert({
    supabase,
    cfg,
    snapshotDate: referenceDateIso,
    dedupKey: `weekly_late_report:${referenceDateIso}`,
    alertType: "weekly_late_report",
    severity: "info",
    title,
    summary:
      summary.ranking.length === 0
        ? "Nenhum atraso registrado na semana."
        : `${summary.totalEvents} atraso(s) · +${summary.totalDelayMinutes} min acumulados · Top: ${summary.ranking[0].agentName}.`,
    embed,
    skipDedup: Boolean(options.manual),
  });
}

const TRATATIVA_STATUS_META: Record<
  RechamadoTratativaStatus,
  { emoji: string; label: string; color: number }
> = {
  resolvido: { emoji: "✅", label: "Resolvido", color: 0x059669 },
  em_acompanhamento: { emoji: "👀", label: "Em Acompanhamento", color: 0x0891b2 },
  escalonado: { emoji: "🚀", label: "Escalonado N2 / Dev", color: 0x7c3aed },
  em_andamento: { emoji: "🛠️", label: "Em Andamento", color: 0x0284c7 },
  aguardando_cliente: {
    emoji: "⏳",
    label: "Aguardando Cliente",
    color: 0xd97706,
  },
  pendente: { emoji: "📌", label: "Pendente", color: 0xe11d48 },
};

function formatChannelLabelPt(ch: RechamadoChannel | string): string {
  const up = String(ch || "").toUpperCase();
  if (up === "CHAT") return "Chat";
  if (up === "ESPECIALISTA") return "Especialista";
  if (up === "TV_LIVE") return "Telefone";
  if (up === "OUTRO_SETOR") return "Outros Setores";
  return "PITSTOP";
}

function buildRechamadoTargetList(cfg: DiscordBotConfigInternal): {
  dmRecipients: DiscordRechamadoActionRecipient[];
  channelId: string;
} {
  const validConfigured = cfg.rechamadoActionRecipients.filter((r) =>
    isValidSnowflake(r.discordUserId)
  );
  let dmRecipients = validConfigured;

  if (dmRecipients.length === 0) {
    const fallbackManager = cfg.managerDiscordIds.find((m) =>
      isValidSnowflake(m.discordUserId)
    );
    if (fallbackManager) {
      dmRecipients = [
        {
          name: fallbackManager.name || "Gestor",
          role: "Gestor",
          discordUserId: fallbackManager.discordUserId.trim(),
        },
      ];
    }
  }

  const channelId = isValidSnowflake(cfg.rechamadoActionChannelId)
    ? cfg.rechamadoActionChannelId.trim()
    : "";
  return { dmRecipients, channelId };
}

export interface DiscordRecipientDeliveryResult {
  name: string;
  discordUserId: string;
  ok: boolean;
  error: string | null;
}

export async function sendRechamadoActionToDiscord(
  supabase: SupabaseClient,
  tratativa: RechamadoTratativa,
  options: { isUpdate?: boolean } = {}
): Promise<{
  sent: boolean;
  targets: string[];
  error: string | null;
  results: DiscordRecipientDeliveryResult[];
}> {
  const cfg = await loadDiscordConfig(supabase);
  const { dmRecipients, channelId } = buildRechamadoTargetList(cfg);
  const canDm = Boolean(cfg.botToken) && dmRecipients.length > 0;
  const canChannel = Boolean(cfg.botToken) && Boolean(channelId);

  if (!canDm && !canChannel) {
    return {
      sent: false,
      targets: [],
      results: [],
      error: !cfg.botToken
        ? "Bot Token do Lord Voldemort não configurado."
        : "Nenhum destinatário (Yuri / Diretor) com Discord User ID válido configurado.",
    };
  }

  const meta =
    TRATATIVA_STATUS_META[tratativa.status] ||
    TRATATIVA_STATUS_META.em_andamento;
  const clock = getBrtClockInfo();
  const isUpdate = Boolean(options.isUpdate);

  const countParts: string[] = [];
  if (tratativa.tvCallsToday > 0) {
    countParts.push(`${tratativa.tvCallsToday} lig.`);
  }
  if (tratativa.tvTicketsToday > 0) {
    countParts.push(`${tratativa.tvTicketsToday} cham./chat`);
  }
  const breakdownStr =
    countParts.length > 0 ? ` (${countParts.join(" · ")})` : "";

  const channelsStr =
    tratativa.channels && tratativa.channels.length > 0
      ? Array.from(new Set(tratativa.channels.map(formatChannelLabelPt))).join(
          " + "
        )
      : "—";

  const tagsLine =
    tratativa.actionTags && tratativa.actionTags.length > 0
      ? tratativa.actionTags.map((t) => `\`${t}\``).join(" · ") + "\n"
      : "";

  const actionValue = `${tagsLine}${tratativa.actionTaken || "—"}`.slice(
    0,
    1000
  );

  const fields: DiscordEmbedField[] = [
    {
      name: "Status",
      value: `${meta.emoji} **${meta.label}**`,
      inline: true,
    },
    {
      name: "Control Desk",
      value: `**${tratativa.responsibleName}**`,
      inline: true,
    },
    {
      name: "Canais",
      value: channelsStr,
      inline: true,
    },
    {
      name: "Motivo do Rechamado",
      value: (tratativa.primaryReason || "Não informado").slice(0, 400),
      inline: false,
    },
    {
      name: "Ação Tomada pelo Control Desk",
      value: actionValue,
      inline: false,
    },
  ];

  if (tratativa.resolutionNote && tratativa.resolutionNote.trim()) {
    fields.push({
      name: "Resultado / Próximo Passo",
      value: tratativa.resolutionNote.trim().slice(0, 600),
      inline: false,
    });
  }

  const cycleNum = Number(tratativa.cycleNumber ?? 1);
  const rawTitle =
    cycleNum > 1
      ? `🚨 ${cycleNum}ª TRATATIVA (RETORNO) — ${tratativa.clientName}`
      : `${meta.emoji} ${isUpdate ? "ATUALIZAÇÃO DE " : ""}TRATATIVA DE RECHAMADO — ${tratativa.clientName}`;
  const title = rawTitle.length > 250 ? `${rawTitle.slice(0, 247)}...` : rawTitle;
  const brDate = formatBrDate(tratativa.snapshotDate).slice(0, 5);

  const embed: DiscordEmbed = {
    title,
    description: [
      `Cliente com **${tratativa.entriesCount}× contatos hoje**${breakdownStr} · Atendente: **${tratativa.currentHandler || "—"}**`,
      tratativa.cityUf ? `📍 ${tratativa.cityUf}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    color: meta.color,
    fields,
    footer: {
      text: `Lord Voldemort · Control Desk → Diretoria · ${brDate} ${clock.timeHHMM} BRT 🐍`,
    },
    timestamp: new Date().toISOString(),
  };

  const buttons: Array<{ type: 1; components: DiscordButton[] }> = [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 5,
          label: "📺 TV ao Vivo",
          url: WORKDESK_TV_PUBLIC_URL,
        },
        {
          type: 2,
          style: 5,
          label: "🗺️ Abrir Rechamados",
          url: MAPA_DO_MAROTO_URL,
        },
      ],
    },
  ];

  const deliveredTargets: string[] = [];
  const errors: string[] = [];
  const results: DiscordRecipientDeliveryResult[] = [];
  let lastMessageId: string | null = null;
  const seenDmIds = new Set<string>();

  if (cfg.botToken) {
    for (const rec of dmRecipients) {
      const uid = rec.discordUserId.trim();
      const recName = rec.name || uid;
      if (seenDmIds.has(uid)) continue;
      seenDmIds.add(uid);
      const dm = await openDiscordDmChannel(cfg.botToken, uid);
      if (!dm.ok || !dm.channelId) {
        const errTxt = dm.error || "Erro ao abrir DM";
        errors.push(`${recName}: ${errTxt}`);
        results.push({
          name: recName,
          discordUserId: uid,
          ok: false,
          error: errTxt,
        });
        continue;
      }
      const sendRes = await postToDiscordBotChannel({
        botToken: cfg.botToken,
        targetChannelId: dm.channelId,
        embed,
        buttons,
      });
      if (sendRes.ok) {
        deliveredTargets.push(recName);
        lastMessageId = sendRes.messageId;
        results.push({
          name: recName,
          discordUserId: uid,
          ok: true,
          error: null,
        });
      } else {
        const errTxt = sendRes.error || "Falha ao enviar DM";
        errors.push(`${recName}: ${errTxt}`);
        results.push({
          name: recName,
          discordUserId: uid,
          ok: false,
          error: errTxt,
        });
      }
    }

    if (channelId) {
      const chLabel = `Canal ${channelId.slice(-4)}`;
      const chRes = await postToDiscordBotChannel({
        botToken: cfg.botToken,
        targetChannelId: channelId,
        embed,
        buttons,
      });
      if (chRes.ok) {
        deliveredTargets.push(chLabel);
        lastMessageId = chRes.messageId;
        results.push({
          name: chLabel,
          discordUserId: channelId,
          ok: true,
          error: null,
        });
      } else {
        const errTxt = chRes.error || "Falha ao enviar no canal";
        errors.push(`Canal: ${errTxt}`);
        results.push({
          name: chLabel,
          discordUserId: channelId,
          ok: false,
          error: errTxt,
        });
      }
    }
  }

  const dedupKey = `rechamado_action:${tratativa.snapshotDate}:${tratativa.clientKey}:${Date.now()}`;
  const errorStr = errors.length > 0 ? errors.join(" | ").slice(0, 500) : null;
  const summaryText = `${meta.label} · ${tratativa.responsibleName}: ${tratativa.actionTaken.slice(0, 220)}`;

  await supabase.from("discord_alert_log").insert({
    id: randomUUID(),
    snapshot_date: tratativa.snapshotDate,
    dedup_key: dedupKey,
    alert_type: "rechamado_action",
    severity: tratativa.status === "resolvido" ? "info" : "warning",
    title,
    summary: summaryText,
    operator_name: tratativa.responsibleName,
    client_name: tratativa.clientName,
    channel_id: channelId || null,
    discord_message_id: lastMessageId,
    status: deliveredTargets.length > 0 ? "sent" : "failed",
    error_message: errorStr,
  });

  return {
    sent: deliveredTargets.length > 0,
    targets: deliveredTargets,
    error: errorStr,
    results,
  };
}

function normalizePersonMatchKey(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export async function sendRechamadoReturnedToDiscord(
  supabase: SupabaseClient,
  params: {
    tratativa: RechamadoTratativa;
    newEntriesCount: number;
    newCallsToday?: number;
    newTicketsToday?: number;
    currentHandler?: string | null;
    isLiveNow?: boolean;
    latestReason?: string | null;
    channels?: string[];
  }
): Promise<{ sent: boolean; targetName: string | null; redirected: boolean; error: string | null }> {
  const { tratativa, newEntriesCount, isLiveNow, latestReason, currentHandler } = params;
  const cfg = await loadDiscordConfig(supabase);
  if (!cfg.botToken) {
    return {
      sent: false,
      targetName: null,
      redirected: false,
      error: "Bot Token do Lord Voldemort não configurado.",
    };
  }

  const respKey = normalizePersonMatchKey(tratativa.responsibleName);
  const respFirst = normalizePersonMatchKey(
    (tratativa.responsibleName || "").split(/\s+/)[0]
  );

  const matchName = (candidate: string | null | undefined): boolean => {
    const ck = normalizePersonMatchKey(candidate);
    if (!ck) return false;
    if (ck === respKey) return true;
    const cf = normalizePersonMatchKey(String(candidate || "").split(/\s+/)[0]);
    return Boolean(respFirst && (cf === respFirst || ck.includes(respFirst) || respKey.includes(ck)));
  };

  // 1) Procura em managerDiscordIds (Jannekeli, Zenaide, Fernanda, Yuri, Diniz)
  let targetUserId = "";
  let targetName = tratativa.responsibleName || "Control Desk";
  let redirected = false;

  const fromManagers = cfg.managerDiscordIds.find(
    (m) => isValidSnowflake(m.discordUserId) && matchName(m.name)
  );
  if (fromManagers) {
    targetUserId = fromManagers.discordUserId.trim();
    targetName = fromManagers.name || targetName;
  }

  // 2) Procura em rechamadoActionRecipients
  if (!targetUserId) {
    const fromRecipients = cfg.rechamadoActionRecipients.find(
      (r) => isValidSnowflake(r.discordUserId) && matchName(r.name)
    );
    if (fromRecipients) {
      targetUserId = fromRecipients.discordUserId.trim();
      targetName = fromRecipients.name || targetName;
    }
  }

  // 3) Procura em discord_operator_links
  if (!targetUserId) {
    const linksMap = await loadOperatorLinksMap(supabase);
    const fromLink = matchDiscordOperatorLink(tratativa.responsibleName, linksMap);
    if (fromLink && isValidSnowflake(fromLink.discordUserId)) {
      targetUserId = fromLink.discordUserId.trim();
      targetName = fromLink.operatorName || targetName;
    }
  }

  // 4) Fallback para primeiro gestor válido (ex.: Yuri) avisando explicitamente
  if (!targetUserId) {
    const fallback = cfg.managerDiscordIds.find((m) =>
      isValidSnowflake(m.discordUserId)
    );
    if (fallback) {
      targetUserId = fallback.discordUserId.trim();
      targetName = fallback.name || "Gestor";
      redirected = true;
    }
  }

  if (!targetUserId) {
    return {
      sent: false,
      targetName: null,
      redirected: false,
      error: `Nenhum Discord User ID válido encontrado para ${tratativa.responsibleName}.`,
    };
  }

  const dedupKey = `rechamado_returned:${tratativa.snapshotDate}:${tratativa.clientKey}:${newEntriesCount}`;
  const existingLog = await supabase
    .from("discord_alert_log")
    .select("id")
    .eq("dedup_key", dedupKey)
    .maybeSingle();
  if (existingLog.data) {
    return { sent: false, targetName, redirected, error: null };
  }

  const clock = getBrtClockInfo();
  const prevCount = Math.max(
    tratativa.baselineEntriesCount || 0,
    tratativa.entriesCount || 0
  );
  const resolvedTime = tratativa.resolvedAt
    ? new Date(tratativa.resolvedAt).toLocaleTimeString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
  const prevMeta =
    TRATATIVA_STATUS_META[tratativa.status] || TRATATIVA_STATUS_META.resolvido;
  const channelsStr =
    params.channels && params.channels.length > 0
      ? Array.from(new Set(params.channels.map(formatChannelLabelPt))).join(" + ")
      : "—";

  const rawTitle = `🚨 CLIENTE RETORNOU APÓS TRATATIVA — ${tratativa.clientName}`;
  const title = rawTitle.length > 250 ? `${rawTitle.slice(0, 247)}...` : rawTitle;

  const descLines = [
    isLiveNow
      ? `🔴 **EM ATENDIMENTO AGORA** com **${currentHandler || "—"}**!`
      : `Novo contato registrado hoje após sua tratativa anterior.`,
    redirected
      ? `⚠️ *Discord ID de **${tratativa.responsibleName}** ainda não cadastrado — alerta redirecionado para você.*`
      : "",
  ].filter(Boolean);

  const embed: DiscordEmbed = {
    title,
    description: descLines.join("\n"),
    color: COLORS.rechamado_returned,
    fields: [
      {
        name: "Contatos Hoje",
        value: `**${prevCount}× → ${newEntriesCount}×**`,
        inline: true,
      },
      {
        name: "Tratado por",
        value: `**${tratativa.responsibleName}** (${resolvedTime})`,
        inline: true,
      },
      {
        name: "Status Anterior",
        value: `${prevMeta.emoji} ${prevMeta.label}`,
        inline: true,
      },
      {
        name: "Canal / Atendente Atual",
        value: `${channelsStr} · **${currentHandler || "—"}**`,
        inline: false,
      },
      {
        name: "Motivo do Retorno",
        value: (latestReason || tratativa.primaryReason || "Não informado").slice(0, 400),
        inline: false,
      },
      {
        name: "Sua Ação Anterior",
        value: (tratativa.actionTaken || "—").slice(0, 500),
        inline: false,
      },
    ],
    footer: {
      text: `Lord Voldemort · Alerta de Retorno Control Desk · ${clock.timeHHMM} BRT 🐍`,
    },
    timestamp: new Date().toISOString(),
  };

  const buttons: Array<{ type: 1; components: DiscordButton[] }> = [
    {
      type: 1,
      components: [
        { type: 2, style: 5, label: "📺 TV ao Vivo", url: WORKDESK_TV_PUBLIC_URL },
        { type: 2, style: 5, label: "🗺️ Abrir Rechamados", url: MAPA_DO_MAROTO_URL },
      ],
    },
  ];

  const dm = await openDiscordDmChannel(cfg.botToken, targetUserId);
  if (!dm.ok || !dm.channelId) {
    const errMsg = dm.error || "Erro ao abrir DM";
    await supabase.from("discord_alert_log").insert({
      id: randomUUID(),
      snapshot_date: tratativa.snapshotDate,
      dedup_key: dedupKey,
      alert_type: "rechamado_returned",
      severity: "critical",
      title,
      summary: `${tratativa.clientName} retornou (${prevCount}x -> ${newEntriesCount}x) apos tratativa de ${tratativa.responsibleName}.`,
      operator_name: tratativa.responsibleName,
      client_name: tratativa.clientName,
      status: "failed",
      error_message: errMsg.slice(0, 300),
    });
    return { sent: false, targetName, redirected, error: errMsg };
  }

  const sendRes = await postToDiscordBotChannel({
    botToken: cfg.botToken,
    targetChannelId: dm.channelId,
    embed,
    buttons,
  });

  await supabase.from("discord_alert_log").insert({
    id: randomUUID(),
    snapshot_date: tratativa.snapshotDate,
    dedup_key: dedupKey,
    alert_type: "rechamado_returned",
    severity: "critical",
    title,
    summary: `${tratativa.clientName} retornou (${prevCount}x -> ${newEntriesCount}x) apos tratativa de ${tratativa.responsibleName}.`,
    operator_name: tratativa.responsibleName,
    client_name: tratativa.clientName,
    channel_id: dm.channelId,
    discord_message_id: sendRes.messageId,
    status: sendRes.ok ? "sent" : "failed",
    error_message: sendRes.error,
  });

  return { sent: sendRes.ok, targetName, redirected, error: sendRes.error };
}

export async function sendRechamadoActionTestToDiscord(
  supabase: SupabaseClient,
  triggeredByName: string
): Promise<{
  sent: boolean;
  targets: string[];
  error: string | null;
  results: DiscordRecipientDeliveryResult[];
}> {
  const clock = getBrtClockInfo();
  const sample: RechamadoTratativa = {
    id: "test",
    snapshotDate: clock.dateIso,
    clientKey: "test:preview",
    clientId: "0000",
    clientName: "TESTE — Cliente Exemplo (Control Desk)",
    cityUf: "João Pessoa/PB",
    entriesCount: 3,
    tvCallsToday: 2,
    tvTicketsToday: 1,
    channels: ["TV_LIVE", "CHAT", "PITSTOP"],
    currentHandler: "Equipe Control Desk",
    primaryReason: "Teste de disparo de tratativa de rechamado para Gestão e Diretoria.",
    problemSummary: null,
    status: "resolvido",
    responsibleName: triggeredByName || "Admin",
    actionTags: ["Retorno ativo ao cliente", "Problema resolvido"],
    actionTaken:
      "Este é um envio de teste para confirmar que os relatórios de tratativas de rechamado do Control Desk chegam corretamente no privado de Yuri e do Diretor.",
    resolutionNote: "Nenhuma ação necessária — integração validada.",
    createdBy: triggeredByName || "Admin",
    updatedBy: triggeredByName || "Admin",
    discordNotifiedAt: null,
    discordNotifiedTargets: [],
    discordLastError: null,
    baselineEntriesCount: 3,
    baselineTvCalls: 2,
    baselineTvTickets: 1,
    baselineLastOcId: null,
    resolvedAt: new Date().toISOString(),
    returnedAfterResolved: false,
    returnedDetectedAt: null,
    returnedEntriesCount: null,
    returnAlertNotifiedAt: null,
    returnAlertLastCount: 3,
    cycleNumber: 1,
    parentTratativaId: null,
    returnHandledAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return sendRechamadoActionToDiscord(supabase, sample, { isUpdate: false });
}

export async function sendSingleUserDiscordTest(
  supabase: SupabaseClient,
  params: {
    name: string;
    discordUserId: string;
    triggeredByName: string;
  }
): Promise<DiscordRecipientDeliveryResult> {
  const name = (params.name || "Destinatário").trim();
  const discordUserId = (params.discordUserId || "").trim();
  const cfg = await loadDiscordConfig(supabase);

  if (!cfg.botToken) {
    return {
      name,
      discordUserId,
      ok: false,
      error: "Bot Token do Lord Voldemort não configurado.",
    };
  }
  if (!isValidSnowflake(discordUserId)) {
    return {
      name,
      discordUserId,
      ok: false,
      error: "Discord User ID inválido ou vazio (deve ter de 15 a 22 dígitos).",
    };
  }

  const clock = getBrtClockInfo();
  const title = `🧪 Teste de DM — ${name}`;
  const embed: DiscordEmbed = {
    title: "🐍 Lord Voldemort — Teste Individual de DM",
    description: `Olá **${name}**! Este é um teste direto da **Central de Disparos** para confirmar que o bot consegue entregar mensagens no seu privado.`,
    color: COLORS.test,
    fields: [
      { name: "Disparado por", value: params.triggeredByName || "Admin", inline: true },
      { name: "Horário BRT", value: `${clock.weekdayLabel} ${clock.timeHHMM}`, inline: true },
    ],
    footer: { text: "Lord Voldemort · Central de Disparos 🐍" },
    timestamp: new Date().toISOString(),
  };

  const dm = await openDiscordDmChannel(cfg.botToken, discordUserId);
  if (!dm.ok || !dm.channelId) {
    const errMsg = dm.error || "Erro ao abrir canal DM no Discord.";
    await supabase.from("discord_alert_log").insert({
      id: randomUUID(),
      snapshot_date: clock.dateIso,
      dedup_key: `test_single:${discordUserId}:${Date.now()}`,
      alert_type: "test",
      severity: "info",
      title,
      summary: `Teste individual para ${name} falhou.`,
      operator_name: name,
      status: "failed",
      error_message: errMsg.slice(0, 400),
    });
    return { name, discordUserId, ok: false, error: errMsg };
  }

  const sendRes = await postToDiscordBotChannel({
    botToken: cfg.botToken,
    targetChannelId: dm.channelId,
    embed,
  });

  await supabase.from("discord_alert_log").insert({
    id: randomUUID(),
    snapshot_date: clock.dateIso,
    dedup_key: `test_single:${discordUserId}:${Date.now()}`,
    alert_type: "test",
    severity: "info",
    title,
    summary: sendRes.ok
      ? `Teste individual entregue no privado de ${name}.`
      : `Teste individual para ${name} falhou.`,
    operator_name: name,
    channel_id: dm.channelId,
    discord_message_id: sendRes.messageId,
    status: sendRes.ok ? "sent" : "failed",
    error_message: sendRes.error ? sendRes.error.slice(0, 400) : null,
  });

  return {
    name,
    discordUserId,
    ok: sendRes.ok,
    error: sendRes.error,
  };
}

export async function sendAllRecipientsDiscordTest(
  supabase: SupabaseClient,
  triggeredByName: string
): Promise<{
  ok: boolean;
  deliveredCount: number;
  failedCount: number;
  results: DiscordRecipientDeliveryResult[];
  error: string | null;
}> {
  const cfg = await loadDiscordConfig(supabase);
  if (!cfg.botToken) {
    return {
      ok: false,
      deliveredCount: 0,
      failedCount: 0,
      results: [],
      error: "Bot Token do Lord Voldemort não configurado.",
    };
  }

  const candidates: Array<{ name: string; discordUserId: string }> = [];
  const seenIds = new Set<string>();

  const pushCandidate = (nameRaw: string, idRaw: string) => {
    const nm = (nameRaw || "Destinatário").trim();
    const uid = (idRaw || "").trim();
    if (isValidSnowflake(uid)) {
      if (seenIds.has(uid)) return;
      seenIds.add(uid);
      candidates.push({ name: nm, discordUserId: uid });
    } else if (nm || uid) {
      candidates.push({ name: nm, discordUserId: uid });
    }
  };

  for (const r of cfg.rechamadoActionRecipients) {
    pushCandidate(r.name || r.role || "Tratativas", r.discordUserId);
  }
  for (const m of cfg.managerDiscordIds) {
    pushCandidate(m.name || "Gestor", m.discordUserId);
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      deliveredCount: 0,
      failedCount: 0,
      results: [],
      error: "Nenhum destinatário cadastrado na Central de Disparos.",
    };
  }

  const results: DiscordRecipientDeliveryResult[] = [];
  let deliveredCount = 0;
  let failedCount = 0;

  for (const c of candidates) {
    const res = await sendSingleUserDiscordTest(supabase, {
      name: c.name,
      discordUserId: c.discordUserId,
      triggeredByName,
    });
    results.push(res);
    if (res.ok) deliveredCount += 1;
    else failedCount += 1;
  }

  const failedSummary = results
    .filter((r) => !r.ok)
    .map((r) => `${r.name}: ${r.error || "Erro"}`)
    .join(" | ")
    .slice(0, 500);

  return {
    ok: deliveredCount > 0,
    deliveredCount,
    failedCount,
    results,
    error: failedSummary || null,
  };
}

export async function sendVoldemortDiscordTest(
  supabase: SupabaseClient,
  triggeredByName: string
): Promise<{ ok: boolean; error: string | null }> {
  const cfg = await loadDiscordConfig(supabase);
  const ch = resolveChannelForType(cfg, "test");
  if (!hasAnyTransport(cfg, ch)) {
    return {
      ok: false,
      error:
        cfg.deliveryMode === "dm"
          ? "Configure o Bot Token e o seu Discord User ID (em Destinatários no Privado) antes de testar."
          : "Configure o Bot Token + Channel ID (ou Webhook URL) antes de testar.",
    };
  }
  const clock = getBrtClockInfo();
  const pings = buildManagerPingString(cfg);
  const firstLink = Array.from((await loadOperatorLinksMap(supabase)).values()).find((x) =>
    isValidSnowflake(x.discordUserId)
  );

  const res = await claimAndSendAlert({
    supabase,
    cfg,
    snapshotDate: clock.dateIso,
    dedupKey: `test:${clock.dateIso}`,
    alertType: "test",
    severity: "info",
    title: "🐍 Lord Voldemort está observando o Discord",
    summary: `Teste disparado por ${triggeredByName} às ${clock.timeHHMM} BRT.`,
    operatorName: firstLink?.operatorName ?? null,
    operatorLink: firstLink ?? null,
    content: pings || undefined,
    skipDedup: true,
    embed: {
      title: "🐍 Lord Voldemort está observando o Discord",
      description: VOLDEMORT_BOT_DESCRIPTION,
      color: COLORS.test,
      fields: [
        { name: "Disparado por", value: triggeredByName, inline: true },
        { name: "Horário BRT", value: `${clock.weekdayLabel} ${clock.timeHHMM}`, inline: true },
        {
          name: "Alertas Ativos (Modo Focado)",
          value: [
            cfg.alert7minEnabled
              ? `✅ Telefone Vermelho (${cfg.talkWarnMin}m+)`
              : "⏸️ Telefone Vermelho",
            cfg.alertPauseOverrunEnabled
              ? `✅ Pausas estouradas (+${cfg.pauseOverrunGraceMin}m)`
              : "⏸️ Pausas estouradas",
            cfg.alertPauseAuditEnabled
              ? cfg.pauseAuditReturnOnly
                ? "✅ Demora > 5m para voltar após ponto"
                : "✅ Pausa × Ponto completo (> 5m)"
              : "⏸️ Pausa × Ponto",
            cfg.alertShiftLateEnabled
              ? `✅ Atraso na entrada (> ${cfg.shiftLateToleranceMin} min)`
              : "⏸️ Atraso na entrada",
            cfg.alertWeeklyLateReportEnabled
              ? `✅ Relatório semanal toda sexta (${cfg.weeklyLateReportTime} BRT)`
              : "⏸️ Relatório semanal",
          ].join("\n"),
          inline: false,
        },
      ],
    },
  });

  return { ok: res.sent, error: res.error };
}

export async function getDiscordDashboard(
  supabase: SupabaseClient
): Promise<DiscordDashboardResponse> {
  const clock = getBrtClockInfo();
  const [cfg, operatorLinks, logsRes, panelsRes, weeklyLateness] = await Promise.all([
    loadDiscordConfig(supabase),
    loadOperatorLinksList(supabase),
    supabase
      .from("discord_alert_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("discord_live_panels").select("target_key,updated_at"),
    getWeeklyLatenessSummary(supabase, clock.dateIso),
  ]);

  const panelRows = (panelsRes.data || []) as Array<{
    target_key: string;
    updated_at: string | null;
  }>;
  let lastPanelUpdatedAt: string | null = null;
  for (const p of panelRows) {
    if (
      p.updated_at &&
      (!lastPanelUpdatedAt || Date.parse(p.updated_at) > Date.parse(lastPanelUpdatedAt))
    ) {
      lastPanelUpdatedAt = p.updated_at;
    }
  }

  const rawLogs = (logsRes.data || []) as RawLogRow[];
  const recentLogs: DiscordAlertLogItem[] = rawLogs.map((r) => ({
    id: r.id,
    snapshotDate: String(r.snapshot_date).slice(0, 10),
    dedupKey: r.dedup_key,
    alertType: (r.alert_type || "test") as DiscordAlertType,
    severity: (r.severity || "info") as DiscordAlertSeverity,
    title: r.title,
    summary: r.summary,
    operatorName: r.operator_name,
    clientName: r.client_name,
    channelId: r.channel_id,
    discordMessageId: r.discord_message_id,
    status: (r.status || "sent") as DiscordAlertLogItem["status"],
    errorMessage: r.error_message,
    createdAt: r.created_at,
  }));

  const todayLogs = recentLogs.filter((l) => l.snapshotDate === clock.dateIso);
  return {
    config: toPublicDiscordConfig(cfg),
    livePanelStatus: {
      activeTargets: panelRows.length,
      lastUpdatedAt: lastPanelUpdatedAt,
    },
    weeklyLateness,
    operatorLinks,
    recentLogs,
    todayStats: {
      sent: todayLogs.filter((l) => l.status === "sent").length,
      failed: todayLogs.filter((l) => l.status === "failed").length,
      talk7m: todayLogs.filter((l) => l.alertType === "talk_7m" && l.status === "sent").length,
      talk9m: todayLogs.filter((l) => l.alertType === "talk_9m" && l.status === "sent").length,
      queue: todayLogs.filter((l) => l.alertType === "queue" && l.status === "sent").length,
      rechamado: todayLogs.filter((l) => l.alertType === "rechamado" && l.status === "sent").length,
      pauseOverrun: todayLogs.filter((l) => l.alertType === "pause_overrun" && l.status === "sent").length,
      pauseAudit: todayLogs.filter((l) => l.alertType === "pause_audit" && l.status === "sent").length,
      shiftLate: todayLogs.filter((l) => l.alertType === "shift_late" && l.status === "sent").length,
    },
  };
}

// =========================================================================
// DISPAROS AUTOMÁTICOS & MANUAIS DO MÓDULO PEV — REGIÕES
// =========================================================================

function getControlDeskAndManagerTargets(cfg: DiscordBotConfigInternal): Array<{
  name: string;
  discordUserId: string;
}> {
  const preferredKeys = ["zenaide", "fernanda", "jannekeli", "yuri"];
  const valid = cfg.managerDiscordIds.filter((m) =>
    isValidSnowflake(m.discordUserId)
  );
  const picked: Array<{ name: string; discordUserId: string }> = [];
  const seen = new Set<string>();

  for (const m of valid) {
    const nm = normalizePersonMatchKey(m.name);
    if (preferredKeys.some((k) => nm.includes(k))) {
      const uid = m.discordUserId.trim();
      if (!seen.has(uid)) {
        seen.add(uid);
        picked.push({ name: m.name || "Gestor", discordUserId: uid });
      }
    }
  }

  if (picked.length > 0) return picked;

  return valid.map((m) => ({
    name: m.name || "Gestor",
    discordUserId: m.discordUserId.trim(),
  }));
}

async function sendEmbedToPevTargets(params: {
  supabase: SupabaseClient;
  cfg: DiscordBotConfigInternal;
  snapshotDate: string;
  dedupKey: string;
  alertType: "pev_vacation_month" | "pev_dayoff_daily" | "pev_point_gap";
  severity: DiscordAlertSeverity;
  title: string;
  summary: string;
  embed: DiscordEmbed;
  operatorName?: string | null;
  skipDedup?: boolean;
}): Promise<{ sent: boolean; skipped: boolean; targets: string[]; error: string | null }> {
  const {
    supabase,
    cfg,
    snapshotDate,
    dedupKey,
    alertType,
    severity,
    title,
    summary,
    embed,
    operatorName = null,
    skipDedup = false,
  } = params;

  const targets = getControlDeskAndManagerTargets(cfg);
  if (!cfg.botToken || targets.length === 0) {
    return {
      sent: false,
      skipped: true,
      targets: [],
      error: !cfg.botToken
        ? "Bot Token do Lord Voldemort não configurado."
        : "Nenhum Discord User ID válido encontrado para Control Desk / Yuri.",
    };
  }

  if (!skipDedup) {
    const exists = await supabase
      .from("discord_alert_log")
      .select("id")
      .eq("dedup_key", dedupKey)
      .maybeSingle();
    if (exists.data) {
      return { sent: false, skipped: true, targets: [], error: null };
    }
  }

  const effectiveDedup = skipDedup ? `${dedupKey}:${Date.now()}` : dedupKey;
  const delivered: string[] = [];
  const errors: string[] = [];
  let lastMessageId: string | null = null;

  for (const t of targets) {
    const dm = await openDiscordDmChannel(cfg.botToken, t.discordUserId);
    if (!dm.ok || !dm.channelId) {
      errors.push(`${t.name}: ${dm.error || "Erro ao abrir DM"}`);
      continue;
    }
    const sendRes = await postToDiscordBotChannel({
      botToken: cfg.botToken,
      targetChannelId: dm.channelId,
      embed,
      buttons: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: "🗺️ Abrir Módulo PEV",
              url: MAPA_DO_MAROTO_URL,
            },
          ],
        },
      ],
    });
    if (sendRes.ok) {
      delivered.push(t.name);
      lastMessageId = sendRes.messageId;
    } else {
      errors.push(`${t.name}: ${sendRes.error || "Falha ao enviar DM"}`);
    }
  }

  const errStr = errors.length > 0 ? errors.join(" | ").slice(0, 450) : null;
  await supabase.from("discord_alert_log").insert({
    id: randomUUID(),
    snapshot_date: snapshotDate,
    dedup_key: effectiveDedup,
    alert_type: alertType,
    severity,
    title: title.slice(0, 200),
    summary: summary.slice(0, 500),
    operator_name: operatorName,
    discord_message_id: lastMessageId,
    status: delivered.length > 0 ? "sent" : "failed",
    error_message: errStr,
  });

  return {
    sent: delivered.length > 0,
    skipped: false,
    targets: delivered,
    error: errStr,
  };
}

export async function sendPevMonthlyVacationsToDiscord(
  supabase: SupabaseClient,
  options: { monthIso?: string; manual?: boolean } = {}
): Promise<{ sent: boolean; skipped: boolean; count: number; targets: string[]; error: string | null }> {
  const clock = getBrtClockInfo();
  const monthIso =
    options.monthIso && /^\d{4}-\d{2}$/.test(options.monthIso)
      ? options.monthIso
      : clock.dateIso.slice(0, 7);

  const [cfg, pevCfg, monthAbsences] = await Promise.all([
    loadDiscordConfig(supabase),
    loadPevRhidConfig(supabase),
    loadPevAbsences(supabase, { monthIso }),
  ]);

  if (!options.manual && (!cfg.enabled || !pevCfg.discordNotifyEnabled || !pevCfg.notifyVacationDay1)) {
    return { sent: false, skipped: true, count: 0, targets: [], error: null };
  }

  const vacations = monthAbsences.filter((a) => a.type === "ferias");
  if (!options.manual && vacations.length === 0) {
    return { sent: false, skipped: true, count: 0, targets: [], error: null };
  }

  const [yy, mm] = monthIso.split("-");
  const title = `🏖️ FÉRIAS PEV DO MÊS — ${mm}/${yy}`;
  const lines =
    vacations.length > 0
      ? vacations.map((v) => {
          const s = `${v.startDate.slice(8, 10)}/${v.startDate.slice(5, 7)}`;
          const e = `${v.endDate.slice(8, 10)}/${v.endDate.slice(5, 7)}`;
          const note = v.notes || v.reason ? ` — *${(v.notes || v.reason || "").slice(0, 80)}*` : "";
          return `• **${v.memberName}** (${v.region}) — \`${s} → ${e}\`${note}`;
        })
      : ["Nenhum colaborador PEV com férias programadas neste mês."];

  const embed: DiscordEmbed = {
    title,
    description: lines.join("\n").slice(0, 3900),
    color: COLORS.pev_vacation_month,
    fields: [
      { name: "Total em Férias", value: `**${vacations.length}** colaborador(es)`, inline: true },
      { name: "Setor", value: "PEV — Regiões", inline: true },
    ],
    footer: { text: "Lord Voldemort · Aviso Mensal de Férias PEV → Control Desk 🐍" },
    timestamp: new Date().toISOString(),
  };

  const res = await sendEmbedToPevTargets({
    supabase,
    cfg,
    snapshotDate: clock.dateIso,
    dedupKey: `pev_vacation_month:${monthIso}`,
    alertType: "pev_vacation_month",
    severity: "info",
    title,
    summary: `${vacations.length} colaborador(es) PEV em férias em ${mm}/${yy}.`,
    embed,
    skipDedup: Boolean(options.manual),
  });

  return { ...res, count: vacations.length };
}

export async function sendPevDailyAbsencesToDiscord(
  supabase: SupabaseClient,
  options: { dateIso?: string; manual?: boolean } = {}
): Promise<{ sent: boolean; skipped: boolean; count: number; targets: string[]; error: string | null }> {
  const clock = getBrtClockInfo();
  const dateIso =
    options.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.dateIso)
      ? options.dateIso
      : clock.dateIso;

  const [cfg, pevCfg, absences, members] = await Promise.all([
    loadDiscordConfig(supabase),
    loadPevRhidConfig(supabase),
    loadPevAbsences(supabase, { activeOnDate: dateIso }),
    loadPevMembers(supabase, true),
  ]);

  if (!options.manual && (!cfg.enabled || !pevCfg.discordNotifyEnabled || !pevCfg.notifyDayoffDaily)) {
    return { sent: false, skipped: true, count: 0, targets: [], error: null };
  }

  if (!options.manual && absences.length === 0) {
    return { sent: false, skipped: true, count: 0, targets: [], error: null };
  }

  const labelType: Record<string, string> = {
    ferias: "🏖️ Férias",
    folga: "🗓️ Folga",
    falta: "🚫 Falta",
    atestado: "🩺 Atestado",
    licenca: "📄 Licença",
  };

  const brDate = formatBrDate(dateIso).slice(0, 5);
  const title = `📋 AUSÊNCIAS PEV DO DIA — ${brDate}`;
  const unannounced = absences.filter((a) => !a.announcedInAdvance).length;

  const lines =
    absences.length > 0
      ? absences.map((a) => {
          const warn = !a.announcedInAdvance ? " · **⚠️ SEM AVISO PRÉVIO**" : "";
          const reason = a.reason ? ` — *${a.reason.slice(0, 80)}*` : "";
          return `• **${a.memberName}** (${a.region}) · ${labelType[a.type] || a.type}${warn}${reason}`;
        })
      : ["Nenhum colaborador PEV registrado como ausente nesta data."];

  const embed: DiscordEmbed = {
    title,
    description: lines.join("\n").slice(0, 3900),
    color: unannounced > 0 ? COLORS.pev_point_gap : COLORS.pev_dayoff_daily,
    fields: [
      { name: "Ausentes Hoje", value: `**${absences.length}** / ${members.length}`, inline: true },
      { name: "Sem Aviso Prévio", value: `**${unannounced}**`, inline: true },
    ],
    footer: { text: "Lord Voldemort · Aviso Diário PEV → Control Desk 🐍" },
    timestamp: new Date().toISOString(),
  };

  const res = await sendEmbedToPevTargets({
    supabase,
    cfg,
    snapshotDate: dateIso,
    dedupKey: `pev_dayoff_daily:${dateIso}`,
    alertType: "pev_dayoff_daily",
    severity: unannounced > 0 ? "warning" : "info",
    title,
    summary: `${absences.length} ausência(s) PEV em ${brDate} (${unannounced} sem aviso prévio).`,
    embed,
    skipDedup: Boolean(options.manual),
  });

  return { ...res, count: absences.length };
}

export async function sendPevPointGapAlertsToDiscord(
  supabase: SupabaseClient,
  options: { dateIso?: string; manual?: boolean } = {}
): Promise<{ sentCount: number; flaggedCount: number; error: string | null }> {
  const clock = getBrtClockInfo();
  const dateIso =
    options.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.dateIso)
      ? options.dateIso
      : clock.dateIso;

  const [cfg, pevCfg] = await Promise.all([
    loadDiscordConfig(supabase),
    loadPevRhidConfig(supabase),
  ]);

  if (!options.manual && (!cfg.enabled || !pevCfg.discordNotifyEnabled || !pevCfg.notifyPointGapAlert)) {
    return { sentCount: 0, flaggedCount: 0, error: null };
  }

  const audit = await buildPevPointAuditDashboard(supabase, {
    dateIso,
    forceRefresh: Boolean(options.manual),
  });

  if (audit.connectionStatus !== "connected") {
    return {
      sentCount: 0,
      flaggedCount: 0,
      error: audit.connectionMessage,
    };
  }

  // Proteção: não dispara falsos alertas "0 OCs" se o Softhubs estiver oscilando
  if (
    !options.manual &&
    audit.warning &&
    audit.warning.toLowerCase().includes("softhubs")
  ) {
    return {
      sentCount: 0,
      flaggedCount: 0,
      error: audit.warning,
    };
  }

  const flagged = audit.rows.filter(
    (r) => r.flag === "slow_start" || r.flag === "no_activity_after_punch"
  );

  let sentCount = 0;
  let lastError: string | null = null;

  for (const row of flagged) {
    const isNoAct = row.flag === "no_activity_after_punch";
    const gapStr = row.gapPunchToFirstOcMin !== null ? `${row.gapPunchToFirstOcMin} min` : "—";
    const title = isNoAct
      ? `🚨 PEV SEM 1ª OC PÓS-PONTO — ${row.name}`
      : `⏰ PEV DEMORA PÓS-PONTO — ${row.name} (+${gapStr})`;

    const embed: DiscordEmbed = {
      title,
      description: isNoAct
        ? `**${row.name}** (${row.region}) bateu ponto às \`${row.rhidSummary?.firstPunch || "—"}\` e ainda está com **0 OCs iniciadas/fechadas** após **${gapStr}**.`
        : `**${row.name}** (${row.region}) bateu ponto às \`${row.rhidSummary?.firstPunch || "—"}\`, mas só iniciou atendimento na Agenda às \`${row.firstAgendaHHMM || "—"}\` (**+${gapStr}**).`,
      color: COLORS.pev_point_gap,
      fields: [
        { name: "Entrada RHiD", value: `\`${row.rhidSummary?.firstPunch || "—"}\``, inline: true },
        { name: "1ª OC na Agenda", value: `\`${row.firstAgendaHHMM || "Nenhuma"}\``, inline: true },
        { name: "Tolerância", value: `${audit.config.firstResponseGapMin} min`, inline: true },
        {
          name: "Produção Hoje",
          value: `${row.totalOcsToday} iniciada(s)/fechada(s) (${row.remotoCount} remoto · ${row.presencialCount} presencial) · ${row.openOcsToday} aberta(s) na fila`,
          inline: false,
        },
      ],
      footer: { text: "Lord Voldemort · Auditoria Ponto × Agenda PEV 🐍" },
      timestamp: new Date().toISOString(),
    };

    const res = await sendEmbedToPevTargets({
      supabase,
      cfg,
      snapshotDate: dateIso,
      dedupKey: `pev_point_gap:${dateIso}:${row.memberId}`,
      alertType: "pev_point_gap",
      severity: isNoAct ? "critical" : "warning",
      title,
      summary: `${row.name} (${row.region}): ponto ${row.rhidSummary?.firstPunch || "—"} → 1ª OC ${row.firstAgendaHHMM || "nenhuma"} (${gapStr}).`,
      embed,
      operatorName: row.name,
      skipDedup: Boolean(options.manual),
    });
    if (res.sent) sentCount += 1;
    else if (res.error) lastError = res.error;
  }

  return { sentCount, flaggedCount: flagged.length, error: lastError };
}

export async function runScheduledPevDiscordChecks(
  supabase: SupabaseClient,
  clock: ReturnType<typeof getBrtClockInfo> = getBrtClockInfo()
): Promise<{
  vacationsSent: boolean;
  dayoffsSent: boolean;
  pointGapsSent: number;
}> {
  const out = { vacationsSent: false, dayoffsSent: false, pointGapsSent: 0 };
  const inMorningWindow = clock.hour >= 8 && clock.hour < 11;
  const dayOfMonth = Number(clock.dateIso.slice(8, 10));

  if (inMorningWindow && dayOfMonth === 1) {
    const vac = await sendPevMonthlyVacationsToDiscord(supabase, {
      monthIso: clock.dateIso.slice(0, 7),
      manual: false,
    }).catch(() => null);
    out.vacationsSent = Boolean(vac?.sent);
  }

  if (inMorningWindow) {
    const day = await sendPevDailyAbsencesToDiscord(supabase, {
      dateIso: clock.dateIso,
      manual: false,
    }).catch(() => null);
    out.dayoffsSent = Boolean(day?.sent);
  }

  // Checagem de ociosidade pós-ponto a cada ~15 min durante horário comercial (08h–18h)
  if (clock.hour >= 8 && clock.hour <= 18 && clock.minute % 15 === 0) {
    const pg = await sendPevPointGapAlertsToDiscord(supabase, {
      dateIso: clock.dateIso,
      manual: false,
    }).catch(() => null);
    out.pointGapsSent = pg?.sentCount ?? 0;
  }

  return out;
}

// =========================================================================
// ROTINA QUI / SEX — ESCALA DO SÁBADO → CONTROL DESK ESCALADA
// =========================================================================

function resolveDiscordUserIdByPersonName(
  personName: string,
  cfg: DiscordBotConfigInternal,
  opLinks: Array<{ operator_key: string; operator_name: string; discord_user_id: string }>
): string | null {
  const fullKey = normalizeWorkdeskOperatorKey(personName);
  const firstToken = normalizeWorkdeskOperatorKey(
    (personName || "").trim().split(/\s+/)[0] || ""
  );
  if (!fullKey) return null;

  const candidates: Array<{ name: string; userId: string }> = [
    ...cfg.managerDiscordIds.map((m) => ({
      name: m.name || "",
      userId: (m.discordUserId || "").trim(),
    })),
    ...cfg.rechamadoActionRecipients.map((r) => ({
      name: r.name || "",
      userId: (r.discordUserId || "").trim(),
    })),
    ...opLinks.map((l) => ({
      name: l.operator_name || l.operator_key || "",
      userId: (l.discord_user_id || "").trim(),
    })),
  ].filter((c) => isValidSnowflake(c.userId));

  for (const c of candidates) {
    if (normalizeWorkdeskOperatorKey(c.name) === fullKey) {
      return c.userId;
    }
  }
  if (firstToken) {
    for (const c of candidates) {
      const ck = normalizeWorkdeskOperatorKey(c.name);
      if (ck === firstToken || ck.startsWith(firstToken)) {
        return c.userId;
      }
    }
  }
  return null;
}

function formatSaturdayPauseLabel(label: string, startLabel: string, endLabel: string): string {
  const norm = label.toLowerCase();
  if (norm.includes("lanche")) {
    return `Lanche ${startLabel}–${endLabel}`;
  }
  if (norm.includes("pausa 2")) {
    return `P2 ${startLabel}–${endLabel}`;
  }
  return `${startLabel}–${endLabel}`;
}

export async function sendSaturdayScaleToControlDesk(
  supabase: SupabaseClient,
  options: {
    referenceDateIso?: string;
    saturdayDateIso?: string;
    manual?: boolean;
  } = {}
): Promise<{
  sent: boolean;
  skipped: boolean;
  saturdayDate: string;
  recipients: string[];
  error: string | null;
}> {
  const clock = getBrtClockInfo();
  const referenceDateIso =
    options.referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDateIso)
      ? options.referenceDateIso
      : clock.dateIso;

  let saturdayIso = "";
  if (options.saturdayDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.saturdayDateIso)) {
    saturdayIso = options.saturdayDateIso;
  } else {
    const wd = getWeekday(referenceDateIso); // 0=Dom..6=Sáb
    const delta = wd === 6 ? 0 : 6 - wd;
    saturdayIso = addDays(referenceDateIso, delta);
  }

  const cfg = await loadDiscordConfig(supabase);
  if (!options.manual && (!cfg.enabled || !cfg.alertSaturdayScaleCdEnabled)) {
    return {
      sent: false,
      skipped: true,
      saturdayDate: saturdayIso,
      recipients: [],
      error: null,
    };
  }

  if (!cfg.botToken) {
    return {
      sent: false,
      skipped: true,
      saturdayDate: saturdayIso,
      recipients: [],
      error: "Bot Token do Lord Voldemort não configurado.",
    };
  }

  const dedupKey = `saturday_scale_cd:${referenceDateIso}:${saturdayIso}`;
  if (!options.manual) {
    const exists = await supabase
      .from("discord_alert_log")
      .select("id")
      .eq("dedup_key", dedupKey)
      .maybeSingle();
    if (exists.data) {
      return {
        sent: false,
        skipped: true,
        saturdayDate: saturdayIso,
        recipients: [],
        error: null,
      };
    }
  }

  const [
    agentsRes,
    shiftsRes,
    absencesRes,
    cdMembersRes,
    cdShiftsRes,
    specialDatesRes,
    opLinksRes,
  ] = await Promise.all([
    supabase
      .from("cc_agents")
      .select("*")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
    supabase.from("cc_shifts").select("*").eq("shift_date", saturdayIso),
    supabase
      .from("team_absences")
      .select("*")
      .lte("start_date", saturdayIso)
      .gte("end_date", saturdayIso),
    supabase
      .from("cd_members")
      .select("*")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("cd_saturday_shifts")
      .select("*")
      .eq("saturday_date", saturdayIso),
    supabase
      .from("special_dates")
      .select("*")
      .eq("date_iso", saturdayIso)
      .maybeSingle(),
    supabase
      .from("discord_operator_links")
      .select("operator_key,operator_name,discord_user_id"),
  ]);

  if (agentsRes.error) {
    return {
      sent: false,
      skipped: false,
      saturdayDate: saturdayIso,
      recipients: [],
      error: `Erro ao consultar cc_agents: ${agentsRes.error.message}`,
    };
  }

  const agents: CallCenterAgent[] = ((agentsRes.data || []) as Array<Record<string, unknown>>).map(
    (row) => ({
      id: String(row.id),
      name: String(row.name),
      period: (row.period as ShiftPeriod) || "manhã",
      dailyMinutes: Number(row.daily_minutes ?? 432),
      defaultStart: String(row.default_start ?? "08:00"),
      defaultEnd: String(row.default_end ?? "15:12"),
      saturdayStart: String(row.saturday_start ?? "08:00"),
      saturdayEnd: String(row.saturday_end ?? "15:12"),
      defaultOffWeekday: Number(row.default_off_weekday ?? 6),
      pauses: Array.isArray(row.pauses_json) ? (row.pauses_json as PauseBlock[]) : [],
      saturdayPauses: Array.isArray(row.saturday_pauses_json)
        ? (row.saturday_pauses_json as PauseBlock[])
        : null,
      countsForVoice: row.counts_for_voice === undefined ? true : Boolean(row.counts_for_voice),
      active: Boolean(row.active ?? true),
      sortOrder: Number(row.sort_order ?? 1),
    })
  );

  const shifts: CallCenterShift[] = ((shiftsRes.data || []) as Array<Record<string, unknown>>).map(
    (row) => ({
      id: String(row.id),
      agentId: String(row.agent_id),
      shiftDate: String(row.shift_date),
      isOff: Boolean(row.is_off),
      startTime: row.start_time ? String(row.start_time) : null,
      endTime: row.end_time ? String(row.end_time) : null,
      customPauses: Array.isArray(row.custom_pauses_json)
        ? (row.custom_pauses_json as PauseBlock[])
        : null,
    })
  );

  const absences: TeamAbsence[] = ((absencesRes.data || []) as Array<Record<string, unknown>>).map(
    (row) => ({
      id: String(row.id),
      personId: String(row.person_id),
      personName: String(row.person_name),
      sector: (row.sector as SectorType) || "call_center",
      reasonType: (row.reason_type as AbsenceReasonType) || "outro",
      reasonDetail: row.reason_detail ? String(row.reason_detail) : "",
      startDate: String(row.start_date),
      endDate: String(row.end_date),
      impactSchedule: Boolean(row.impact_schedule ?? true),
      createdAt: String(row.created_at ?? new Date().toISOString()),
    })
  );

  const shiftMap = buildShiftMap(shifts);
  const workingAgents: Array<{
    name: string;
    startTime: string;
    endTime: string;
    pausesText: string;
    hasSoldVacation: boolean;
  }> = [];
  const absentAgents: Array<{ agent: CallCenterAgent; absence: TeamAbsence }> = [];
  const specialOffAgents: CallCenterAgent[] = [];
  const fixedSaturdayOffAgents: CallCenterAgent[] = [];

  for (const agent of agents) {
    const activeAbsence = findAbsenceForPersonOnDate(
      agent.id,
      saturdayIso,
      absences,
      true
    );
    if (activeAbsence) {
      absentAgents.push({ agent, absence: activeAbsence });
      continue;
    }

    const explicitShift = shiftMap.get(`${agent.id}__${saturdayIso}`);
    const resolved = resolveAgentShiftForDate(agent, saturdayIso, 6, shiftMap);

    if (resolved.isOff) {
      if (explicitShift?.isOff) {
        specialOffAgents.push(agent);
      } else {
        fixedSaturdayOffAgents.push(agent);
      }
      continue;
    }

    const startTime = resolved.startTime || agent.saturdayStart;
    const endTime = resolved.endTime || agent.saturdayEnd;
    const pausesSource =
      resolved.customPauses ??
      (agent.saturdayPauses && agent.saturdayPauses.length > 0
        ? agent.saturdayPauses
        : agent.pauses);
    const absPauses = getAbsolutePauseWindows(
      timeToMinutes(startTime),
      timeToMinutes(endTime),
      pausesSource
    );
    const pausesText =
      absPauses.length > 0
        ? absPauses
            .map((p) => formatSaturdayPauseLabel(p.label, p.startLabel, p.endLabel))
            .join(" · ")
        : "Sem pausas cadastradas";

    const soldVac = absences.some(
      (ab) =>
        ab.personId === agent.id &&
        ab.reasonType === "ferias" &&
        !ab.impactSchedule
    );

    workingAgents.push({
      name: agent.name,
      startTime,
      endTime,
      pausesText,
      hasSoldVacation: soldVac,
    });
  }

  const specialDate = specialDatesRes.data as
    | { kind?: string | null; title?: string | null }
    | null;

  if (!options.manual && specialDate?.kind === "feriado" && workingAgents.length === 0) {
    return {
      sent: false,
      skipped: true,
      saturdayDate: saturdayIso,
      recipients: [],
      error: null,
    };
  }

  const cdMembers = ((cdMembersRes.data || []) as Array<Record<string, unknown>>).map(
    (r) => ({
      id: String(r.id),
      name: String(r.name),
      defaultSchedule: String(r.default_schedule ?? "08h às 18h"),
    })
  );
  const cdShiftByMember = new Map<
    string,
    { works: boolean; compOffDate: string | null }
  >();
  for (const r of (cdShiftsRes.data || []) as Array<Record<string, unknown>>) {
    cdShiftByMember.set(String(r.member_id), {
      works: Boolean(r.works),
      compOffDate: r.comp_off_date ? String(r.comp_off_date) : null,
    });
  }

  const scheduledCd: Array<{
    id: string;
    name: string;
    defaultSchedule: string;
    compOffDate: string;
  }> = [];
  const offCdMembers: Array<{ id: string; name: string }> = [];

  for (const m of cdMembers) {
    const sh = cdShiftByMember.get(m.id);
    if (sh?.works) {
      scheduledCd.push({
        ...m,
        compOffDate: sh.compOffDate || getDefaultCompOffMonday(saturdayIso),
      });
    } else {
      offCdMembers.push({ id: m.id, name: m.name });
    }
  }

  const brSatDate = formatBrDate(saturdayIso);
  const shortSatDate = formatDayMonth(saturdayIso);

  // Caso nenhuma Control Desk esteja escalada para esse sábado
  if (scheduledCd.length === 0) {
    if (options.manual) {
      return {
        sent: false,
        skipped: false,
        saturdayDate: saturdayIso,
        recipients: [],
        error: `Nenhuma Control Desk escalada para o sábado ${brSatDate} na aba Control Desk.`,
      };
    }

    const dedupMissing = `saturday_scale_cd_missing:${referenceDateIso}:${saturdayIso}`;
    const alreadyWarned = await supabase
      .from("discord_alert_log")
      .select("id")
      .eq("dedup_key", dedupMissing)
      .maybeSingle();
    if (alreadyWarned.data) {
      return {
        sent: false,
        skipped: true,
        saturdayDate: saturdayIso,
        recipients: [],
        error: null,
      };
    }

    const validManagers = cfg.managerDiscordIds.filter((m) =>
      isValidSnowflake(m.discordUserId)
    );
    const yuriTarget =
      validManagers.find((m) =>
        normalizePersonMatchKey(m.name).includes("yuri")
      ) || validManagers[0];

    if (!yuriTarget) {
      return {
        sent: false,
        skipped: true,
        saturdayDate: saturdayIso,
        recipients: [],
        error: "Nenhuma Control Desk escalada e nenhum gestor com Discord ID.",
      };
    }

    const dm = await openDiscordDmChannel(cfg.botToken, yuriTarget.discordUserId.trim());
    if (!dm.ok || !dm.channelId) {
      return {
        sent: false,
        skipped: false,
        saturdayDate: saturdayIso,
        recipients: [],
        error: dm.error || "Erro ao abrir DM de aviso para gestor.",
      };
    }

    const warnTitle = `⚠️ Nenhuma Control Desk escalada — Sábado ${brSatDate}`;
    const sendRes = await postToDiscordBotChannel({
      botToken: cfg.botToken,
      targetChannelId: dm.channelId,
      embed: {
        title: warnTitle,
        description: `A rotina automática Qui/Sex tentou enviar a escala do sábado **${brSatDate}**, mas ninguém está marcado como escalado na aba **Control Desk**.\n\nDefina a responsável no sistema para que ela receba a escala.`,
        color: COLORS.queue,
        footer: { text: "Lord Voldemort · Rotina Qui/Sex → Control Desk 🐍" },
        timestamp: new Date().toISOString(),
      },
      buttons: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: "🗺️ Abrir Mapa do Maroto",
              url: MAPA_DO_MAROTO_URL,
            },
          ],
        },
      ],
    });

    await supabase.from("discord_alert_log").insert({
      id: randomUUID(),
      snapshot_date: referenceDateIso,
      dedup_key: dedupMissing,
      alert_type: "saturday_scale_cd",
      severity: "warning",
      title: warnTitle.slice(0, 200),
      summary: `Aviso enviado para ${yuriTarget.name}: sem Control Desk escalada para ${brSatDate}.`,
      operator_name: yuriTarget.name,
      channel_id: dm.channelId,
      discord_message_id: sendRes.messageId,
      status: sendRes.ok ? "sent" : "failed",
      error_message: sendRes.ok ? null : (sendRes.error || "Falha ao enviar DM").slice(0, 450),
    });

    return {
      sent: sendRes.ok,
      skipped: false,
      saturdayDate: saturdayIso,
      recipients: sendRes.ok ? [yuriTarget.name] : [],
      error: sendRes.ok ? null : sendRes.error || "Falha ao enviar aviso.",
    };
  }

  // Agrupar colaboradores por turno
  const groupMap = new Map<string, typeof workingAgents>();
  for (const w of workingAgents) {
    const key = `${w.startTime} – ${w.endTime}`;
    const list = groupMap.get(key) || [];
    list.push(w);
    groupMap.set(key, list);
  }
  const sortedGroups = Array.from(groupMap.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  const refWd = getWeekday(referenceDateIso);
  const reminderLabel = options.manual
    ? "Envio Manual"
    : refWd === 4
      ? "Lembrete de Quinta-feira"
      : refWd === 5
        ? "Confirmação de Sexta-feira"
        : "Atualização da Escala";

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  for (const [shiftLabel, list] of sortedGroups) {
    const sortedList = list.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const lines = sortedList.map((item) => {
      const note = item.hasSoldVacation ? " *(férias vendidas — trabalha normal)*" : "";
      return `• **${item.name}**${note} — Pausas: ${item.pausesText}`;
    });
    let value = "";
    for (const line of lines) {
      const candidate = value ? `${value}\n${line}` : line;
      if (candidate.length > 1000) {
        value += "\n…";
        break;
      }
      value = candidate;
    }
    fields.push({
      name: `⏰ Turno ${shiftLabel} (${list.length} ${list.length === 1 ? "pessoa" : "pessoas"})`,
      value: value || "—",
      inline: false,
    });
  }

  const cdLines = scheduledCd.map(
    (m) =>
      `• **${m.name}:** ${m.defaultSchedule} *(folga compensatória: ${formatBrDate(m.compOffDate)})*`
  );
  if (offCdMembers.length > 0) {
    cdLines.push(`• **Folga:** ${offCdMembers.map((m) => m.name).join(", ")}`);
  }
  fields.push({
    name: "🎧 Control Desk",
    value: cdLines.join("\n").slice(0, 1020),
    inline: false,
  });

  const totalOff =
    absentAgents.length + specialOffAgents.length + fixedSaturdayOffAgents.length;
  const offLines: string[] = [];
  if (absentAgents.length > 0) {
    const byReason = new Map<string, string[]>();
    for (const { agent, absence } of absentAgents) {
      const lbl = ABSENCE_REASON_META[absence.reasonType]?.label || "Ausência";
      const arr = byReason.get(lbl) || [];
      arr.push(
        `${agent.name} (${formatDayMonth(absence.startDate)}–${formatDayMonth(absence.endDate)})`
      );
      byReason.set(lbl, arr);
    }
    for (const [lbl, items] of Array.from(byReason.entries())) {
      offLines.push(`• **${lbl}:** ${items.join(", ")}`);
    }
  }
  if (specialOffAgents.length > 0) {
    offLines.push(
      `• **Folga especial (${shortSatDate}):** ${specialOffAgents
        .map((a) => a.name)
        .sort((a, b) => a.localeCompare(b, "pt-BR"))
        .join(", ")}`
    );
  }
  if (fixedSaturdayOffAgents.length > 0) {
    offLines.push(
      `• **Folga fixa sábado:** ${fixedSaturdayOffAgents
        .map((a) =>
          a.period === "estagiário" ? `${a.name} (estagiário)` : a.name
        )
        .sort((a, b) => a.localeCompare(b, "pt-BR"))
        .join(", ")}`
    );
  }
  if (offLines.length > 0) {
    fields.push({
      name: `🏖️ Folgas & Férias (${totalOff})`,
      value: offLines.join("\n").slice(0, 1020),
      inline: false,
    });
  }

  const embed: DiscordEmbed = {
    title: `📅 Escala do Sábado — ${brSatDate}`,
    description: `Olá **${scheduledCd.map((c) => c.name).join(" e ")}**! Segue a escala atualizada para o sábado **${brSatDate}** (*${reminderLabel}*).\n💬 **Operação de Sábado:** Todos os **${workingAgents.length} colaboradores** atuam no **Chat (atendimento ao cliente)**.`,
    color: COLORS.saturday_scale_cd,
    fields: fields.slice(0, 25),
    footer: { text: "Lord Voldemort · Rotina Qui/Sex → Control Desk 🐍" },
    timestamp: new Date().toISOString(),
  };

  const opLinks = (opLinksRes.data || []) as Array<{
    operator_key: string;
    operator_name: string;
    discord_user_id: string;
  }>;

  const delivered: string[] = [];
  const errors: string[] = [];
  let lastChannelId: string | null = null;
  let lastMessageId: string | null = null;

  for (const cd of scheduledCd) {
    const uid = resolveDiscordUserIdByPersonName(cd.name, cfg, opLinks);
    if (!uid) {
      errors.push(`${cd.name}: sem Discord User ID cadastrado`);
      continue;
    }
    const dm = await openDiscordDmChannel(cfg.botToken, uid);
    if (!dm.ok || !dm.channelId) {
      errors.push(`${cd.name}: ${dm.error || "Erro ao abrir DM"}`);
      continue;
    }
    const sendRes = await postToDiscordBotChannel({
      botToken: cfg.botToken,
      targetChannelId: dm.channelId,
      embed,
      buttons: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: "🗺️ Abrir Mapa do Maroto",
              url: MAPA_DO_MAROTO_URL,
            },
          ],
        },
      ],
    });
    if (sendRes.ok) {
      delivered.push(cd.name);
      lastChannelId = dm.channelId;
      lastMessageId = sendRes.messageId;
    } else {
      errors.push(`${cd.name}: ${sendRes.error || "Falha ao enviar DM"}`);
    }
  }

  const effectiveDedup = options.manual ? `${dedupKey}:${Date.now()}` : dedupKey;
  const errStr = errors.length > 0 ? errors.join(" | ").slice(0, 450) : null;

  await supabase.from("discord_alert_log").insert({
    id: randomUUID(),
    snapshot_date: referenceDateIso,
    dedup_key: effectiveDedup,
    alert_type: "saturday_scale_cd",
    severity: "info",
    title: `Escala do Sábado ${brSatDate} (${reminderLabel})`.slice(0, 200),
    summary:
      delivered.length > 0
        ? `Enviada para ${delivered.join(", ")} (${workingAgents.length} escalados no Chat).`
        : `Falha ao enviar para ${scheduledCd.map((c) => c.name).join(", ")}.`,
    operator_name: (delivered.join(", ") || scheduledCd.map((c) => c.name).join(", ")).slice(0, 120),
    channel_id: lastChannelId,
    discord_message_id: lastMessageId,
    status: delivered.length > 0 ? "sent" : "failed",
    error_message: errStr,
  });

  return {
    sent: delivered.length > 0,
    skipped: false,
    saturdayDate: saturdayIso,
    recipients: delivered,
    error: delivered.length > 0 ? null : errStr || "Nenhum destinatário recebeu a escala.",
  };
}
