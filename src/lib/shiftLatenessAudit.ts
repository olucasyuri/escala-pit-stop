import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchRhidApuracaoRange,
  getRhidPersonsCached,
  isRhidConfigured,
  matchOperatorsToRhidPersons,
  type RawRhidPerson,
} from "@/lib/rhidClient";
import {
  addDays,
  getMondayOfDate,
  getWeekday,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import { getBrtClockInfo, normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import type {
  WeeklyLatenessOccurrence,
  WeeklyLatenessRankingItem,
  WeeklyLatenessSummary,
} from "@/types/discord";

const WEEKDAY_SHORT_PT: Record<number, string> = {
  0: "Dom",
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
  6: "Sáb",
};

interface RawAgentRow {
  id: string;
  name: string;
  active: boolean;
  default_start: string | null;
  saturday_start: string | null;
  default_off_weekday: number | null;
}

interface RawShiftRow {
  agent_id: string;
  shift_date: string;
  is_off: boolean;
  start_time: string | null;
}

interface RawAbsenceRow {
  person_id: string;
  start_date: string;
  end_date: string;
  impact_schedule: boolean;
}

interface RawLatenessRow {
  id: string;
  shift_date: string;
  agent_id: string;
  agent_name: string;
  operator_key: string;
  scheduled_start: string;
  rhid_person_id: number | null;
  rhid_person_name: string | null;
  first_punch: string | null;
  delay_minutes: number | null;
  status: string;
  last_checked_at: string;
  discord_alert_sent_at: string | null;
}

export interface ScheduledAgentEntry {
  agentId: string;
  agentName: string;
  operatorKey: string;
  scheduledStart: string;
  scheduledStartMin: number;
}

export interface LateAgentNotification {
  snapshotDate: string;
  agentId: string;
  agentName: string;
  operatorKey: string;
  scheduledStart: string;
  firstPunch: string;
  delayMinutes: number;
  toleranceMin: number;
}

function isValidHhmm(val: string | null | undefined): val is string {
  return Boolean(val && /^\d{2}:\d{2}$/.test(val.trim()));
}

function extractShiftStartPunch(realPunches: Array<{ time: string }>): string | null {
  const valid = realPunches
    .map((p) => (p.time || "").trim())
    .filter((t) => /^\d{2}:\d{2}$/.test(t) && timeToMinutes(t) >= 300) // >= 05:00
    .sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
  return valid[0] ?? null;
}

function resolveStartForAgentOnDate(
  agent: RawAgentRow,
  dateIso: string,
  shiftByKey: Map<string, RawShiftRow>,
  absences: RawAbsenceRow[]
): ScheduledAgentEntry | null {
  const weekday = getWeekday(dateIso);
  if (weekday === 0) return null; // Domingo

  const isAbsent = absences.some(
    (ab) =>
      ab.person_id === agent.id &&
      ab.impact_schedule &&
      dateIso >= String(ab.start_date).slice(0, 10) &&
      dateIso <= String(ab.end_date).slice(0, 10)
  );
  if (isAbsent) return null;

  const shift = shiftByKey.get(`${agent.id}__${dateIso}`);
  let startTime: string | null = null;
  if (shift) {
    if (shift.is_off) return null;
    startTime =
      (shift.start_time || "").trim() ||
      (weekday === 6 ? agent.saturday_start : agent.default_start);
  } else {
    if (Number(agent.default_off_weekday ?? -1) === weekday) return null;
    startTime = weekday === 6 ? agent.saturday_start : agent.default_start;
  }

  if (!isValidHhmm(startTime)) return null;
  const trimmed = startTime.trim();
  return {
    agentId: agent.id,
    agentName: agent.name,
    operatorKey: normalizeWorkdeskOperatorKey(agent.name),
    scheduledStart: trimmed,
    scheduledStartMin: timeToMinutes(trimmed),
  };
}

export async function resolveScheduledAgentsForDate(
  supabase: SupabaseClient,
  dateIso: string
): Promise<{
  scheduled: ScheduledAgentEntry[];
  allActiveAgents: Array<{ agentId: string; agentName: string; operatorKey: string }>;
}> {
  const weekday = getWeekday(dateIso);
  const [agentsRes, shiftsRes, absencesRes] = await Promise.all([
    supabase
      .from("cc_agents")
      .select("id,name,active,default_start,saturday_start,default_off_weekday")
      .eq("active", true),
    supabase
      .from("cc_shifts")
      .select("agent_id,shift_date,is_off,start_time")
      .eq("shift_date", dateIso),
    supabase
      .from("team_absences")
      .select("person_id,start_date,end_date,impact_schedule")
      .eq("impact_schedule", true)
      .lte("start_date", dateIso)
      .gte("end_date", dateIso),
  ]);

  const agents = (agentsRes.data || []) as RawAgentRow[];
  const allActiveAgents = agents.map((a) => ({
    agentId: a.id,
    agentName: a.name,
    operatorKey: normalizeWorkdeskOperatorKey(a.name),
  }));

  if (weekday === 0 || agents.length === 0) {
    return { scheduled: [], allActiveAgents };
  }

  const shiftByKey = new Map<string, RawShiftRow>();
  for (const s of (shiftsRes.data || []) as RawShiftRow[]) {
    shiftByKey.set(`${s.agent_id}__${String(s.shift_date).slice(0, 10)}`, s);
  }
  const absences = (absencesRes.data || []) as RawAbsenceRow[];

  const scheduled: ScheduledAgentEntry[] = [];
  for (const ag of agents) {
    const entry = resolveStartForAgentOnDate(ag, dateIso, shiftByKey, absences);
    if (entry) scheduled.push(entry);
  }

  return { scheduled, allActiveAgents };
}

export async function auditShiftLatenessForDate(
  supabase: SupabaseClient,
  dateIso: string,
  options: {
    sendAlerts?: boolean;
    forceRecheck?: boolean;
    toleranceMin?: number;
    alertsAllowed?: boolean;
    onLateAgent?: (ev: LateAgentNotification) => Promise<boolean>;
    onLateBatch?: (items: LateAgentNotification[]) => Promise<Set<string>>;
  } = {}
): Promise<{
  checkedCount: number;
  lateFound: number;
  alertsSent: number;
  skippedCount: number;
  rhidError: string | null;
}> {
  if (!isRhidConfigured()) {
    return {
      checkedCount: 0,
      lateFound: 0,
      alertsSent: 0,
      skippedCount: 0,
      rhidError: "RHiD não configurado no servidor.",
    };
  }

  const toleranceMin = Math.max(1, Number(options.toleranceMin ?? 5));
  const { scheduled, allActiveAgents } = await resolveScheduledAgentsForDate(
    supabase,
    dateIso
  );
  if (scheduled.length === 0) {
    return {
      checkedCount: 0,
      lateFound: 0,
      alertsSent: 0,
      skippedCount: 0,
      rhidError: null,
    };
  }

  const existingRes = await supabase
    .from("shift_lateness_events")
    .select("*")
    .eq("shift_date", dateIso);

  const existingByAgentId = new Map<string, RawLatenessRow>();
  for (const r of (existingRes.data || []) as RawLatenessRow[]) {
    existingByAgentId.set(r.agent_id, r);
  }

  const clock = getBrtClockInfo();
  const todayIso = clock.dateIso;
  const nowBrtMin = clock.hour * 60 + clock.minute;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const forceRecheck = Boolean(options.forceRecheck);
  const canSendAlerts =
    Boolean(options.sendAlerts) &&
    Boolean(options.alertsAllowed) &&
    dateIso === todayIso &&
    (typeof options.onLateBatch === "function" ||
      typeof options.onLateAgent === "function");

  const toCheck: ScheduledAgentEntry[] = [];
  let skippedCount = 0;

  for (const entry of scheduled) {
    const existing = existingByAgentId.get(entry.agentId);
    if (dateIso === todayIso && !forceRecheck) {
      if (nowBrtMin < entry.scheduledStartMin || nowBrtMin > entry.scheduledStartMin + 240) {
        skippedCount += 1;
        continue;
      }
      if (existing) {
        if (existing.status === "on_time") {
          skippedCount += 1;
          continue;
        }
        if (
          existing.status === "late" &&
          (existing.discord_alert_sent_at || !canSendAlerts)
        ) {
          skippedCount += 1;
          continue;
        }
        if (existing.status === "pending" || existing.status === "no_rhid") {
          const lastMs = Date.parse(existing.last_checked_at);
          if (Number.isFinite(lastMs) && nowMs - lastMs < 3 * 60_000) {
            skippedCount += 1;
            continue;
          }
        }
      }
    }
    toCheck.push(entry);
  }

  if (toCheck.length === 0) {
    return {
      checkedCount: 0,
      lateFound: 0,
      alertsSent: 0,
      skippedCount,
      rhidError: null,
    };
  }

  let persons: RawRhidPerson[] = [];
  try {
    persons = await getRhidPersonsCached();
  } catch (err) {
    return {
      checkedCount: 0,
      lateFound: 0,
      alertsSent: 0,
      skippedCount,
      rhidError: err instanceof Error ? err.message : "Erro ao listar pessoas no RHiD.",
    };
  }

  // Passa TODOS os agentes ativos na passagem 1 para evitar colisões de sobrenome
  const personByOpKey = matchOperatorsToRhidPersons(
    allActiveAgents.map((a) => ({ key: a.operatorKey, name: a.agentName })),
    persons
  );

  const uniquePersonIds = Array.from(
    new Set(
      toCheck
        .map((e) => personByOpKey.get(e.operatorKey)?.id ?? null)
        .filter((id): id is number => id !== null)
    )
  );

  const firstPunchByPersonId = new Map<number, string | null>();
  let cursor = 0;
  let fetchErrors = 0;
  const workers = Array.from(
    { length: Math.min(5, uniquePersonIds.length) },
    async () => {
      while (cursor < uniquePersonIds.length) {
        const pid = uniquePersonIds[cursor++];
        try {
          const days = await fetchRhidApuracaoRange(pid, dateIso, dateIso);
          const day = days.find((d) => d.date === dateIso) ?? days[0];
          firstPunchByPersonId.set(
            pid,
            day ? extractShiftStartPunch(day.realPunches) : null
          );
        } catch {
          fetchErrors += 1;
          firstPunchByPersonId.set(pid, null);
        }
      }
    }
  );
  await Promise.all(workers);

  let checkedCount = 0;
  let lateFound = 0;
  let alertsSent = 0;
  const newlyLate: Array<{ notif: LateAgentNotification; rowId: string }> = [];

  for (const entry of toCheck) {
    checkedCount += 1;
    const existing = existingByAgentId.get(entry.agentId);
    const person = personByOpKey.get(entry.operatorKey) ?? null;
    const rowId = `${dateIso}:${entry.agentId}`;

    if (!person) {
      await supabase.from("shift_lateness_events").upsert(
        {
          id: rowId,
          shift_date: dateIso,
          agent_id: entry.agentId,
          agent_name: entry.agentName,
          operator_key: entry.operatorKey,
          scheduled_start: entry.scheduledStart,
          rhid_person_id: null,
          rhid_person_name: null,
          first_punch: null,
          delay_minutes: null,
          status: "no_rhid",
          last_checked_at: nowIso,
          discord_alert_sent_at: existing?.discord_alert_sent_at ?? null,
          updated_at: nowIso,
        },
        { onConflict: "id" }
      );
      continue;
    }

    const firstPunch = firstPunchByPersonId.get(person.id) ?? null;
    if (!firstPunch) {
      await supabase.from("shift_lateness_events").upsert(
        {
          id: rowId,
          shift_date: dateIso,
          agent_id: entry.agentId,
          agent_name: entry.agentName,
          operator_key: entry.operatorKey,
          scheduled_start: entry.scheduledStart,
          rhid_person_id: person.id,
          rhid_person_name: person.name,
          first_punch: null,
          delay_minutes: null,
          status: "pending",
          last_checked_at: nowIso,
          discord_alert_sent_at: existing?.discord_alert_sent_at ?? null,
          updated_at: nowIso,
        },
        { onConflict: "id" }
      );
      continue;
    }

    const punchMin = timeToMinutes(firstPunch);
    const delayMin = punchMin - entry.scheduledStartMin;
    const isLate = delayMin > toleranceMin && delayMin <= 240;
    const status = isLate ? "late" : "on_time";
    if (isLate) lateFound += 1;

    let alertSentAt = existing?.discord_alert_sent_at ?? null;
    if (isLate && canSendAlerts && !alertSentAt) {
      const notif: LateAgentNotification = {
        snapshotDate: dateIso,
        agentId: entry.agentId,
        agentName: entry.agentName,
        operatorKey: entry.operatorKey,
        scheduledStart: entry.scheduledStart,
        firstPunch,
        delayMinutes: delayMin,
        toleranceMin,
      };
      if (options.onLateBatch) {
        newlyLate.push({ notif, rowId });
      } else if (options.onLateAgent) {
        try {
          const sent = await options.onLateAgent(notif);
          if (sent) {
            alertSentAt = nowIso;
            alertsSent += 1;
          }
        } catch {
          // Discord nunca bloqueia persistência da auditoria
        }
      }
    }

    await supabase.from("shift_lateness_events").upsert(
      {
        id: rowId,
        shift_date: dateIso,
        agent_id: entry.agentId,
        agent_name: entry.agentName,
        operator_key: entry.operatorKey,
        scheduled_start: entry.scheduledStart,
        rhid_person_id: person.id,
        rhid_person_name: person.name,
        first_punch: firstPunch,
        delay_minutes: delayMin,
        status,
        last_checked_at: nowIso,
        discord_alert_sent_at: alertSentAt,
        updated_at: nowIso,
      },
      { onConflict: "id" }
    );
  }

  if (newlyLate.length > 0 && options.onLateBatch) {
    try {
      const sentAgentIds = await options.onLateBatch(newlyLate.map((x) => x.notif));
      const sentRowIds = newlyLate
        .filter((x) => sentAgentIds.has(x.notif.agentId))
        .map((x) => x.rowId);
      if (sentRowIds.length > 0) {
        await supabase
          .from("shift_lateness_events")
          .update({ discord_alert_sent_at: nowIso, updated_at: nowIso })
          .in("id", sentRowIds);
        alertsSent += sentRowIds.length;
      }
    } catch {
      // Discord nunca bloqueia persistência da auditoria
    }
  }

  return {
    checkedCount,
    lateFound,
    alertsSent,
    skippedCount,
    rhidError:
      fetchErrors > 0 && fetchErrors === uniquePersonIds.length
        ? "Falha ao consultar apuração de ponto no RHiD."
        : null,
  };
}

export async function backfillWeekLatenessWithRhid(
  supabase: SupabaseClient,
  endDateIso: string,
  toleranceMin = 5
): Promise<{ checkedAgents: number; updatedRows: number }> {
  if (!isRhidConfigured()) return { checkedAgents: 0, updatedRows: 0 };

  const mondayIso = getMondayOfDate(endDateIso);
  if (mondayIso > endDateIso) return { checkedAgents: 0, updatedRows: 0 };

  const clock = getBrtClockInfo();
  const todayIso = clock.dateIso;
  const nowBrtMin = clock.hour * 60 + clock.minute;
  const nowIso = new Date().toISOString();

  const [agentsRes, shiftsRes, absencesRes, existingRes] = await Promise.all([
    supabase
      .from("cc_agents")
      .select("id,name,active,default_start,saturday_start,default_off_weekday")
      .eq("active", true),
    supabase
      .from("cc_shifts")
      .select("agent_id,shift_date,is_off,start_time")
      .gte("shift_date", mondayIso)
      .lte("shift_date", endDateIso),
    supabase
      .from("team_absences")
      .select("person_id,start_date,end_date,impact_schedule")
      .eq("impact_schedule", true)
      .lte("start_date", endDateIso)
      .gte("end_date", mondayIso),
    supabase
      .from("shift_lateness_events")
      .select("id,agent_id,shift_date,status,discord_alert_sent_at")
      .gte("shift_date", mondayIso)
      .lte("shift_date", endDateIso),
  ]);

  const agents = (agentsRes.data || []) as RawAgentRow[];
  if (agents.length === 0) return { checkedAgents: 0, updatedRows: 0 };

  const shiftByKey = new Map<string, RawShiftRow>();
  for (const s of (shiftsRes.data || []) as RawShiftRow[]) {
    shiftByKey.set(`${s.agent_id}__${String(s.shift_date).slice(0, 10)}`, s);
  }
  const absences = (absencesRes.data || []) as RawAbsenceRow[];

  const existingById = new Map<
    string,
    { status: string; discord_alert_sent_at: string | null }
  >();
  for (const r of (existingRes.data || []) as Array<{
    id: string;
    status: string;
    discord_alert_sent_at: string | null;
  }>) {
    existingById.set(r.id, {
      status: r.status,
      discord_alert_sent_at: r.discord_alert_sent_at,
    });
  }

  // Gera lista de datas da semana (ignorando domingo)
  const dates: string[] = [];
  let d = mondayIso;
  while (d <= endDateIso) {
    if (getWeekday(d) !== 0) dates.push(d);
    d = addDays(d, 1);
  }

  // Descobre quais agentes têm pelo menos 1 dia ainda não finalizado
  const missingByAgent = new Map<
    string,
    Array<{ dateIso: string; entry: ScheduledAgentEntry }>
  >();

  for (const ag of agents) {
    for (const dt of dates) {
      const entry = resolveStartForAgentOnDate(ag, dt, shiftByKey, absences);
      if (!entry) continue;
      if (dt > todayIso) continue;
      if (dt === todayIso && nowBrtMin < entry.scheduledStartMin) continue;

      const existing = existingById.get(`${dt}:${ag.id}`);
      if (existing && (existing.status === "on_time" || existing.status === "late")) {
        continue;
      }
      const list = missingByAgent.get(ag.id) ?? [];
      list.push({ dateIso: dt, entry });
      missingByAgent.set(ag.id, list);
    }
  }

  if (missingByAgent.size === 0) return { checkedAgents: 0, updatedRows: 0 };

  let persons: RawRhidPerson[] = [];
  try {
    persons = await getRhidPersonsCached();
  } catch {
    return { checkedAgents: 0, updatedRows: 0 };
  }

  const allActiveItems = agents.map((a) => ({
    key: normalizeWorkdeskOperatorKey(a.name),
    name: a.name,
  }));
  const personByOpKey = matchOperatorsToRhidPersons(allActiveItems, persons);

  const agentIdsToFetch = Array.from(missingByAgent.keys());
  let cursor = 0;
  let checkedAgents = 0;
  let updatedRows = 0;

  const workers = Array.from(
    { length: Math.min(5, agentIdsToFetch.length) },
    async () => {
      while (cursor < agentIdsToFetch.length) {
        const agId = agentIdsToFetch[cursor++];
        const missingDays = missingByAgent.get(agId) ?? [];
        if (missingDays.length === 0) continue;

        const opKey = missingDays[0].entry.operatorKey;
        const person = personByOpKey.get(opKey) ?? null;
        if (!person) continue;

        checkedAgents += 1;
        let records: Array<{ date: string; realPunches: Array<{ time: string }> }> = [];
        try {
          records = await fetchRhidApuracaoRange(person.id, mondayIso, endDateIso);
        } catch {
          continue;
        }
        const byDate = new Map(records.map((r) => [r.date, r]));

        const upserts: Array<Record<string, unknown>> = [];
        for (const { dateIso, entry } of missingDays) {
          const dayRec = byDate.get(dateIso);
          const firstPunch = dayRec ? extractShiftStartPunch(dayRec.realPunches) : null;
          const rowId = `${dateIso}:${entry.agentId}`;
          const existing = existingById.get(rowId);

          if (!firstPunch) {
            upserts.push({
              id: rowId,
              shift_date: dateIso,
              agent_id: entry.agentId,
              agent_name: entry.agentName,
              operator_key: entry.operatorKey,
              scheduled_start: entry.scheduledStart,
              rhid_person_id: person.id,
              rhid_person_name: person.name,
              first_punch: null,
              delay_minutes: null,
              status: "pending",
              last_checked_at: nowIso,
              discord_alert_sent_at: existing?.discord_alert_sent_at ?? null,
              updated_at: nowIso,
            });
            continue;
          }

          const delayMin = timeToMinutes(firstPunch) - entry.scheduledStartMin;
          const isLate = delayMin > toleranceMin && delayMin <= 240;
          upserts.push({
            id: rowId,
            shift_date: dateIso,
            agent_id: entry.agentId,
            agent_name: entry.agentName,
            operator_key: entry.operatorKey,
            scheduled_start: entry.scheduledStart,
            rhid_person_id: person.id,
            rhid_person_name: person.name,
            first_punch: firstPunch,
            delay_minutes: delayMin,
            status: isLate ? "late" : "on_time",
            last_checked_at: nowIso,
            discord_alert_sent_at: existing?.discord_alert_sent_at ?? null,
            updated_at: nowIso,
          });
        }

        if (upserts.length > 0) {
          await supabase
            .from("shift_lateness_events")
            .upsert(upserts, { onConflict: "id" });
          updatedRows += upserts.length;
        }
      }
    }
  );
  await Promise.all(workers);

  return { checkedAgents, updatedRows };
}

export async function getWeeklyLatenessSummary(
  supabase: SupabaseClient,
  referenceDateIso: string
): Promise<WeeklyLatenessSummary> {
  const weekStart = getMondayOfDate(referenceDateIso);
  const weekEnd = referenceDateIso;

  const res = await supabase
    .from("shift_lateness_events")
    .select("*")
    .gte("shift_date", weekStart)
    .lte("shift_date", weekEnd)
    .order("shift_date", { ascending: true });

  const rows = (res.data || []) as RawLatenessRow[];
  const lateByAgent = new Map<
    string,
    {
      agentId: string;
      agentName: string;
      totalDelayMinutes: number;
      occurrences: WeeklyLatenessOccurrence[];
    }
  >();
  const onTimeAgentIds = new Set<string>();
  const lateAgentIds = new Set<string>();

  for (const r of rows) {
    const dt = String(r.shift_date).slice(0, 10);
    if (r.status === "on_time") {
      onTimeAgentIds.add(r.agent_id);
      continue;
    }
    if (r.status !== "late") continue;

    lateAgentIds.add(r.agent_id);
    const delay = Math.max(0, Number(r.delay_minutes ?? 0));
    const current = lateByAgent.get(r.agent_id) ?? {
      agentId: r.agent_id,
      agentName: r.agent_name,
      totalDelayMinutes: 0,
      occurrences: [],
    };
    current.totalDelayMinutes += delay;
    current.occurrences.push({
      date: dt,
      weekdayShort: WEEKDAY_SHORT_PT[getWeekday(dt)] || dt.slice(8, 10),
      scheduledStart: r.scheduled_start,
      firstPunch: r.first_punch || "—",
      delayMinutes: delay,
    });
    lateByAgent.set(r.agent_id, current);
  }

  const ranking: WeeklyLatenessRankingItem[] = Array.from(lateByAgent.values())
    .map((item) => ({
      agentId: item.agentId,
      agentName: item.agentName,
      lateCount: item.occurrences.length,
      totalDelayMinutes: item.totalDelayMinutes,
      avgDelayMinutes: Math.round(item.totalDelayMinutes / item.occurrences.length),
      occurrences: item.occurrences,
    }))
    .sort((a, b) => {
      if (b.lateCount !== a.lateCount) return b.lateCount - a.lateCount;
      if (b.totalDelayMinutes !== a.totalDelayMinutes) {
        return b.totalDelayMinutes - a.totalDelayMinutes;
      }
      return a.agentName.localeCompare(b.agentName, "pt-BR");
    });

  let punctualCount = 0;
  for (const id of Array.from(onTimeAgentIds)) {
    if (!lateAgentIds.has(id)) punctualCount += 1;
  }

  return {
    weekStart,
    weekEnd,
    totalEvents: ranking.reduce((acc, r) => acc + r.lateCount, 0),
    totalDelayMinutes: ranking.reduce((acc, r) => acc + r.totalDelayMinutes, 0),
    punctualCount,
    ranking,
  };
}
