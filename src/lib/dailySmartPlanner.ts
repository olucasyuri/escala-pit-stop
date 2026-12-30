import {
  ABSENCE_REASON_META,
  OPERATING_HOURS,
  buildShiftMap,
  computeEndTime,
  daysBetweenInclusive,
  formatBrDate,
  formatDayMonth,
  formatIsoDate,
  formatMonthTitle,
  getWeekDays,
  getWeekday,
  minutesToTime,
  resolveAgentShiftForDate,
  timeToMinutes,
  type WeekDayInfo,
} from "@/lib/scheduleEngine";
import {
  COLLEGE_MAX_1820,
  FIXED_CLOSERS_1820,
  FIXED_CLOSERS_19,
  FIXED_CURRENT_SCHEDULE,
  FIXED_CUSTOM_WEEKDAY_STARTS,
  matchTelephonyStatForAgent,
  measurePauseStats,
  normalizeAgentNameKey,
  solveNr17ZeroCollisionPauses,
} from "@/lib/scheduleOptimizer";
import type {
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  PauseBlock,
  SpecialDateItem,
  TeamAbsence,
} from "@/types/schedule";
import type { TelephonyAnalyticsResponse } from "@/types/telephony";
import type {
  WorkdeskHistoryResponse,
  WorkdeskOperatorHistorySummary,
} from "@/types/workdesk";

export type PerformanceTier = "alto" | "medio" | "desenvolvimento";

export interface AgentPerformanceProfile {
  callsPerDay: number;
  tmaSec: number;
  occupancyPct: number;
  avgPausesPerDay: number;
  missedOnRamalGe20: number;
  throughputFactor: number;
  tier: PerformanceTier;
  sourceLabel: string;
}

export interface DailySmartOffAgent {
  agentId: string;
  agentName: string;
  period: CallCenterAgent["period"];
  reasonLabel: string;
}

export interface DailySmartAgentItem {
  agentId: string;
  agentName: string;
  period: CallCenterAgent["period"];
  dailyMinutes: number;
  performance: AgentPerformanceProfile;
  currentStart: string;
  currentEnd: string;
  suggestedStart: string;
  suggestedEnd: string;
  changedArrival: boolean;
  suggestedPauses: PauseBlock[];
  p1Label: string;
  lancheLabel: string;
  p2Label: string;
  pausesSummary: string;
  constraintTag?: string;
  reason: string;
}

export interface DailySmartHourlyPoint {
  hour: number;
  label: string;
  demand: number;
  currentOnline: number;
  suggestedOnline: number;
  currentWeightedCap: number;
  suggestedWeightedCap: number;
  pausesInHour: number;
  isPeak: boolean;
}

export interface DailySmartPlan {
  date: string;
  dayMonth: string;
  shortLabel: string;
  fullLabel: string;
  weekday: number;
  isSaturday: boolean;
  isHoliday: boolean;
  holidayTitle: string | null;
  workingCount: number;
  offCount: number;
  nonVoiceWorkingNames: string[];
  offAgents: DailySmartOffAgent[];
  items: DailySmartAgentItem[];
  hourly: DailySmartHourlyPoint[];
  metrics: {
    nr17Compliant: boolean;
    overlapMinutesAllDay: number;
    maxSimultaneousAllDay: number;
    changedArrivalsCount: number;
    totalSuggestedCapacity: number;
    totalDemand: number;
    openers07Count: number;
    closers19Count: number;
    currentDeficitHours: number;
    suggestedDeficitHours: number;
  };
}

export interface WeeklySmartPlan {
  weekMonday: string;
  days: DailySmartPlan[];
  profilesByAgentId: Record<string, AgentPerformanceProfile>;
}

export interface MonthlyVacationImpact {
  absenceId: string;
  personId: string;
  personName: string;
  sector: "call_center" | "control_desk";
  countsForVoice: boolean;
  startDate: string;
  endDate: string;
  overlapDaysInMonth: number;
}

export interface MonthlyAgentSummary {
  agentId: string;
  agentName: string;
  period: CallCenterAgent["period"];
  dailyMinutes: number;
  performance: AgentPerformanceProfile;
  workingDaysCount: number;
  weekdayWorkingDays: number;
  saturdayWorkingDays: number;
  vacationDaysInMonth: number;
  vacationRangeLabel: string | null;
  isFullMonthVacation: boolean;
  defaultOffWeekdayLabel: string;
  currentWeekdayStart: string;
  currentWeekdayEnd: string;
  recommendedWeekdayStart: string;
  recommendedWeekdayEnd: string;
  changedWeekdayArrival: boolean;
  recommendedPauses: PauseBlock[];
  p1Label: string;
  lancheLabel: string;
  p2Label: string;
  recommendedSaturdayStart: string | null;
  recommendedSaturdayEnd: string | null;
  constraintTag?: string;
  monthNote: string;
}

export interface MonthlySmartPlan {
  year: number;
  month: number; // 1..12
  monthLabel: string;
  startDate: string;
  endDate: string;
  days: DailySmartPlan[];
  vacationsInMonth: MonthlyVacationImpact[];
  agentSummaries: MonthlyAgentSummary[];
  profilesByAgentId: Record<string, AgentPerformanceProfile>;
  metrics: {
    operatingDaysCount: number;
    holidayDaysCount: number;
    activeVoiceAgentsInMonth: number;
    vacationVoiceAgentsCount: number;
    avgDailyWorkingVoice: number;
    totalMonthlyCapacity: number;
    totalMonthlyDemand: number;
    weekdayZeroOverlapDays: number;
    totalWeekdayOperatingDays: number;
    nr17AllCompliant: boolean;
    basePatternOverlapMinutes: number;
    basePatternMaxSimultaneous: number;
    basePatternNr17Compliant: boolean;
    changedArrivalsAgentsCount: number;
  };
}

