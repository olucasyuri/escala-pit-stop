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
  constraintTag?: string;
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
    currentOverlapMinutesAllDay: number;
    suggestedOverlapMinutesAllDay: number;
    currentMaxSimultaneousAllDay: number;
    suggestedMaxSimultaneousAllDay: number;
    nr17Compliant: boolean;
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

const MORNING_CANDIDATES = ["07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "09:48"];
const AFTERNOON_MID_CANDIDATES = ["10:30", "10:48"];
const INTERN_CANDIDATES = ["07:00", "07:30", "08:00"];

// Restrições operacionais da gestão:
// - Fechamento 19:00 (11:48-19:00): apenas Fábio, Nanda e Marlisson
// - Fechamento 18:20 (11:08-18:20): Jonas (compõe o quarteto das 18h)
// - Santos e Maria Fernanda: mantêm horário atual definido pela gestão
// - Maria Fernanda: faculdade à noite (saída máxima 18:20; demais da tarde saem até 18:00)
export const FIXED_CLOSERS_19 = new Set(["fabio", "nanda", "marlisson"]);
export const FIXED_CLOSERS_1820 = new Set(["jonas"]);
export const FIXED_CURRENT_SCHEDULE = new Set(["santos", "mariafernanda"]);
export const FIXED_CUSTOM_WEEKDAY_STARTS: Record<string, string> = {
  maiconfelipe: "08:00",
  fabricia: "08:00",
  henrique: "08:00",
  tony: "09:48",
  emanuel: "09:48",
};
export const COLLEGE_MAX_1820 = new Set(["mariafernanda"]);

export function normalizeAgentNameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bsoftcom\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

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

export function buildOptimizedPausesForAgents(
  entries: Array<{
    agentId: string;
    dailyMinutes: number;
    period: CallCenterAgent["period"];
    start: string;
    end: string;
    priorityWeight?: number;
  }>,
  hourlyWeights: Record<number, number>,
  peakHours: Set<number>
): Map<string, PauseBlock[]> {
  // NR-17 Anexo II (Teleatendimento):
  // - 2 pausas de 10 min contínuos + 1 intervalo de 20 min contínuos (ou 15 min estagiário 6h)
  // - TODA pausa deve iniciar após os primeiros 60 min e encerrar antes dos últimos 60 min da jornada
  // - Espaçamento mínimo de trabalho entre pausas consecutivas (>= 35 min)
  // - Objetivo: ZERO choque de pausas no mesmo minuto ao longo de todo o expediente
  const sorted = [...entries].sort((a, b) => {
    const da = timeToMinutes(a.start);
    const db = timeToMinutes(b.start);
    if (da !== db) return da - db;
    const wa = b.priorityWeight ?? 1;
    const wb = a.priorityWeight ?? 1;
    if (wa !== wb) return wa - wb;
    return a.agentId.localeCompare(b.agentId);
  });

  type BlockKind = "intern" | "p1" | "lanche" | "p2";
  interface SolverBlock {
    agentId: string;
    kind: BlockKind;
    dur: number;
    start: number;
    priorityWeight: number;
  }

  const MIN_GAP = 35;
  const info = new Map<
    string,
    { sMin: number; eMin: number; period: CallCenterAgent["period"]; daily: number; priorityWeight: number }
  >();
  const blocks: SolverBlock[] = [];
  const idxByAgent = new Map<string, number[]>();

  for (const e of sorted) {
    const sMin = timeToMinutes(e.start);
    const eMin = Math.max(sMin + 180, timeToMinutes(e.end));
    const pw = e.priorityWeight ?? 1;
    info.set(e.agentId, { sMin, eMin, period: e.period, daily: e.dailyMinutes, priorityWeight: pw });

    if (e.period === "estagiário" || e.dailyMinutes <= 360) {
      const idx = blocks.length;
      idxByAgent.set(e.agentId, [idx]);
      blocks.push({ agentId: e.agentId, kind: "intern", dur: 15, start: sMin + 60, priorityWeight: pw });
    } else {
      const i0 = blocks.length;
      idxByAgent.set(e.agentId, [i0, i0 + 1, i0 + 2]);
      blocks.push({ agentId: e.agentId, kind: "p1", dur: 10, start: sMin + 60, priorityWeight: pw });
      blocks.push({ agentId: e.agentId, kind: "lanche", dur: 20, start: sMin + 120, priorityWeight: pw });
      blocks.push({
        agentId: e.agentId,
        kind: "p2",
        dur: 10,
        start: Math.max(sMin + 180, eMin - 70),
        priorityWeight: pw,
      });
    }
  }

  const occ: Set<number>[] = Array.from({ length: 1440 }, () => new Set<number>());

  const place = (bi: number, s: number) => {
    blocks[bi].start = s;
    const end = Math.min(1440, s + blocks[bi].dur);
    for (let m = s; m < end; m++) {
      occ[m].add(bi);
    }
  };

  const unplace = (bi: number) => {
    const s = blocks[bi].start;
    const end = Math.min(1440, s + blocks[bi].dur);
    for (let m = s; m < end; m++) {
      occ[m].delete(bi);
    }
  };

  const getBounds = (bi: number): [number, number] => {
    const blk = blocks[bi];
    const ag = info.get(blk.agentId)!;
    const inds = idxByAgent.get(blk.agentId)!;
    if (blk.kind === "intern") {
      return [ag.sMin + 60, Math.max(ag.sMin + 60, ag.eMin - 60 - blk.dur)];
    }
    const p1Start = blocks[inds[0]].start;
    const lsStart = blocks[inds[1]].start;
    const p2Start = blocks[inds[2]].start;
    if (blk.kind === "p1") {
      const mn = ag.sMin + 60;
      const mx = Math.max(mn, Math.min(ag.eMin - 60 - blk.dur, lsStart - MIN_GAP - blk.dur));
      return [mn, mx];
    }
    if (blk.kind === "lanche") {
      const mn = Math.max(ag.sMin + 60, p1Start + 10 + MIN_GAP);
      const mx = Math.max(mn, Math.min(ag.eMin - 60 - blk.dur, p2Start - MIN_GAP - blk.dur));
      return [mn, mx];
    }
    const mn = Math.max(ag.sMin + 60, lsStart + 20 + MIN_GAP);
    const mx = Math.max(mn, ag.eMin - 60 - blk.dur);
    return [mn, mx];
  };

  const slotCost = (s: number, dur: number, priorityWeight = 1): number => {
    let cost = 0;
    const end = Math.min(1440, s + dur);
    for (let m = s; m < end; m++) {
      const n = occ[m].size;
      const hr = Math.floor(m / 60);
      const w = (hourlyWeights[hr] ?? 5) * priorityWeight;
      if (n === 0) {
        cost += w;
      } else if (n === 1) {
        cost += (peakHours.has(hr) ? 12000 : 6000) + w;
      } else {
        cost += 50000 * n + w;
      }
    }
    return cost;
  };

  const bestSlotForRange = (
    mn: number,
    mx: number,
    dur: number,
    priorityWeight = 1
  ): { start: number; cost: number } => {
    let cmin = Math.ceil(mn / 5) * 5;
    let cmax = Math.floor(mx / 5) * 5;
    if (cmax < cmin) {
      cmin = mn;
      cmax = mx;
    }
    let bestStart = cmin;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let s = cmin; s <= cmax; s += 5) {
      const sc = slotCost(s, dur, priorityWeight);
      if (sc < bestCost) {
        bestCost = sc;
        bestStart = s;
      }
    }
    return { start: bestStart, cost: bestCost };
  };

  // Fase 1: Alocação inicial (maiores blocos primeiro: Estágio 15m e Lanche 20m, depois P1 e P2)
  // Ordenando por priorityWeight desc para alocar operadores de alta entrega nas janelas calmas primeiro
  const kindOrder: BlockKind[] = ["intern", "lanche", "p1", "p2"];
  for (const kind of kindOrder) {
    const indices: number[] = [];
    for (let bi = 0; bi < blocks.length; bi++) {
      if (blocks[bi].kind === kind) indices.push(bi);
    }
    indices.sort((a, b) => blocks[b].priorityWeight - blocks[a].priorityWeight);

    for (const bi of indices) {
      const blk = blocks[bi];
      const ag = info.get(blk.agentId)!;
      const inds = idxByAgent.get(blk.agentId)!;
      let mn = ag.sMin + 60;
      let mx = ag.eMin - 60 - blk.dur;
      if (kind === "lanche") {
        mn = ag.sMin + 60 + 10 + MIN_GAP;
        mx = Math.max(mn, ag.eMin - 60 - 10 - MIN_GAP - 20);
      } else if (kind === "p1") {
        mx = Math.max(mn, blocks[inds[1]].start - MIN_GAP - 10);
      } else if (kind === "p2") {
        mn = blocks[inds[1]].start + 20 + MIN_GAP;
        mx = Math.max(mn, ag.eMin - 70);
      }
      const best = bestSlotForRange(mn, mx, blk.dur, blk.priorityWeight);
      place(bi, best.start);
    }
  }

  // Fase 2: Refinamento coordenado individual
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (let bi = 0; bi < blocks.length; bi++) {
      const oldS = blocks[bi].start;
      unplace(bi);
      const [mn, mx] = getBounds(bi);
      const best = bestSlotForRange(mn, mx, blocks[bi].dur, blocks[bi].priorityWeight);
      place(bi, best.start);
      if (best.start !== oldS) changed = true;
    }
    if (!changed) break;
  }

  // Fase 3: Cadeia de realocação (profundidade <= 7, orçamento limitado) para ZERAR qualquer choque restante
  const hasCollision = (bi: number): boolean => {
    const s = blocks[bi].start;
    const end = Math.min(1440, s + blocks[bi].dur);
    for (let m = s; m < end; m++) {
      if (occ[m].size > 1) return true;
    }
    return false;
  };

  const tryPlaceZeroCollision = (
    bi: number,
    depth: number,
    visited: Set<number>,
    budget: { left: number },
    totalBudget: { left: number }
  ): boolean => {
    if (budget.left <= 0 || totalBudget.left <= 0) return false;
    budget.left -= 1;
    totalBudget.left -= 1;

    const [mn, mx] = getBounds(bi);
    const dur = blocks[bi].dur;
    let cmin = Math.ceil(mn / 5) * 5;
    let cmax = Math.floor(mx / 5) * 5;
    if (cmax < cmin) {
      cmin = mn;
      cmax = mx;
    }

    const candidates: Array<{ nb: number; wsum: number; s: number; blocker: number }> = [];
    for (let s = cmin; s <= cmax; s += 5) {
      const blockers = new Set<number>();
      let wsum = 0;
      const end = Math.min(1440, s + dur);
      for (let m = s; m < end; m++) {
        for (const other of Array.from(occ[m])) {
          blockers.add(other);
        }
        wsum += hourlyWeights[Math.floor(m / 60)] ?? 5;
      }
      if (blockers.size === 0) {
        candidates.push({ nb: 0, wsum, s, blocker: -1 });
      } else if (depth > 0 && blockers.size === 1) {
        const bj = Array.from(blockers)[0];
        if (!visited.has(bj)) {
          candidates.push({ nb: 1, wsum, s, blocker: bj });
        }
      }
    }

    candidates.sort((a, b) => (a.nb !== b.nb ? a.nb - b.nb : a.wsum - b.wsum));

    for (const cand of candidates) {
      if (cand.nb === 0) {
        place(bi, cand.s);
        return true;
      }
      const bj = cand.blocker;
      const oldSj = blocks[bj].start;
      unplace(bj);
      place(bi, cand.s);
      visited.add(bj);
      if (tryPlaceZeroCollision(bj, depth - 1, visited, budget, totalBudget)) {
        return true;
      }
      visited.delete(bj);
      unplace(bi);
      place(bj, oldSj);
    }

    return false;
  };

  let totalPauseMin = 0;
  for (let bi = 0; bi < blocks.length; bi++) {
    totalPauseMin += blocks[bi].dur;
  }
  let minAllowedStart = Number.POSITIVE_INFINITY;
  let maxAllowedEnd = 0;
  for (const e of sorted) {
    const ag = info.get(e.agentId)!;
    const aStart = ag.sMin + 60;
    const aEnd = ag.eMin - 60;
    if (aStart < minAllowedStart) minAllowedStart = aStart;
    if (aEnd > maxAllowedEnd) maxAllowedEnd = aEnd;
  }
  const availablePauseWindow = Math.max(0, maxAllowedEnd - minAllowedStart);
  const canZeroCollide = totalPauseMin <= availablePauseWindow;

  if (canZeroCollide) {
    const totalBudget = { left: 2200 };
    for (let round = 0; round < 8 && totalBudget.left > 0; round++) {
      const colliding: number[] = [];
      for (let bi = 0; bi < blocks.length; bi++) {
        if (hasCollision(bi)) colliding.push(bi);
      }
      if (colliding.length === 0) break;

      let anyFixed = false;
      for (const bi of colliding) {
        if (totalBudget.left <= 0) break;
        if (!hasCollision(bi)) continue;
        const oldS = blocks[bi].start;
        unplace(bi);
        const ok = tryPlaceZeroCollision(
          bi,
          5,
          new Set([bi]),
          { left: Math.min(500, totalBudget.left) },
          totalBudget
        );
        if (ok) {
          anyFixed = true;
        } else {
          place(bi, oldS);
        }
      }
      if (!anyFixed) break;
    }
  }

  // Fase 4: Polimento de peso de pico SEM introduzir nenhum choque
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let bi = 0; bi < blocks.length; bi++) {
      const oldS = blocks[bi].start;
      unplace(bi);
      const [mn, mx] = getBounds(bi);
      const best = bestSlotForRange(mn, mx, blocks[bi].dur, blocks[bi].priorityWeight);
      if (best.cost < 5000) {
        place(bi, best.start);
        if (best.start !== oldS) changed = true;
      } else {
        place(bi, oldS);
      }
    }
    if (!changed) break;
  }

  const result = new Map<string, PauseBlock[]>();
  for (const e of sorted) {
    const ag = info.get(e.agentId)!;
    const inds = idxByAgent.get(e.agentId)!;
    const agentBlocks: PauseBlock[] = inds
      .map((bi) => {
        const blk = blocks[bi];
        const label =
          blk.kind === "intern"
            ? "Pausa Estágio (15m)"
            : blk.kind === "p1"
              ? "Pausa 1 (10m)"
              : blk.kind === "lanche"
                ? "Lanche (20m)"
                : "Pausa 2 (10m)";
        return {
          label,
          startMinuteOffset: Math.max(60, blk.start - ag.sMin),
          durationMinutes: blk.dur,
        };
      })
      .sort((a, b) => a.startMinuteOffset - b.startMinuteOffset);
    result.set(e.agentId, agentBlocks);
  }

  return result;
}

