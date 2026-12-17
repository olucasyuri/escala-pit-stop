import type {
  AbsenceReasonType,
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  PauseBlock,
  TeamAbsence,
} from "@/types/schedule";

export const OPERATING_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] as const;

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAY_FULL = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];
const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

// ============================================================================
// Utilitários de Data (sem bugs de fuso horário UTC)
// ============================================================================

export function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { year: y || 2026, month: m || 1, day: d || 1 };
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDays(iso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoDate(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function getWeekday(iso: string): number {
  const { year, month, day } = parseIsoDate(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Dom .. 6=Sáb
}

export function formatBrDate(iso: string): string {
  const { year, month, day } = parseIsoDate(iso);
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
}

export function formatDayMonth(iso: string): string {
  const { month, day } = parseIsoDate(iso);
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
}

export function formatMonthTitle(year: number, month: number): string {
  return `${MONTH_NAMES[(month - 1 + 12) % 12]}/${year}`;
}

export function getTodayIso(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * Retorna a segunda-feira (YYYY-MM-DD) da semana operacional (Seg–Sáb)
 * correspondente à data informada. Aos domingos, avança para a segunda seguinte.
 */
export function getMondayOfDate(iso: string): string {
  const wd = getWeekday(iso); // 0=Dom, 1=Seg .. 6=Sáb
  if (wd === 0) return addDays(iso, 1);
  return addDays(iso, -(wd - 1));
}

export function getCurrentWeekMondayIso(): string {
  return getMondayOfDate(getTodayIso());
}

/** Índice 0..5 (Seg..Sáb) do dia atual; aos domingos retorna 0 (Seg). */
export function getTodayWeekdayIndex(referenceIso?: string): number {
  const wd = getWeekday(referenceIso ?? getTodayIso());
  return wd >= 1 && wd <= 6 ? wd - 1 : 0;
}

export function daysBetweenInclusive(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  const sUtc = Date.UTC(s.year, s.month - 1, s.day);
  const eUtc = Date.UTC(e.year, e.month - 1, e.day);
  const diff = Math.round((eUtc - sUtc) / 86400000);
  return Math.max(1, diff + 1);
}

export function daysDiff(fromIso: string, toIso: string): number {
  const f = parseIsoDate(fromIso);
  const t = parseIsoDate(toIso);
  return Math.round(
    (Date.UTC(t.year, t.month - 1, t.day) - Date.UTC(f.year, f.month - 1, f.day)) /
      86400000
  );
}

export type AbsencePhase = "ativo" | "programado" | "encerrado";

export function getAbsencePhase(absence: TeamAbsence, referenceIso: string): AbsencePhase {
  if (referenceIso < absence.startDate) return "programado";
  if (referenceIso > absence.endDate) return "encerrado";
  return "ativo";
}

export const ABSENCE_REASON_META: Record<
  AbsenceReasonType,
  { label: string; shortLabel: string; badgeClass: string; borderClass: string }
> = {
  ferias: {
    label: "Férias",
    shortLabel: "Férias",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
    borderClass: "border-l-sky-500",
  },
  atestado: {
    label: "Atestado Médico",
    shortLabel: "Atestado",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
    borderClass: "border-l-rose-500",
  },
  folga_extra: {
    label: "Folga Extra / Banco",
    shortLabel: "Folga Extra",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
    borderClass: "border-l-amber-500",
  },
  licenca: {
    label: "Licença",
    shortLabel: "Licença",
    badgeClass: "bg-purple-100 text-purple-800 border-purple-200",
    borderClass: "border-l-purple-500",
  },
  falta: {
    label: "Falta / Ausência",
    shortLabel: "Falta",
    badgeClass: "bg-slate-200 text-slate-800 border-slate-300",
    borderClass: "border-l-slate-600",
  },
  treinamento: {
    label: "Treinamento / Externo",
    shortLabel: "Treino",
    badgeClass: "bg-teal-100 text-teal-800 border-teal-200",
    borderClass: "border-l-teal-500",
  },
  outro: {
    label: "Outro Motivo",
    shortLabel: "OFF",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    borderClass: "border-l-slate-400",
  },
};

export function findAbsenceForPersonOnDate(
  personId: string,
  dateIso: string,
  absences: TeamAbsence[],
  onlyImpactingSchedule = false
): TeamAbsence | null {
  for (const ab of absences) {
    if (ab.personId !== personId) continue;
    if (onlyImpactingSchedule && !ab.impactSchedule) continue;
    if (dateIso >= ab.startDate && dateIso <= ab.endDate) {
      return ab;
    }
  }
  return null;
}

export function getDefaultCompOffMonday(saturdayIso: string): string {
  return addDays(saturdayIso, 2); // Sábado + 2 dias = Segunda-feira seguinte
}

export interface WeekDayInfo {
  date: string; // YYYY-MM-DD
  weekday: number; // 1=Seg .. 6=Sáb
  shortLabel: string; // Seg..Sáb
  fullLabel: string;
  dayMonth: string; // DD/MM
  isSaturday: boolean;
}

export function getWeekDays(mondayIso: string): WeekDayInfo[] {
  const days: WeekDayInfo[] = [];
  for (let i = 0; i < 6; i++) {
    const date = addDays(mondayIso, i);
    const wd = i + 1;
    days.push({
      date,
      weekday: wd,
      shortLabel: WEEKDAY_SHORT[wd],
      fullLabel: WEEKDAY_FULL[wd],
      dayMonth: formatDayMonth(date),
      isSaturday: wd === 6,
    });
  }
  return days;
}

export function getMonthSaturdays(year: number, month: number): string[] {
  const saturdays: string[] = [];
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCDay() === 6) {
      saturdays.push(formatIsoDate(year, month, day));
    }
  }
  return saturdays;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 };
}

// ============================================================================
// Utilitários de Horário
// ============================================================================

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function computeEndTime(startTime: string, durationMinutes: number): string {
  return minutesToTime(timeToMinutes(startTime) + durationMinutes);
}

export function formatMinutesAsHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${String(h).padStart(2, "0")}h${String(m).padStart(2, "0")}`;
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

// ============================================================================
// Resolução de Turnos & Pausas 10-20-10
// ============================================================================

export function buildShiftMap(shifts: CallCenterShift[]): Map<string, CallCenterShift> {
  const map = new Map<string, CallCenterShift>();
  for (const s of shifts) {
    map.set(`${s.agentId}__${s.shiftDate}`, s);
  }
  return map;
}

export function resolveAgentShiftForDate(
  agent: CallCenterAgent,
  dateIso: string,
  weekday: number,
  shiftMap: Map<string, CallCenterShift>
): CallCenterShift {
  const existing = shiftMap.get(`${agent.id}__${dateIso}`);
  if (existing) return existing;

  const isOff = agent.defaultOffWeekday === weekday;
  return {
    id: `${agent.id}__${dateIso}`,
    agentId: agent.id,
    shiftDate: dateIso,
    isOff,
    startTime: isOff ? null : weekday === 6 ? agent.saturdayStart : agent.defaultStart,
    endTime: isOff ? null : weekday === 6 ? agent.saturdayEnd : agent.defaultEnd,
    customPauses: null,
  };
}

export interface AbsolutePauseWindow {
  label: string;
  startMin: number;
  endMin: number;
  startLabel: string;
  endLabel: string;
  durationMinutes: number;
}

export function getAbsolutePauseWindows(
  startMin: number,
  endMin: number,
  pauses: PauseBlock[]
): AbsolutePauseWindow[] {
  const result: AbsolutePauseWindow[] = [];
  for (const p of pauses) {
    const pStart = Math.max(startMin, startMin + p.startMinuteOffset);
    const pEnd = Math.min(endMin, pStart + p.durationMinutes);
    if (pEnd > pStart) {
      result.push({
        label: p.label,
        startMin: pStart,
        endMin: pEnd,
        startLabel: minutesToTime(pStart),
        endLabel: minutesToTime(pEnd),
        durationMinutes: pEnd - pStart,
      });
    }
  }
  return result;
}

// ============================================================================
// Motor Analítico de Capacidade (Hora a Hora, Dia e Semana)
// ============================================================================

export interface HourlyCapacitySlot {
  hour: number;
  label: string;
  rangeLabel: string;
  agentsAtHalfHour: number;
  attendingAtHalfHour: number;
  agentsInPause: number;
  totalScheduledMinutes: number;
  totalPauseMinutes: number;
  totalEffectiveMinutes: number;
  fteEffective: number;
  grossCallsCapacity: number;
  netCallsCapacity: number;
  pauseLossCalls: number;
  demandCalls: number;
  balanceCalls: number;
  requiredAgents: number;
  balanceAgents: number;
}

export interface AgentTimelineRow {
  agent: CallCenterAgent;
  shift: CallCenterShift;
  startMin: number;
  endMin: number;
  pauses: AbsolutePauseWindow[];
  totalShiftMinutes: number;
  totalPauseMinutes: number;
  effectiveMinutes: number;
  dailyCallsCapacity: number;
}

export interface DayCapacityReport {
  date: string;
  weekday: number;
  shortLabel: string;
  fullLabel: string;
  dayMonth: string;
  isSaturday: boolean;
  scheduledCount: number;
  voiceScheduledCount: number;
  nonVoiceScheduledCount: number;
  offCount: number;
  absenceOffCount: number;
  hourly: HourlyCapacitySlot[];
  timeline: AgentTimelineRow[];
  totalGrossCalls: number;
  totalNetCalls: number;
  totalPauseLossCalls: number;
  totalDemandCalls: number;
  totalBalanceCalls: number;
  peakSlot: HourlyCapacitySlot;
  worstDeficitSlot: HourlyCapacitySlot | null;
  totalEffectiveHours: number;
}

export function computeDayCapacity(
  agents: CallCenterAgent[],
  dayInfo: WeekDayInfo,
  shiftMap: Map<string, CallCenterShift>,
  settings: AnalyticsSettings,
  absences: TeamAbsence[] = []
): DayCapacityReport {
  const activeAgents = agents.filter((a) => a.active);
  const tma = Math.max(1, settings.tmaMinutes || 10);
  const occupancy = Math.min(1, Math.max(0.3, settings.occupancyRate || 1));
  const demandMap = dayInfo.isSaturday ? settings.saturdayHourlyDemand : settings.hourlyDemand;

  const timeline: AgentTimelineRow[] = [];
  let offCount = 0;
  let absenceOffCount = 0;

  for (const agent of activeAgents) {
    const activeAbsence = findAbsenceForPersonOnDate(
      agent.id,
      dayInfo.date,
      absences,
      true
    );
    if (activeAbsence) {
      offCount++;
      absenceOffCount++;
      continue;
    }

    const shift = resolveAgentShiftForDate(agent, dayInfo.date, dayInfo.weekday, shiftMap);
    if (shift.isOff || !shift.startTime || !shift.endTime) {
      offCount++;
      continue;
    }

    const startMin = timeToMinutes(shift.startTime);
    const endMin = timeToMinutes(shift.endTime);
    if (endMin <= startMin) {
      offCount++;
      continue;
    }

    const pauseSource =
      shift.customPauses && shift.customPauses.length > 0
        ? shift.customPauses
        : dayInfo.isSaturday && agent.saturdayPauses && agent.saturdayPauses.length > 0
          ? agent.saturdayPauses
          : agent.pauses;
    const pauses = getAbsolutePauseWindows(startMin, endMin, pauseSource);
    const totalShiftMinutes = endMin - startMin;
    const totalPauseMinutes = pauses.reduce((acc, p) => acc + p.durationMinutes, 0);
    const inVoice = agent.countsForVoice !== false;
    const effectiveMinutes = inVoice
      ? Math.max(0, totalShiftMinutes - (settings.discountPauses ? totalPauseMinutes : 0)) *
        occupancy
      : 0;

    timeline.push({
      agent,
      shift,
      startMin,
      endMin,
      pauses,
      totalShiftMinutes,
      totalPauseMinutes,
      effectiveMinutes,
      dailyCallsCapacity: inVoice ? effectiveMinutes / tma : 0,
    });
  }

  // Ordena em cascata cronológica: entrada -> saída -> 1ª pausa -> nome
  timeline.sort((a, b) => {
    if (a.startMin !== b.startMin) return a.startMin - b.startMin;
    if (a.endMin !== b.endMin) return a.endMin - b.endMin;
    const aFirstPause = a.pauses[0]?.startMin ?? Number.MAX_SAFE_INTEGER;
    const bFirstPause = b.pauses[0]?.startMin ?? Number.MAX_SAFE_INTEGER;
    if (aFirstPause !== bFirstPause) return aFirstPause - bFirstPause;
    return a.agent.name.localeCompare(b.agent.name, "pt-BR");
  });

  const hourly: HourlyCapacitySlot[] = OPERATING_HOURS.map((hour) => {
    const hStart = hour * 60;
    const hEnd = (hour + 1) * 60;
    const halfMark = hStart + 30;

    let agentsAtHalfHour = 0;
    let attendingAtHalfHour = 0;
    let agentsInPause = 0;
    let totalScheduledMinutes = 0;
    let totalPauseMinutes = 0;

    for (const row of timeline) {
      if (row.agent.countsForVoice === false) continue;
      const schedOv = overlapMinutes(row.startMin, row.endMin, hStart, hEnd);
      if (schedOv <= 0) continue;

      totalScheduledMinutes += schedOv;

      let pauseOv = 0;
      let pausedAtHalf = false;
      for (const p of row.pauses) {
        const ov = overlapMinutes(p.startMin, p.endMin, hStart, hEnd);
        pauseOv += ov;
        if (halfMark >= p.startMin && halfMark < p.endMin) {
          pausedAtHalf = true;
        }
      }

      if (pauseOv > 0) agentsInPause++;
      totalPauseMinutes += Math.min(schedOv, pauseOv);

      if (halfMark >= row.startMin && halfMark < row.endMin) {
        agentsAtHalfHour++;
        if (!settings.discountPauses || !pausedAtHalf) {
          attendingAtHalfHour++;
        }
      }
    }

    const totalEffectiveMinutes =
      Math.max(0, totalScheduledMinutes - (settings.discountPauses ? totalPauseMinutes : 0)) *
      occupancy;
    const grossCallsCapacity = totalScheduledMinutes / tma;
    const netCallsCapacity = totalEffectiveMinutes / tma;
    const pauseLossCalls = Math.max(0, grossCallsCapacity - netCallsCapacity);
    const demandCalls = Number(demandMap[hour] ?? 0);
    const balanceCalls = netCallsCapacity - demandCalls;
    const requiredAgents = demandCalls > 0 ? (demandCalls * tma) / 60 : 0;
    const fteEffective = totalEffectiveMinutes / 60;
    const balanceAgents = fteEffective - requiredAgents;

    return {
      hour,
      label: `${String(hour).padStart(2, "0")}h`,
      rangeLabel: `${String(hour).padStart(2, "0")}:00–${String(hour + 1).padStart(2, "0")}:00`,
      agentsAtHalfHour,
      attendingAtHalfHour,
      agentsInPause,
      totalScheduledMinutes,
      totalPauseMinutes,
      totalEffectiveMinutes,
      fteEffective,
      grossCallsCapacity,
      netCallsCapacity,
      pauseLossCalls,
      demandCalls,
      balanceCalls,
      requiredAgents,
      balanceAgents,
    };
  });

  const totalGrossCalls = hourly.reduce((acc, s) => acc + s.grossCallsCapacity, 0);
  const totalNetCalls = hourly.reduce((acc, s) => acc + s.netCallsCapacity, 0);
  const totalPauseLossCalls = hourly.reduce((acc, s) => acc + s.pauseLossCalls, 0);
  const totalDemandCalls = hourly.reduce((acc, s) => acc + s.demandCalls, 0);
  const totalBalanceCalls = totalNetCalls - totalDemandCalls;
  const totalEffectiveHours =
    hourly.reduce((acc, s) => acc + s.totalEffectiveMinutes, 0) / 60;

  let peakSlot = hourly[0];
  let worstDeficitSlot: HourlyCapacitySlot | null = null;

  for (const slot of hourly) {
    if (slot.netCallsCapacity > peakSlot.netCallsCapacity) {
      peakSlot = slot;
    }
    if (
      slot.demandCalls > 0 &&
      slot.balanceCalls < 0 &&
      (!worstDeficitSlot || slot.balanceCalls < worstDeficitSlot.balanceCalls)
    ) {
      worstDeficitSlot = slot;
    }
  }

  const voiceScheduledCount = timeline.filter((r) => r.agent.countsForVoice !== false).length;
  const nonVoiceScheduledCount = timeline.length - voiceScheduledCount;

  return {
    date: dayInfo.date,
    weekday: dayInfo.weekday,
    shortLabel: dayInfo.shortLabel,
    fullLabel: dayInfo.fullLabel,
    dayMonth: dayInfo.dayMonth,
    isSaturday: dayInfo.isSaturday,
    scheduledCount: timeline.length,
    voiceScheduledCount,
    nonVoiceScheduledCount,
    offCount,
    absenceOffCount,
    hourly,
    timeline,
    totalGrossCalls,
    totalNetCalls,
    totalPauseLossCalls,
    totalDemandCalls,
    totalBalanceCalls,
    peakSlot,
    worstDeficitSlot,
    totalEffectiveHours,
  };
}

export interface WeekAnalyticsSummary {
  weekMonday: string;
  days: DayCapacityReport[];
  totalWeeklyNetCalls: number;
  totalWeeklyGrossCalls: number;
  totalWeeklyPauseLossCalls: number;
  totalWeeklyDemandCalls: number;
  avgWeekdayNetCalls: number;
  saturdayNetCalls: number;
  peakHourlyCalls: { dayLabel: string; hourLabel: string; calls: number; agents: number };
  compliant5x2Count: number;
  activeAgentsCount: number;
  deficitHoursCount: number;
  agentWeeklyWorkdays: Record<string, number>;
}

export function computeWeekAnalytics(
  agents: CallCenterAgent[],
  weekMonday: string,
  shifts: CallCenterShift[],
  settings: AnalyticsSettings,
  absences: TeamAbsence[] = []
): WeekAnalyticsSummary {
  const activeAgents = agents.filter((a) => a.active);
  const weekDays = getWeekDays(weekMonday);
  const shiftMap = buildShiftMap(shifts);

  const days = weekDays.map((d) =>
    computeDayCapacity(activeAgents, d, shiftMap, settings, absences)
  );

  const agentWeeklyWorkdays: Record<string, number> = {};
  for (const agent of activeAgents) {
    let count = 0;
    for (const d of weekDays) {
      const hasAbsence = Boolean(
        findAbsenceForPersonOnDate(agent.id, d.date, absences, true)
      );
      if (hasAbsence) continue;
      const sh = resolveAgentShiftForDate(agent, d.date, d.weekday, shiftMap);
      if (!sh.isOff) count++;
    }
    agentWeeklyWorkdays[agent.id] = count;
  }

  const compliant5x2Count = activeAgents.filter((a) => agentWeeklyWorkdays[a.id] === 5).length;

  const totalWeeklyNetCalls = days.reduce((acc, d) => acc + d.totalNetCalls, 0);
  const totalWeeklyGrossCalls = days.reduce((acc, d) => acc + d.totalGrossCalls, 0);
  const totalWeeklyPauseLossCalls = days.reduce((acc, d) => acc + d.totalPauseLossCalls, 0);
  const totalWeeklyDemandCalls = days.reduce((acc, d) => acc + d.totalDemandCalls, 0);

  const weekdaysOnly = days.filter((d) => !d.isSaturday);
  const avgWeekdayNetCalls =
    weekdaysOnly.length > 0
      ? weekdaysOnly.reduce((acc, d) => acc + d.totalNetCalls, 0) / weekdaysOnly.length
      : 0;
  const saturdayReport = days.find((d) => d.isSaturday);
  const saturdayNetCalls = saturdayReport ? saturdayReport.totalNetCalls : 0;

  let peakHourlyCalls = { dayLabel: "Seg", hourLabel: "12h", calls: 0, agents: 0 };
  let deficitHoursCount = 0;

  for (const d of days) {
    for (const slot of d.hourly) {
      if (slot.netCallsCapacity > peakHourlyCalls.calls) {
        peakHourlyCalls = {
          dayLabel: d.shortLabel,
          hourLabel: slot.label,
          calls: slot.netCallsCapacity,
          agents: slot.attendingAtHalfHour,
        };
      }
      if (slot.demandCalls > 0 && slot.balanceCalls < -0.1) {
        deficitHoursCount++;
      }
    }
  }

  return {
    weekMonday,
    days,
    totalWeeklyNetCalls,
    totalWeeklyGrossCalls,
    totalWeeklyPauseLossCalls,
    totalWeeklyDemandCalls,
    avgWeekdayNetCalls,
    saturdayNetCalls,
    peakHourlyCalls,
    compliant5x2Count,
    activeAgentsCount: activeAgents.length,
    deficitHoursCount,
    agentWeeklyWorkdays,
  };
}

// ============================================================================
// Motor Analítico do Control Desk (Sábados + Folgas Compensatórias)
// ============================================================================

export interface ControlDeskCompOffEntry {
  member: ControlDeskMember;
  saturdaysWorked: string[];
  compOffDates: string[];
}

export interface ControlDeskMonthSummary {
  year: number;
  month: number;
  title: string;
  saturdays: string[];
  uncoveredSaturdays: string[];
  multiCoveredSaturdays: string[];
  compOffByMember: ControlDeskCompOffEntry[];
  compOffConflicts: { date: string; memberNames: string[] }[];
  totalSaturdaysScheduled: number;
}

export function computeControlDeskMonthSummary(
  members: ControlDeskMember[],
  shifts: ControlDeskSaturdayShift[],
  year: number,
  month: number
): ControlDeskMonthSummary {
  const activeMembers = members.filter((m) => m.active);
  const saturdays = getMonthSaturdays(year, month);
  const shiftMap = new Map<string, ControlDeskSaturdayShift>();
  for (const s of shifts) {
    shiftMap.set(`${s.memberId}__${s.saturdayDate}`, s);
  }

  const uncoveredSaturdays: string[] = [];
  const multiCoveredSaturdays: string[] = [];
  let totalSaturdaysScheduled = 0;

  for (const sat of saturdays) {
    let workingCount = 0;
    for (const m of activeMembers) {
      const sh = shiftMap.get(`${m.id}__${sat}`);
      if (sh?.works) workingCount++;
    }
    totalSaturdaysScheduled += workingCount;
    if (workingCount === 0) uncoveredSaturdays.push(sat);
    if (workingCount > 1) multiCoveredSaturdays.push(sat);
  }

  const compOffByDate = new Map<string, string[]>();
  const compOffByMember: ControlDeskCompOffEntry[] = [];

  for (const m of activeMembers) {
    const saturdaysWorked: string[] = [];
    const compOffDates: string[] = [];
    for (const sat of saturdays) {
      const sh = shiftMap.get(`${m.id}__${sat}`);
      if (sh?.works) {
        saturdaysWorked.push(sat);
        const off = sh.compOffDate || getDefaultCompOffMonday(sat);
        compOffDates.push(off);
        const existing = compOffByDate.get(off) || [];
        existing.push(m.name);
        compOffByDate.set(off, existing);
      }
    }
    if (saturdaysWorked.length > 0) {
      compOffByMember.push({ member: m, saturdaysWorked, compOffDates });
    }
  }

  const compOffConflicts: { date: string; memberNames: string[] }[] = [];
  for (const [date, memberNames] of Array.from(compOffByDate.entries())) {
    if (memberNames.length > 1) {
      compOffConflicts.push({ date, memberNames });
    }
  }

  return {
    year,
    month,
    title: formatMonthTitle(year, month),
    saturdays,
    uncoveredSaturdays,
    multiCoveredSaturdays,
    compOffByMember,
    compOffConflicts,
    totalSaturdaysScheduled,
  };
}
