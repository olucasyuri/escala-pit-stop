import { OPERATING_HOURS, addDays, formatDayMonth } from "@/lib/scheduleEngine";
import type {
  TelephonyAgentStat,
  TelephonyAnalyticsResponse,
  TelephonyCallRow,
  TelephonyDailyStat,
  TelephonyForecastDay,
  TelephonyHourlyStat,
  TelephonyImportItem,
  TelephonyQueueStat,
  TelephonyWeekdayStat,
} from "@/types/telephony";

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

// Feriados conhecidos (para não distorcer a média de dias úteis normais)
const KNOWN_HOLIDAYS = new Set<string>([
  "2026-11-02",
  "2026-11-15",
  "2026-11-20",
  "2026-12-08",
  "2026-12-25",
  "2027-01-01",
]);

function factorial(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function erlangC(trafficErlangs: number, agents: number): number {
  if (agents <= trafficErlangs) return 1;
  let sum = 0;
  for (let k = 0; k < agents; k++) {
    sum += Math.pow(trafficErlangs, k) / factorial(k);
  }
  const last =
    (Math.pow(trafficErlangs, agents) / factorial(agents)) *
    (agents / (agents - trafficErlangs));
  return last / (sum + last);
}

/**
 * Calcula quantos operadores em linha são necessários (Erlang-C)
 * para atender `callsPerHour` com `tmaMin` (10 min), meta 80% em até 60s.
 */
export function computeErlangAgents(
  callsPerHour: number,
  tmaMin = 10,
  targetServiceLevel = 0.8,
  targetWaitSec = 60
): number {
  if (callsPerHour <= 0.2) return 0;
  const a = callsPerHour * (tmaMin / 60);
  let n = Math.max(1, Math.floor(a) + 1);
  while (n < 40) {
    const pw = erlangC(a, n);
    const sl = 1 - pw * Math.exp((-(n - a) * targetWaitSec) / (tmaMin * 60));
    if (sl >= targetServiceLevel) return n;
    n++;
  }
  return n;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)));
  return sorted[idx];
}

