export const WORKDESK_TV_PUBLIC_URL =
  "https://signal-squad-ia-01.hostsoftcom.cloud/tv/03bde305674add6b859e8056493a27faf85774103a659e42dde9073f596d2ce4";

export type WorkdeskOperatorStatus =
  | "online"
  | "free"
  | "talking"
  | "busy"
  | "paused"
  | "offline"
  | string;

export interface WorkdeskTvOperator {
  name: string;
  normalizedKey: string;
  status: WorkdeskOperatorStatus;
  pausesToday: number;
  answered: number;
  overdue: number;
  averageTalkSeconds: number | null;
  liveTalkSeconds?: number | null;
  pauseName?: string | null;
  pauseStartedAt?: string | null;
}

export interface WorkdeskRequesterOperator {
  name: string;
  normalizedKey: string;
  inCall: boolean;
  inChat: boolean;
  liveTalkSeconds: number | null;
}

export interface WorkdeskRequester {
  name: string;
  count: number;
  callsToday: number;
  activeTicketCount: number;
  activeOperators: WorkdeskRequesterOperator[];
}

export interface WorkdeskHourlyBucket {
  hour: number;
  count: number;
}

export interface WorkdeskLiveSnapshot {
  panelName: string;
  unitName: string;
  sectorName: string;
  queueName: string;
  generatedAt: string;
  telephony: {
    overdueAfterMinutes: number;
    active: number;
    waiting: number;
    talking: number;
    received: number;
    answered: number;
    abandoned: number;
    abandonRate: number;
    averageQueueSeconds: number;
    averageTalkSeconds: number;
    operators: WorkdeskTvOperator[];
  };
  metrics: {
    onlineCount: number;
    freeCount: number;
    pausedCount: number;
    offlineCount: number;
    maxCurrentQueueSeconds: number;
    exceededTickets: number;
    totalActive: number;
    assigned: number;
    waiting: number;
    chatHandoffsToday: number;
    abandonedToday: number;
    closedToday: number;
    ticketsToday: number;
    customersToday: number;
    peakQueueToday: number;
    maxQueueSeconds: number;
  };
  hourly: WorkdeskHourlyBucket[];
  overdueOperators: Array<{ name: string; seconds?: number; talkMinutes?: number; count?: number }>;
  requestersWaiting: number;
  requestersList: WorkdeskRequester[];
}

export interface WorkdeskCaptureWindowInfo {
  brtDate: string;
  brtTime: string;
  weekday: number;
  weekdayLabel: string;
  isWithinWindow: boolean;
  ruleLabel: string;
  savedToHistory: boolean;
}

export interface WorkdeskTvLiveResponse {
  live: WorkdeskLiveSnapshot;
  capture: WorkdeskCaptureWindowInfo;
}

export interface WorkdeskDailySnapshotRecord {
  snapshotDate: string;
  dayMonth: string;
  weekday: number;
  weekdayLabel: string;
  panelName: string;
  received: number;
  answered: number;
  abandoned: number;
  abandonRate: number;
  avgQueueSec: number;
  avgTalkSec: number;
  overdueAfterMin: number;
  peakQueue: number;
  maxQueueSec: number;
  ticketsToday: number;
  closedToday: number;
  chatHandoffsToday: number;
  exceededTickets: number;
  hourly: WorkdeskHourlyBucket[];
  samplesCount: number;
  firstCapturedAt: string;
  lastCapturedAt: string;
}

export interface WorkdeskOperatorHistorySummary {
  operatorKey: string;
  operatorName: string;
  activeDays: number;
  totalAnswered: number;
  avgAnsweredPerDay: number;
  totalOverdue: number;
  totalPauses: number;
  avgPausesPerDay: number;
  avgTalkSec: number;
  lastStatus: string;
}

export interface WorkdeskHourlyAvgBucket {
  hour: number;
  label: string;
  avgCount: number;
  totalCount: number;
  maxCount: number;
}

export interface WorkdeskIntradayPoint {
  capturedAt: string;
  brtHour: number;
  brtMinute: number;
  timeLabel: string;
  activeCalls: number;
  waitingCalls: number;
  talkingCalls: number;
  receivedCum: number;
  answeredCum: number;
  abandonedCum: number;
  onlineCount: number;
  freeCount: number;
  pausedCount: number;
  offlineCount: number;
  maxCurrentQueueSec: number;
}

export interface WorkdeskHistoryResponse {
  availableFrom: string | null;
  availableTo: string | null;
  selectedFrom: string | null;
  selectedTo: string | null;
  daysCount: number;
  kpis: {
    totalReceived: number;
    totalAnswered: number;
    totalAbandoned: number;
    abandonRate: number;
    avgDailyReceived: number;
    avgDailyAnswered: number;
    avgTalkSec: number;
    avgQueueSec: number;
    maxPeakQueue: number;
    maxQueueSec: number;
    totalTickets: number;
    totalClosed: number;
  };
  daily: WorkdeskDailySnapshotRecord[];
  hourlyAvg: WorkdeskHourlyAvgBucket[];
  operators: WorkdeskOperatorHistorySummary[];
  intradayDate: string | null;
  intradaySamples: WorkdeskIntradayPoint[];
  captureRule: string;
}