export const solveNr17ZeroCollisionPauses = buildOptimizedPausesForAgents;

export function measurePauseStats(
  entries: Array<{ start: string; end: string; pauses: PauseBlock[] }>,
  peakHours: Set<number>
): {
  perHourPauses: Record<number, number>;
  maxSimultaneousPeak: number;
  totalPeakPauseMinutes: number;
  overlapMinutesAllDay: number;
  maxSimultaneousAllDay: number;
  nr17Compliant: boolean;
} {
  const perMinute = new Array<number>(1440).fill(0);
  const perHourPauses: Record<number, number> = {};
  for (const h of OPERATING_HOURS) perHourPauses[h] = 0;
  let nr17Compliant = true;

  for (const e of entries) {
    const sMin = timeToMinutes(e.start);
    const eMin = timeToMinutes(e.end);
    let prevEnd = -1;
    const sortedPauses = [...e.pauses].sort(
      (a, b) => a.startMinuteOffset - b.startMinuteOffset
    );
    for (const p of sortedPauses) {
      const ps = Math.max(sMin, sMin + p.startMinuteOffset);
      const pe = Math.min(eMin, ps + p.durationMinutes);
      if (ps - sMin < 60 || eMin - pe < 60) {
        nr17Compliant = false;
      }
      if (prevEnd >= 0 && ps - prevEnd < 30) {
        nr17Compliant = false;
      }
      prevEnd = pe;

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

  let overlapMinutesAllDay = 0;
  let maxSimultaneousAllDay = 0;
  for (let m = 0; m < 1440; m++) {
    if (perMinute[m] > maxSimultaneousAllDay) maxSimultaneousAllDay = perMinute[m];
    if (perMinute[m] > 1) overlapMinutesAllDay += 1;
  }

  return {
    perHourPauses,
    maxSimultaneousPeak,
    totalPeakPauseMinutes,
    overlapMinutesAllDay,
    maxSimultaneousAllDay,
    nr17Compliant,
  };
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
    if (h === 17 && dem >= 10) targetOnline[h] = Math.max(5, targetOnline[h]);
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
  // - Mantém Fábio, Nanda e Marlisson fixos no fechamento 11:48–19:00 (3 fechadores)
  // - Mantém Jonas fixo em 11:08–18:20 (quarteto das 18h: Jonas, Marlisson, Nanda e Fábio)
  // - Mantém Santos e Maria Fernanda no horário atual da escala
  // - Demais operadores da tarde ficam entre 10:30–17:42 e 10:48–18:00 (cobertura 17h–18h sem passar das 18h)
  const assignedStart = new Map<string, string>(
    voiceAgents.map((a) => {
      const nk = normalizeKey(a.name);
      if (FIXED_CLOSERS_19.has(nk)) return [a.id, "11:48"];
      if (FIXED_CLOSERS_1820.has(nk)) return [a.id, "11:08"];
      if (FIXED_CURRENT_SCHEDULE.has(nk)) return [a.id, a.defaultStart];
      if (FIXED_CUSTOM_WEEKDAY_STARTS[nk]) return [a.id, FIXED_CUSTOM_WEEKDAY_STARTS[nk]];
      if (a.period === "tarde" && !AFTERNOON_MID_CANDIDATES.includes(a.defaultStart)) {
        return [a.id, "10:48"];
      }
      if (COLLEGE_MAX_1820.has(nk) && timeToMinutes(a.defaultStart) + a.dailyMinutes > 18 * 60 + 20) {
        return [a.id, "10:48"];
      }
      return [a.id, a.defaultStart];
    })
  );

  const minOpenersRequired = Math.min(
    2,
    voiceAgents.filter((a) => a.period !== "tarde").length
  );

  for (let pass = 0; pass < 4; pass++) {
    let improvedAny = false;
    for (const ag of voiceAgents) {
      const nk = normalizeKey(ag.name);
      // Quarteto das 18h fixo + horários mantidos pela gestão (Santos e Maria Fernanda)
      if (
        FIXED_CLOSERS_19.has(nk) ||
        FIXED_CLOSERS_1820.has(nk) ||
        FIXED_CURRENT_SCHEDULE.has(nk) ||
        Boolean(FIXED_CUSTOM_WEEKDAY_STARTS[nk])
      ) {
        continue;
      }

      const candidates =
        ag.period === "estagiário"
          ? INTERN_CANDIDATES
          : ag.period === "manhã"
            ? MORNING_CANDIDATES
            : AFTERNOON_MID_CANDIDATES;

      const currentC = assignedStart.get(ag.id) ?? ag.defaultStart;
      let bestC = currentC;
      let bestScore = scoreSchedule(assignedStart);

      for (const c of candidates) {
        if (c === currentC) continue;
        // Garantia explícita: Maria Fernanda nunca ultrapassa 18:20 (faculdade)
        if (COLLEGE_MAX_1820.has(nk) && timeToMinutes(c) + ag.dailyMinutes > 18 * 60 + 20) {
          continue;
        }
        assignedStart.set(ag.id, c);

        let openers07 = 0;
        for (const a of voiceAgents) {
          const st = assignedStart.get(a.id) ?? a.defaultStart;
          if (st === "07:00") openers07 += 1;
        }

        if (openers07 >= minOpenersRequired) {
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

    const nk = normalizeKey(ag.name);
    const constraintTag = FIXED_CLOSERS_19.has(nk)
      ? "Fechamento 19h"
      : FIXED_CLOSERS_1820.has(nk)
        ? "Fechamento 18:20"
        : COLLEGE_MAX_1820.has(nk)
          ? "Faculdade ≤18:20"
          : FIXED_CURRENT_SCHEDULE.has(nk)
            ? "Horário Mantido"
            : FIXED_CUSTOM_WEEKDAY_STARTS[nk]
              ? "Horário Definido"
              : undefined;

    let reason = FIXED_CLOSERS_19.has(nk)
      ? "Mantido no trio de fechamento até 19:00 (Fábio, Nanda e Marlisson) com pausas NR-17 sem choque."
      : FIXED_CLOSERS_1820.has(nk)
        ? "Fechamento fixo 11:08–18:20 compondo o quarteto das 18h (Jonas, Marlisson, Nanda e Fábio)."
        : FIXED_CURRENT_SCHEDULE.has(nk)
          ? COLLEGE_MAX_1820.has(nk)
            ? `Horário atual mantido (${sugStart}–${sugEnd}) conforme definição da gestão (respeita faculdade ≤18:20); pausas NR-17 sem choque.`
            : `Horário atual mantido (${sugStart}–${sugEnd}) conforme definição da gestão; pausas NR-17 sem choque.`
          : FIXED_CUSTOM_WEEKDAY_STARTS[nk]
            ? `${sugStart}–${sugEnd} definido pela gestão (equilíbrio manhã/tarde nos picos de 08h–09h e 15h–16h); pausas NR-17 sem choque.`
            : ag.period === "tarde" && sugStart === "10:48"
              ? "Ajustado para 10:48–18:00 cobrindo toda a faixa das 17h–18h sem passar das 18h."
              : "Horário já bem posicionado nos picos da Central; apenas escalonamento NR-17 sem choque de pausas.";
    if (
      changedWeekday &&
      !FIXED_CLOSERS_19.has(nk) &&
      !FIXED_CLOSERS_1820.has(nk) &&
      !FIXED_CURRENT_SCHEDULE.has(nk) &&
      !FIXED_CUSTOM_WEEKDAY_STARTS[nk]
    ) {
      const diffMin = timeToMinutes(sugStart) - timeToMinutes(ag.defaultStart);
      if (COLLEGE_MAX_1820.has(nk)) {
        reason = `Ajustado para ${sugStart}–${sugEnd} (respeita faculdade ≤18:20 e reforça 17h–18h sem passar das 18:00).`;
      } else if (ag.period === "tarde" && sugStart === "10:48") {
        reason = `Alocado em 10:48–18:00 garantindo cobertura das 17h–18h e deixando 18h+ apenas para o quarteto de fechamento.`;
      } else if (ag.period === "tarde" && diffMin < 0) {
        reason = `Antecipa entrada para ${sugStart}–${sugEnd} para reforçar o pico crítico das 10h–11h (${peakMorningAbd.toFixed(0)}% abandono).`;
      } else if (ag.period === "manhã" && diffMin > 0) {
        reason = `Desloca início para ${sugStart}–${sugEnd} (07h tem só ~${h7Demand.toFixed(1)} lig./h) e segura o pico da tarde às 15h.`;
      } else if (ag.period === "manhã" && diffMin < 0) {
        reason = `Cobre abertura 07h–08h e pico 09h–11h mantendo 2 operadores fixos na abertura.`;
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
      constraintTag,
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
      currentOverlapMinutesAllDay: currentPauseMetrics.overlapMinutesAllDay,
      suggestedOverlapMinutesAllDay: suggestedPauseMetrics.overlapMinutesAllDay,
      currentMaxSimultaneousAllDay: currentPauseMetrics.maxSimultaneousAllDay,
      suggestedMaxSimultaneousAllDay: suggestedPauseMetrics.maxSimultaneousAllDay,
      nr17Compliant: suggestedPauseMetrics.nr17Compliant,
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