const MORNING_CANDIDATES = ["07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "09:48"];
const PRIORITY_WEEKDAY_PEAKS = new Set([8, 9, 15, 16]);
const AFTERNOON_MID_CANDIDATES = ["10:30", "10:48"];
const INTERN_CANDIDATES = ["07:00", "07:30", "08:00"];

const WEEKDAY_SHORT_BY_IDX: Record<number, string> = {
  0: "Dom",
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
  6: "Sáb",
};

const WEEKDAY_FULL_BY_IDX: Record<number, string> = {
  0: "Domingo",
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function matchWorkdeskOperator(
  agentName: string,
  history: WorkdeskHistoryResponse | null
): WorkdeskOperatorHistorySummary | null {
  if (!history || history.operators.length === 0) return null;
  const target = normalizeAgentNameKey(agentName);
  if (!target) return null;

  for (const op of history.operators) {
    const key = normalizeAgentNameKey(op.operatorName || op.operatorKey);
    if (key === target || key.includes(target) || target.includes(key)) {
      return op;
    }
  }
  return null;
}

/**
 * Resolve ausência efetiva para um agente em uma data:
 * - Bloqueia a escala apenas quando `impactSchedule === true` (férias vendidas com `impactSchedule === false` não bloqueiam)
 * - Em caso de sobreposição, férias com impacto têm prioridade sobre outros motivos
 * - Busca por `personId` com fallback por nome normalizado dentro de `call_center`
 */
function findEffectiveAbsenceForAgent(
  agent: CallCenterAgent,
  dateIso: string,
  absences: TeamAbsence[]
): TeamAbsence | null {
  const agentKey = normalizeAgentNameKey(agent.name);
  let nameMatch: TeamAbsence | null = null;

  for (const ab of absences) {
    if (dateIso < ab.startDate || dateIso > ab.endDate) continue;
    if (!ab.impactSchedule) continue;
    const isVacation = ab.reasonType === "ferias";

    if (ab.personId === agent.id) {
      if (isVacation) return ab;
      if (!nameMatch) nameMatch = ab;
      continue;
    }

    if (
      ab.sector === "call_center" &&
      agentKey &&
      normalizeAgentNameKey(ab.personName) === agentKey
    ) {
      if (isVacation) return ab;
      if (!nameMatch) nameMatch = ab;
    }
  }

  return nameMatch;
}

function findHolidayForDate(
  dateIso: string,
  specialDates: SpecialDateItem[]
): string | null {
  for (const sd of specialDates) {
    if (sd.dateIso === dateIso && sd.kind === "feriado") {
      return sd.title || "Feriado";
    }
  }
  if (dateIso.endsWith("-01-01")) {
    return "Confraternização Universal (Feriado)";
  }
  return null;
}

export function buildAgentPerformanceProfiles(
  agents: CallCenterAgent[],
  telephony: TelephonyAnalyticsResponse | null,
  workdeskHistory: WorkdeskHistoryResponse | null,
  tmaMinutes = 10
): Record<string, AgentPerformanceProfile> {
  const voiceAgents = agents.filter((a) => a.active && a.countsForVoice !== false);
  const rawList: Array<{
    agentId: string;
    callsPerDay: number;
    tmaSec: number;
    occupancyPct: number;
    avgPausesPerDay: number;
    missedOnRamalGe20: number;
    sourceLabel: string;
  }> = [];

  for (const ag of voiceAgents) {
    const baseStat = matchTelephonyStatForAgent(ag.name, telephony);
    const wdOp = matchWorkdeskOperator(ag.name, workdeskHistory);

    const hasBase = Boolean(baseStat && baseStat.activeWeekdays > 0);
    const hasWd = Boolean(wdOp && wdOp.activeDays > 0);

    let callsPerDay = 12.5;
    let tmaSec = tmaMinutes * 60;
    let occupancyPct = 35;
    let avgPausesPerDay = 3.0;
    const missedOnRamalGe20 = baseStat?.missedOnRamalGe20 ?? 0;
    let sourceLabel = "Estimado";

    if (wdOp && wdOp.activeDays >= 5) {
      callsPerDay = wdOp.avgAnsweredPerDay;
      tmaSec = wdOp.avgTalkSec > 0 ? wdOp.avgTalkSec : hasBase ? baseStat!.tmaSec : tmaMinutes * 60;
      avgPausesPerDay = wdOp.avgPausesPerDay;
      const effectiveMin = ag.dailyMinutes <= 360 ? 345 : 392;
      occupancyPct = clamp(((callsPerDay * tmaSec) / 60 / effectiveMin) * 100, 5, 95);
      sourceLabel = `Workdesk (${wdOp.activeDays}d)`;
    } else if (hasWd && wdOp && wdOp.activeDays >= 2 && hasBase && baseStat) {
      callsPerDay = wdOp.avgAnsweredPerDay * 0.6 + baseStat.callsPerWeekday * 0.4;
      tmaSec =
        wdOp.avgTalkSec > 0
          ? Math.round(wdOp.avgTalkSec * 0.6 + baseStat.tmaSec * 0.4)
          : baseStat.tmaSec;
      occupancyPct = baseStat.occupancyPct;
      avgPausesPerDay = wdOp.avgPausesPerDay;
      sourceLabel = `Workdesk (${wdOp.activeDays}d) + Central`;
    } else if (hasBase && baseStat) {
      callsPerDay = baseStat.callsPerWeekday;
      tmaSec = baseStat.tmaSec;
      occupancyPct = baseStat.occupancyPct;
      avgPausesPerDay = hasWd && wdOp ? wdOp.avgPausesPerDay : 3.0;
      sourceLabel = hasWd && wdOp ? `Central + WD (${wdOp.activeDays}d)` : "Central (Histórico)";
    } else if (hasWd && wdOp) {
      callsPerDay = wdOp.avgAnsweredPerDay;
      tmaSec = wdOp.avgTalkSec > 0 ? wdOp.avgTalkSec : tmaMinutes * 60;
      avgPausesPerDay = wdOp.avgPausesPerDay;
      const effectiveMin = ag.dailyMinutes <= 360 ? 345 : 392;
      occupancyPct = clamp(((callsPerDay * tmaSec) / 60 / effectiveMin) * 100, 5, 95);
      sourceLabel = `Workdesk (${wdOp.activeDays}d)`;
    }

    rawList.push({
      agentId: ag.id,
      callsPerDay: Number(callsPerDay.toFixed(1)),
      tmaSec: Math.round(tmaSec),
      occupancyPct: Number(occupancyPct.toFixed(1)),
      avgPausesPerDay: Number(avgPausesPerDay.toFixed(1)),
      missedOnRamalGe20,
      sourceLabel,
    });
  }

  const teamAvg =
    rawList.length > 0
      ? rawList.reduce((acc, r) => acc + r.callsPerDay, 0) / rawList.length
      : 12.5;
  const safeAvg = Math.max(1, teamAvg);

  const result: Record<string, AgentPerformanceProfile> = {};
  for (const r of rawList) {
    const throughputFactor = Number(clamp(r.callsPerDay / safeAvg, 0.7, 1.3).toFixed(2));
    let tier: PerformanceTier = "medio";
    if ((r.callsPerDay >= 14.0 && r.avgPausesPerDay <= 7.0) || throughputFactor >= 1.08) {
      tier = "alto";
    } else if (
      r.callsPerDay < 11.8 ||
      r.missedOnRamalGe20 >= 5 ||
      r.avgPausesPerDay >= 8.0
    ) {
      tier = "desenvolvimento";
    }

    result[r.agentId] = {
      callsPerDay: r.callsPerDay,
      tmaSec: r.tmaSec,
      occupancyPct: r.occupancyPct,
      avgPausesPerDay: r.avgPausesPerDay,
      missedOnRamalGe20: r.missedOnRamalGe20,
      throughputFactor,
      tier,
      sourceLabel: r.sourceLabel,
    };
  }

  return result;
}

function buildDemandCurveForDay(
  isSaturday: boolean,
  settings: AnalyticsSettings,
  telephony: TelephonyAnalyticsResponse | null,
  workdeskHistory: WorkdeskHistoryResponse | null = null
): { demandByHour: Record<number, number>; peakHours: Set<number>; hourlyWeights: Record<number, number> } {
  const demandByHour: Record<number, number> = {};
  const peakHours = new Set<number>();
  const hourlyWeights: Record<number, number> = {};

  const telList = telephony
    ? isSaturday
      ? telephony.hourlySaturdays
      : telephony.hourlyWeekdays
    : null;
  const hasWdHourly =
    !isSaturday &&
    Boolean(workdeskHistory && workdeskHistory.daysCount >= 1 && workdeskHistory.hourlyAvg.length > 0);

  for (const h of OPERATING_HOURS) {
    const telSlot = telList?.find((x) => x.hour === h);
    const wdSlot = hasWdHourly
      ? workdeskHistory?.hourlyAvg.find((x) => x.hour === h)
      : undefined;
    const settingsVal = isSaturday
      ? settings.saturdayHourlyDemand[h] ?? 0
      : settings.hourlyDemand[h] ?? 0;

    const dem =
      wdSlot && h >= 7 && h <= 18 && wdSlot.avgCount > 0
        ? wdSlot.avgCount
        : telSlot
          ? telSlot.totalAvg
          : settingsVal;
    const abd = telSlot?.abandonRate ?? 0;
    demandByHour[h] = Number(dem.toFixed(1));

    const isPeak = isSaturday
      ? h >= 9 && h <= 12 && (dem >= 10 || abd >= 15)
      : PRIORITY_WEEKDAY_PEAKS.has(h) || (h >= 8 && h <= 17 && (dem >= 24 || abd >= 17));

    if (isPeak) {
      peakHours.add(h);
    }

    if (isSaturday) {
      if (isPeak) {
        hourlyWeights[h] = 18;
      } else if (dem < 1) {
        hourlyWeights[h] = 0.5;
      } else if (abd < 7 && dem < 8) {
        hourlyWeights[h] = 1;
      } else {
        hourlyWeights[h] = 5;
      }
    } else {
      // Pesos suaves nos super-picos reais da TV (08h, 09h, 15h e 16h)
      // mantendo 0 min de choque NR-17 nas janelas calmas/moderadas
      if (h === 16) {
        hourlyWeights[h] = 55;
      } else if (h === 15) {
        hourlyWeights[h] = 45;
      } else if (h === 8 || h === 9) {
        hourlyWeights[h] = 35;
      } else if (h === 12 || h === 13 || h === 18) {
        hourlyWeights[h] = 1;
      } else if (dem < 1) {
        hourlyWeights[h] = 0.5;
      } else {
        hourlyWeights[h] = 3;
      }
    }
  }

  if (peakHours.size === 0) {
    if (isSaturday) {
      peakHours.add(9);
      peakHours.add(10);
      peakHours.add(11);
    } else {
      peakHours.add(8);
      peakHours.add(9);
      peakHours.add(15);
      peakHours.add(16);
    }
  }

  return { demandByHour, peakHours, hourlyWeights };
}

function formatPauseRange(startHHMM: string, pause: PauseBlock): string {
  const s = timeToMinutes(startHHMM) + pause.startMinuteOffset;
  return `${minutesToTime(s)}–${minutesToTime(s + pause.durationMinutes)}`;
}

function computePauseLabels(
  agent: Pick<CallCenterAgent, "period" | "dailyMinutes">,
  startHHMM: string,
  pauses: PauseBlock[]
): { p1Label: string; lancheLabel: string; p2Label: string; pausesSummary: string } {
  let p1Label = "—";
  let lancheLabel = "—";
  let p2Label = "—";

  if (agent.period === "estagiário" || agent.dailyMinutes <= 360) {
    if (pauses[0]) {
      lancheLabel = `${formatPauseRange(startHHMM, pauses[0])} (15m)`;
    }
  } else {
    if (pauses[0]) p1Label = formatPauseRange(startHHMM, pauses[0]);
    if (pauses[1]) lancheLabel = formatPauseRange(startHHMM, pauses[1]);
    if (pauses[2]) p2Label = formatPauseRange(startHHMM, pauses[2]);
  }

  const pausesSummary = pauses
    .map((p) => `${formatPauseRange(startHHMM, p)} (${p.durationMinutes}m)`)
    .join(" · ");

  return { p1Label, lancheLabel, p2Label, pausesSummary };
}

function computeDayHourlyStats(
  working: Array<{
    agent: CallCenterAgent;
    start: string;
    end: string;
    callsPerHour: number;
  }>,
  demandByHour: Record<number, number>
): {
  online: Record<number, number>;
  weightedCap: Record<number, number>;
  deficitHours: number;
} {
  const online: Record<number, number> = {};
  const weightedCap: Record<number, number> = {};
  for (const h of OPERATING_HOURS) {
    online[h] = 0;
    weightedCap[h] = 0;
  }

  for (const entry of working) {
    const sMin = timeToMinutes(entry.start);
    const eMin = timeToMinutes(entry.end);
    for (const h of OPERATING_HOURS) {
      const ov = Math.max(0, Math.min(eMin, (h + 1) * 60) - Math.max(sMin, h * 60));
      if (ov > 0) {
        const frac = ov / 60;
        if (ov >= 30) online[h] += frac;
        weightedCap[h] += frac * entry.callsPerHour;
      }
    }
  }

  let deficitHours = 0;
  for (const h of OPERATING_HOURS) {
    const dem = demandByHour[h] ?? 0;
    if (dem >= 2 && weightedCap[h] + 0.5 < dem) {
      deficitHours += 1;
    }
  }

  return { online, weightedCap, deficitHours };
}

interface DayPlanContext {
  activeVoiceAgents: CallCenterAgent[];
  activeNonVoiceAgents: CallCenterAgent[];
  shiftMap: Map<string, CallCenterShift>;
  absences: TeamAbsence[];
  specialDates: SpecialDateItem[];
  settings: AnalyticsSettings;
  telephony: TelephonyAnalyticsResponse | null;
  workdeskHistory: WorkdeskHistoryResponse | null;
  profilesByAgentId: Record<string, AgentPerformanceProfile>;
}

function buildSingleDaySmartPlan(
  dayInfo: WeekDayInfo,
  ctx: DayPlanContext
): DailySmartPlan {
  const {
    activeVoiceAgents,
    activeNonVoiceAgents,
    shiftMap,
    absences,
    specialDates,
    settings,
    telephony,
    workdeskHistory,
    profilesByAgentId,
  } = ctx;

  const holidayTitle = findHolidayForDate(dayInfo.date, specialDates);
  const isHoliday = Boolean(holidayTitle);
  const { demandByHour, peakHours, hourlyWeights } = buildDemandCurveForDay(
    dayInfo.isSaturday,
    settings,
    telephony,
    workdeskHistory
  );

  if (isHoliday) {
    const offAgents: DailySmartOffAgent[] = [];
    for (const ag of activeVoiceAgents) {
      const abs = findEffectiveAbsenceForAgent(ag, dayInfo.date, absences);
      offAgents.push({
        agentId: ag.id,
        agentName: ag.name,
        period: ag.period,
        reasonLabel: abs ? ABSENCE_REASON_META[abs.reasonType]?.shortLabel || "OFF" : "Feriado",
      });
    }

    const hourly: DailySmartHourlyPoint[] = OPERATING_HOURS.filter((h) => h <= 18).map((h) => ({
      hour: h,
      label: `${String(h).padStart(2, "0")}h`,
      demand: 0,
      currentOnline: 0,
      suggestedOnline: 0,
      currentWeightedCap: 0,
      suggestedWeightedCap: 0,
      pausesInHour: 0,
      isPeak: false,
    }));

    return {
      date: dayInfo.date,
      dayMonth: formatDayMonth(dayInfo.date),
      shortLabel: dayInfo.shortLabel,
      fullLabel: dayInfo.fullLabel,
      weekday: dayInfo.weekday,
      isSaturday: dayInfo.isSaturday,
      isHoliday: true,
      holidayTitle,
      workingCount: 0,
      offCount: offAgents.length,
      nonVoiceWorkingNames: [],
      offAgents,
      items: [],
      hourly,
      metrics: {
        nr17Compliant: true,
        overlapMinutesAllDay: 0,
        maxSimultaneousAllDay: 0,
        changedArrivalsCount: 0,
        totalSuggestedCapacity: 0,
        totalDemand: 0,
        openers07Count: 0,
        closers19Count: 0,
        currentDeficitHours: 0,
        suggestedDeficitHours: 0,
      },
    };
  }

  const workingEntries: Array<{
    agent: CallCenterAgent;
    currentStart: string;
    currentEnd: string;
    profile: AgentPerformanceProfile;
    callsPerHour: number;
  }> = [];
  const offAgents: DailySmartOffAgent[] = [];

  for (const ag of activeVoiceAgents) {
    const abs = findEffectiveAbsenceForAgent(ag, dayInfo.date, absences);
    if (abs) {
      offAgents.push({
        agentId: ag.id,
        agentName: ag.name,
        period: ag.period,
        reasonLabel: ABSENCE_REASON_META[abs.reasonType]?.shortLabel || "OFF",
      });
      continue;
    }

    const resolved = resolveAgentShiftForDate(ag, dayInfo.date, dayInfo.weekday, shiftMap);
    if (resolved.isOff) {
      offAgents.push({
        agentId: ag.id,
        agentName: ag.name,
        period: ag.period,
        reasonLabel: "Folga 5×2",
      });
      continue;
    }

    const curStart =
      resolved.startTime || (dayInfo.isSaturday ? ag.saturdayStart : ag.defaultStart);
    const curEnd = computeEndTime(curStart, ag.dailyMinutes);
    const profile = profilesByAgentId[ag.id] ?? {
      callsPerDay: 12.5,
      tmaSec: settings.tmaMinutes * 60,
      occupancyPct: 35,
      avgPausesPerDay: 3,
      missedOnRamalGe20: 0,
      throughputFactor: 1,
      tier: "medio" as PerformanceTier,
      sourceLabel: "Estimado",
    };

    const effectiveHours = (ag.dailyMinutes <= 360 ? 345 : 392) / 60;
    workingEntries.push({
      agent: ag,
      currentStart: curStart,
      currentEnd: curEnd,
      profile,
      callsPerHour: profile.callsPerDay / effectiveHours,
    });
  }

  const nonVoiceWorkingNames: string[] = [];
  for (const nv of activeNonVoiceAgents) {
    const abs = findEffectiveAbsenceForAgent(nv, dayInfo.date, absences);
    if (abs) continue;
    const resolved = resolveAgentShiftForDate(nv, dayInfo.date, dayInfo.weekday, shiftMap);
    if (!resolved.isOff) nonVoiceWorkingNames.push(nv.name);
  }

  // Otimização de chegadas para QUEM TRABALHA NESTE DIA EXATO
  const assignedStart = new Map<string, string>();
  const lockedIds = new Set<string>();

  if (dayInfo.isSaturday) {
    const openerPool = [...workingEntries].sort((a, b) => {
      const a7 = a.currentStart === "07:00" ? 0 : 1;
      const b7 = b.currentStart === "07:00" ? 0 : 1;
      if (a7 !== b7) return a7 - b7;
      const aInt = a.agent.period === "estagiário" ? 0 : 1;
      const bInt = b.agent.period === "estagiário" ? 0 : 1;
      if (aInt !== bInt) return aInt - bInt;
      return a.profile.callsPerDay - b.profile.callsPerDay;
    });
    const satOpeners = new Set(
      openerPool.slice(0, Math.min(2, openerPool.length)).map((e) => e.agent.id)
    );
    for (const e of workingEntries) {
      assignedStart.set(e.agent.id, satOpeners.has(e.agent.id) ? "07:00" : "08:00");
      lockedIds.add(e.agent.id);
    }
  } else {
    for (const e of workingEntries) {
      const nk = normalizeAgentNameKey(e.agent.name);
      if (FIXED_CLOSERS_19.has(nk)) {
        assignedStart.set(e.agent.id, "11:48");
        lockedIds.add(e.agent.id);
      } else if (FIXED_CLOSERS_1820.has(nk)) {
        assignedStart.set(e.agent.id, "11:08");
        lockedIds.add(e.agent.id);
      } else if (FIXED_CURRENT_SCHEDULE.has(nk)) {
        assignedStart.set(e.agent.id, e.currentStart);
        lockedIds.add(e.agent.id);
      } else if (FIXED_CUSTOM_WEEKDAY_STARTS[nk]) {
        assignedStart.set(e.agent.id, FIXED_CUSTOM_WEEKDAY_STARTS[nk]);
        lockedIds.add(e.agent.id);
      } else if (
        e.agent.period === "tarde" &&
        !AFTERNOON_MID_CANDIDATES.includes(e.currentStart)
      ) {
        assignedStart.set(e.agent.id, "10:48");
      } else if (
        COLLEGE_MAX_1820.has(nk) &&
        timeToMinutes(e.currentStart) + e.agent.dailyMinutes > 18 * 60 + 20
      ) {
        assignedStart.set(e.agent.id, "10:48");
      } else {
        assignedStart.set(e.agent.id, e.currentStart);
      }
    }

    const morningOrIntern = workingEntries.filter((e) => e.agent.period !== "tarde");
    const minOpeners = Math.min(2, morningOrIntern.length);
    const workingAfternoonCount = workingEntries.filter((x) => x.agent.period === "tarde").length;
    const min17hTarget = Math.min(5, workingAfternoonCount);

    const ensureOpeners = () => {
      const curOpeners = workingEntries.filter(
        (e) => assignedStart.get(e.agent.id) === "07:00"
      );
      if (curOpeners.length >= minOpeners) return;
      const need = minOpeners - curOpeners.length;
      const pool = morningOrIntern
        .filter((e) => assignedStart.get(e.agent.id) !== "07:00")
        .sort((a, b) => {
          const aInt = a.agent.period === "estagiário" ? 0 : 1;
          const bInt = b.agent.period === "estagiário" ? 0 : 1;
          if (aInt !== bInt) return aInt - bInt;
          return a.profile.callsPerDay - b.profile.callsPerDay;
        });
      for (const pick of pool.slice(0, need)) {
        assignedStart.set(pick.agent.id, "07:00");
      }
    };
    ensureOpeners();

    const scoreSchedule = (startMap: Map<string, string>): number => {
      const trialList = workingEntries.map((e) => {
        const st = startMap.get(e.agent.id) ?? e.currentStart;
        return {
          agent: e.agent,
          start: st,
          end: computeEndTime(st, e.agent.dailyMinutes),
          callsPerHour: e.callsPerHour,
        };
      });
      const { weightedCap } = computeDayHourlyStats(trialList, demandByHour);
      let score = 0;
      for (const h of OPERATING_HOURS) {
        const dem = demandByHour[h] ?? 0;
        if (dem < 0.5) continue;
        const cap = weightedCap[h] ?? 0;
        const deficit = Math.max(0, dem - cap);
        const excess = Math.max(0, cap - (dem + 6));
        const w = peakHours.has(h) ? 3.2 : dem >= 14 ? 1.8 : 1.0;
        score += deficit * deficit * w + excess * 0.08;
      }
      // Garante cobertura mínima nas 17h–18h sem invadir o horário das 18h+ (restrito ao quarteto de fechamento)
      if ((demandByHour[17] ?? 0) >= 10) {
        let full17hCount = 0;
        for (const t of trialList) {
          const sMin = timeToMinutes(t.start);
          const eMin = sMin + t.agent.dailyMinutes;
          if (sMin <= 17 * 60 && eMin >= 18 * 60) {
            full17hCount += 1;
          }
        }
        if (full17hCount < min17hTarget) {
          score += (min17hTarget - full17hCount) * 45;
        }
      }
      for (const e of workingEntries) {
        if ((startMap.get(e.agent.id) ?? e.currentStart) !== e.currentStart) {
          score += 0.18;
        }
      }
      return score;
    };

    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      for (const e of workingEntries) {
        if (lockedIds.has(e.agent.id)) continue;
        const nk = normalizeAgentNameKey(e.agent.name);
        const cands =
          e.agent.period === "estagiário"
            ? INTERN_CANDIDATES
            : e.agent.period === "manhã"
              ? MORNING_CANDIDATES
              : AFTERNOON_MID_CANDIDATES;

        const curC = assignedStart.get(e.agent.id) ?? e.currentStart;
        let bestC = curC;
        let bestScore = scoreSchedule(assignedStart);

        for (const c of cands) {
          if (c === curC) continue;
          if (
            COLLEGE_MAX_1820.has(nk) &&
            timeToMinutes(c) + e.agent.dailyMinutes > 18 * 60 + 20
          ) {
            continue;
          }
          assignedStart.set(e.agent.id, c);

          const openers07 = workingEntries.filter(
            (x) => assignedStart.get(x.agent.id) === "07:00"
          ).length;
          if (openers07 >= minOpeners) {
            const sc = scoreSchedule(assignedStart);
            if (sc < bestScore - 1e-6) {
              bestScore = sc;
              bestC = c;
            }
          }
        }

        assignedStart.set(e.agent.id, bestC);
        if (bestC !== curC) improved = true;
      }
      if (!improved) break;
    }
  }

  // Resolve pausas NR-17 sem choque SOMENTE para os operadores escalados neste dia
  const pauseInputs = workingEntries.map((e) => {
    const sugStart = assignedStart.get(e.agent.id) ?? e.currentStart;
    const sugEnd = computeEndTime(sugStart, e.agent.dailyMinutes);
    return {
      agentId: e.agent.id,
      dailyMinutes: e.agent.dailyMinutes,
      period: e.agent.period,
      start: sugStart,
      end: sugEnd,
      priorityWeight: e.profile.tier === "alto" ? 1.45 : 1.0,
    };
  });

  const pausesMap = solveNr17ZeroCollisionPauses(pauseInputs, hourlyWeights, peakHours);

  const pauseMetrics = measurePauseStats(
    pauseInputs.map((inp) => ({
      start: inp.start,
      end: inp.end,
      pauses: pausesMap.get(inp.agentId) ?? [],
    })),
    peakHours
  );

  const curStats = computeDayHourlyStats(
    workingEntries.map((e) => ({
      agent: e.agent,
      start: e.currentStart,
      end: e.currentEnd,
      callsPerHour: e.callsPerHour,
    })),
    demandByHour
  );

  const sugStats = computeDayHourlyStats(
    workingEntries.map((e) => {
      const st = assignedStart.get(e.agent.id) ?? e.currentStart;
      return {
        agent: e.agent,
        start: st,
        end: computeEndTime(st, e.agent.dailyMinutes),
        callsPerHour: e.callsPerHour,
      };
    }),
    demandByHour
  );

  const openerOffToday = offAgents.some((o) =>
    ["guilherme", "leo"].includes(normalizeAgentNameKey(o.agentName))
  );
  const closerOffToday = offAgents.some((o) =>
    FIXED_CLOSERS_19.has(normalizeAgentNameKey(o.agentName))
  );
  const vacationOffCount = offAgents.filter((o) => o.reasonLabel === "Férias").length;

  const items: DailySmartAgentItem[] = workingEntries.map((e) => {
    const sugStart = assignedStart.get(e.agent.id) ?? e.currentStart;
    const sugEnd = computeEndTime(sugStart, e.agent.dailyMinutes);
    const changedArrival = sugStart !== e.currentStart;
    const suggestedPauses = pausesMap.get(e.agent.id) ?? [];
    const nk = normalizeAgentNameKey(e.agent.name);

    const constraintTag =
      FIXED_CLOSERS_19.has(nk) && !dayInfo.isSaturday
        ? "Fechamento 19h"
        : FIXED_CLOSERS_1820.has(nk) && !dayInfo.isSaturday
          ? "Fechamento 18:20"
          : COLLEGE_MAX_1820.has(nk) && !dayInfo.isSaturday
            ? "Faculdade ≤18:20"
            : FIXED_CURRENT_SCHEDULE.has(nk) && !dayInfo.isSaturday
              ? "Horário Mantido"
              : FIXED_CUSTOM_WEEKDAY_STARTS[nk] && !dayInfo.isSaturday
                ? "Horário Definido"
                : e.profile.avgPausesPerDay >= 8
                  ? `Alerta ${e.profile.avgPausesPerDay.toFixed(0)} pausas/d`
                  : undefined;

    const { p1Label, lancheLabel, p2Label, pausesSummary } = computePauseLabels(
      e.agent,
      sugStart,
      suggestedPauses
    );

    let reason = "";
    if (dayInfo.isSaturday) {
      reason =
        sugStart === "07:00"
          ? "Escalado na abertura de sábado (07h) para cobrir o início da operação."
          : "Concentrado às 08h para segurar o pico de sábado (09h–12h) com pausas sem choque.";
    } else if (FIXED_CLOSERS_19.has(nk)) {
      reason = closerOffToday
        ? "Fechamento prioritário 11:48–19:00 (cobrindo folga/férias no trio de fechamento)."
        : "Mantido no trio fixo de fechamento até 19:00 com pausas NR-17 escalonadas.";
    } else if (FIXED_CLOSERS_1820.has(nk)) {
      reason =
        "Fechamento fixo 11:08–18:20 compondo o quarteto das 18h (Jonas, Marlisson, Nanda e Fábio).";
    } else if (FIXED_CURRENT_SCHEDULE.has(nk)) {
      reason = COLLEGE_MAX_1820.has(nk)
        ? `Horário atual mantido (${sugStart}–${sugEnd}) conforme definição da gestão (respeita faculdade ≤18:20); pausas NR-17 sem sobreposição.`
        : `Horário atual mantido (${sugStart}–${sugEnd}) conforme definição da gestão; pausas NR-17 sem sobreposição.`;
    } else if (FIXED_CUSTOM_WEEKDAY_STARTS[nk]) {
      reason =
        sugStart === "09:48"
          ? "Ponte 09:48–17:00 reforçando os super-picos das 15h e 16h (28–35 lig/h) sem choque de pausas."
          : "Entrada cravada às 08:00–15:12 cobrindo os picos da manhã (08h e 09h) com pausas NR-17 fora dos picos.";
    } else if (e.agent.period === "tarde" && sugStart === "10:48") {
      reason = COLLEGE_MAX_1820.has(nk)
        ? "Mantido em 10:48–18:00 garantindo cobertura das 17h–18h (respeita faculdade ≤18:20 e libera 18h+ ao quarteto)."
        : "Alocado em 10:48–18:00 garantindo cobertura das 17h–18h e deixando 18h+ apenas para o quarteto de fechamento.";
    } else if (changedArrival && COLLEGE_MAX_1820.has(nk)) {
      reason = `Ajustado para ${sugStart}–${sugEnd} (respeita faculdade ≤18:20) reforçando a tarde sem passar das 18:00.`;
    } else if (changedArrival && sugStart === "07:00" && openerOffToday) {
      reason = `Cobre abertura às 07:00 devido à folga/OFF na abertura deste dia.`;
    } else if (changedArrival && vacationOffCount > 0) {
      reason = `Ajustado para ${sugStart}–${sugEnd} compensando ausência por férias no dia.`;
    } else if (changedArrival) {
      reason = `Ajustado para ${sugStart}–${sugEnd} equilibrando a força da equipe nos picos do dia.`;
    } else if (e.profile.tier === "alto") {
      reason = `Alta entrega (${e.profile.callsPerDay.toFixed(1)}/d) protegida nos picos com pausas NR-17 em janelas calmas.`;
    } else if (e.profile.tier === "desenvolvimento") {
      reason = `Horário otimizado (${e.profile.callsPerDay.toFixed(1)}/d) e pausas escalonadas para acompanhar aderência.`;
    } else {
      reason = "Chegada equilibrada para as folgas/férias do dia; pausas NR-17 sem sobreposição.";
    }

    return {
      agentId: e.agent.id,
      agentName: e.agent.name,
      period: e.agent.period,
      dailyMinutes: e.agent.dailyMinutes,
      performance: e.profile,
      currentStart: e.currentStart,
      currentEnd: e.currentEnd,
      suggestedStart: sugStart,
      suggestedEnd: sugEnd,
      changedArrival,
      suggestedPauses,
      p1Label,
      lancheLabel,
      p2Label,
      pausesSummary,
      constraintTag,
      reason,
    };
  });

  items.sort((a, b) => {
    const da = timeToMinutes(a.suggestedStart);
    const db = timeToMinutes(b.suggestedStart);
    if (da !== db) return da - db;
    const pa = a.suggestedPauses[0]?.startMinuteOffset ?? 0;
    const pb = b.suggestedPauses[0]?.startMinuteOffset ?? 0;
    return da + pa - (db + pb);
  });

  const hourly: DailySmartHourlyPoint[] = OPERATING_HOURS.filter((h) => h <= 18).map((h) => ({
    hour: h,
    label: `${String(h).padStart(2, "0")}h`,
    demand: demandByHour[h] ?? 0,
    currentOnline: Number((curStats.online[h] ?? 0).toFixed(1)),
    suggestedOnline: Number((sugStats.online[h] ?? 0).toFixed(1)),
    currentWeightedCap: Number((curStats.weightedCap[h] ?? 0).toFixed(1)),
    suggestedWeightedCap: Number((sugStats.weightedCap[h] ?? 0).toFixed(1)),
    pausesInHour: pauseMetrics.perHourPauses[h] ?? 0,
    isPeak: peakHours.has(h),
  }));

  const totalSuggestedCapacity = Number(
    hourly.reduce((acc, h) => acc + h.suggestedWeightedCap, 0).toFixed(1)
  );
  const totalDemand = Number(hourly.reduce((acc, h) => acc + h.demand, 0).toFixed(1));
  const openers07Count = items.filter((i) => i.suggestedStart === "07:00").length;
  const closers19Count = items.filter((i) => timeToMinutes(i.suggestedEnd) >= 19 * 60).length;

  return {
    date: dayInfo.date,
    dayMonth: formatDayMonth(dayInfo.date),
    shortLabel: dayInfo.shortLabel,
    fullLabel: dayInfo.fullLabel,
    weekday: dayInfo.weekday,
    isSaturday: dayInfo.isSaturday,
    isHoliday: false,
    holidayTitle: null,
    workingCount: items.length,
    offCount: offAgents.length,
    nonVoiceWorkingNames,
    offAgents,
    items,
    hourly,
    metrics: {
      nr17Compliant: pauseMetrics.nr17Compliant,
      overlapMinutesAllDay: pauseMetrics.overlapMinutesAllDay,
      maxSimultaneousAllDay: pauseMetrics.maxSimultaneousAllDay,
      changedArrivalsCount: items.filter((i) => i.changedArrival).length,
      totalSuggestedCapacity,
      totalDemand,
      openers07Count,
      closers19Count,
      currentDeficitHours: curStats.deficitHours,
      suggestedDeficitHours: sugStats.deficitHours,
    },
  };
}

function getMostFrequentValue(values: string[]): string | null {
  if (values.length === 0) return null;
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let bestVal = values[0];
  let bestCount = 0;
  for (const [val, count] of Array.from(counts.entries())) {
    if (count > bestCount) {
      bestCount = count;
      bestVal = val;
    }
  }
  return bestVal;
}

export function buildWeeklySmartPlan(params: {
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  absences: TeamAbsence[];
  specialDates?: SpecialDateItem[];
  weekMonday: string;
  settings: AnalyticsSettings;
  telephony: TelephonyAnalyticsResponse | null;
  workdeskHistory: WorkdeskHistoryResponse | null;
}): WeeklySmartPlan {
  const {
    agents,
    shifts,
    absences,
    specialDates = [],
    weekMonday,
    settings,
    telephony,
    workdeskHistory,
  } = params;

  const shiftMap = buildShiftMap(shifts);
  const weekDays = getWeekDays(weekMonday);
  const profilesByAgentId = buildAgentPerformanceProfiles(
    agents,
    telephony,
    workdeskHistory,
    settings.tmaMinutes
  );

  const activeVoiceAgents = agents
    .filter((a) => a.active && a.countsForVoice !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const activeNonVoiceAgents = agents
    .filter((a) => a.active && a.countsForVoice === false)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const ctx: DayPlanContext = {
    activeVoiceAgents,
    activeNonVoiceAgents,
    shiftMap,
    absences,
    specialDates,
    settings,
    telephony,
    workdeskHistory,
    profilesByAgentId,
  };

  const days = weekDays.map((dayInfo) => buildSingleDaySmartPlan(dayInfo, ctx));

  return {
    weekMonday,
    days,
    profilesByAgentId,
  };
}

export function buildMonthlySmartPlan(params: {
  year: number;
  month: number; // 1..12
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  absences: TeamAbsence[];
  specialDates?: SpecialDateItem[];
  settings: AnalyticsSettings;
  telephony: TelephonyAnalyticsResponse | null;
  workdeskHistory: WorkdeskHistoryResponse | null;
}): MonthlySmartPlan {
  const {
    year,
    month,
    agents,
    shifts,
    absences,
    specialDates = [],
    settings,
    telephony,
    workdeskHistory,
  } = params;

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = formatIsoDate(year, month, 1);
  const endDate = formatIsoDate(year, month, daysInMonth);
  const monthLabel = formatMonthTitle(year, month);

  const shiftMap = buildShiftMap(shifts);
  const profilesByAgentId = buildAgentPerformanceProfiles(
    agents,
    telephony,
    workdeskHistory,
    settings.tmaMinutes
  );

  const activeVoiceAgents = agents
    .filter((a) => a.active && a.countsForVoice !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const activeNonVoiceAgents = agents
    .filter((a) => a.active && a.countsForVoice === false)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const ctx: DayPlanContext = {
    activeVoiceAgents,
    activeNonVoiceAgents,
    shiftMap,
    absences,
    specialDates,
    settings,
    telephony,
    workdeskHistory,
    profilesByAgentId,
  };

  const monthOperatingDayInfos: WeekDayInfo[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = formatIsoDate(year, month, day);
    const wd = getWeekday(iso);
    if (wd === 0) continue; // pula domingos
    monthOperatingDayInfos.push({
      date: iso,
      weekday: wd,
      shortLabel: WEEKDAY_SHORT_BY_IDX[wd] || "Dia",
      fullLabel: WEEKDAY_FULL_BY_IDX[wd] || "Dia",
      dayMonth: formatDayMonth(iso),
      isSaturday: wd === 6,
    });
  }

  const days = monthOperatingDayInfos.map((d) => buildSingleDaySmartPlan(d, ctx));

  // Extrai todas as férias sobrepostas ao mês (Call Center & Control Desk)
  const seenVacIds = new Set<string>();
  const vacationsInMonth: MonthlyVacationImpact[] = [];
  for (const ab of absences) {
    if (ab.reasonType !== "ferias") continue;
    if (ab.startDate > endDate || ab.endDate < startDate) continue;
    if (seenVacIds.has(ab.id)) continue;
    seenVacIds.add(ab.id);

    const overlapStart = ab.startDate > startDate ? ab.startDate : startDate;
    const overlapEnd = ab.endDate < endDate ? ab.endDate : endDate;
    const overlapDaysInMonth = daysBetweenInclusive(overlapStart, overlapEnd);

    let countsForVoice = false;
    if (ab.sector === "call_center") {
      const abKey = normalizeAgentNameKey(ab.personName);
      const matched = agents.find(
        (a) =>
          a.id === ab.personId ||
          (abKey && normalizeAgentNameKey(a.name) === abKey)
      );
      countsForVoice = matched ? matched.active && matched.countsForVoice !== false : true;
    }

    vacationsInMonth.push({
      absenceId: ab.id,
      personId: ab.personId,
      personName: ab.personName,
      sector: ab.sector,
      countsForVoice,
      startDate: ab.startDate,
      endDate: ab.endDate,
      overlapDaysInMonth,
    });
  }

  vacationsInMonth.sort((a, b) => {
    if (a.countsForVoice !== b.countsForVoice) return a.countsForVoice ? -1 : 1;
    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
    return a.personName.localeCompare(b.personName);
  });

  const operatingDays = days.filter((d) => !d.isHoliday);
  const weekdayOperatingDays = operatingDays.filter((d) => !d.isSaturday);

  const vacationVoiceAgentIds = new Set<string>();
  for (const ag of activeVoiceAgents) {
    const hasVac = monthOperatingDayInfos.some((d) => {
      const abs = findEffectiveAbsenceForAgent(ag, d.date, absences);
      return Boolean(abs && abs.reasonType === "ferias");
    });
    if (hasVac) vacationVoiceAgentIds.add(ag.id);
  }

  // Constrói resumo por agente (chegada mais frequente no mês + férias)
  const draftSummaries = activeVoiceAgents.map((ag) => {
    const weekdayStarts: string[] = [];
    const saturdayStarts: string[] = [];
    let vacationDaysInMonth = 0;
    const vacRanges: string[] = [];

    for (const v of vacationsInMonth) {
      if (
        v.personId === ag.id ||
        (v.sector === "call_center" &&
          normalizeAgentNameKey(v.personName) === normalizeAgentNameKey(ag.name))
      ) {
        vacRanges.push(`${formatDayMonth(v.startDate)} a ${formatDayMonth(v.endDate)}`);
      }
    }

    for (const dayPlan of operatingDays) {
      const abs = findEffectiveAbsenceForAgent(ag, dayPlan.date, absences);
      if (abs && abs.reasonType === "ferias") {
        vacationDaysInMonth += 1;
        continue;
      }
      const item = dayPlan.items.find((i) => i.agentId === ag.id);
      if (!item) continue;
      if (dayPlan.isSaturday) {
        saturdayStarts.push(item.suggestedStart);
      } else {
        weekdayStarts.push(item.suggestedStart);
      }
    }

    const workingDaysCount = weekdayStarts.length + saturdayStarts.length;
    const isFullMonthVacation = workingDaysCount === 0 && vacationDaysInMonth > 0;
    const recommendedWeekdayStart =
      getMostFrequentValue(weekdayStarts) ?? ag.defaultStart;
    const recommendedWeekdayEnd = computeEndTime(recommendedWeekdayStart, ag.dailyMinutes);
    const recommendedSaturdayStart = getMostFrequentValue(saturdayStarts);
    const recommendedSaturdayEnd = recommendedSaturdayStart
      ? computeEndTime(recommendedSaturdayStart, ag.dailyMinutes)
      : null;

    const profile = profilesByAgentId[ag.id] ?? {
      callsPerDay: 12.5,
      tmaSec: settings.tmaMinutes * 60,
      occupancyPct: 35,
      avgPausesPerDay: 3,
      missedOnRamalGe20: 0,
      throughputFactor: 1,
      tier: "medio" as PerformanceTier,
      sourceLabel: "Estimado",
    };

    return {
      ag,
      profile,
      workingDaysCount,
      weekdayWorkingDays: weekdayStarts.length,
      saturdayWorkingDays: saturdayStarts.length,
      vacationDaysInMonth,
      vacationRangeLabel: vacRanges.length > 0 ? vacRanges.join(" · ") : null,
      isFullMonthVacation,
      recommendedWeekdayStart,
      recommendedWeekdayEnd,
      recommendedSaturdayStart,
      recommendedSaturdayEnd,
    };
  });

  // Resolve o PADRÃO BASE DE PAUSAS NR-17 DO MÊS (somente para quem trabalha Seg–Sex neste mês!)
  const { peakHours: wdPeakHours, hourlyWeights: wdHourlyWeights } =
    buildDemandCurveForDay(false, settings, telephony, workdeskHistory);

  const basePauseInputs = draftSummaries
    .filter((d) => d.weekdayWorkingDays > 0 && !d.isFullMonthVacation)
    .map((d) => ({
      agentId: d.ag.id,
      dailyMinutes: d.ag.dailyMinutes,
      period: d.ag.period,
      start: d.recommendedWeekdayStart,
      end: d.recommendedWeekdayEnd,
      priorityWeight: d.profile.tier === "alto" ? 1.45 : 1.0,
    }));

  const basePausesMap = solveNr17ZeroCollisionPauses(
    basePauseInputs,
    wdHourlyWeights,
    wdPeakHours
  );

  const basePauseMetrics = measurePauseStats(
    basePauseInputs.map((inp) => ({
      start: inp.start,
      end: inp.end,
      pauses: basePausesMap.get(inp.agentId) ?? [],
    })),
    wdPeakHours
  );

  const vacationVoiceAgentsCount = draftSummaries.filter(
    (d) => d.vacationDaysInMonth > 0
  ).length;

  const agentSummaries: MonthlyAgentSummary[] = draftSummaries.map((d) => {
    const { ag, profile } = d;
    const nk = normalizeAgentNameKey(ag.name);
    const pauses = d.isFullMonthVacation ? [] : basePausesMap.get(ag.id) ?? [];
    const { p1Label, lancheLabel, p2Label } = computePauseLabels(
      ag,
      d.recommendedWeekdayStart,
      pauses
    );
    const changedWeekdayArrival =
      !d.isFullMonthVacation && d.recommendedWeekdayStart !== ag.defaultStart;

    const constraintTag = d.isFullMonthVacation
      ? "Em Férias"
      : FIXED_CLOSERS_19.has(nk)
        ? "Fechamento 19h"
        : FIXED_CLOSERS_1820.has(nk)
          ? "Fechamento 18:20"
          : COLLEGE_MAX_1820.has(nk)
            ? "Faculdade ≤18:20"
            : FIXED_CURRENT_SCHEDULE.has(nk)
              ? "Horário Mantido"
              : FIXED_CUSTOM_WEEKDAY_STARTS[nk]
                ? "Horário Definido"
                : profile.avgPausesPerDay >= 8
                  ? `Alerta ${profile.avgPausesPerDay.toFixed(0)} pausas/d`
                  : undefined;

    let monthNote = "";
    if (d.isFullMonthVacation) {
      monthNote = `Em férias (${d.vacationRangeLabel ?? "mês todo"}) — fora da escala de voz neste mês.`;
    } else if (d.vacationRangeLabel) {
      monthNote = `Férias parciais (${d.vacationRangeLabel}) — trabalha ${d.workingDaysCount}d no mês.`;
    } else if (FIXED_CLOSERS_19.has(nk)) {
      monthNote = "Fechamento fixo 11:48–19:00 com pausas NR-17 escalonadas.";
    } else if (FIXED_CLOSERS_1820.has(nk)) {
      monthNote =
        "Fechamento fixo 11:08–18:20 (quarteto das 18h com Marlisson, Nanda e Fábio).";
    } else if (FIXED_CURRENT_SCHEDULE.has(nk)) {
      monthNote = COLLEGE_MAX_1820.has(nk)
        ? `Horário atual mantido (${d.recommendedWeekdayStart}–${d.recommendedWeekdayEnd}) · respeita faculdade ≤18:20 e pausas NR-17 sem choque.`
        : `Horário atual mantido (${d.recommendedWeekdayStart}–${d.recommendedWeekdayEnd}) conforme definição da gestão · pausas NR-17 sem choque.`;
    } else if (FIXED_CUSTOM_WEEKDAY_STARTS[nk]) {
      monthNote =
        d.recommendedWeekdayStart === "09:48"
          ? "Ponte 09:48–17:00 reforçando os super-picos das 15h e 16h (28–35 lig/h) sem choque de pausas."
          : "Entrada cravada às 08:00–15:12 cobrindo os picos da manhã (08h e 09h) com pausas NR-17 fora dos picos.";
    } else if (ag.period === "tarde" && d.recommendedWeekdayStart === "10:48") {
      monthNote = COLLEGE_MAX_1820.has(nk)
        ? "10:48–18:00 cobrindo 17h–18h (respeita faculdade ≤18:20 e libera 18h+ ao quarteto)."
        : "10:48–18:00 cobrindo 17h–18h e deixando 18h+ apenas para o quarteto de fechamento.";
    } else if (changedWeekdayArrival && COLLEGE_MAX_1820.has(nk)) {
      monthNote = `Ajustado p/ ${d.recommendedWeekdayStart}–${d.recommendedWeekdayEnd} (faculdade ≤18:20) reforçando picos.`;
    } else if (changedWeekdayArrival && vacationVoiceAgentsCount > 0) {
      monthNote = `Ajustado p/ ${d.recommendedWeekdayStart}–${d.recommendedWeekdayEnd} compensando férias no mês.`;
    } else if (changedWeekdayArrival) {
      monthNote = `Chegada ajustada p/ ${d.recommendedWeekdayStart}–${d.recommendedWeekdayEnd} equilibrando picos.`;
    } else {
      monthNote = "Horário base equilibrado · pausas NR-17 sem sobreposição.";
    }

    return {
      agentId: ag.id,
      agentName: ag.name,
      period: ag.period,
      dailyMinutes: ag.dailyMinutes,
      performance: profile,
      workingDaysCount: d.workingDaysCount,
      weekdayWorkingDays: d.weekdayWorkingDays,
      saturdayWorkingDays: d.saturdayWorkingDays,
      vacationDaysInMonth: d.vacationDaysInMonth,
      vacationRangeLabel: d.vacationRangeLabel,
      isFullMonthVacation: d.isFullMonthVacation,
      defaultOffWeekdayLabel: WEEKDAY_SHORT_BY_IDX[ag.defaultOffWeekday] || "—",
      currentWeekdayStart: ag.defaultStart,
      currentWeekdayEnd: computeEndTime(ag.defaultStart, ag.dailyMinutes),
      recommendedWeekdayStart: d.recommendedWeekdayStart,
      recommendedWeekdayEnd: d.recommendedWeekdayEnd,
      changedWeekdayArrival,
      recommendedPauses: pauses,
      p1Label,
      lancheLabel,
      p2Label,
      recommendedSaturdayStart: d.recommendedSaturdayStart,
      recommendedSaturdayEnd: d.recommendedSaturdayEnd,
      constraintTag,
      monthNote,
    };
  });

  agentSummaries.sort((a, b) => {
    if (a.isFullMonthVacation !== b.isFullMonthVacation) {
      return a.isFullMonthVacation ? 1 : -1;
    }
    const da = timeToMinutes(a.recommendedWeekdayStart);
    const db = timeToMinutes(b.recommendedWeekdayStart);
    if (da !== db) return da - db;
    const pa = a.recommendedPauses[0]?.startMinuteOffset ?? 0;
    const pb = b.recommendedPauses[0]?.startMinuteOffset ?? 0;
    return da + pa - (db + pb);
  });

  const activeVoiceAgentsInMonth = agentSummaries.filter(
    (a) => !a.isFullMonthVacation
  ).length;
  const holidayDaysCount = days.filter((d) => d.isHoliday).length;
  const avgDailyWorkingVoice =
    operatingDays.length > 0
      ? Number(
          (
            operatingDays.reduce((acc, d) => acc + d.workingCount, 0) /
            operatingDays.length
          ).toFixed(1)
        )
      : 0;
  const totalMonthlyCapacity = Math.round(
    operatingDays.reduce((acc, d) => acc + d.metrics.totalSuggestedCapacity, 0)
  );
  const totalMonthlyDemand = Math.round(
    operatingDays.reduce((acc, d) => acc + d.metrics.totalDemand, 0)
  );
  const weekdayZeroOverlapDays = weekdayOperatingDays.filter(
    (d) => d.metrics.overlapMinutesAllDay === 0
  ).length;
  const nr17AllCompliant = operatingDays.every((d) => d.metrics.nr17Compliant);
  const changedArrivalsAgentsCount = agentSummaries.filter(
    (a) => a.changedWeekdayArrival
  ).length;

  return {
    year,
    month,
    monthLabel,
    startDate,
    endDate,
    days,
    vacationsInMonth,
    agentSummaries,
    profilesByAgentId,
    metrics: {
      operatingDaysCount: operatingDays.length,
      holidayDaysCount,
      activeVoiceAgentsInMonth,
      vacationVoiceAgentsCount: vacationVoiceAgentIds.size,
      avgDailyWorkingVoice,
      totalMonthlyCapacity,
      totalMonthlyDemand,
      weekdayZeroOverlapDays,
      totalWeekdayOperatingDays: weekdayOperatingDays.length,
      nr17AllCompliant,
      basePatternOverlapMinutes: basePauseMetrics.overlapMinutesAllDay,
      basePatternMaxSimultaneous: basePauseMetrics.maxSimultaneousAllDay,
      basePatternNr17Compliant: basePauseMetrics.nr17Compliant,
      changedArrivalsAgentsCount,
    },
  };
}

export function formatDailySmartPlanForWhatsApp(dayPlan: DailySmartPlan): string {
  const lines: string[] = [];
  lines.push(`📋 *ESCALA DE CHEGADAS & PAUSAS NR-17*`);
  lines.push(`📅 *${dayPlan.fullLabel} (${dayPlan.dayMonth})*`);
  lines.push("");

  if (dayPlan.isHoliday) {
    lines.push(`🎉 *Feriado:* ${dayPlan.holidayTitle || "Sem expediente"}`);
    return lines.join("\n");
  }

  if (dayPlan.offAgents.length > 0) {
    lines.push(
      `🏖️ *Folgas/OFF (${dayPlan.offAgents.length}):* ${dayPlan.offAgents
        .map((o) => `${o.agentName} (${o.reasonLabel})`)
        .join(", ")}`
    );
    lines.push("");
  }

  lines.push(`🕒 *Horários & Pausas (sem choque):*`);
  for (const item of dayPlan.items) {
    if (item.period === "estagiário" || item.dailyMinutes <= 360) {
      lines.push(
        `• *${item.agentName}* (${item.suggestedStart}–${item.suggestedEnd}) | Pausa 15m: ${item.lancheLabel}`
      );
    } else {
      lines.push(
        `• *${item.agentName}* (${item.suggestedStart}–${item.suggestedEnd}) | P1: ${item.p1Label} · Lanche: ${item.lancheLabel} · P2: ${item.p2Label}`
      );
    }
  }

  lines.push("");
  lines.push(
    dayPlan.metrics.nr17Compliant && dayPlan.metrics.overlapMinutesAllDay === 0
      ? `✅ *NR-17 validada · 0 min de choque de pausas*`
      : `⚠️ *Pausas ajustadas (choque máx.: ${dayPlan.metrics.maxSimultaneousAllDay} op.)*`
  );

  return lines.join("\n");
}

export function formatMonthlySmartPlanForWhatsApp(plan: MonthlySmartPlan): string {
  const lines: string[] = [];
  lines.push(`📋 *PROJEÇÃO MENSAL — CHEGADAS & PAUSAS NR-17*`);
  lines.push(`🗓️ *${plan.monthLabel}*`);
  lines.push("");

  if (plan.vacationsInMonth.length > 0) {
    lines.push(`🏖️ *Férias no Mês (${plan.vacationsInMonth.length}):*`);
    for (const v of plan.vacationsInMonth) {
      const role =
        v.sector === "control_desk"
          ? "Control Desk"
          : v.countsForVoice
            ? "Call Center (Voz)"
            : "Gestão";
      lines.push(
        `• ${v.personName} (${role}) — ${formatBrDate(v.startDate)} a ${formatBrDate(v.endDate)}`
      );
    }
    lines.push("");
  }

  lines.push(
    `🕒 *Padrão Recomendado Seg–Sex (${plan.metrics.activeVoiceAgentsInMonth} voz ativos):*`
  );
  for (const ag of plan.agentSummaries) {
    if (ag.isFullMonthVacation) {
      lines.push(
        `• ~${ag.agentName}~ — *FÉRIAS (${ag.vacationRangeLabel ?? "mês todo"})*`
      );
      continue;
    }
    if (ag.period === "estagiário" || ag.dailyMinutes <= 360) {
      lines.push(
        `• *${ag.agentName}* (${ag.recommendedWeekdayStart}–${ag.recommendedWeekdayEnd}) | Folga: ${ag.defaultOffWeekdayLabel} | Pausa 15m: ${ag.lancheLabel}`
      );
    } else {
      lines.push(
        `• *${ag.agentName}* (${ag.recommendedWeekdayStart}–${ag.recommendedWeekdayEnd}) | Folga: ${ag.defaultOffWeekdayLabel} | P1: ${ag.p1Label} · Lanche: ${ag.lancheLabel} · P2: ${ag.p2Label}`
      );
    }
  }

  lines.push("");
  lines.push(
    plan.metrics.basePatternNr17Compliant && plan.metrics.basePatternOverlapMinutes === 0
      ? `✅ *NR-17 validada · 0 min de choque no padrão base · ${plan.metrics.weekdayZeroOverlapDays}/${plan.metrics.totalWeekdayOperatingDays} dias úteis sem choque*`
      : `⚠️ *NR-17 revisada · máx. ${plan.metrics.basePatternMaxSimultaneous} op. em pausa (${plan.metrics.basePatternOverlapMinutes}m choque no padrão base)*`
  );

  return lines.join("\n");
}