export function formatSecAsMmSs(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function computeTelephonyAnalytics(params: {
  allRows: TelephonyCallRow[];
  imports: TelephonyImportItem[];
  minDurationSec: number;
  dateFrom: string | null;
  dateTo: string | null;
  availableFrom: string | null;
  availableTo: string | null;
  tmaTargetMinutes?: number;
}): TelephonyAnalyticsResponse {
  const {
    allRows,
    imports,
    minDurationSec,
    dateFrom,
    dateTo,
    availableFrom,
    availableTo,
    tmaTargetMinutes = 10,
  } = params;

  const queuesSet = new Set<string>();
  let excludedShortAnswered = 0;
  let excludedShortAbandoned = 0;

  const validAnswered: TelephonyCallRow[] = [];
  const validAbandoned: TelephonyCallRow[] = [];

  for (const r of allRows) {
    queuesSet.add(r.queueName);
    if (r.durationSec < minDurationSec) {
      if (r.callType === "answered") excludedShortAnswered++;
      else excludedShortAbandoned++;
      continue;
    }
    if (r.callType === "answered") validAnswered.push(r);
    else validAbandoned.push(r);
  }

  const attByDate = new Map<string, TelephonyCallRow[]>();
  const abdByDate = new Map<string, TelephonyCallRow[]>();
  const dateWeekdayMap = new Map<string, number>();

  for (const r of validAnswered) {
    dateWeekdayMap.set(r.callDate, r.weekday);
    const list = attByDate.get(r.callDate);
    if (list) list.push(r);
    else attByDate.set(r.callDate, [r]);
  }
  for (const r of validAbandoned) {
    dateWeekdayMap.set(r.callDate, r.weekday);
    const list = abdByDate.get(r.callDate);
    if (list) list.push(r);
    else abdByDate.set(r.callDate, [r]);
  }

  const allDates = Array.from(dateWeekdayMap.keys()).sort();

  // Classificação de dias:
  // Dia útil normal: Seg-Sex, fora de feriados conhecidos, e com volume mínimo (>= 40) para não distorcer por feriados locais
  // Sábado normal: Sábado com pelo menos 20 atendidas (exclui sábados com queda/sem voz como 12/12)
  const normalWeekdays: string[] = [];
  const normalSaturdays: string[] = [];

  const daily: TelephonyDailyStat[] = allDates.map((d) => {
    const wd = dateWeekdayMap.get(d) ?? 1;
    const aList = attByDate.get(d) ?? [];
    const bList = abdByDate.get(d) ?? [];
    const total = aList.length + bList.length;
    const talkSec = aList.reduce((acc, r) => acc + r.durationSec, 0);
    const waitSec = bList.reduce((acc, r) => acc + r.durationSec, 0);
    const activeAgents = new Set(aList.map((r) => r.agentName)).size;
    const isHoliday = KNOWN_HOLIDAYS.has(d);
    const isWeekendOrHoliday = wd === 0 || isHoliday;

    if (wd >= 1 && wd <= 5 && !isHoliday && aList.length >= 40) {
      normalWeekdays.push(d);
    } else if (wd === 6 && !isHoliday && aList.length >= 20) {
      normalSaturdays.push(d);
    }

    return {
      date: d,
      dayMonth: formatDayMonth(d),
      weekday: wd,
      weekdayLabel: WEEKDAY_SHORT[wd] ?? "",
      isWeekendOrHoliday,
      answered: aList.length,
      abandoned: bList.length,
      total,
      abandonRate: total > 0 ? (100 * bList.length) / total : 0,
      avgTmaSec: aList.length > 0 ? talkSec / aList.length : 0,
      avgWaitSec: bList.length > 0 ? waitSec / bList.length : 0,
      talkHours: talkSec / 3600,
      activeAgents,
    };
  });

  // Fallback se o filtro selecionado tiver poucos dias (ex: 1 dia ou semana específica)
  const wdSampleDates =
    normalWeekdays.length > 0
      ? normalWeekdays
      : allDates.filter((d) => {
          const wd = dateWeekdayMap.get(d) ?? 1;
          return wd >= 1 && wd <= 5;
        });
  const satSampleDates =
    normalSaturdays.length > 0
      ? normalSaturdays
      : allDates.filter((d) => (dateWeekdayMap.get(d) ?? 0) === 6);

  const buildHourly = (sampleDates: string[]): TelephonyHourlyStat[] => {
    const nDays = Math.max(1, sampleDates.length);
    return OPERATING_HOURS.map((hour) => {
      let ansTotal = 0;
      let abdTotal = 0;
      let talkSecSum = 0;
      let waitSecSum = 0;
      let activeAgSum = 0;
      const totPerDay: number[] = [];

      for (const d of sampleDates) {
        const aH = (attByDate.get(d) ?? []).filter((r) => r.callHour === hour);
        const bH = (abdByDate.get(d) ?? []).filter((r) => r.callHour === hour);
        ansTotal += aH.length;
        abdTotal += bH.length;
        talkSecSum += aH.reduce((acc, r) => acc + r.durationSec, 0);
        waitSecSum += bH.reduce((acc, r) => acc + r.durationSec, 0);
        activeAgSum += new Set(aH.map((r) => r.agentName)).size;
        totPerDay.push(aH.length + bH.length);
      }

      const answeredAvg = sampleDates.length > 0 ? ansTotal / nDays : 0;
      const abandonedAvg = sampleDates.length > 0 ? abdTotal / nDays : 0;
      const totalAvg = answeredAvg + abandonedAvg;
      const p85Total = sampleDates.length > 0 ? percentile(totPerDay, 0.85) : 0;
      const maxTotal = sampleDates.length > 0 ? Math.max(...totPerDay) : 0;
      const sumBoth = ansTotal + abdTotal;

      return {
        hour,
        label: `${String(hour).padStart(2, "0")}h`,
        answeredTotal: ansTotal,
        abandonedTotal: abdTotal,
        answeredAvg,
        abandonedAvg,
        totalAvg,
        p85Total,
        maxTotal,
        abandonRate: sumBoth > 0 ? (100 * abdTotal) / sumBoth : 0,
        avgTmaSec: ansTotal > 0 ? talkSecSum / ansTotal : 0,
        avgWaitSec: abdTotal > 0 ? waitSecSum / abdTotal : 0,
        activeAgentsAvg: sampleDates.length > 0 ? activeAgSum / nDays : 0,
        erlangNeededAvg: computeErlangAgents(totalAvg, tmaTargetMinutes),
        erlangNeededP85: computeErlangAgents(p85Total, tmaTargetMinutes),
      };
    });
  };

  const hourlyWeekdays = buildHourly(wdSampleDates);
  const hourlySaturdays = buildHourly(satSampleDates);

  // Curva sugerida para calibrar a escala (arredondada para inteiro)
  const suggestedWeekdayDemand: Record<number, number> = {};
  const suggestedSaturdayDemand: Record<number, number> = {};
  for (const h of hourlyWeekdays) suggestedWeekdayDemand[h.hour] = Math.round(h.totalAvg);
  for (const h of hourlySaturdays) suggestedSaturdayDemand[h.hour] = Math.round(h.totalAvg);

  // Por dia da semana (Seg=1 .. Sáb=6)
  const byWeekday: TelephonyWeekdayStat[] = [1, 2, 3, 4, 5, 6].map((wd) => {
    const sample = wd === 6 ? satSampleDates : wdSampleDates.filter((d) => dateWeekdayMap.get(d) === wd);
    const n = sample.length;
    if (n === 0) {
      return {
        weekday: wd,
        label: WEEKDAY_SHORT[wd],
        daysCount: 0,
        answeredAvg: 0,
        abandonedAvg: 0,
        totalAvg: 0,
        abandonRate: 0,
        avgTmaSec: 0,
      };
    }
    let aCnt = 0;
    let bCnt = 0;
    let talkSec = 0;
    for (const d of sample) {
      const aL = attByDate.get(d) ?? [];
      const bL = abdByDate.get(d) ?? [];
      aCnt += aL.length;
      bCnt += bL.length;
      talkSec += aL.reduce((acc, r) => acc + r.durationSec, 0);
    }
    const tot = aCnt + bCnt;
    return {
      weekday: wd,
      label: WEEKDAY_SHORT[wd],
      daysCount: n,
      answeredAvg: aCnt / n,
      abandonedAvg: bCnt / n,
      totalAvg: tot / n,
      abandonRate: tot > 0 ? (100 * bCnt) / tot : 0,
      avgTmaSec: aCnt > 0 ? talkSec / aCnt : 0,
    };
  });

  // Por Fila
  const totalValidAll = validAnswered.length + validAbandoned.length;
  const byQueue: TelephonyQueueStat[] = Array.from(queuesSet)
    .map((q) => {
      const aL = validAnswered.filter((r) => r.queueName === q);
      const bL = validAbandoned.filter((r) => r.queueName === q);
      const tot = aL.length + bL.length;
      return {
        queueName: q,
        answered: aL.length,
        abandoned: bL.length,
        total: tot,
        sharePct: totalValidAll > 0 ? (100 * tot) / totalValidAll : 0,
        abandonRate: tot > 0 ? (100 * bL.length) / tot : 0,
        avgTmaSec: aL.length > 0 ? aL.reduce((s, r) => s + r.durationSec, 0) / aL.length : 0,
        avgWaitSec: bL.length > 0 ? bL.reduce((s, r) => s + r.durationSec, 0) / bL.length : 0,
      };
    })
    .filter((q) => q.total > 0)
    .sort((a, b) => b.total - a.total);

  // Produtividade & Rejeições por Operador
  const wdDateSet = new Set(wdSampleDates);
  const attByAgent = new Map<string, TelephonyCallRow[]>();
  const abdByAgent = new Map<string, TelephonyCallRow[]>();
  const agentCatMap = new Map<string, TelephonyCallRow["agentCategory"]>();

  for (const r of validAnswered) {
    agentCatMap.set(r.agentName, r.agentCategory);
    const list = attByAgent.get(r.agentName);
    if (list) list.push(r);
    else attByAgent.set(r.agentName, [r]);
  }
  for (const r of validAbandoned) {
    if (r.agentName !== "*" && r.agentCategory !== "queue") {
      if (!agentCatMap.has(r.agentName)) agentCatMap.set(r.agentName, r.agentCategory);
      const list = abdByAgent.get(r.agentName);
      if (list) list.push(r);
      else abdByAgent.set(r.agentName, [r]);
    }
  }

  const catRank: Record<string, number> = { cc_team: 0, plantao: 1, other: 2, queue: 3 };
  const agents: TelephonyAgentStat[] = Array.from(agentCatMap.keys())
    .filter((name) => name !== "*")
    .map((agentName) => {
      const aAll = attByAgent.get(agentName) ?? [];
      const bAll = abdByAgent.get(agentName) ?? [];
      const cat = agentCatMap.get(agentName) ?? "other";
      const aWd = aAll.filter((r) => wdDateSet.has(r.callDate));
      const activeWeekdays = new Set(aWd.map((r) => r.callDate)).size;
      const callsPerWeekday = activeWeekdays > 0 ? aWd.length / activeWeekdays : 0;
      const talkSecWd = aWd.reduce((s, r) => s + r.durationSec, 0);
      const talkHoursPerWeekday = activeWeekdays > 0 ? talkSecWd / 3600 / activeWeekdays : 0;
      const shiftMin = agentName === "Leo" ? 345 : 392;
      const occupancyPct =
        activeWeekdays > 0 ? (100 * (talkSecWd / 60 / activeWeekdays)) / shiftMin : 0;

      const durs = aAll.map((r) => r.durationSec);
      const tmaSec = durs.length > 0 ? durs.reduce((s, x) => s + x, 0) / durs.length : 0;
      const medSec = median(durs);
      const shortRamalDrops10to29 = aAll.filter(
        (r) => r.durationSec >= 10 && r.durationSec < 30 && r.disconnectBy === "Ramal"
      ).length;
      const longCalls30m = aAll.filter((r) => r.durationSec >= 1800).length;
      const ramalDiscCount = aAll.filter((r) => r.disconnectBy === "Ramal").length;

      const missedGe10 = bAll.filter((r) => r.durationSec >= 10);
      const missedGe20 = bAll.filter((r) => r.durationSec >= 20);
      const avgMissedRingSec =
        missedGe10.length > 0
          ? missedGe10.reduce((s, r) => s + r.durationSec, 0) / missedGe10.length
          : 0;
      const maxMissedRingSec =
        missedGe10.length > 0 ? Math.max(...missedGe10.map((r) => r.durationSec)) : 0;

      return {
        agentName,
        category: cat,
        activeWeekdays,
        totalAnswered: aAll.length,
        weekdayAnswered: aWd.length,
        callsPerWeekday,
        talkHoursPerWeekday,
        occupancyPct,
        tmaSec,
        medianSec: medSec,
        shortRamalDrops10to29,
        longCalls30m,
        missedOnRamalGe10: missedGe10.length,
        missedOnRamalGe20: missedGe20.length,
        avgMissedRingSec,
        maxMissedRingSec,
        ramalDisconnectPct: aAll.length > 0 ? (100 * ramalDiscCount) / aAll.length : 0,
      };
    })
    .sort((a, b) => {
      const ra = catRank[a.category] ?? 9;
      const rb = catRank[b.category] ?? 9;
      if (ra !== rb) return ra - rb;
      return b.callsPerWeekday - a.callsPerWeekday;
    });

  // Recontato no mesmo dia (atendidas) + Clientes perdidos reais (desistentes sem atendimento no mesmo dia)
  const phoneDayCounts = new Map<string, number>();
  const answeredPhoneDaySet = new Set<string>();
  for (const r of validAnswered) {
    if (r.phone.length >= 8) {
      const k = `${r.callDate}__${r.phone}`;
      phoneDayCounts.set(k, (phoneDayCounts.get(k) ?? 0) + 1);
      answeredPhoneDaySet.add(k);
    }
  }
  let recontactExtraCalls = 0;
  for (const cnt of Array.from(phoneDayCounts.values())) {
    if (cnt >= 2) recontactExtraCalls += cnt - 1;
  }
  const recontactRatePct =
    validAnswered.length > 0 ? (100 * recontactExtraCalls) / validAnswered.length : 0;

  const abdPhoneDaySet = new Set<string>();
  for (const d of wdSampleDates) {
    for (const r of abdByDate.get(d) ?? []) {
      if (r.phone.length >= 8) abdPhoneDaySet.add(`${d}__${r.phone}`);
    }
  }
  let trulyLostCount = 0;
  for (const k of Array.from(abdPhoneDaySet)) {
    if (!answeredPhoneDaySet.has(k)) trulyLostCount++;
  }
  const trulyLostClientsPerDay =
    wdSampleDates.length > 0 ? trulyLostCount / wdSampleDates.length : 0;

  // Ocupação média e lig/operador/dia da equipe CC
  const ccAgents = agents.filter((a) => a.category === "cc_team" && a.activeWeekdays > 0);
  const avgVoiceOccupancyPct =
    ccAgents.length > 0
      ? ccAgents.reduce((s, a) => s + a.occupancyPct, 0) / ccAgents.length
      : 0;
  const avgCallsPerAgentDay =
    ccAgents.length > 0
      ? ccAgents.reduce((s, a) => s + a.callsPerWeekday, 0) / ccAgents.length
      : 0;

  // Médias de dias úteis e sábados
  const wdAttSum = wdSampleDates.reduce((s, d) => s + (attByDate.get(d)?.length ?? 0), 0);
  const wdAbdSum = wdSampleDates.reduce((s, d) => s + (abdByDate.get(d)?.length ?? 0), 0);
  const satAttSum = satSampleDates.reduce((s, d) => s + (attByDate.get(d)?.length ?? 0), 0);
  const satAbdSum = satSampleDates.reduce((s, d) => s + (abdByDate.get(d)?.length ?? 0), 0);

  const avgWeekdayAnswered = wdSampleDates.length > 0 ? wdAttSum / wdSampleDates.length : 0;
  const avgWeekdayAbandoned = wdSampleDates.length > 0 ? wdAbdSum / wdSampleDates.length : 0;
  const avgWeekdayTotal = avgWeekdayAnswered + avgWeekdayAbandoned;

  const avgSaturdayAnswered = satSampleDates.length > 0 ? satAttSum / satSampleDates.length : 0;
  const avgSaturdayAbandoned = satSampleDates.length > 0 ? satAbdSum / satSampleDates.length : 0;
  const avgSaturdayTotal = avgSaturdayAnswered + avgSaturdayAbandoned;

  // Previsão de Demanda Futura (próximos 7 dias operacionais Seg–Sáb após a última data no histórico)
  const recentWdDates = wdSampleDates.slice(-5);
  const recentAvgWeekdayTotal =
    recentWdDates.length > 0
      ? recentWdDates.reduce(
          (s, d) => s + (attByDate.get(d)?.length ?? 0) + (abdByDate.get(d)?.length ?? 0),
          0
        ) / recentWdDates.length
      : avgWeekdayTotal;

  const rawTrend = avgWeekdayTotal > 0 ? recentAvgWeekdayTotal / avgWeekdayTotal : 1;
  // Suavização 55% histórico + 45% tendência recente (clamp 0.80..1.45)
  const trendMultiplier = Math.max(0.8, Math.min(1.45, 0.55 + 0.45 * rawTrend));

  const lastDateIso = allDates[allDates.length - 1] ?? "2026-12-16";
  const wdPeakSlot = hourlyWeekdays.reduce(
    (best, cur) => (cur.totalAvg > best.totalAvg ? cur : best),
    hourlyWeekdays[0]
  );
  const satPeakSlot = hourlySaturdays.reduce(
    (best, cur) => (cur.totalAvg > best.totalAvg ? cur : best),
    hourlySaturdays[0]
  );

  const forecastDays: TelephonyForecastDay[] = [];
  let cursor = lastDateIso;
  let guard = 0;
  while (forecastDays.length < 7 && guard < 14) {
    guard++;
    cursor = addDays(cursor, 1);
    const [y, m, day] = cursor.split("-").map(Number);
    const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    if (wd === 0 || KNOWN_HOLIDAYS.has(cursor)) continue;

    const wdStat = byWeekday.find((w) => w.weekday === wd);
    const baseline =
      wdStat && wdStat.daysCount > 0
        ? wdStat.totalAvg
        : wd === 6
          ? avgSaturdayTotal
          : avgWeekdayTotal;
    const trendTotal = Math.round(baseline * (wd === 6 ? Math.min(1.15, trendMultiplier) : trendMultiplier));
    // Capacidade confortável por agente/dia (45% ocupação * 392 min / 10 min ≈ 17.6 lig/dia)
    const recommendedVoiceAgents = Math.max(
      wd === 6 ? 5 : 10,
      Math.ceil(trendTotal / ((392 * 0.45) / tmaTargetMinutes))
    );
    const peakRef = wd === 6 ? satPeakSlot : wdPeakSlot;
    const peakHourCalls = Math.round(
      (peakRef?.totalAvg ?? 0) * (wd === 6 ? 1 : trendMultiplier)
    );

    const riskLevel: "baixo" | "medio" | "alto" =
      wd === 6
        ? trendTotal >= 100
          ? "medio"
          : "baixo"
        : trendTotal >= 245
          ? "alto"
          : trendTotal >= 210
            ? "medio"
            : "baixo";

    forecastDays.push({
      date: cursor,
      dayMonth: formatDayMonth(cursor),
      weekday: wd,
      weekdayLabel: WEEKDAY_SHORT[wd],
      baselineTotal: Math.round(baseline),
      trendTotal,
      expectedAnswered: Math.round(trendTotal * 0.92), // meta <= 8% abandono
      recommendedVoiceAgents,
      peakHourLabel: peakRef?.label ?? "09h",
      peakHourCalls,
      riskLevel,
    });
  }

  const allAttDurs = validAnswered.map((r) => r.durationSec);
  const allAbdDurs = validAbandoned.map((r) => r.durationSec);
  const totalTalkSec = allAttDurs.reduce((s, x) => s + x, 0);
  const totalWaitSec = allAbdDurs.reduce((s, x) => s + x, 0);

  return {
    minDurationSec,
    dateFrom,
    dateTo,
    availableFrom,
    availableTo,
    queues: Array.from(queuesSet).sort(),
    excludedShortAnswered,
    excludedShortAbandoned,
    kpis: {
      totalAnswered: validAnswered.length,
      totalAbandoned: validAbandoned.length,
      totalCalls: totalValidAll,
      abandonRate: totalValidAll > 0 ? (100 * validAbandoned.length) / totalValidAll : 0,
      avgTmaSec: allAttDurs.length > 0 ? totalTalkSec / allAttDurs.length : 0,
      medianTmaSec: median(allAttDurs),
      avgWaitSec: allAbdDurs.length > 0 ? totalWaitSec / allAbdDurs.length : 0,
      medianWaitSec: median(allAbdDurs),
      totalTalkHours: totalTalkSec / 3600,
      normalWeekdaysCount: wdSampleDates.length,
      normalSaturdaysCount: satSampleDates.length,
      avgWeekdayAnswered,
      avgWeekdayAbandoned,
      avgWeekdayTotal,
      avgSaturdayAnswered,
      avgSaturdayAbandoned,
      avgSaturdayTotal,
      avgVoiceOccupancyPct,
      avgCallsPerAgentDay,
      recontactRatePct,
      recontactExtraCalls,
      trulyLostClientsPerDay,
      totalMissedOnRamalGe10: agents.reduce((s, a) => s + a.missedOnRamalGe10, 0),
    },
    hourlyWeekdays,
    hourlySaturdays,
    daily,
    byWeekday,
    byQueue,
    agents,
    forecast: {
      trendMultiplier,
      recentAvgWeekdayTotal,
      historicalAvgWeekdayTotal: avgWeekdayTotal,
      days: forecastDays,
    },
    suggestedWeekdayDemand,
    suggestedSaturdayDemand,
    imports,
  };
}
