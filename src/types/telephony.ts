export type TelephonyCallType = "answered" | "abandoned";
export type TelephonyAgentCategory = "cc_team" | "plantao" | "other" | "queue";
export type TelephonyFileType = "pdf" | "xlsx" | "csv";

export interface TelephonyCallRow {
  protocol: string;
  callType: TelephonyCallType;
  callAt: string; // ISO string with offset
  callDate: string; // YYYY-MM-DD
  callHour: number; // 0..23
  weekday: number; // 0=Dom .. 6=Sáb
  queueName: string;
  agentRaw: string;
  agentName: string;
  agentCategory: TelephonyAgentCategory;
  ramal: string;
  phone: string;
  durationSec: number;
  disconnectBy: string;
}

export interface TelephonyImportItem {
  id: string;
  fileName: string;
  fileType: TelephonyFileType;
  callType: "answered" | "abandoned" | "mixed";
  periodStart: string | null;
  periodEnd: string | null;
  totalRows: number;
  validRowsGe10: number;
  shortRowsLt10: number;
  insertedRows: number;
  uploadedBy: string;
  createdAt: string;
}

export interface TelephonyHourlyStat {
  hour: number;
  label: string;
  answeredTotal: number;
  abandonedTotal: number;
  answeredAvg: number;
  abandonedAvg: number;
  totalAvg: number;
  p85Total: number;
  maxTotal: number;
  abandonRate: number; // 0..100
  avgTmaSec: number;
  avgWaitSec: number;
  activeAgentsAvg: number;
  erlangNeededAvg: number;
  erlangNeededP85: number;
}

export interface TelephonyDailyStat {
  date: string; // YYYY-MM-DD
  dayMonth: string; // DD/MM
  weekday: number; // 0..6
  weekdayLabel: string;
  isWeekendOrHoliday: boolean;
  answered: number;
  abandoned: number;
  total: number;
  abandonRate: number; // 0..100
  avgTmaSec: number;
  avgWaitSec: number;
  talkHours: number;
  activeAgents: number;
}

export interface TelephonyWeekdayStat {
  weekday: number; // 1..6 (Seg..Sáb)
  label: string;
  daysCount: number;
  answeredAvg: number;
  abandonedAvg: number;
  totalAvg: number;
  abandonRate: number;
  avgTmaSec: number;
}

export interface TelephonyQueueStat {
  queueName: string;
  answered: number;
  abandoned: number;
  total: number;
  sharePct: number;
  abandonRate: number;
  avgTmaSec: number;
  avgWaitSec: number;
}

export interface TelephonyAgentStat {
  agentName: string;
  category: TelephonyAgentCategory;
  activeWeekdays: number;
  totalAnswered: number;
  weekdayAnswered: number;
  callsPerWeekday: number;
  talkHoursPerWeekday: number;
  occupancyPct: number; // % de 06h32 (ou 05h45 estagiário)
  tmaSec: number;
  medianSec: number;
  shortRamalDrops10to29: number;
  longCalls30m: number;
  missedOnRamalGe10: number;
  missedOnRamalGe20: number;
  avgMissedRingSec: number;
  maxMissedRingSec: number;
  ramalDisconnectPct: number;
}

export interface TelephonyForecastDay {
  date: string; // YYYY-MM-DD
  dayMonth: string;
  weekday: number;
  weekdayLabel: string;
  baselineTotal: number;
  trendTotal: number;
  expectedAnswered: number;
  recommendedVoiceAgents: number;
  peakHourLabel: string;
  peakHourCalls: number;
  riskLevel: "baixo" | "medio" | "alto";
}

export interface TelephonyAnalyticsResponse {
  minDurationSec: number;
  dateFrom: string | null;
  dateTo: string | null;
  availableFrom: string | null;
  availableTo: string | null;
  queues: string[];
  excludedShortAnswered: number;
  excludedShortAbandoned: number;
  kpis: {
    totalAnswered: number;
    totalAbandoned: number;
    totalCalls: number;
    abandonRate: number;
    avgTmaSec: number;
    medianTmaSec: number;
    avgWaitSec: number;
    medianWaitSec: number;
    totalTalkHours: number;
    normalWeekdaysCount: number;
    normalSaturdaysCount: number;
    avgWeekdayAnswered: number;
    avgWeekdayAbandoned: number;
    avgWeekdayTotal: number;
    avgSaturdayAnswered: number;
    avgSaturdayAbandoned: number;
    avgSaturdayTotal: number;
    avgVoiceOccupancyPct: number;
    avgCallsPerAgentDay: number;
    recontactRatePct: number;
    recontactExtraCalls: number;
    trulyLostClientsPerDay: number;
    totalMissedOnRamalGe10: number;
  };
  hourlyWeekdays: TelephonyHourlyStat[];
  hourlySaturdays: TelephonyHourlyStat[];
  daily: TelephonyDailyStat[];
  byWeekday: TelephonyWeekdayStat[];
  byQueue: TelephonyQueueStat[];
  agents: TelephonyAgentStat[];
  forecast: {
    trendMultiplier: number; // ex: 1.18 = +18% vs média histórica
    recentAvgWeekdayTotal: number;
    historicalAvgWeekdayTotal: number;
    days: TelephonyForecastDay[];
  };
  suggestedWeekdayDemand: Record<number, number>;
  suggestedSaturdayDemand: Record<number, number>;
  imports: TelephonyImportItem[];
}
