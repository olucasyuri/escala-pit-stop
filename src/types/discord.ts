export const VOLDEMORT_BOT_DESCRIPTION = `"Eu estou sempre observando..."

Oficialmente a serviço da disciplina operacional. Responsável por vigiar a TV, o registro de ponto e as pausas em tempo real.

Qualquer desvio, atraso ou possível infração não passará despercebida — e será prontamente sinalizada.

Evite ter seu nome convocado. 🐍`;

export type DiscordDeliveryMode = "dm" | "channel" | "both";

export type DiscordAlertType =
  | "talk_7m"
  | "talk_9m"
  | "queue"
  | "rechamado"
  | "pause_overrun"
  | "pause_audit"
  | "daily_map"
  | "test";

export type DiscordAlertSeverity = "info" | "warning" | "critical";

export interface DiscordManagerLink {
  name: string;
  discordUserId: string;
}

export interface DiscordOperatorLink {
  operatorKey: string;
  operatorName: string;
  discordUserId: string;
  discordHandle: string;
  updatedAt?: string;
}

export interface DiscordBotConfigPublic {
  enabled: boolean;
  deliveryMode: DiscordDeliveryMode;
  livePanelEnabled: boolean;
  hasBotToken: boolean;
  botTokenHint: string | null;
  hasWebhookUrl: boolean;
  webhookHint: string | null;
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
  rechamadoMinCount: number;
  rechamadoCooldownMin: number;
  updatedAt: string | null;
}

export interface DiscordAlertLogItem {
  id: string;
  snapshotDate: string;
  dedupKey: string;
  alertType: DiscordAlertType;
  severity: DiscordAlertSeverity;
  title: string;
  summary: string;
  operatorName: string | null;
  clientName: string | null;
  channelId: string | null;
  discordMessageId: string | null;
  status: "sending" | "sent" | "failed" | "skipped";
  errorMessage: string | null;
  createdAt: string;
}

export interface DiscordDashboardResponse {
  config: DiscordBotConfigPublic;
  livePanelStatus: {
    activeTargets: number;
    lastUpdatedAt: string | null;
  };
  operatorLinks: DiscordOperatorLink[];
  recentLogs: DiscordAlertLogItem[];
  todayStats: {
    sent: number;
    failed: number;
    talk7m: number;
    talk9m: number;
    queue: number;
    rechamado: number;
    pauseOverrun: number;
    pauseAudit: number;
  };
}
