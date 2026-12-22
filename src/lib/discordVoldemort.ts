import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrtClockInfo, normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import {
  VOLDEMORT_BOT_DESCRIPTION,
  type DiscordAlertLogItem,
  type DiscordAlertSeverity,
  type DiscordAlertType,
  type DiscordBotConfigPublic,
  type DiscordDashboardResponse,
  type DiscordDeliveryMode,
  type DiscordManagerLink,
  type DiscordOperatorLink,
} from "@/types/discord";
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
  pause_overrun: 0xe11d48, // rosa-crimson (estouro de pausa)
  pause_audit: 0x059669, // verde Sonserina
  daily_map: 0x0d9488, // teal executivo
  test: 0x10b981, // esmeralda vivo
  emerald: 0x059669,
};

const dmChannelCache = new Map<string, string>();

export interface DiscordBotConfigInternal {
  enabled: boolean;
  deliveryMode: DiscordDeliveryMode;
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
  alertDailyMapEnabled: boolean;
  queueMinWaiting: number;
  queueCooldownMin: number;
  talkWarnMin: number;
  talkCritMin: number;
  pauseOverrunGraceMin: number;
  updatedAt: string | null;
}

interface RawConfigRow {
  id: string;
  enabled: boolean;
  delivery_mode?: string | null;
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
  alert_daily_map_enabled: boolean;
  queue_min_waiting: number;
  queue_cooldown_min: number;
  talk_warn_min: number;
  talk_crit_min: number;
  pause_overrun_grace_min?: number | null;
  updated_at: string | null;
}

interface RawOperatorLinkRow {
  operator_key: string;
  operator_name: string;
  discord_user_id: string;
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
  title: string;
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
  const out: DiscordManagerLink[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || "").trim();
    const discordUserId = String(obj.discordUserId || "").trim();
    if (!name && !discordUserId) continue;
    out.push({ name: name || "Gestor", discordUserId });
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

  return {
    enabled: Boolean(row?.enabled ?? false),
    deliveryMode,
    botToken: (row?.bot_token || "").trim() || envToken,
    webhookUrl: (row?.webhook_url || "").trim() || envWebhook,
    defaultChannelId: (row?.default_channel_id || "").trim() || envChannel,
    pauseChannelId: (row?.pause_channel_id || "").trim(),
    queueChannelId: (row?.queue_channel_id || "").trim(),
    summaryChannelId: (row?.summary_channel_id || "").trim(),
    managerDiscordIds: normalizeDiscordManagerList(row?.manager_discord_ids),
    alert7minEnabled: row?.alert_7min_enabled ?? true,
    alert9minEnabled: row?.alert_9min_enabled ?? true,
    alertQueueEnabled: row?.alert_queue_enabled ?? true,
    alertRechamadoEnabled: row?.alert_rechamado_enabled ?? true,
    alertPauseOverrunEnabled: row?.alert_pause_overrun_enabled ?? true,
    alertPauseAuditEnabled: row?.alert_pause_audit_enabled ?? true,
    alertDailyMapEnabled: row?.alert_daily_map_enabled ?? true,
    queueMinWaiting: Math.max(1, Number(row?.queue_min_waiting ?? 1)),
    queueCooldownMin: Math.max(1, Number(row?.queue_cooldown_min ?? 5)),
    talkWarnMin: Math.max(1, Number(row?.talk_warn_min ?? 7)),
    talkCritMin: Math.max(2, Number(row?.talk_crit_min ?? 9)),
    pauseOverrunGraceMin: Math.max(0, Number(row?.pause_overrun_grace_min ?? 1)),
    updatedAt: row?.updated_at ?? null,
  };
}

