export type RechamadoScope = "pitstop_involved" | "all";

export type RechamadoChannel = "PITSTOP" | "CHAT" | "ESPECIALISTA" | "TV_LIVE";

export interface RechamadoEntryItem {
  ocId: number | null;
  channel: RechamadoChannel;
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
  warning?: string | null;
}
