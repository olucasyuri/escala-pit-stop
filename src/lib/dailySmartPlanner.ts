import {
  ABSENCE_REASON_META,
  OPERATING_HOURS,
  buildShiftMap,
  computeEndTime,
  findAbsenceForPersonOnDate,
  formatDayMonth,
  getWeekDays,
  minutesToTime,
  resolveAgentShiftForDate,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import {
  COLLEGE_MAX_1820,
  FIXED_CLOSERS_19,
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

const MORNING_CANDIDATES = ["07:00", "07:30", "08:00", "08:30", "09:00"];
const AFTERNOON_MID_CANDIDATES = ["09:48", "10:00", "10:30", "10:48", "11:08"];
const INTERN_CANDIDATES = ["07:00", "07:30", "08:00"];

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
    let missedOnRamalGe20 = baseStat?.missedOnRamalGe20 ?? 0;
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
  telephony: TelephonyAnalyticsResponse | null
): { demandByHour: Record<number, number>; peakHours: Set<number>; hourlyWeights: Record<number, number> } {
  const demandByHour: Record<number, number> = {};
  const peakHours = new Set<number>();
  const hourlyWeights: Record<number, number> = {};

  const telList = telephony
    ? isSaturday
      ? telephony.hourlySaturdays
      : telephony.hourlyWeekdays
    : null;

  for (const h of OPERATING_HOURS) {
    const telSlot = telList?.find((x) => x.hour === h);
    const settingsVal = isSaturday
      ? settings.saturdayHourlyDemand[h] ?? 0
      : settings.hourlyDemand[h] ?? 0;

    const dem = telSlot ? telSlot.totalAvg : settingsVal;
    const abd = telSlot?.abandonRate ?? 0;
    demandByHour[h] = Number(dem.toFixed(1));

    const isPeak = isSaturday
      ? h >= 9 && h <= 12 && (dem >= 10 || abd >= 15)
      : h >= 8 && h <= 17 && (dem >= 20 || abd >= 17);

    if (isPeak) {
      peakHours.add(h);
      hourlyWeights[h] = 18;
    } else if (dem < 1) {
      hourlyWeights[h] = 0.5;
    } else if (abd < 7 && dem < (isSaturday ? 8 : 17)) {
      hourlyWeights[h] = 1;
    } else {
      hourlyWeights[h] = 5;
    }
  }

  if (peakHours.size === 0) {
    if (isSaturday) {
      peakHours.add(9);
      peakHours.add(10);
      peakHours.add(11);
    } else {
      peakHours.add(9);
      peakHours.add(10);
      peakHours.add(11);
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

export function buildWeeklySmartPlan(params: {
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  absences: TeamAbsence[];
  weekMonday: string;
  settings: AnalyticsSettings;
  telephony: TelephonyAnalyticsResponse | null;
  workdeskHistory: WorkdeskHistoryResponse | null;
}): WeeklySmartPlan {
  const { agents, shifts, absences, weekMonday, settings, telephony, workdeskHistory } = params;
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

  const days: DailySmartPlan[] = weekDays.map((dayInfo) => {
    const { demandByHour, peakHours, hourlyWeights } = buildDemandCurveForDay(
      dayInfo.isSaturday,
      settings,
      telephony
    );

    const workingEntries: Array<{
      agent: CallCenterAgent;
      currentStart: string;
      currentEnd: string;
      profile: AgentPerformanceProfile;
      callsPerHour: number;
    }> = [];
    const offAgents: DailySmartOffAgent[] = [];

    for (const ag of activeVoiceAgents) {
      const abs = findAbsenceForPersonOnDate(ag.id, dayInfo.date, absences, true);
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
      const abs = findAbsenceForPersonOnDate(nv.id, dayInfo.date, absences, true);
      if (abs) continue;
      const resolved = resolveAgentShiftForDate(nv, dayInfo.date, dayInfo.weekday, shiftMap);
      if (!resolved.isOff) nonVoiceWorkingNames.push(nv.name);
    }

    // Otimização de chegadas para QUEM TRABALHA NESTE DIA EXATO
    const assignedStart = new Map<string, string>();
    const lockedIds = new Set<string>();

    if (dayInfo.isSaturday) {
      // Sábado: 2 aberturas às 07:00 (priorizando estagiário / quem já abre às 07:00 / menor carga no pico), restante às 08:00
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
      // Seg–Sex:
      for (const e of workingEntries) {
        const nk = normalizeAgentNameKey(e.agent.name);
        if (FIXED_CLOSERS_19.has(nk)) {
          assignedStart.set(e.agent.id, "11:48");
          lockedIds.add(e.agent.id);
        } else if (
          COLLEGE_MAX_1820.has(nk) &&
          timeToMinutes(e.currentStart) + e.agent.dailyMinutes > 18 * 60 + 20
        ) {
          assignedStart.set(e.agent.id, "11:08");
        } else {
          assignedStart.set(e.agent.id, e.currentStart);
        }
      }

      const morningOrIntern = workingEntries.filter((e) => e.agent.period !== "tarde");
      const minOpeners = Math.min(2, morningOrIntern.length);

      // Se menos de 2 pessoas da manhã/estágio estiverem em 07:00 (ex: folga do Guilherme ou Leo), escolhe o substituto mais leve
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
        // Pequena estabilidade para não trocar chegadas sem ganho real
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

    const items: DailySmartAgentItem[] = workingEntries.map((e) => {
      const sugStart = assignedStart.get(e.agent.id) ?? e.currentStart;
      const sugEnd = computeEndTime(sugStart, e.agent.dailyMinutes);
      const changedArrival = sugStart !== e.currentStart;
      const suggestedPauses = pausesMap.get(e.agent.id) ?? [];
      const nk = normalizeAgentNameKey(e.agent.name);

      const constraintTag = FIXED_CLOSERS_19.has(nk) && !dayInfo.isSaturday
        ? "Fechamento 19h"
        : COLLEGE_MAX_1820.has(nk) && !dayInfo.isSaturday
          ? "Faculdade ≤18:20"
          : e.profile.avgPausesPerDay >= 8
            ? `Alerta ${e.profile.avgPausesPerDay.toFixed(0)} pausas/d`
            : undefined;

      let p1Label = "—";
      let lancheLabel = "—";
      let p2Label = "—";

      if (e.agent.period === "estagiário" || e.agent.dailyMinutes <= 360) {
        if (suggestedPauses[0]) {
          lancheLabel = `${formatPauseRange(sugStart, suggestedPauses[0])} (15m)`;
        }
      } else {
        if (suggestedPauses[0]) p1Label = formatPauseRange(sugStart, suggestedPauses[0]);
        if (suggestedPauses[1]) lancheLabel = formatPauseRange(sugStart, suggestedPauses[1]);
        if (suggestedPauses[2]) p2Label = formatPauseRange(sugStart, suggestedPauses[2]);
      }

      const pausesSummary = suggestedPauses
        .map((p) => `${formatPauseRange(sugStart, p)} (${p.durationMinutes}m)`)
        .join(" · ");

      let reason = "";
      if (dayInfo.isSaturday) {
        reason =
          sugStart === "07:00"
            ? "Escalado na abertura de sábado (07h) para cobrir o início da operação."
            : "Concentrado às 08h para segurar o pico de sábado (09h–12h) com pausas sem choque.";
      } else if (FIXED_CLOSERS_19.has(nk)) {
        reason = closerOffToday
          ? "Fechamento prioritário 11:48–19:00 (cobrindo folga no trio de fechamento)."
          : "Mantido no trio fixo de fechamento até 19:00 com pausas NR-17 escalonadas.";
      } else if (changedArrival && COLLEGE_MAX_1820.has(nk)) {
        reason = `Antecipado para ${sugStart}–${sugEnd} (respeita faculdade ≤18:20) para reforçar o pico das 10h–11h.`;
      } else if (changedArrival && sugStart === "07:00" && openerOffToday) {
        reason = `Cobre abertura às 07:00 devido à folga/OFF na abertura deste dia.`;
      } else if (changedArrival) {
        reason = `Ajustado para ${sugStart}–${sugEnd} equilibrando a força da equipe nos picos do dia.`;
      } else if (e.profile.tier === "alto") {
        reason = `Alta entrega (${e.profile.callsPerDay.toFixed(1)}/d) protegida nos picos com pausas NR-17 em janelas calmas.`;
      } else if (e.profile.tier === "desenvolvimento") {
        reason = `Horário otimizado (${e.profile.callsPerDay.toFixed(1)}/d) e pausas escalonadas para acompanhar aderência.`;
      } else {
        reason = "Chegada equilibrada para as folgas do dia; pausas NR-17 sem sobreposição.";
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

    // Ordenação visual limpa: por chegada sugerida, depois por início da 1ª pausa
    items.sort((a, b) => {
      const da = timeToMinutes(a.suggestedStart);
      const db = timeToMinutes(b.suggestedStart);
      if (da !== db) return da - db;
      const pa = a.suggestedPauses[0]?.startMinuteOffset ?? 0;
      const pb = b.suggestedPauses[0]?.startMinuteOffset ?? 0;
      return (da + pa) - (db + pb);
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
    const closers19Count = items.filter(
      (i) => timeToMinutes(i.suggestedEnd) >= 19 * 60
    ).length;

    return {
      date: dayInfo.date,
      dayMonth: formatDayMonth(dayInfo.date),
      shortLabel: dayInfo.shortLabel,
      fullLabel: dayInfo.fullLabel,
      weekday: dayInfo.weekday,
      isSaturday: dayInfo.isSaturday,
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
  });

  return {
    weekMonday,
    days,
    profilesByAgentId,
  };
}

export function formatDailySmartPlanForWhatsApp(dayPlan: DailySmartPlan): string {
  const lines: string[] = [];
  lines.push(`📋 *ESCALA DE CHEGADAS & PAUSAS NR-17*`);
  lines.push(`📅 *${dayPlan.fullLabel} (${dayPlan.dayMonth})*`);
  lines.push("");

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
