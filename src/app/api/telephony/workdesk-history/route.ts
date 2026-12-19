import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { WORKDESK_CAPTURE_RULE_LABEL } from "@/lib/workdeskTv";
import type {
  WorkdeskDailySnapshotRecord,
  WorkdeskHistoryResponse,
  WorkdeskHourlyAvgBucket,
  WorkdeskHourlyBucket,
  WorkdeskIntradayPoint,
  WorkdeskOperatorHistorySummary,
} from "@/types/workdesk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

const WD_LABEL: Record<number, string> = {
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
};

interface DailyRowDb {
  snapshot_date: string;
  weekday: number;
  panel_name: string;
  received: number;
  answered: number;
  abandoned: number;
  abandon_rate: number;
  avg_queue_sec: number;
  avg_talk_sec: number;
  overdue_after_min: number;
  peak_queue: number;
  max_queue_sec: number;
  tickets_today: number;
  closed_today: number;
  chat_handoffs_today: number;
  exceeded_tickets: number;
  hourly_json: unknown;
  samples_count: number;
  first_captured_at: string;
  last_captured_at: string;
}

interface OpRowDb {
  snapshot_date: string;
  operator_name: string;
  operator_key: string;
  answered: number;
  overdue: number;
  pauses_today: number;
  avg_talk_sec: number | null;
  last_status: string;
}

interface IntradayRowDb {
  captured_at: string;
  brt_hour: number;
  brt_minute: number;
  active_calls: number;
  waiting_calls: number;
  talking_calls: number;
  received_cum: number;
  answered_cum: number;
  abandoned_cum: number;
  online_count: number;
  free_count: number;
  paused_count: number;
  offline_count: number;
  max_current_queue_sec: number;
}

