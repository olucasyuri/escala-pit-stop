export type RechamadoScope = "pitstop_involved" | "all";

export type RechamadoChannel =
  | "PITSTOP"
  | "CHAT"
  | "ESPECIALISTA"
  | "TV_LIVE"
  | "OUTRO_SETOR";

export interface RechamadoEntryItem {
  ocId: number | null;
  channel: RechamadoChannel;
  sectorName?: string;
  timeHHMM: string;
  isOpen: boolean;
  owner: string;
  openedBy: string;
  reasonTitle: string;
  reasonFull: string;
  solutionSummary: string;
  solutionFull: string;
  isUrgent: boolean;
  signals: string[];
}

export interface RechamadoLiveOperator {
  name: string;
  inCall: boolean;
  inChat: boolean;
  liveTalkSeconds: number | null;
}

export interface SameDayRechamadoClient {
  clientKey: string;
  clientId: string | null;
  clientName: string;
  cityUf: string;
  entriesCount: number;
  tvCallsToday: number;
  tvTicketsToday: number;
  openOcsCount: number;
  inLiveCallNow: boolean;
  inLiveChatNow: boolean;
  liveOperators: RechamadoLiveOperator[];
  currentHandler: string;
  allHandlers: string[];
  channels: RechamadoChannel[];
  crossedChatAndPhone: boolean;
  hasUrgent: boolean;
  severity: "live_now" | "critical" | "warning";
  primaryReason: string;
  problemSummary: string;
  signals: string[];
  firstTime: string;
  lastTime: string;
  entries: RechamadoEntryItem[];
}

export interface RechamadosMonitorResponse {
  dateIso: string;
  todayIso: string;
  scope: RechamadoScope;
  syncedAt: string;
  kpis: {
    totalRepeatClients: number;
    liveNowCount: number;
    crossedChatPhoneCount: number;
    critical3PlusCount: number;
    openOcsTotal: number;
    totalRepeatEntries: number;
  };
  clients: SameDayRechamadoClient[];
  enriched?: boolean;
  warning?: string | null;
}

export type RechamadoTratativaStatus =
  | "pendente"
  | "em_acompanhamento"
  | "em_andamento"
  | "escalonado"
  | "aguardando_cliente"
  | "resolvido";

export interface RechamadoTratativa {
  id: string;
  snapshotDate: string;
  clientKey: string;
  clientId: string | null;
  clientName: string;
  cityUf: string | null;
  entriesCount: number;
  tvCallsToday: number;
  tvTicketsToday: number;
  channels: RechamadoChannel[];
  currentHandler: string | null;
  primaryReason: string | null;
  problemSummary: string | null;
  status: RechamadoTratativaStatus;
  responsibleName: string;
  actionTags: string[];
  actionTaken: string;
  resolutionNote: string | null;
  createdBy: string;
  updatedBy: string;
  discordNotifiedAt: string | null;
  discordNotifiedTargets: string[];
  discordLastError: string | null;
  baselineEntriesCount: number;
  baselineTvCalls: number;
  baselineTvTickets: number;
  baselineLastOcId: number | null;
  resolvedAt: string | null;
  returnedAfterResolved: boolean;
  returnedDetectedAt: string | null;
  returnedEntriesCount: number | null;
  returnAlertNotifiedAt: string | null;
  returnAlertLastCount: number;
  cycleNumber: number;
  parentTratativaId: string | null;
  returnHandledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RechamadoActionRecipient {
  name: string;
  role: string;
  discordUserId: string;
}

export interface RechamadoEditLock {
  snapshotDate: string;
  clientKey: string;
  clientName: string | null;
  lockedByUserId: string;
  lockedByName: string;
  lockedAt: string;
  expiresAt: string;
}

export interface RechamadoControlDeskDiscordId {
  name: string;
  discordUserId: string;
}

export interface RechamadoTratativasResponse {
  dateIso: string;
  tratativas: RechamadoTratativa[];
  locks: RechamadoEditLock[];
  discordRecipients: RechamadoActionRecipient[];
  controlDeskDiscordIds: RechamadoControlDeskDiscordId[];
  discordChannelId: string;
  hasBotToken: boolean;
  appVersion?: string;
}
