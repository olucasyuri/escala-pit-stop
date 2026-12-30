import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  WorkdeskCaptureWindowInfo,
  WorkdeskHourlyBucket,
  WorkdeskLiveSnapshot,
  WorkdeskRequester,
  WorkdeskRequesterOperator,
  WorkdeskTvOperator,
} from "@/types/workdesk";

export const WORKDESK_TV_BASE = "https://signal-squad-ia-01.hostsoftcom.cloud";
export const WORKDESK_TV_HASH =
  process.env.WORKDESK_TV_HASH ||
  "03bde305674add6b859e8056493a27faf85774103a659e42dde9073f596d2ce4";
export const WORKDESK_CHAT_TV_HASH =
  process.env.WORKDESK_CHAT_TV_HASH ||
  "b3f62767b35befc252b57fe17637f48527cba7ea6924bad6ba356b494bdb6c24";
export const WORKDESK_SYNC_SECRET =
  process.env.WORKDESK_SYNC_SECRET || "wd-sync-03bde305674add6b";

export const WORKDESK_CAPTURE_RULE_LABEL = "Seg–Sex · 07:00 às 23:59 (Brasília)";

const WEEKDAY_LABELS: Record<number, string> = {
  0: "Dom",
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
  6: "Sáb",
};

const WEEKDAY_EN_TO_NUM: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function normalizeWorkdeskOperatorKey(rawName: string): string {
  const cleaned = rawName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bsoftcom\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
  return cleaned || rawName.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function cleanWorkdeskOperatorDisplayName(rawName: string): string {
  return rawName.replace(/\s+softcom\s*$/i, "").trim() || rawName.trim();
}

export function getBrtClockInfo(now: Date = new Date()): {
  dateIso: string;
  weekday: number;
  weekdayLabel: string;
  hour: number;
  minute: number;
  timeHHMM: string;
  isWithinWindow: boolean;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });

  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const wdStr = get("weekday");
  const weekday = WEEKDAY_EN_TO_NUM[wdStr] ?? 0;

  const dateIso = `${year}-${month}-${day}`;
  const timeHHMM = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  // Regra exata do usuário: Segunda a Sexta-feira, das 07:00 às 23:59 BRT
  const isWithinWindow = weekday >= 1 && weekday <= 5 && hour >= 7 && hour <= 23;

  return {
    dateIso,
    weekday,
    weekdayLabel: WEEKDAY_LABELS[weekday] || "—",
    hour,
    minute,
    timeHHMM,
    isWithinWindow,
  };
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export async function fetchWorkdeskLiveSnapshot(): Promise<WorkdeskLiveSnapshot> {
  const baseUrl = `${WORKDESK_TV_BASE}/api/tv/public/${WORKDESK_TV_HASH}`;
  const headers = {
    Accept: "application/json",
    "User-Agent": "MapaDoMarotoOps/1.0",
  };

  const [cfgRes, snapRes] = await Promise.all([
    fetch(`${baseUrl}/config`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    }).catch(() => null),
    fetch(`${baseUrl}/snapshot?view=0`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    }),
  ]);

  if (!snapRes.ok) {
    throw new Error(`Workdesk TV retornou HTTP ${snapRes.status}.`);
  }

  const snap = (await snapRes.json()) as Record<string, unknown>;
  const cfg =
    cfgRes && cfgRes.ok
      ? ((await cfgRes.json()) as Record<string, unknown>)
      : null;

  let panelName = "TV Pitstop";
  let unitName = "Softcom Matriz - Telemarketing";
  let sectorName = "Suporte";
  let queueName = "Suporte";

  if (cfg) {
    if (typeof cfg.name === "string" && cfg.name.trim()) {
      panelName = cfg.name.trim();
    }
    const catalog = cfg.catalog as
      | {
          units?: Array<{
            name?: string;
            sectors?: Array<{
              name?: string;
              queues?: Array<{ name?: string }>;
            }>;
          }>;
        }
      | undefined;
    const u0 = catalog?.units?.[0];
    if (u0?.name) unitName = u0.name;
    const s0 = u0?.sectors?.[0];
    if (s0?.name) sectorName = s0.name;
    const q0 = s0?.queues?.[0];
    if (q0?.name) queueName = q0.name;
  }

  const telRaw = (snap.telephony || {}) as Record<string, unknown>;
  const metRaw = (snap.metrics || {}) as Record<string, unknown>;
  const opsRaw = Array.isArray(telRaw.operators) ? telRaw.operators : [];
  const hourlyRaw = Array.isArray(snap.hourly) ? snap.hourly : [];
  const overdueRaw = Array.isArray(snap.overdueOperators)
    ? snap.overdueOperators
    : [];
  const reqRaw = Array.isArray(snap.requesters) ? snap.requesters : [];

  const rawOperators: WorkdeskTvOperator[] = opsRaw.map((item) => {
    const o = (item || {}) as Record<string, unknown>;
    const rawName = String(o.name || "Operador");
    const avgTalk =
      o.averageTalkSeconds !== null &&
      o.averageTalkSeconds !== undefined &&
      Number.isFinite(Number(o.averageTalkSeconds))
        ? Number(o.averageTalkSeconds)
        : null;
    const liveTalkSeconds =
      o.liveTalkSeconds !== null &&
      o.liveTalkSeconds !== undefined &&
      Number.isFinite(Number(o.liveTalkSeconds))
        ? Math.max(0, Math.round(Number(o.liveTalkSeconds)))
        : null;
    const pauseName =
      typeof o.pauseName === "string" && o.pauseName.trim()
        ? o.pauseName.trim()
        : null;
    const pauseStartedAt =
      typeof o.pauseStartedAt === "string" && o.pauseStartedAt.trim()
        ? o.pauseStartedAt.trim()
        : null;
    return {
      name: cleanWorkdeskOperatorDisplayName(rawName),
      normalizedKey: normalizeWorkdeskOperatorKey(rawName),
      status: String(o.status || "offline").toLowerCase(),
      pausesToday: Math.max(0, Math.round(num(o.pausesToday, 0))),
      answered: Math.max(0, Math.round(num(o.answered, 0))),
      overdue: Math.max(0, Math.round(num(o.overdue, 0))),
      averageTalkSeconds: avgTalk,
      liveTalkSeconds,
      pauseName,
      pauseStartedAt,
    };
  });

  // Deduplica operadores caso a API da TV retorne ramal fantasma offline duplicado (ex.: 2x "Santos Softcom")
  const STATUS_RANK: Record<string, number> = {
    talking: 5,
    busy: 4,
    paused: 4,
    free: 3,
    online: 3,
    offline: 0,
  };
  const dedupOpsMap = new Map<string, WorkdeskTvOperator>();
  for (const op of rawOperators) {
    const prev = dedupOpsMap.get(op.normalizedKey);
    if (!prev) {
      dedupOpsMap.set(op.normalizedKey, op);
      continue;
    }
    const prevRank = STATUS_RANK[prev.status] ?? 1;
    const curRank = STATUS_RANK[op.status] ?? 1;
    const pickCur =
      curRank > prevRank ||
      (curRank === prevRank && op.answered > prev.answered) ||
      (curRank === prevRank &&
        op.answered === prev.answered &&
        op.pausesToday > prev.pausesToday);
    if (pickCur) {
      dedupOpsMap.set(op.normalizedKey, {
        ...op,
        answered: Math.max(op.answered, prev.answered),
        overdue: Math.max(op.overdue, prev.overdue),
        pausesToday: Math.max(op.pausesToday, prev.pausesToday),
      });
    } else {
      dedupOpsMap.set(op.normalizedKey, {
        ...prev,
        answered: Math.max(prev.answered, op.answered),
        overdue: Math.max(prev.overdue, op.overdue),
        pausesToday: Math.max(prev.pausesToday, op.pausesToday),
      });
    }
  }
  const operators: WorkdeskTvOperator[] = Array.from(dedupOpsMap.values());

  const hourly: WorkdeskHourlyBucket[] = [];
  const hourMap = new Map<number, number>();
  for (const hItem of hourlyRaw) {
    const hObj = (hItem || {}) as Record<string, unknown>;
    const hr = Math.round(num(hObj.hour, -1));
    if (hr >= 0 && hr <= 23) {
      hourMap.set(hr, Math.max(0, Math.round(num(hObj.count, 0))));
    }
  }
  for (let h = 0; h < 24; h++) {
    hourly.push({ hour: h, count: hourMap.get(h) ?? 0 });
  }

  const received = Math.max(0, Math.round(num(telRaw.received, 0)));
  const answered = Math.max(0, Math.round(num(telRaw.answered, 0)));
  const abandoned = Math.max(0, Math.round(num(telRaw.abandoned, 0)));
  const computedAbdRate =
    telRaw.abandonRate !== null &&
    telRaw.abandonRate !== undefined &&
    Number.isFinite(Number(telRaw.abandonRate))
      ? Number(telRaw.abandonRate)
      : received > 0
        ? (abandoned / received) * 100
        : 0;

  return {
    panelName,
    unitName,
    sectorName,
    queueName,
    generatedAt:
      typeof snap.generatedAt === "string"
        ? snap.generatedAt
        : new Date().toISOString(),
    telephony: {
      overdueAfterMinutes: Math.max(1, Math.round(num(telRaw.overdueAfterMinutes, 9))),
      active: Math.max(0, Math.round(num(telRaw.active, 0))),
      waiting: Math.max(0, Math.round(num(telRaw.waiting, 0))),
      talking: Math.max(0, Math.round(num(telRaw.talking, 0))),
      received,
      answered,
      abandoned,
      abandonRate: Number(computedAbdRate.toFixed(2)),
      averageQueueSeconds: Math.max(0, num(telRaw.averageQueueSeconds, 0)),
      averageTalkSeconds: Math.max(0, num(telRaw.averageTalkSeconds, 0)),
      operators,
    },
    metrics: {
      onlineCount: Math.max(0, Math.round(num(metRaw.onlineCount, 0))),
      freeCount: Math.max(0, Math.round(num(metRaw.freeCount, 0))),
      pausedCount: Math.max(0, Math.round(num(metRaw.pausedCount, 0))),
      offlineCount: Math.max(0, Math.round(num(metRaw.offlineCount, 0))),
      maxCurrentQueueSeconds: Math.max(
        0,
        Math.round(num(metRaw.maxCurrentQueueSeconds, 0))
      ),
      exceededTickets: Math.max(0, Math.round(num(metRaw.exceededTickets, 0))),
      totalActive: Math.max(0, Math.round(num(metRaw.totalActive, 0))),
      assigned: Math.max(0, Math.round(num(metRaw.assigned, 0))),
      waiting: Math.max(0, Math.round(num(metRaw.waiting, 0))),
      chatHandoffsToday: Math.max(0, Math.round(num(metRaw.chatHandoffsToday, 0))),
      abandonedToday: Math.max(0, Math.round(num(metRaw.abandonedToday, 0))),
      closedToday: Math.max(0, Math.round(num(metRaw.closedToday, 0))),
      ticketsToday: Math.max(0, Math.round(num(metRaw.ticketsToday, 0))),
      customersToday: Math.max(0, Math.round(num(metRaw.customersToday, 0))),
      peakQueueToday: Math.max(0, Math.round(num(metRaw.peakQueueToday, 0))),
      maxQueueSeconds: Math.max(0, num(metRaw.maxQueueSeconds, 0)),
    },
    hourly,
    overdueOperators: overdueRaw.map((x) => {
      const o = (x || {}) as Record<string, unknown>;
      return {
        name: cleanWorkdeskOperatorDisplayName(String(o.name || "Operador")),
        seconds: Number.isFinite(Number(o.seconds)) ? Number(o.seconds) : undefined,
        talkMinutes: Number.isFinite(Number(o.talkMinutes))
          ? Number(o.talkMinutes)
          : undefined,
        count: Number.isFinite(Number(o.count)) ? Number(o.count) : undefined,
      };
    }),
    requestersWaiting: reqRaw.length,
    requestersList: reqRaw.map((item): WorkdeskRequester => {
      const r = (item || {}) as Record<string, unknown>;
      const actRaw = Array.isArray(r.activeOperators) ? r.activeOperators : [];
      const activeOperators: WorkdeskRequesterOperator[] = actRaw.map((ao) => {
        const aObj = (ao || {}) as Record<string, unknown>;
        const rawOpName = String(aObj.name || "Operador");
        return {
          name: cleanWorkdeskOperatorDisplayName(rawOpName),
          normalizedKey: normalizeWorkdeskOperatorKey(rawOpName),
          inCall: Boolean(aObj.inCall),
          inChat: Boolean(aObj.inChat),
          liveTalkSeconds:
            aObj.liveTalkSeconds !== null &&
            aObj.liveTalkSeconds !== undefined &&
            Number.isFinite(Number(aObj.liveTalkSeconds))
              ? Math.max(0, Math.round(Number(aObj.liveTalkSeconds)))
              : null,
        };
      });
      return {
        name: String(r.name || "Cliente").trim(),
        count: Math.max(0, Math.round(num(r.count, 0))),
        callsToday: Math.max(0, Math.round(num(r.callsToday, 0))),
        activeTicketCount: Math.max(0, Math.round(num(r.activeTicketCount, 0))),
        activeOperators,
      };
    }),
  };
}