function parseHourlyJson(raw: unknown): WorkdeskHourlyBucket[] {
  if (!Array.isArray(raw)) return [];
  const list: WorkdeskHourlyBucket[] = [];
  for (const item of raw) {
    const obj = (item || {}) as Record<string, unknown>;
    const hr = Number(obj.hour);
    const cnt = Number(obj.count);
    if (Number.isFinite(hr) && hr >= 0 && hr <= 23) {
      list.push({ hour: hr, count: Number.isFinite(cnt) ? cnt : 0 });
    }
  }
  return list;
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado no servidor." },
      { status: 500 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const fromParam = sp.get("from")?.trim() || null;
  const toParam = sp.get("to")?.trim() || null;
  const sampleDateParam = sp.get("sampleDate")?.trim() || null;

  try {
    const [minRes, maxRes] = await Promise.all([
      supabase
        .from("workdesk_daily_snapshots")
        .select("snapshot_date")
        .order("snapshot_date", { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("workdesk_daily_snapshots")
        .select("snapshot_date")
        .order("snapshot_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const availableFrom = minRes.data?.snapshot_date
      ? String(minRes.data.snapshot_date)
      : null;
    const availableTo = maxRes.data?.snapshot_date
      ? String(maxRes.data.snapshot_date)
      : null;

    let dailyQuery = supabase
      .from("workdesk_daily_snapshots")
      .select("*")
      .order("snapshot_date", { ascending: true })
      .limit(400);

    if (fromParam) dailyQuery = dailyQuery.gte("snapshot_date", fromParam);
    if (toParam) dailyQuery = dailyQuery.lte("snapshot_date", toParam);

    const dailyRes = await dailyQuery;
    if (dailyRes.error) {
      return NextResponse.json(
        { error: `Erro ao consultar histórico Workdesk: ${dailyRes.error.message}` },
        { status: 500 }
      );
    }

    const dailyRows = (dailyRes.data || []) as unknown as DailyRowDb[];
    const daily: WorkdeskDailySnapshotRecord[] = dailyRows.map((r) => {
      const [, m, d] = r.snapshot_date.split("-");
      return {
        snapshotDate: r.snapshot_date,
        dayMonth: `${d}/${m}`,
        weekday: Number(r.weekday),
        weekdayLabel: WD_LABEL[Number(r.weekday)] || "—",
        panelName: r.panel_name || "TV Pitstop",
        received: Number(r.received ?? 0),
        answered: Number(r.answered ?? 0),
        abandoned: Number(r.abandoned ?? 0),
        abandonRate: Number(r.abandon_rate ?? 0),
        avgQueueSec: Number(r.avg_queue_sec ?? 0),
        avgTalkSec: Number(r.avg_talk_sec ?? 0),
        overdueAfterMin: Number(r.overdue_after_min ?? 9),
        peakQueue: Number(r.peak_queue ?? 0),
        maxQueueSec: Number(r.max_queue_sec ?? 0),
        ticketsToday: Number(r.tickets_today ?? 0),
        closedToday: Number(r.closed_today ?? 0),
        chatHandoffsToday: Number(r.chat_handoffs_today ?? 0),
        exceededTickets: Number(r.exceeded_tickets ?? 0),
        hourly: parseHourlyJson(r.hourly_json),
        samplesCount: Number(r.samples_count ?? 1),
        firstCapturedAt: r.first_captured_at,
        lastCapturedAt: r.last_captured_at,
      };
    });

    // Query operators in date range
    let opQuery = supabase
      .from("workdesk_daily_operators")
      .select("*")
      .order("snapshot_date", { ascending: true })
      .limit(5000);
    if (fromParam) opQuery = opQuery.gte("snapshot_date", fromParam);
    if (toParam) opQuery = opQuery.lte("snapshot_date", toParam);

    const opRes = await opQuery;
    const opRows = (!opRes.error && opRes.data ? opRes.data : []) as unknown as OpRowDb[];

    // Aggregate per operator
    const opAgg = new Map<
      string,
      {
        operatorKey: string;
        operatorName: string;
        activeDays: number;
        totalAnswered: number;
        totalOverdue: number;
        totalPauses: number;
        weightedTalkSum: number;
        weightedTalkCount: number;
        lastStatus: string;
      }
    >();

    for (const r of opRows) {
      const cur = opAgg.get(r.operator_key) || {
        operatorKey: r.operator_key,
        operatorName: r.operator_name,
        activeDays: 0,
        totalAnswered: 0,
        totalOverdue: 0,
        totalPauses: 0,
        weightedTalkSum: 0,
        weightedTalkCount: 0,
        lastStatus: r.last_status || "offline",
      };
      cur.operatorName = r.operator_name;
      cur.lastStatus = r.last_status || cur.lastStatus;
      const ans = Number(r.answered ?? 0);
      if (ans > 0 || Number(r.pauses_today ?? 0) > 0) {
        cur.activeDays += 1;
      }
      cur.totalAnswered += ans;
      cur.totalOverdue += Number(r.overdue ?? 0);
      cur.totalPauses += Number(r.pauses_today ?? 0);
      if (r.avg_talk_sec !== null && Number(r.avg_talk_sec) > 0) {
        const weight = Math.max(1, ans);
        cur.weightedTalkSum += Number(r.avg_talk_sec) * weight;
        cur.weightedTalkCount += weight;
      }
      opAgg.set(r.operator_key, cur);
    }

    const operators: WorkdeskOperatorHistorySummary[] = Array.from(opAgg.values())
      .map((o) => ({
        operatorKey: o.operatorKey,
        operatorName: o.operatorName,
        activeDays: o.activeDays,
        totalAnswered: o.totalAnswered,
        avgAnsweredPerDay:
          o.activeDays > 0 ? Number((o.totalAnswered / o.activeDays).toFixed(1)) : 0,
        totalOverdue: o.totalOverdue,
        totalPauses: o.totalPauses,
        avgPausesPerDay:
          o.activeDays > 0 ? Number((o.totalPauses / o.activeDays).toFixed(1)) : 0,
        avgTalkSec:
          o.weightedTalkCount > 0 ? Math.round(o.weightedTalkSum / o.weightedTalkCount) : 0,
        lastStatus: o.lastStatus,
      }))
      .sort((a, b) => b.totalAnswered - a.totalAnswered);

    // Aggregate hourly averages (07h to 23h)
    const hourSums = new Map<number, { sum: number; max: number }>();
    for (let h = 7; h <= 23; h++) hourSums.set(h, { sum: 0, max: 0 });
    for (const d of daily) {
      for (const hb of d.hourly) {
        const cur = hourSums.get(hb.hour);
        if (cur) {
          cur.sum += hb.count;
          if (hb.count > cur.max) cur.max = hb.count;
        }
      }
    }

    const daysCount = daily.length;
    const hourlyAvg: WorkdeskHourlyAvgBucket[] = [];
    for (let h = 7; h <= 23; h++) {
      const entry = hourSums.get(h) || { sum: 0, max: 0 };
      hourlyAvg.push({
        hour: h,
        label: `${String(h).padStart(2, "0")}h`,
        avgCount: daysCount > 0 ? Number((entry.sum / daysCount).toFixed(1)) : 0,
        totalCount: entry.sum,
        maxCount: entry.max,
      });
    }

    // Consolidated KPIs
    let totalReceived = 0;
    let totalAnswered = 0;
    let totalAbandoned = 0;
    let weightedTalkSum = 0;
    let weightedTalkDen = 0;
    let weightedQueueSum = 0;
    let weightedQueueDen = 0;
    let maxPeakQueue = 0;
    let maxQueueSec = 0;
    let totalTickets = 0;
    let totalClosed = 0;

    for (const d of daily) {
      totalReceived += d.received;
      totalAnswered += d.answered;
      totalAbandoned += d.abandoned;
      if (d.avgTalkSec > 0) {
        const w = Math.max(1, d.answered);
        weightedTalkSum += d.avgTalkSec * w;
        weightedTalkDen += w;
      }
      if (d.avgQueueSec > 0) {
        const w = Math.max(1, d.received);
        weightedQueueSum += d.avgQueueSec * w;
        weightedQueueDen += w;
      }
      if (d.peakQueue > maxPeakQueue) maxPeakQueue = d.peakQueue;
      if (d.maxQueueSec > maxQueueSec) maxQueueSec = d.maxQueueSec;
      totalTickets += d.ticketsToday;
      totalClosed += d.closedToday;
    }

    const abandonRate =
      totalReceived > 0 ? Number(((totalAbandoned / totalReceived) * 100).toFixed(1)) : 0;

    // Intraday samples for requested date (or most recent recorded date)
    const intradayDate =
      sampleDateParam || (daily.length > 0 ? daily[daily.length - 1].snapshotDate : null);
    let intradaySamples: WorkdeskIntradayPoint[] = [];

    if (intradayDate) {
      const sampleRes = await supabase
        .from("workdesk_intraday_samples")
        .select("*")
        .eq("snapshot_date", intradayDate)
        .order("captured_at", { ascending: true })
        .limit(200);

      if (!sampleRes.error && sampleRes.data) {
        const sRows = sampleRes.data as unknown as IntradayRowDb[];
        intradaySamples = sRows.map((s) => ({
          capturedAt: s.captured_at,
          brtHour: Number(s.brt_hour),
          brtMinute: Number(s.brt_minute),
          timeLabel: `${String(s.brt_hour).padStart(2, "0")}:${String(s.brt_minute).padStart(2, "0")}`,
          activeCalls: Number(s.active_calls ?? 0),
          waitingCalls: Number(s.waiting_calls ?? 0),
          talkingCalls: Number(s.talking_calls ?? 0),
          receivedCum: Number(s.received_cum ?? 0),
          answeredCum: Number(s.answered_cum ?? 0),
          abandonedCum: Number(s.abandoned_cum ?? 0),
          onlineCount: Number(s.online_count ?? 0),
          freeCount: Number(s.free_count ?? 0),
          pausedCount: Number(s.paused_count ?? 0),
          offlineCount: Number(s.offline_count ?? 0),
          maxCurrentQueueSec: Number(s.max_current_queue_sec ?? 0),
        }));
      }
    }

    const payload: WorkdeskHistoryResponse = {
      availableFrom,
      availableTo,
      selectedFrom: fromParam,
      selectedTo: toParam,
      daysCount,
      kpis: {
        totalReceived,
        totalAnswered,
        totalAbandoned,
        abandonRate,
        avgDailyReceived:
          daysCount > 0 ? Number((totalReceived / daysCount).toFixed(1)) : 0,
        avgDailyAnswered:
          daysCount > 0 ? Number((totalAnswered / daysCount).toFixed(1)) : 0,
        avgTalkSec:
          weightedTalkDen > 0 ? Math.round(weightedTalkSum / weightedTalkDen) : 0,
        avgQueueSec:
          weightedQueueDen > 0 ? Math.round(weightedQueueSum / weightedQueueDen) : 0,
        maxPeakQueue,
        maxQueueSec,
        totalTickets,
        totalClosed,
      },
      daily,
      hourlyAvg,
      operators,
      intradayDate,
      intradaySamples,
      captureRule: WORKDESK_CAPTURE_RULE_LABEL,
    };

    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao consultar histórico da Central Workdesk.",
      },
      { status: 500 }
    );
  }
}
