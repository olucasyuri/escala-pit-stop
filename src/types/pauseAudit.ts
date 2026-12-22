export type PauseAuditStatus =
  | "pendente"
  | "ok"
  | "atencao"
  | "critico"
  | "sem_ponto"
  | "nao_nr17";

export interface PauseAuditEvent {
  id: string;
  snapshotDate: string;
  operatorKey: string;
  operatorName: string;
  pauseName: string;
  isNr17Pause: boolean;
  pauseStartedAt: string;
  pauseEndedAt: string | null;
  durationSec: number | null;
  isOpen: boolean;
  liveElapsedSec: number | null;
  rhidPersonId: number | null;
  rhidPersonName: string | null;
  rhidPunchOut: string | null;
  rhidPunchIn: string | null;
  rhidPunchOutAt: string | null;
  rhidPunchInAt: string | null;
  exitGapSec: number | null;
  returnGapSec: number | null;
  hiddenExtraSec: number | null;
  auditStatus: PauseAuditStatus;
  alertExitSentAt: string | null;
  alertReturnSentAt: string | null;
  alertNoPunchSentAt: string | null;
}

export interface PauseAuditRankingItem {
  operatorKey: string;
  operatorName: string;
  totalNr17Pauses: number;
  violationsCount: number;
  exitViolationsCount: number;
  returnViolationsCount: number;
  noPunchCount: number;
  totalHiddenExtraSec: number;
  nonNr17PausesCount: number;
}

export interface PauseAuditResponse {
  selectedDate: string;
  todayIso: string;
  toleranceMinutes: number;
  syncedAt: string;
  rhidConfigured: boolean;
  rhidError: string | null;
  kpis: {
    totalEvents: number;
    nr17Count: number;
    violationsCount: number;
    exitViolationsCount: number;
    returnViolationsCount: number;
    noPunchCount: number;
    okCount: number;
    pendingCount: number;
    nonNr17Count: number;
    totalHiddenExtraSec: number;
    alertsSentCount: number;
    livePausedCount: number;
  };
  livePaused: PauseAuditEvent[];
  events: PauseAuditEvent[];
  ranking14d: PauseAuditRankingItem[];
}