export async function fetchWorkdeskChatRequesters(): Promise<WorkdeskRequester[]> {
  const url = `${WORKDESK_TV_BASE}/api/tv/public/${WORKDESK_CHAT_TV_HASH}/snapshot?view=0`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "MapaDoMarotoOps/1.0",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`TV Chat retornou HTTP ${res.status}.`);
  }

  const snap = (await res.json()) as Record<string, unknown>;
  const reqRaw = Array.isArray(snap.requesters) ? snap.requesters : [];

  return reqRaw.map((item): WorkdeskRequester => {
    const r = (item || {}) as Record<string, unknown>;
    const actRaw = Array.isArray(r.activeOperators) ? r.activeOperators : [];
    const activeOperators: WorkdeskRequesterOperator[] = actRaw.map((ao) => {
      const aObj = (ao || {}) as Record<string, unknown>;
      const rawOpName = String(aObj.name || "Operador");
      return {
        name: cleanWorkdeskOperatorDisplayName(rawOpName),
        normalizedKey: normalizeWorkdeskOperatorKey(rawOpName),
        inCall: false,
        inChat: true,
        liveTalkSeconds: null,
      };
    });
    return {
      name: String(r.name || "Cliente").trim(),
      count: Math.max(0, Math.round(num(r.count, 0))),
      callsToday: 0,
      activeTicketCount: Math.max(0, Math.round(num(r.activeTicketCount, 0))),
      activeOperators,
    };
  });
}