export function toPublicDiscordConfig(
  cfg: DiscordBotConfigInternal
): DiscordBotConfigPublic {
  return {
    enabled: cfg.enabled,
    deliveryMode: cfg.deliveryMode,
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
    alertDailyMapEnabled: cfg.alertDailyMapEnabled,
    queueMinWaiting: cfg.queueMinWaiting,
    queueCooldownMin: cfg.queueCooldownMin,
    talkWarnMin: cfg.talkWarnMin,
    talkCritMin: cfg.talkCritMin,
    pauseOverrunGraceMin: cfg.pauseOverrunGraceMin,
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
    discordUserId: r.discord_user_id,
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
  if (exact && isValidSnowflake(exact.discordUserId)) return exact;

  for (const [k, val] of Array.from(linksMap.entries())) {
    if (!isValidSnowflake(val.discordUserId)) continue;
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

function hasAnyTransport(
  cfg: DiscordBotConfigInternal,
  channelId: string
): boolean {
  const canDm =
    (cfg.deliveryMode === "dm" || cfg.deliveryMode === "both") &&
    Boolean(cfg.botToken) &&
    getValidManagerRecipientIds(cfg).length > 0;
  const canChannel =
    (cfg.deliveryMode === "channel" || cfg.deliveryMode === "both") &&
    Boolean(
      (cfg.botToken && isValidSnowflake(channelId)) ||
        (cfg.webhookUrl && cfg.webhookUrl.startsWith("https://"))
    );
  return canDm || canChannel;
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
        error: `Falha ao abrir DM para ${recipientUserId} (HTTP ${res.status}): ${txt.slice(0, 180)}`,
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

function buildActionButtons(options: {
  operatorName?: string | null;
  operatorLink?: DiscordOperatorLink | null;
}): Array<{ type: 1; components: DiscordButton[] }> {
  const buttons: DiscordButton[] = [];
  if (options.operatorLink && isValidSnowflake(options.operatorLink.discordUserId)) {
    const shortName = (options.operatorName || options.operatorLink.operatorName)
      .split(" ")[0]
      .slice(0, 20);
    buttons.push({
      type: 2,
      style: 5,
      label: `💬 Abrir Discord de ${shortName}`,
      url: `https://discord.com/users/${options.operatorLink.discordUserId.trim()}`,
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
      const friendlyHint =
        txt.includes("50007")
          ? " (Verifique se você divide pelo menos 1 servidor com o bot e permite DMs de membros do servidor.)"
          : "";
      return {
        ok: false,
        messageId: null,
        error: `Discord API HTTP ${res.status}${friendlyHint}: ${txt.slice(0, 220)}`,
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
  content?: string;
  embed: DiscordEmbed;
  buttons?: Array<{ type: 1; components: DiscordButton[] }>;
}): Promise<{ ok: boolean; messageId: string | null; error: string | null }> {
  const { cfg, channelId, content, embed, buttons } = params;

  const finalEmbed: DiscordEmbed = {
    ...embed,
    footer: embed.footer || {
      text: "Lord Voldemort · Eu estou sempre observando... 🐍",
    },
    timestamp: embed.timestamp || new Date().toISOString(),
  };

  let anyOk = false;
  let lastMessageId: string | null = null;
  const errors: string[] = [];

  // 1) Envio no PRIVADO (DM) para cada destinatário configurado (Yuri, etc.)
  if ((cfg.deliveryMode === "dm" || cfg.deliveryMode === "both") && cfg.botToken) {
    const recipients = getValidManagerRecipientIds(cfg);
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
  } = params;

  const channelId = resolveChannelForType(cfg, alertType);
  if (!hasAnyTransport(cfg, channelId)) {
    return { sent: false, skipped: true, error: "Transporte Discord não configurado." };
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

  const sendRes = await sendDiscordMessage({
    cfg,
    channelId,
    content,
    embed,
    buttons: buildActionButtons({ operatorName, operatorLink }),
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
    title: embed.title,
    summary: `${live.telephony.received} rec · ${live.telephony.answered} atend · ${live.telephony.abandoned} abd (${live.telephony.abandonRate}%)`,
    embed,
    content: ping,
    skipDedup: manual,
  });
}

export async function evaluateAndDispatchDiscordAlerts(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot
): Promise<{ checked: boolean; sentCount: number; skippedCount: number }> {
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

  const linksMap = await loadOperatorLinksMap(supabase);
  const pings = buildManagerPingString(cfg);
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  let sentCount = 0;
  let skippedCount = 0;

  const warnSec = cfg.talkWarnMin * 60;
  const critSec = Math.max(warnSec + 60, cfg.talkCritMin * 60);

  // 1) Telefone Vermelho (>= 7 min) e Ligação Crítica (>= 9 min)
  for (const op of live.telephony.operators) {
    if (op.status !== "talking") continue;
    const liveTalk = op.liveTalkSeconds ?? 0;
    if (liveTalk < warnSec) continue;

    // Estável durante a mesma ligação (janela de 180s no horário estimado de início)
    const callBucket = Math.floor((nowSec - liveTalk) / 180);
    const opLink = matchDiscordOperatorLink(op.name, linksMap);
    const mention =
      opLink && isValidSnowflake(opLink.discordUserId)
        ? `<@${opLink.discordUserId}>`
        : "";

    if (liveTalk >= critSec && cfg.alert9minEnabled) {
      const content = [pings, mention].filter(Boolean).join(" ") || undefined;
      const res = await claimAndSendAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        dedupKey: `talk9:${clock.dateIso}:${op.normalizedKey}:${callBucket}`,
        alertType: "talk_9m",
        severity: "critical",
        title: `🚨 LIGAÇÃO ACIMA DE ${cfg.talkCritMin} MIN — ${op.name}`,
        summary: `${op.name} atingiu ${formatMmSs(liveTalk)} em ligação (atend. hoje: ${op.answered}, >9m: ${op.overdue}).`,
        operatorName: op.name,
        operatorLink: opLink,
        content,
        embed: {
          title: `🚨 LIGAÇÃO ACIMA DE ${cfg.talkCritMin} MIN — ${op.name}`,
          description: `O operador ultrapassou o limite crítico de **${cfg.talkCritMin} minutos** em linha.`,
          color: COLORS.talk_9m,
          fields: [
            { name: "Operador", value: `**${op.name}**`, inline: true },
            { name: "Tempo em Linha", value: `**${formatMmSs(liveTalk)}**`, inline: true },
            { name: "Atend. / >9m Hoje", value: `${op.answered} / ${op.overdue}`, inline: true },
          ],
        },
      });
      if (res.sent) sentCount += 1;
      else if (res.skipped) skippedCount += 1;
    } else if (liveTalk >= warnSec && liveTalk < critSec && cfg.alert7minEnabled) {
      const res = await claimAndSendAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        dedupKey: `talk7:${clock.dateIso}:${op.normalizedKey}:${callBucket}`,
        alertType: "talk_7m",
        severity: "warning",
        title: `🔴 TELEFONE VERMELHO (${cfg.talkWarnMin}+ MIN) — ${op.name}`,
        summary: `${op.name} atingiu ${formatMmSs(liveTalk)} em ligação (telefone vermelho na TV).`,
        operatorName: op.name,
        operatorLink: opLink,
        content: mention || undefined,
        embed: {
          title: `🔴 TELEFONE VERMELHO (${cfg.talkWarnMin}+ MIN) — ${op.name}`,
          description: `O telefone ficou vermelho na TV ao atingir **${cfg.talkWarnMin} minutos** de ligação.`,
          color: COLORS.talk_7m,
          fields: [
            { name: "Operador", value: `**${op.name}**`, inline: true },
            { name: "Tempo em Linha", value: `**${formatMmSs(liveTalk)}**`, inline: true },
            { name: "Atend. / >9m Hoje", value: `${op.answered} / ${op.overdue}`, inline: true },
          ],
        },
      });
      if (res.sent) sentCount += 1;
      else if (res.skipped) skippedCount += 1;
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

      const talkMin = ov.talkMinutes ?? Math.round((ov.seconds ?? 540) / 60);
      const slot10 = Math.floor(nowMs / (10 * 60_000));
      const opLink = matchDiscordOperatorLink(ov.name, linksMap);
      const res = await claimAndSendAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        dedupKey: `talk9_ov:${clock.dateIso}:${ovKey}:${slot10}`,
        alertType: "talk_9m",
        severity: "critical",
        title: `🚨 ATENDIMENTO > 9 MIN — ${ov.name}`,
        summary: `${ov.name} sinalizado no bloco Ligações > 9 min (${talkMin} min em linha).`,
        operatorName: ov.name,
        operatorLink: opLink,
        content: pings || undefined,
        embed: {
          title: `🚨 ATENDIMENTO > 9 MIN — ${ov.name}`,
          description: `Operador listado no bloco de **Ligações com mais de 9 minutos**.`,
          color: COLORS.talk_9m,
          fields: [
            { name: "Operador", value: `**${ov.name}**`, inline: true },
            { name: "Tempo", value: `**${talkMin} min**`, inline: true },
            { name: "Qtd. Ativa", value: String(ov.count ?? 1), inline: true },
          ],
        },
      });
      if (res.sent) sentCount += 1;
      else if (res.skipped) skippedCount += 1;
    }
  }

  // 2) Clientes em Fila
  if (cfg.alertQueueEnabled && live.telephony.waiting >= cfg.queueMinWaiting) {
    const cooldownMs = cfg.queueCooldownMin * 60_000;
    const slot = Math.floor(nowMs / cooldownMs);
    const isSurge =
      live.telephony.waiting >= 3 || live.metrics.maxCurrentQueueSeconds >= 180;
    const dedupKey = isSurge
      ? `queue_surge:${clock.dateIso}:${slot}`
      : `queue:${clock.dateIso}:${slot}`;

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
    if (res.sent) sentCount += 1;
    else if (res.skipped) skippedCount += 1;
  }

  // 3) Rechamados EM LINHA AGORA (cor diferente no bloco da esquerda!)
  if (cfg.alertRechamadoEnabled && live.requestersList.length > 0) {
    const slot15 = Math.floor(nowMs / (15 * 60_000));
    for (const req of live.requestersList) {
      if (req.count < 2 && req.callsToday < 2) continue;
      for (const op of req.activeOperators) {
        if (!op.inCall) continue;
        const normClient = normalizeWorkdeskOperatorKey(req.name).slice(0, 32);
        const opLink = matchDiscordOperatorLink(op.name, linksMap);
        const res = await claimAndSendAlert({
          supabase,
          cfg,
          snapshotDate: clock.dateIso,
          dedupKey: `rechamado:${clock.dateIso}:${normClient}:${op.normalizedKey}:${slot15}`,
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
        if (res.sent) sentCount += 1;
        else if (res.skipped) skippedCount += 1;
      }
    }
  }

  // 3b) Estouro de Pausas AO VIVO (10m / 20m / 15m / Banheiro)
  if (cfg.alertPauseOverrunEnabled) {
    for (const op of live.telephony.operators) {
      if (op.status !== "paused" || !op.pauseStartedAt) continue;
      const startMs = Date.parse(op.pauseStartedAt);
      if (!Number.isFinite(startMs)) continue;
      const elapsedSec = Math.max(0, Math.round((nowMs - startMs) / 1000));
      const limit = getPauseLimitInfo(op.pauseName, cfg.pauseOverrunGraceMin);
      if (elapsedSec < limit.triggerSec) continue;

      const overSec = Math.max(0, elapsedSec - limit.nominalMin * 60);
      const startBrt = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(new Date(startMs));

      const opLink = matchDiscordOperatorLink(op.name, linksMap);
      const res = await claimAndSendAlert({
        supabase,
        cfg,
        snapshotDate: clock.dateIso,
        dedupKey: `pause_overrun:${clock.dateIso}:${op.normalizedKey}:${op.pauseStartedAt}`,
        alertType: "pause_overrun",
        severity: "critical",
        title: `⏰ ESTOURO DE PAUSA — ${op.name}`,
        summary: `${op.name} estourou ${limit.label}: ${formatMmSs(elapsedSec)} (+${formatMmSs(overSec)} além do limite de ${limit.nominalMin}m).`,
        operatorName: op.name,
        operatorLink: opLink,
        embed: {
          title: `⏰ ESTOURO DE PAUSA — ${op.name}`,
          description: `Operador ultrapassou o tempo permitido em **${limit.label}**.`,
          color: COLORS.pause_overrun,
          fields: [
            { name: "Operador", value: `**${op.name}**`, inline: true },
            { name: "Tempo Atual", value: `**${formatMmSs(elapsedSec)}** (+${formatMmSs(overSec)})`, inline: true },
            { name: "Limite / Início", value: `${limit.nominalMin} min · ${startBrt}`, inline: true },
            { name: "Pausas Hoje", value: String(op.pausesToday), inline: true },
          ],
        },
      });
      if (res.sent) sentCount += 1;
      else if (res.skipped) skippedCount += 1;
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
          title: embed.title,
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

  return { checked: true, sentCount, skippedCount };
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
    embed: {
      title,
      description: bodyText.slice(0, 1800),
      color: COLORS.pause_audit,
    },
  });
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
          name: "Monitoramentos Ativos",
          value: [
            cfg.alert7minEnabled ? `✅ Telefone Vermelho (${cfg.talkWarnMin}m)` : "⏸️ 7m",
            cfg.alert9minEnabled ? `✅ Crítico (${cfg.talkCritMin}m+)` : "⏸️ 9m",
            cfg.alertPauseOverrunEnabled ? `✅ Estouro de Pausas (+${cfg.pauseOverrunGraceMin}m)` : "⏸️ Estouro de Pausas",
            cfg.alertQueueEnabled ? `✅ Fila (≥${cfg.queueMinWaiting})` : "⏸️ Fila",
            cfg.alertRechamadoEnabled ? "✅ Rechamados em linha" : "⏸️ Rechamados",
            cfg.alertPauseAuditEnabled ? "✅ Pausa × Ponto (>5m)" : "⏸️ Pausa × Ponto",
            cfg.alertDailyMapEnabled ? "✅ Mapa do Dia" : "⏸️ Mapa do Dia",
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
  const [cfg, operatorLinks, logsRes] = await Promise.all([
    loadDiscordConfig(supabase),
    loadOperatorLinksList(supabase),
    supabase
      .from("discord_alert_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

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
    },
  };
}
