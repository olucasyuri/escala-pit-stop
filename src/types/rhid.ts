export interface RhidPunch {
  time: string; // "HH:MM"
  dateTime: string;
  registerType: string; // "O" = Original, "M" = Manual, "I" = Inserido/Previsto
  isProjected: boolean;
  reason: string | null;
}

export interface RhidDayRecord {
  date: string; // "YYYY-MM-DD"
  scheduleLabel: string;
  realPunches: RhidPunch[];
  projectedPunches: RhidPunch[];
  workedMinutes: number;
  lateEntryMinutes: number;
  absenceDelayMinutes: number;
  extraMinutes: number;
  bhDailyMinutes: number;
  bhAdjustmentMinutes: number;
  bhBalanceMinutes: number;
  isDayOff: boolean;
  isFullAbsence: boolean;
  hasPending: boolean;
  alertTooltip: string | null;
}

export interface RhidEmployeeSummary {
  id: number;
  name: string;
  registration: string;
  departmentId: number | null;
  selectedDate: string;
  isTodaySelected: boolean;
  scheduleLabel: string;
  realPunches: RhidPunch[];
  firstPunch: string | null;
  lastPunch: string | null;
  punchesCount: number;
  oddPunchesAlert: boolean;
  workedMinutes: number;
  lateEntryMinutes: number;
  absenceDelayMinutes: number;
  extraMinutes: number;
  bhConsolidatedMinutes: number; // Saldo consolidado (último dia fechado se hoje em andamento)
  bhConsolidatedDate: string;
  bhLiveDayMinutes: number; // Saldo parcial no dia selecionado
  bhDailyCredDebMinutes: number; // Crédito/débito no dia selecionado (ou último dia fechado)
  isDayOff: boolean;
  isFullAbsence: boolean;
  hasPending: boolean;
  alertTooltip: string | null;
  statusTag:
    | "trabalhando"
    | "concluido"
    | "atraso"
    | "pendencia"
    | "folga"
    | "falta"
    | "sem_batida";
}

export interface RhidOverviewResponse {
  selectedDate: string;
  todayIso: string;
  syncedAt: string;
  totalActive: number;
  punchedCount: number;
  positiveBhCount: number;
  negativeBhCount: number;
  pendingCount: number;
  employees: RhidEmployeeSummary[];
}

export interface RhidDetailResponse {
  personId: number;
  personName: string;
  startDate: string;
  endDate: string;
  syncedAt: string;
  latestConsolidatedBhMinutes: number;
  totalWorkedMinutes: number;
  totalExtraMinutes: number;
  totalDelayMinutes: number;
  days: RhidDayRecord[];
}

export function formatSignedMinutes(minutes: number): string {
  const rounded = Math.round(minutes || 0);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${String(h).padStart(2, "0")}h${String(m).padStart(2, "0")}`;
}

export function formatUnsignedMinutes(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${String(h).padStart(2, "0")}h${String(m).padStart(2, "0")}`;
}