export async function persistWorkdeskSnapshotIfAllowed(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot,
  options: { alwaysInsertSample?: boolean; skipIntradaySample?: boolean } = {}
): Promise<WorkdeskCaptureWindowInfo> {
  const clock = getBrtClockInfo();
  const baseInfo: WorkdeskCaptureWindowInfo = {
    brtDate: clock.dateIso,
    brtTime: clock.timeHHMM,
    weekday: clock.weekday,
    weekdayLabel: clock.weekdayLabel,
    isWithinWindow: clock.isWithinWindow,
    ruleLabel: WORKDESK_CAPTURE_RULE_LABEL,
    savedToHistory: false,
  };

  if (!clock.isWithinWindow) {
    return baseInfo;
  }

  const nowIso = new Date().toISOString();

  // Read existing daily row (if any) to preserve peaks and increment sample count safely
  const existingRes = await supabase
    .from("workdesk_daily_snapshots")
    .select("samples_count,peak_queue,max_queue_sec,first_captured_at")
    .eq("snapshot_date", clock.dateIso)
    .maybeSingle();

  const existing = existingRes.data as {
    samples_count?: number;
    peak_queue?: number;
    max_queue_sec?: number;
    first_captured_at?: string;
  } | null;

  const dailyPayload = {
    snapshot_date: clock.dateIso,
    weekday: clock.weekday,
    panel_name: live.panelName,
    received: live.telephony.received,
    answered: live.telephony.answered,
    abandoned: live.telephony.abandoned,
    abandon_rate: live.telephony.abandonRate,
    avg_queue_sec: live.telephony.averageQueueSeconds,
    avg_talk_sec: live.telephony.averageTalkSeconds,
    overdue_after_min: live.telephony.overdueAfterMinutes,
    peak_queue: Math.max(
      Number(existing?.peak_queue ?? 0),
      live.metrics.peakQueueToday,
      live.telephony.waiting
    ),
    max_queue_sec: Math.max(
      Number(existing?.max_queue_sec ?? 0),
      live.metrics.maxQueueSeconds,
      live.metrics.maxCurrentQueueSeconds
    ),
    tickets_today: live.metrics.ticketsToday,
    closed_today: live.metrics.closedToday,
    chat_handoffs_today: live.metrics.chatHandoffsToday,
    exceeded_tickets: live.metrics.exceededTickets,
    hourly_json: live.hourly,
    samples_count: Number(existing?.samples_count ?? 0) + 1,
    first_captured_at: existing?.first_captured_at || nowIso,
    last_captured_at: nowIso,
    source_generated_at: live.generatedAt,
  };

  const dailyUpsert = await supabase
    .from("workdesk_daily_snapshots")
    .upsert(dailyPayload, { onConflict: "snapshot_date" });

  if (dailyUpsert.error) {
    throw new Error(`Falha ao gravar snapshot diário: ${dailyUpsert.error.message}`);
  }

  // Upsert per-operator rows
  if (live.telephony.operators.length > 0) {
    const opRows = live.telephony.operators.map((op) => ({
      snapshot_date: clock.dateIso,
      operator_name: op.name,
      operator_key: op.normalizedKey,
      answered: op.answered,
      overdue: op.overdue,
      pauses_today: op.pausesToday,
      avg_talk_sec: op.averageTalkSeconds,
      last_status: op.status,
      updated_at: nowIso,
    }));

    const opUpsert = await supabase
      .from("workdesk_daily_operators")
      .upsert(opRows, { onConflict: "snapshot_date,operator_key" });

    if (opUpsert.error) {
      throw new Error(`Falha ao gravar operadores do dia: ${opUpsert.error.message}`);
    }
  }

  // Insert intraday sample (always on pg_cron_15m sync, skip on 1m pause poll unless >= 14 min elapsed)
  let shouldInsertSample = Boolean(options.alwaysInsertSample) && !options.skipIntradaySample;
  if (!shouldInsertSample) {
    const lastSampleRes = await supabase
      .from("workdesk_intraday_samples")
      .select("captured_at")
      .eq("snapshot_date", clock.dateIso)
      .order("captured_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const lastAt = lastSampleRes.data?.captured_at
      ? Date.parse(String(lastSampleRes.data.captured_at))
      : 0;
    const minIntervalMs = options.skipIntradaySample ? 14 * 60 * 1000 : 10 * 60 * 1000;
    if (!lastAt || Date.now() - lastAt >= minIntervalMs) {
      shouldInsertSample = true;
    }
  }

  if (shouldInsertSample) {
    await supabase.from("workdesk_intraday_samples").insert({
      snapshot_date: clock.dateIso,
      captured_at: nowIso,
      brt_hour: clock.hour,
      brt_minute: clock.minute,
      active_calls: live.telephony.active,
      waiting_calls: live.telephony.waiting,
      talking_calls: live.telephony.talking,
      received_cum: live.telephony.received,
      answered_cum: live.telephony.answered,
      abandoned_cum: live.telephony.abandoned,
      online_count: live.metrics.onlineCount,
      free_count: live.metrics.freeCount,
      paused_count: live.metrics.pausedCount,
      offline_count: live.metrics.offlineCount,
      max_current_queue_sec: live.metrics.maxCurrentQueueSeconds,
    });
  }

  return {
    ...baseInfo,
    savedToHistory: true,
  };
}

export function isNr17PauseName(
  pauseName: string | null | undefined,
  durationSec?: number | null
): boolean {
  const norm = String(pauseName || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  const nonNr17Keywords = [
    "banheiro",
    "wc",
    "agua",
    "feedback",
    "reuniao",
    "treinamento",
    "sistema",
    "ti ",
    "ti|",
    "particular",
    "almoco_gestao",
    "chamado",
  ];
  for (const kw of nonNr17Keywords) {
    if (norm.includes(kw)) return false;
  }

  const nr17Keywords = [
    "10",
    "20",
    "lanche",
    "intervalo",
    "nr17",
    "nr-17",
    "pausa 1",
    "pausa 2",
    "descanso",
    "refeicao",
  ];
  for (const kw of nr17Keywords) {
    if (norm.includes(kw)) return true;
  }

  if (!norm || norm === "em pausa" || norm === "pausa") {
    return (durationSec ?? 0) >= 480;
  }
  return false;
}

export async function syncWorkdeskPauseEvents(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot
): Promise<{
  brtDate: string;
  openCount: number;
  closedNowCount: number;
  touchedOperatorKeys: string[];
}> {
  const clock = getBrtClockInfo();
  if (!clock.isWithinWindow) {
    return {
      brtDate: clock.dateIso,
      openCount: 0,
      closedNowCount: 0,
      touchedOperatorKeys: [],
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Compute yesterday ISO for safe rollover cleanup
  const [y, m, d] = clock.dateIso.split("-").map(Number);
  const yDt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) - 1));
  const yesterdayIso = `${yDt.getUTCFullYear()}-${String(yDt.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(yDt.getUTCDate()).padStart(2, "0")}`;

  const openRes = await supabase
    .from("workdesk_pause_events")
    .select("id,operator_key,pause_started_at,pause_name,last_seen_at")
    .in("snapshot_date", [clock.dateIso, yesterdayIso])
    .is("pause_ended_at", null);

  const openRows = (openRes.data || []) as Array<{
    id: string;
    operator_key: string;
    pause_started_at: string;
    pause_name: string;
    last_seen_at: string;
  }>;

  const openByKey = new Map<string, typeof openRows>();
  for (const row of openRows) {
    const arr = openByKey.get(row.operator_key) ?? [];
    arr.push(row);
    openByKey.set(row.operator_key, arr);
  }

  const seenOperatorKeys = new Set<string>();
  const touchedKeys = new Set<string>();
  let openCount = 0;
  let closedNowCount = 0;

  for (const op of live.telephony.operators) {
    seenOperatorKeys.add(op.normalizedKey);
    const existingList = openByKey.get(op.normalizedKey) ?? [];

    if (op.status === "paused" && op.pauseStartedAt) {
      const startMs = Date.parse(op.pauseStartedAt);
      const validStartIso = Number.isFinite(startMs)
        ? new Date(startMs).toISOString()
        : op.pauseStartedAt;
      const startBrtDate = Number.isFinite(startMs)
        ? getBrtClockInfo(new Date(startMs)).dateIso
        : clock.dateIso;

      // Close any DIFFERENT open event for the same operator
      for (const ex of existingList) {
        const exMs = Date.parse(ex.pause_started_at);
        const curMs = Date.parse(validStartIso);
        if (Math.abs(exMs - curMs) > 2000) {
          const dur = Number.isFinite(exMs)
            ? Math.max(0, Math.round((nowMs - exMs) / 1000))
            : null;
          await supabase
            .from("workdesk_pause_events")
            .update({
              pause_ended_at: nowIso,
              duration_sec: dur,
              is_nr17_pause: isNr17PauseName(ex.pause_name, dur),
              updated_at: nowIso,
            })
            .eq("id", ex.id);
          closedNowCount += 1;
          touchedKeys.add(op.normalizedKey);
        }
      }

      const elapsedSec = Number.isFinite(startMs)
        ? Math.max(0, Math.round((nowMs - startMs) / 1000))
        : 0;
      const pauseLabel = op.pauseName || "Em pausa";
      const eventId = `${op.normalizedKey}__${validStartIso}`;

      await supabase.from("workdesk_pause_events").upsert(
        {
          id: eventId,
          snapshot_date: startBrtDate,
          operator_key: op.normalizedKey,
          operator_name: op.name,
          pause_name: pauseLabel,
          is_nr17_pause: isNr17PauseName(pauseLabel, elapsedSec),
          pause_started_at: validStartIso,
          last_seen_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "operator_key,pause_started_at" }
      );
      openCount += 1;
      touchedKeys.add(op.normalizedKey);
    } else if (existingList.length > 0) {
      // Operator left paused status -> close open event(s)
      for (const ex of existingList) {
        const exMs = Date.parse(ex.pause_started_at);
        const dur = Number.isFinite(exMs)
          ? Math.max(0, Math.round((nowMs - exMs) / 1000))
          : null;
        await supabase
          .from("workdesk_pause_events")
          .update({
            pause_ended_at: nowIso,
            duration_sec: dur,
            is_nr17_pause: isNr17PauseName(ex.pause_name, dur),
            updated_at: nowIso,
          })
          .eq("id", ex.id);
        closedNowCount += 1;
        touchedKeys.add(op.normalizedKey);
      }
    }
  }

  // Close stale open rows for operators that disappeared from the TV feed (> 3 min)
  for (const row of openRows) {
    if (seenOperatorKeys.has(row.operator_key)) continue;
    const lastSeenMs = Date.parse(row.last_seen_at || "");
    if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs > 3 * 60 * 1000) {
      const exMs = Date.parse(row.pause_started_at);
      const dur = Number.isFinite(exMs)
        ? Math.max(0, Math.round((lastSeenMs - exMs) / 1000))
        : null;
      await supabase
        .from("workdesk_pause_events")
        .update({
          pause_ended_at: row.last_seen_at || nowIso,
          duration_sec: dur,
          is_nr17_pause: isNr17PauseName(row.pause_name, dur),
          updated_at: nowIso,
        })
        .eq("id", row.id);
      closedNowCount += 1;
      touchedKeys.add(row.operator_key);
    }
  }

  return {
    brtDate: clock.dateIso,
    openCount,
    closedNowCount,
    touchedOperatorKeys: Array.from(touchedKeys),
  };
}
