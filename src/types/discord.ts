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
  | "rechamado_action"
  | "rechamado_returned"
  | "pause_overrun"
  | "pause_audit"
  | "shift_late"
  | "weekly_late_report"
  | "watchlist_report"
  | "watchlist_pause"
  | "agenda_eod_report"
  | "daily_map"
  | "pev_vacation_month"
  | "pev_dayoff_daily"
  | "pev_point_gap"
  | "saturday_scale_cd"
  | "test";

export type DiscordAlertSeverity = "info" | "warning" | "critical";

export type DiscordRoutableAlertType =
  | "talk_7m"
  | "pause_overrun"
  | "pause_audit"
  | "shift_late"
  | "weekly_late_report"
  | "talk_9m"
  | "rechamado"
  | "queue"
  | "daily_map";

export const ALL_ROUTABLE_ALERT_TYPES: DiscordRoutableAlertType[] = [
  "talk_7m",
  "pause_overrun",
  "pause_audit",
  "shift_late",
  "weekly_late_report",
  "talk_9m",
  "rechamado",
  "queue",
  "daily_map",
];

export const DEFAULT_MANAGER_ALERTS: DiscordRoutableAlertType[] = [
  "pause_overrun",
  "pause_audit",
  "shift_late",
  "weekly_late_report",
];

export interface DiscordManagerLink {
  name: string;
  discordUserId: string;
  alerts?: DiscordRoutableAlertType[];
}

export interface DiscordRechamadoActionRecipient {
  name: string;
  role: string;
  discordUserId: string;
}

export interface DiscordOperatorLink {
  operatorKey: string;
  operatorName: string;
  discordUserId: string;
  dmChannelId: string;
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

export interface WatchlistPauseReasonBreakdown {
  reason: string;
  count: number;
  totalSec: number;
  isNr17: boolean;
}

export interface WatchlistPauseDetail {
  pauseName: string;
  isNr17: boolean;
  startHHMM: string;
  endHHMM: string | null;
  durationSec: number;
  isOpen: boolean;
  rhidPunchOut: string | null;
  rhidPunchIn: string | null;
}

export interface WatchlistOperatorDossier {
  agentId: string;
  agentName: string;
  operatorKey: string;
  dateIso: string;
  isOffToday: boolean;
  offReason: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  rhidPersonName: string | null;
  allPunches: string[];
  entryPunch: string | null;
  entryDelayMinutes: number | null;
  exitPunch: string | null;
  exitDiffMinutes: number | null;
  exitStatusLabel: string;
  workedMinutes: number;
  tvPausesCount: number;
  capturedPausesCount: number;
  totalPauseSec: number;
  nr17PauseSec: number;
  nonNr17PauseSec: number;
  byReason: WatchlistPauseReasonBreakdown[];
  pauses: WatchlistPauseDetail[];
  answeredToday: number;
  overdueToday: number;
  avgTalkSec: number;
  lastStatus: string;
  ocsClosedToday: number;
  ocsOpenNow: number;
  ocsAvgMin: number;
  ocsAvailable: boolean;
}

export interface WeeklyLatenessOccurrence {
  date: string;
  weekdayShort: string;
  scheduledStart: string;
  firstPunch: string;
  delayMinutes: number;
}

export interface WeeklyLatenessRankingItem {
  agentId: string;
  agentName: string;
  lateCount: number;
  totalDelayMinutes: number;
  avgDelayMinutes: number;
  occurrences: WeeklyLatenessOccurrence[];
}

export interface WeeklyLatenessSummary {
  weekStart: string;
  weekEnd: string;
  totalEvents: number;
  totalDelayMinutes: number;
  punctualCount: number;
  ranking: WeeklyLatenessRankingItem[];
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
  weeklyLateness: WeeklyLatenessSummary;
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
    shiftLate: number;
  };
}
