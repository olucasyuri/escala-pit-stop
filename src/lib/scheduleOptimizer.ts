import {
  OPERATING_HOURS,
  computeEndTime,
  minutesToTime,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import type { CallCenterAgent, PauseBlock } from "@/types/schedule";
import type {
  TelephonyAgentStat,
  TelephonyAnalyticsResponse,
  TelephonyHourlyStat,
} from "@/types/telephony";

export interface ShiftSuggestionItem {
  agentId: string;
  agentName: string;
  period: CallCenterAgent["period"];
  currentStart: string;
  currentEnd: string;
  suggestedStart: string;
  suggestedEnd: string;
  currentSatStart: string;
  currentSatEnd: string;
  suggestedSatStart: string;
  suggestedSatEnd: string;
  changedWeekday: boolean;
  changedSaturday: boolean;
  reason: string;
  currentPauses: PauseBlock[];
  suggestedPausesForCurrentShift: PauseBlock[];
  suggestedPausesForNewShift: PauseBlock[];
  suggestedSatPauses: PauseBlock[];
}

export interface HourlyComparisonPoint {
  hour: number;
  label: string;
  realDemand: number;
  realAbandonRate: number;
  erlangTarget: number;
  currentAgentsOnline: number;
  suggestedAgentsOnline: number;
  currentPausesInHour: number;
  suggestedPausesInHour: number;
  isPeakHour: boolean;
}

export interface ManagementLunchSuggestion {
  best1hRange: string;
  best2hRange: string;
  avgDemandInWindow: number;
  avgAbandonInWindow: number;
  avoidRanges: string[];
}

export interface ScheduleOptimizationPlan {
  items: ShiftSuggestionItem[];
  changedShiftsCount: number;
  changedPausesCount: number;
  hourlyComparison: HourlyComparisonPoint[];
  peakHours: number[];
  metrics: {
    currentDeficitHours: number;
    suggestedDeficitHours: number;
    currentPeakMaxSimultaneousPauses: number;
    suggestedPeakMaxSimultaneousPauses: number;
    currentPeakPauseMinutes: number;
    suggestedPeakPauseMinutes: number;
  };
  lunchSuggestion: ManagementLunchSuggestion;
}

export interface AgentCoachingInsight {
  agentName: string;
  stat: TelephonyAgentStat;
  severity: "critico" | "atencao" | "destaque" | "estavel";
  headline: string;
  detail: string;
  suggestedTrainingTitle?: string;
  suggestedTrainingCategory?: "tma_qualidade" | "processo" | "comportamental" | "tecnico";
  suggestedNoteType: "alerta" | "feedback" | "elogio";
  suggestedNoteTitle: string;
  suggestedNoteContent: string;
}

const MORNING_CANDIDATES = ["07:00", "07:30", "08:00", "08:30", "09:00"];
const AFTERNOON_CANDIDATES = ["09:48", "10:00", "10:30", "10:48", "11:08", "11:48"];
const INTERN_CANDIDATES = ["07:00", "07:30", "08:00"];

function normalizeKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function matchTelephonyStatForAgent(
  agentName: string,
  telephony: TelephonyAnalyticsResponse | null
): TelephonyAgentStat | null {
  if (!telephony) return null;
  const target = normalizeKey(agentName);
  if (!target) return null;

  for (const st of telephony.agents) {
    if (st.category !== "cc_team") continue;
    const key = normalizeKey(st.agentName);
    if (key === target || key.includes(target) || target.includes(key)) {
      return st;
    }
  }
  return null;
}

function getPeakHourSet(hourly: TelephonyHourlyStat[]): Set<number> {
  const peaks = new Set<number>();
  for (const h of hourly) {
    if (h.hour >= 8 && h.hour <= 17 && (h.totalAvg >= 20 || h.abandonRate >= 17)) {
      peaks.add(h.hour);
    }
  }
  if (peaks.size === 0) {
    peaks.add(9);
    peaks.add(10);
    peaks.add(11);
    peaks.add(15);
    peaks.add(16);
  }
  return peaks;
}

function computeHourlyWeightMap(hourly: TelephonyHourlyStat[]): Record<number, number> {
  const weights: Record<number, number> = {};
  for (const h of OPERATING_HOURS) {
    const slot = hourly.find((x) => x.hour === h);
    if (!slot || slot.totalAvg < 1) {
      weights[h] = 0.5;
      continue;
    }
    // Horas de calmaria (ex: 12h–13h com abandono < 7%) ganham peso baixíssimo para atrair pausas
    if (slot.abandonRate < 7 && slot.totalAvg < 17) {
      weights[h] = 1;
    } else if (slot.totalAvg >= 20 || slot.abandonRate >= 17) {
      weights[h] = 18;
    } else {
      weights[h] = 5;
    }
  }
  return weights;
}

function buildOptimizedPausesForAgents(
  entries: Array<{
    agentId: string;
    dailyMinutes: number;
    period: CallCenterAgent["period"];
    start: string;
    end: string;
  }>,
  hourlyWeights: Record<number, number>,
  peakHours: Set<number>
): Map<string, PauseBlock[]> {
  // Ordena por início de turno para escalonamento em cascata limpo
  const sorted = [...entries].sort((a, b) => {
    const da = timeToMinutes(a.start);
    const db = timeToMinutes(b.start);
    if (da !== db) return da - db;
    return a.agentId.localeCompare(b.agentId);
  });

  // Mapa de quantos operadores estão em pausa em cada minuto do dia (0..1439)
  const pauseLoad = new Array<number>(1440).fill(0);
  const result = new Map<string, PauseBlock[]>();

  const pickBestSlot = (
    minStart: number,
    maxStart: number,
    duration: number
  ): number => {
    let bestStart = minStart;
    let bestScore = Number.POSITIVE_INFINITY;

    const clampedMin = Math.max(0, Math.round(minStart / 5) * 5);
    const clampedMax = Math.max(clampedMin, Math.floor(maxStart / 5) * 5);

    for (let s = clampedMin; s <= clampedMax; s += 5) {
      let score = 0;
      for (let m = s; m < s + duration && m < 1440; m++) {
        const hour = Math.floor(m / 60);
        const w = hourlyWeights[hour] ?? 5;
        const load = pauseLoad[m];
        const isPeak = peakHours.has(hour);
        // Penalização severa contra colisões simultâneas nos horários de pico
        const collisionPenalty =
          load === 0 ? 0 : load === 1 ? (isPeak ? 180 : 50) : 400 * load;
        score += w + collisionPenalty;
      }
      if (score < bestScore) {
        bestScore = score;
        bestStart = s;
      }
    }

    for (let m = bestStart; m < bestStart + duration && m < 1440; m++) {
      pauseLoad[m] += 1;
    }
    return bestStart;
  };

  for (const entry of sorted) {
    const startMin = timeToMinutes(entry.start);
    const endMin = timeToMinutes(entry.end);
    const span = Math.max(120, endMin - startMin);

    if (entry.period === "estagiário" || entry.dailyMinutes <= 360) {
      const pStart = pickBestSlot(startMin + 120, endMin - 80, 15);
      result.set(entry.agentId, [
        {
          label: "Pausa Estágio (15m)",
          startMinuteOffset: Math.max(30, pStart - startMin),
          durationMinutes: 15,
        },
      ]);
      continue;
    }

    // NR-17 (10-20-10) com prioridade para alocar Lanche (20m) nas janelas calmas (12h-13h)
    const lancheStart = pickBestSlot(
      startMin + Math.round(span * 0.38),
      Math.min(endMin - 115, startMin + Math.round(span * 0.68)),
      20
    );
    const p1Start = pickBestSlot(
      startMin + 60,
      Math.max(startMin + 65, Math.min(startMin + 165, lancheStart - 45)),
      10
    );
    const p2Start = pickBestSlot(
      Math.max(lancheStart + 55, startMin + 275),
      Math.max(lancheStart + 60, endMin - 40),
      10
    );

    const blocks: PauseBlock[] = [
      {
        label: "Pausa 1 (10m)",
        startMinuteOffset: Math.max(40, p1Start - startMin),
        durationMinutes: 10,
      },
      {
        label: "Lanche (20m)",
        startMinuteOffset: Math.max(120, lancheStart - startMin),
        durationMinutes: 20,
      },
      {
        label: "Pausa 2 (10m)",
        startMinuteOffset: Math.max(220, p2Start - startMin),
        durationMinutes: 10,
      },
    ].sort((a, b) => a.startMinuteOffset - b.startMinuteOffset);

    result.set(entry.agentId, blocks);
  }

  return result;
}

function measurePauseStats(
  entries: Array<{ start: string; end: string; pauses: PauseBlock[] }>,
  peakHours: Set<number>
): {
  perHourPauses: Record<number, number>;
  maxSimultaneousPeak: number;
  totalPeakPauseMinutes: number;
} {
  const perMinute = new Array<number>(1440).fill(0);
  const perHourPauses: Record<number, number> = {};
  for (const h of OPERATING_HOURS) perHourPauses[h] = 0;

  for (const e of entries) {
    const sMin = timeToMinutes(e.start);
    const eMin = timeToMinutes(e.end);
    for (const p of e.pauses) {
      const ps = Math.max(sMin, sMin + p.startMinuteOffset);
      const pe = Math.min(eMin, ps + p.durationMinutes);
      const touchedHours = new Set<number>();
      for (let m = ps; m < pe && m < 1440; m++) {
        perMinute[m] += 1;
        touchedHours.add(Math.floor(m / 60));
      }
      for (const h of Array.from(touchedHours)) {
        if (perHourPauses[h] !== undefined) perHourPauses[h] += 1;
      }
    }
  }

  let maxSimultaneousPeak = 0;
  let totalPeakPauseMinutes = 0;
  for (const h of Array.from(peakHours)) {
    for (let m = h * 60; m < (h + 1) * 60; m++) {
      if (perMinute[m] > maxSimultaneousPeak) maxSimultaneousPeak = perMinute[m];
      totalPeakPauseMinutes += perMinute[m];
    }
  }

  return { perHourPauses, maxSimultaneousPeak, totalPeakPauseMinutes };
}

function computeLunchSuggestion(hourly: TelephonyHourlyStat[]): ManagementLunchSuggestion {
  const candidates = [11, 12, 13, 14].map((h) => {
    const s = hourly.find((x) => x.hour === h);
    return {
      hour: h,
      demand: s?.totalAvg ?? 15,
      abandon: s?.abandonRate ?? 10,
    };
  });

  // Melhor janela de 1h (menor taxa de abandono + menor volume)
  const sorted1h = [...candidates].sort(
    (a, b) => a.abandon * 2 + a.demand - (b.abandon * 2 + b.demand)
  );
  const best1 = sorted1h[0] ?? { hour: 12, demand: 13.2, abandon: 3.0 };

  // Melhor janela de 2h consecutivas (11-13, 12-14, 13-15)
  const pairs = [11, 12, 13].map((h) => {
    const a = hourly.find((x) => x.hour === h);
    const b = hourly.find((x) => x.hour === h + 1);
    const avgDem = ((a?.totalAvg ?? 15) + (b?.totalAvg ?? 15)) / 2;
    const avgAbd = ((a?.abandonRate ?? 10) + (b?.abandonRate ?? 10)) / 2;
    return { startHour: h, avgDem, avgAbd };
  });
  pairs.sort((a, b) => a.avgAbd * 2 + a.avgDem - (b.avgAbd * 2 + b.avgDem));
  const best2 = pairs[0] ?? { startHour: 12, avgDem: 14.1, avgAbd: 3.7 };

  const avoidRanges: string[] = [];
  const morningPeak = hourly.some((h) => h.hour >= 9 && h.hour <= 11 && h.abandonRate >= 15);
  const afternoonPeak = hourly.some((h) => h.hour >= 15 && h.hour <= 16 && h.abandonRate >= 15);
  if (morningPeak) avoidRanges.push("09:00–12:00 (pico da manhã)");
  if (afternoonPeak) avoidRanges.push("15:00–17:00 (pico da tarde)");

  return {
    best1hRange: `${String(best1.hour).padStart(2, "0")}:00 às ${String(best1.hour + 1).padStart(2, "0")}:00`,
    best2hRange: `${String(best2.startHour).padStart(2, "0")}:00 às ${String(best2.startHour + 2).padStart(2, "0")}:00`,
    avgDemandInWindow: best2.avgDem,
    avgAbandonInWindow: best2.avgAbd,
    avoidRanges,
  };
}

export function buildScheduleOptimizationPlan(
  agents: CallCenterAgent[],
  telephony: TelephonyAnalyticsResponse,
  tmaMinutes = 10
): ScheduleOptimizationPlan {
  const voiceAgents = agents
    .filter((a) => a.active && a.countsForVoice !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const hourlyWd = telephony.hourlyWeekdays;
  const hourlySat = telephony.hourlySaturdays;
  const peakHours = getPeakHourSet(hourlyWd);
  const satPeakHours = getPeakHourSet(hourlySat);
  const hourlyWeights = computeHourlyWeightMap(hourlyWd);
  const satWeights = computeHourlyWeightMap(hourlySat);

  // Meta de operadores ativos por hora (Erlang-C sobre a demanda real >=10s)
  const presenceFactor = 5 / 6;
  const targetOnline: Record<number, number> = {};
  const hourWeight: Record<number, number> = {};

  for (const h of OPERATING_HOURS) {
    const slot = hourlyWd.find((x) => x.hour === h);
    const dem = slot?.totalAvg ?? 0;
    const abd = slot?.abandonRate ?? 0;
    const baseNeed = slot ? slot.erlangNeededAvg : 0;
    targetOnline[h] = baseNeed;
    if (h === 7 && dem >= 1) targetOnline[h] = Math.max(2, targetOnline[h]);
    if (h === 18 && dem >= 3) targetOnline[h] = Math.max(3, targetOnline[h]);
    if (h === 19) targetOnline[h] = 0;

    hourWeight[h] = abd >= 17 ? 3.0 : dem >= 15 ? 1.8 : 1.0;
  }

  const computeOnlineMap = (startMap: Map<string, string>): Record<number, number> => {
    const online: Record<number, number> = {};
    for (const h of OPERATING_HOURS) online[h] = 0;
    for (const ag of voiceAgents) {
      const st = startMap.get(ag.id) ?? ag.defaultStart;
      const sMin = timeToMinutes(st);
      const eMin = sMin + ag.dailyMinutes;
      for (const h of OPERATING_HOURS) {
        const ov = Math.max(0, Math.min(eMin, (h + 1) * 60) - Math.max(sMin, h * 60));
        if (ov >= 30) {
          online[h] += (ov / 60) * presenceFactor;
        }
      }
    }
    return online;
  };

  const scoreSchedule = (startMap: Map<string, string>): number => {
    const on = computeOnlineMap(startMap);
    let total = 0;
    for (const h of OPERATING_HOURS) {
      const deficit = Math.max(0, targetOnline[h] - on[h]);
      const excess = Math.max(0, on[h] - (targetOnline[h] + 2.0));
      total += deficit * deficit * hourWeight[h] + excess * 0.15;
    }
    for (const ag of voiceAgents) {
      if ((startMap.get(ag.id) ?? ag.defaultStart) !== ag.defaultStart) {
        total += 0.2;
      }
    }
    return total;
  };

  // Otimização global iterativa (coordinate descent) partindo da escala atual:
  // enxerga manhã + tarde simultaneamente e só move quem realmente melhora a curva global
  const assignedStart = new Map<string, string>(
    voiceAgents.map((a) => [a.id, a.defaultStart])
  );

  const minOpenersRequired = Math.min(
    2,
    voiceAgents.filter((a) => a.period !== "tarde").length
  );
  const minClosersRequired = Math.min(
    2,
    voiceAgents.filter((a) => a.period === "tarde").length
  );

  for (let pass = 0; pass < 4; pass++) {
    let improvedAny = false;
    for (const ag of voiceAgents) {
      const candidates =
        ag.period === "estagiário"
          ? INTERN_CANDIDATES
          : ag.period === "manhã"
            ? MORNING_CANDIDATES
            : AFTERNOON_CANDIDATES;

      const currentC = assignedStart.get(ag.id) ?? ag.defaultStart;
      let bestC = currentC;
      let bestScore = scoreSchedule(assignedStart);

      for (const c of candidates) {
        if (c === currentC) continue;
        assignedStart.set(ag.id, c);

        let openers07 = 0;
        let closers19 = 0;
        for (const a of voiceAgents) {
          const st = assignedStart.get(a.id) ?? a.defaultStart;
          if (st === "07:00") openers07 += 1;
          if (timeToMinutes(st) + a.dailyMinutes >= 19 * 60) closers19 += 1;
        }

        if (openers07 >= minOpenersRequired && closers19 >= minClosersRequired) {
          const sc = scoreSchedule(assignedStart);
          if (sc < bestScore - 1e-6) {
            bestScore = sc;
            bestC = c;
          }
        }
      }

      assignedStart.set(ag.id, bestC);
      if (bestC !== currentC) improvedAny = true;
    }
    if (!improvedAny) break;
  }

  const onlinePerHour = computeOnlineMap(assignedStart);

  // Sábado: 2 aberturas às 07:00 (demanda média 2 lig/h às 07h), demais às 08:00 (pico 09h-12h)
  const satAssignedStart = new Map<string, string>();
  const satOpeners = [...voiceAgents]
    .sort((a, b) => {
      const a7 = a.saturdayStart === "07:00" ? 0 : 1;
      const b7 = b.saturdayStart === "07:00" ? 0 : 1;
      return a7 - b7;
    })
    .slice(0, Math.min(2, voiceAgents.length));
  const satOpenerSet = new Set(satOpeners.map((a) => a.id));
  for (const ag of voiceAgents) {
    satAssignedStart.set(ag.id, satOpenerSet.has(ag.id) ? "07:00" : "08:00");
  }

  // Pausas otimizadas para (a) turnos atuais e (b) turnos sugeridos + sábados
  const pausesForCurrent = buildOptimizedPausesForAgents(
    voiceAgents.map((a) => ({
      agentId: a.id,
      dailyMinutes: a.dailyMinutes,
      period: a.period,
      start: a.defaultStart,
      end: a.defaultEnd,
    })),
    hourlyWeights,
    peakHours
  );

  const pausesForNew = buildOptimizedPausesForAgents(
    voiceAgents.map((a) => {
      const st = assignedStart.get(a.id) ?? a.defaultStart;
      return {
        agentId: a.id,
        dailyMinutes: a.dailyMinutes,
        period: a.period,
        start: st,
        end: computeEndTime(st, a.dailyMinutes),
      };
    }),
    hourlyWeights,
    peakHours
  );

  const pausesForSat = buildOptimizedPausesForAgents(
    voiceAgents.map((a) => {
      const st = satAssignedStart.get(a.id) ?? a.saturdayStart;
      return {
        agentId: a.id,
        dailyMinutes: a.dailyMinutes,
        period: a.period,
        start: st,
        end: computeEndTime(st, a.dailyMinutes),
      };
    }),
    satWeights,
    satPeakHours
  );

  // Calcula cobertura atual vs sugerida por hora
  const currentOnline = computeOnlineMap(
    new Map(voiceAgents.map((a) => [a.id, a.defaultStart]))
  );

  const currentPauseMetrics = measurePauseStats(
    voiceAgents.map((a) => ({
      start: a.defaultStart,
      end: a.defaultEnd,
      pauses: a.pauses,
    })),
    peakHours
  );

  const suggestedPauseMetrics = measurePauseStats(
    voiceAgents.map((a) => {
      const st = assignedStart.get(a.id) ?? a.defaultStart;
      return {
        start: st,
        end: computeEndTime(st, a.dailyMinutes),
        pauses: pausesForNew.get(a.id) ?? a.pauses,
      };
    }),
    peakHours
  );

  const hourlyComparison: HourlyComparisonPoint[] = OPERATING_HOURS.map((h) => {
    const slot = hourlyWd.find((x) => x.hour === h);
    return {
      hour: h,
      label: `${String(h).padStart(2, "0")}h`,
      realDemand: slot?.totalAvg ?? 0,
      realAbandonRate: slot?.abandonRate ?? 0,
      erlangTarget: targetOnline[h] ?? 0,
      currentAgentsOnline: Number((currentOnline[h] ?? 0).toFixed(1)),
      suggestedAgentsOnline: Number((onlinePerHour[h] ?? 0).toFixed(1)),
      currentPausesInHour: currentPauseMetrics.perHourPauses[h] ?? 0,
      suggestedPausesInHour: suggestedPauseMetrics.perHourPauses[h] ?? 0,
      isPeakHour: peakHours.has(h),
    };
  });

  const currentDeficitHours = hourlyComparison.filter(
    (p) => p.erlangTarget > 0 && p.currentAgentsOnline + 0.45 < p.erlangTarget
  ).length;
  const suggestedDeficitHours = hourlyComparison.filter(
    (p) => p.erlangTarget > 0 && p.suggestedAgentsOnline + 0.45 < p.erlangTarget
  ).length;

  const items: ShiftSuggestionItem[] = voiceAgents.map((ag) => {
    const sugStart = assignedStart.get(ag.id) ?? ag.defaultStart;
    const sugEnd = computeEndTime(sugStart, ag.dailyMinutes);
    const sugSatStart = satAssignedStart.get(ag.id) ?? ag.saturdayStart;
    const sugSatEnd = computeEndTime(sugSatStart, ag.dailyMinutes);
    const changedWeekday = sugStart !== ag.defaultStart;
    const changedSaturday = sugSatStart !== ag.saturdayStart;

    const h7Demand = hourlyWd.find((x) => x.hour === 7)?.totalAvg ?? 3.5;
    const peakMorningAbd = Math.max(
      hourlyWd.find((x) => x.hour === 9)?.abandonRate ?? 0,
      hourlyWd.find((x) => x.hour === 10)?.abandonRate ?? 0,
      hourlyWd.find((x) => x.hour === 11)?.abandonRate ?? 0
    );

    let reason = "Horário já bem posicionado nos picos da Central; apenas escalonamento fino das pausas 10-20-10.";
    if (changedWeekday) {
      const diffMin = timeToMinutes(sugStart) - timeToMinutes(ag.defaultStart);
      if (ag.period === "tarde" && diffMin < 0) {
        reason = `Antecipa entrada para ${sugStart}–${sugEnd} para reforçar o pico crítico das 10h–11h (${peakMorningAbd.toFixed(0)}% abandono).`;
      } else if (ag.period === "manhã" && diffMin > 0) {
        reason = `Desloca início para ${sugStart}–${sugEnd} (07h tem só ~${h7Demand.toFixed(1)} lig./h) e segura o pico da tarde às 15h.`;
      } else if (ag.period === "manhã" && diffMin < 0) {
        reason = `Cobre abertura 07h–08h e pico 09h–11h mantendo 2 operadores fixos na abertura.`;
      } else if (ag.period === "tarde" && diffMin > 0) {
        reason = `Garante fechamento da operação até ${sugEnd} sem queda de cobertura às 17h–18h.`;
      } else {
        reason = `Ajuste de janela (${sugStart}–${sugEnd}) alinhado à curva real de demanda (≥10s).`;
      }
    }

    return {
      agentId: ag.id,
      agentName: ag.name,
      period: ag.period,
      currentStart: ag.defaultStart,
      currentEnd: ag.defaultEnd,
      suggestedStart: sugStart,
      suggestedEnd: sugEnd,
      currentSatStart: ag.saturdayStart,
      currentSatEnd: ag.saturdayEnd,
      suggestedSatStart: sugSatStart,
      suggestedSatEnd: sugSatEnd,
      changedWeekday,
      changedSaturday,
      reason,
      currentPauses: ag.pauses,
      suggestedPausesForCurrentShift: pausesForCurrent.get(ag.id) ?? ag.pauses,
      suggestedPausesForNewShift: pausesForNew.get(ag.id) ?? ag.pauses,
      suggestedSatPauses: pausesForSat.get(ag.id) ?? ag.pauses,
    };
  });

  // Mantém referência de tmaMinutes usada na documentação do plano
  void tmaMinutes;

  return {
    items,
    changedShiftsCount: items.filter((i) => i.changedWeekday).length,
    changedPausesCount: items.length,
    hourlyComparison,
    peakHours: Array.from(peakHours).sort((a, b) => a - b),
    metrics: {
      currentDeficitHours,
      suggestedDeficitHours,
      currentPeakMaxSimultaneousPauses: currentPauseMetrics.maxSimultaneousPeak,
      suggestedPeakMaxSimultaneousPauses: suggestedPauseMetrics.maxSimultaneousPeak,
      currentPeakPauseMinutes: currentPauseMetrics.totalPeakPauseMinutes,
      suggestedPeakPauseMinutes: suggestedPauseMetrics.totalPeakPauseMinutes,
    },
    lunchSuggestion: computeLunchSuggestion(hourlyWd),
  };
}

export function buildAgentCoachingInsights(
  agents: CallCenterAgent[],
  telephony: TelephonyAnalyticsResponse | null,
  tmaTargetMinutes = 10
): Map<string, AgentCoachingInsight> {
  const map = new Map<string, AgentCoachingInsight>();
  if (!telephony) return map;

  const tmaLimitSec = tmaTargetMinutes * 60;

  for (const ag of agents) {
    if (!ag.active || ag.countsForVoice === false) continue;
    const stat = matchTelephonyStatForAgent(ag.name, telephony);
    if (!stat || stat.activeWeekdays === 0) continue;

    if (stat.missedOnRamalGe20 >= 5 || stat.callsPerWeekday < 10) {
      map.set(ag.id, {
        agentName: ag.name,
        stat,
        severity: "critico",
        headline: `Atenção prioritária na Central (${stat.callsPerWeekday.toFixed(1)} lig./dia · ${stat.occupancyPct.toFixed(0)}% voz)`,
        detail:
          stat.missedOnRamalGe10 > 0
            ? `${stat.missedOnRamalGe10} chamadas tocaram no ramal ≥10s sem atendimento (${stat.missedOnRamalGe20} com ≥20s).`
            : `Volume abaixo da média da equipe (meta 14 lig./dia).`,
        suggestedTrainingTitle: "Disciplina de Fila, Logon e Atendimento de Ramal",
        suggestedTrainingCategory: "processo",
        suggestedNoteType: "alerta",
        suggestedNoteTitle: "Alinhamento de Produtividade & Ramal (Central Telefônica)",
        suggestedNoteContent: `Base Central (≥10s): ${stat.callsPerWeekday.toFixed(1)} lig./dia (${stat.occupancyPct.toFixed(1)}% ocupação em voz) e ${stat.missedOnRamalGe10} ligações tocadas no ramal sem atendimento (${stat.missedOnRamalGe20} ≥20s). Meta combinada: elevar entrega para 13–14 lig./dia e zerar perdas no ramal.`,
      });
    } else if (stat.tmaSec > tmaLimitSec + 90) {
      const mm = Math.floor(stat.tmaSec / 60);
      const ss = String(Math.round(stat.tmaSec % 60)).padStart(2, "0");
      map.set(ag.id, {
        agentName: ag.name,
        stat,
        severity: "atencao",
        headline: `TMA acima da meta (${mm}:${ss} vs ${tmaTargetMinutes}:00)`,
        detail: `${stat.longCalls30m} chamadas passaram de 30 min. Entrega em voz forte (${stat.callsPerWeekday.toFixed(1)} lig./dia).`,
        suggestedTrainingTitle: "Redução de TMA & Escalonamento de Chamados Complexos",
        suggestedTrainingCategory: "tma_qualidade",
        suggestedNoteType: "feedback",
        suggestedNoteTitle: "Feedback de TMA (Central Telefônica)",
        suggestedNoteContent: `Ótima entrega em horas faladas (${stat.occupancyPct.toFixed(1)}% voz), porém TMA médio em ${mm}:${ss} (meta ${tmaTargetMinutes}:00) com ${stat.longCalls30m} ligações acima de 30 min. Trabalhar objetividade e escalonamento para Retaguarda após 15–20 min.`,
      });
    } else if (stat.shortRamalDrops10to29 >= 5 || stat.callsPerWeekday < 12) {
      map.set(ag.id, {
        agentName: ag.name,
        stat,
        severity: "atencao",
        headline:
          stat.shortRamalDrops10to29 >= 5
            ? `${stat.shortRamalDrops10to29} quedas 10–29s desligadas pelo Ramal`
            : `Ritmo abaixo da média (${stat.callsPerWeekday.toFixed(1)} lig./dia)`,
        detail: `Ocupação atual em ${stat.occupancyPct.toFixed(1)}% · TMA ${Math.floor(stat.tmaSec / 60)}:${String(Math.round(stat.tmaSec % 60)).padStart(2, "0")}.`,
        suggestedTrainingTitle:
          stat.shortRamalDrops10to29 >= 5
            ? "Checagem de Headset/Softphone e Qualidade de Encerramento"
            : "Nivelamento de Ritmo e Constância na Fila de Voz",
        suggestedTrainingCategory: "processo",
        suggestedNoteType: "feedback",
        suggestedNoteTitle: "Alinhamento de Indicadores da Central",
        suggestedNoteContent: `Base Central (≥10s): ${stat.callsPerWeekday.toFixed(1)} lig./dia (${stat.occupancyPct.toFixed(1)}% voz), ${stat.shortRamalDrops10to29} encerramentos curtos (10–29s) pelo ramal. Meta: estabilizar em 13–14 lig./dia.`,
      });
    } else if (
      stat.callsPerWeekday >= 14 &&
      stat.tmaSec <= tmaLimitSec + 50 &&
      stat.missedOnRamalGe10 === 0
    ) {
      map.set(ag.id, {
        agentName: ag.name,
        stat,
        severity: "destaque",
        headline: `Destaque da Central (${stat.callsPerWeekday.toFixed(1)} lig./dia · 0 perdidas)`,
        detail: `Referência do setor em volume, TMA (${Math.floor(stat.tmaSec / 60)}:${String(Math.round(stat.tmaSec % 60)).padStart(2, "0")}) e disciplina de fila.`,
        suggestedNoteType: "elogio",
        suggestedNoteTitle: "Reconhecimento — Destaque da Central Telefônica",
        suggestedNoteContent: `Excelente desempenho medido na Central (≥10s): ${stat.callsPerWeekday.toFixed(1)} lig./dia (${stat.occupancyPct.toFixed(1)}% em voz), TMA dentro da meta e zero ligações perdidas no ramal.`,
      });
    } else {
      map.set(ag.id, {
        agentName: ag.name,
        stat,
        severity: "estavel",
        headline: `Estável na Central (${stat.callsPerWeekday.toFixed(1)} lig./dia)`,
        detail: `Ocupação ${stat.occupancyPct.toFixed(1)}% · TMA ${Math.floor(stat.tmaSec / 60)}:${String(Math.round(stat.tmaSec % 60)).padStart(2, "0")}.`,
        suggestedNoteType: "feedback",
        suggestedNoteTitle: "Acompanhamento de Rotina — Central",
        suggestedNoteContent: `Indicadores dentro da faixa esperada (${stat.callsPerWeekday.toFixed(1)} lig./dia e ${stat.occupancyPct.toFixed(1)}% voz).`,
      });
    }
  }

  return map;
}

export function formatPauseBlocksSummary(startHHMM: string, pauses: PauseBlock[]): string {
  const base = timeToMinutes(startHHMM);
  return pauses
    .map((p) => {
      const s = base + p.startMinuteOffset;
      const e = s + p.durationMinutes;
      return `${minutesToTime(s)}–${minutesToTime(e)} (${p.durationMinutes}m)`;
    })
    .join(" · ");
}
