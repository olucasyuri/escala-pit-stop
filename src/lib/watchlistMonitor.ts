import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchRhidApuracaoRange,
  getRhidPersonsCached,
  isRhidConfigured,
  matchOperatorsToRhidPersons,
  type RawRhidPerson,
} from "@/lib/rhidClient";
import {
  computeEndTime,
  getWeekday,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import { getBrtClockInfo, normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import { fetchPitstopAgentOcsForDate } from "@/lib/softhubsClient";
import type {
  WatchlistOperatorDossier,
  WatchlistPauseDetail,
  WatchlistPauseReasonBreakdown,
} from "@/types/discord";

interface RawAgentRow {
  id: string;
  name: string;
  active: boolean;
  daily_minutes: number | null;
  default_start: string | null;
  default_end: string | null;
  saturday_start: string | null;
  saturday_end: string | null;
  default_off_weekday: number | null;
}

interface RawShiftRow {
  agent_id: string;
  shift_date: string;
  is_off: boolean;
  start_time: string | null;
  end_time: string | null;
}

interface RawAbsenceRow {
  person_id: string;
  person_name: string;
  reason_type: string;
  start_date: string;
  end_date: string;
  impact_schedule: boolean;
}

interface RawPauseEventRow {
  operator_key: string;
  operator_name: string;
  pause_name: string | null;
  is_nr17_pause: boolean;
  pause_started_at: string;
  pause_ended_at: string | null;
  duration_sec: number | null;
  rhid_punch_out: string | null;
  rhid_punch_in: string | null;
}

interface RawDailyOpRow {
  operator_key: string;
  operator_name: string;
  answered: number | null;
  overdue: number | null;
  pauses_today: number | null;
  avg_talk_sec: number | null;
  last_status: string | null;
}

const ABSENCE_LABELS: Record<string, string> = {
  ferias: "Férias",
  atestado: "Atestado",
  folga_extra: "Folga Extra",
  falta: "Falta",
  licenca: "Licença",
  treinamento: "Treinamento",
  outro: "OFF",
};

function isValidHhmm(val: string | null | undefined): val is string {
  return Boolean(val && /^\d{2}:\d{2}$/.test(val.trim()));
}

function formatUtcIsoToBrtHhMm(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "--:--";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
}

export async function buildWatchedOperatorDossiers(
  supabase: SupabaseClient,
  dateIso: string,
  agentIds: string[]
): Promise<WatchlistOperatorDossier[]> {
  const uniqueIds = Array.from(
    new Set(agentIds.map((id) => String(id || "").trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return [];

  const clock = getBrtClockInfo();
  const todayIso = clock.dateIso;
  const nowMs = Date.now();
  const nowBrtMin = clock.hour * 60 + clock.minute;
  const weekday = getWeekday(dateIso);

  const [agentsRes, shiftsRes, absencesRes, pausesRes, dailyOpsRes, ocsResult] =
    await Promise.all([
      supabase
        .from("cc_agents")
        .select(
          "id,name,active,daily_minutes,default_start,default_end,saturday_start,saturday_end,default_off_weekday"
        )
        .eq("active", true),
      supabase
        .from("cc_shifts")
        .select("agent_id,shift_date,is_off,start_time,end_time")
        .eq("shift_date", dateIso),
      supabase
        .from("team_absences")
        .select("person_id,person_name,reason_type,start_date,end_date,impact_schedule")
        .eq("impact_schedule", true)
        .lte("start_date", dateIso)
        .gte("end_date", dateIso),
      supabase
        .from("workdesk_pause_events")
        .select(
          "operator_key,operator_name,pause_name,is_nr17_pause,pause_started_at,pause_ended_at,duration_sec,rhid_punch_out,rhid_punch_in"
        )
        .eq("snapshot_date", dateIso)
        .order("pause_started_at", { ascending: true }),
      supabase
        .from("workdesk_daily_operators")
        .select(
          "operator_key,operator_name,answered,overdue,pauses_today,avg_talk_sec,last_status"
        )
        .eq("snapshot_date", dateIso),
      fetchPitstopAgentOcsForDate(supabase, dateIso),
    ]);

  const allActiveAgents = (agentsRes.data || []) as RawAgentRow[];
  const agentById = new Map<string, RawAgentRow>();
  for (const ag of allActiveAgents) {
    agentById.set(ag.id, ag);
  }

  const watchedAgents: RawAgentRow[] = [];
  for (const id of uniqueIds) {
    const ag = agentById.get(id);
    if (ag) watchedAgents.push(ag);
  }
  if (watchedAgents.length === 0) return [];

  const shiftByAgent = new Map<string, RawShiftRow>();
  for (const s of (shiftsRes.data || []) as RawShiftRow[]) {
    shiftByAgent.set(s.agent_id, s);
  }
  const absences = (absencesRes.data || []) as RawAbsenceRow[];
  const pauseRows = (pausesRes.data || []) as RawPauseEventRow[];
  const dailyOpRows = (dailyOpsRes.data || []) as RawDailyOpRow[];

  // Match ALL active agents to RHiD in two passes (avoids surname collisions)
  const personByOpKey = new Map<string, RawRhidPerson | null>();
  const rhidDayByPersonId = new Map<
    number,
    { punches: string[]; workedMinutes: number }
  >();

  if (isRhidConfigured()) {
    try {
      const persons = await getRhidPersonsCached();
      const matchedMap = matchOperatorsToRhidPersons(
        allActiveAgents.map((a) => ({
          key: normalizeWorkdeskOperatorKey(a.name),
          name: a.name,
        })),
        persons
      );
      for (const [k, v] of Array.from(matchedMap.entries())) {
        personByOpKey.set(k, v);
      }

      const targetPersonIds = Array.from(
        new Set(
          watchedAgents
            .map((a) => personByOpKey.get(normalizeWorkdeskOperatorKey(a.name))?.id ?? null)
            .filter((id): id is number => id !== null)
        )
      );

      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(5, targetPersonIds.length) },
        async () => {
          while (cursor < targetPersonIds.length) {
            const pid = targetPersonIds[cursor++];
            try {
              const days = await fetchRhidApuracaoRange(pid, dateIso, dateIso);
              const day = days.find((d) => d.date === dateIso) ?? days[0];
              if (day) {
                const punches = day.realPunches
                  .map((p) => (p.time || "").trim())
                  .filter((t) => /^\d{2}:\d{2}$/.test(t) && timeToMinutes(t) >= 300)
                  .sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
                rhidDayByPersonId.set(pid, {
                  punches,
                  workedMinutes: day.workedMinutes || 0,
                });
              }
            } catch {
              // RHiD error on single person does not block dossier
            }
          }
        }
      );
      await Promise.all(workers);
    } catch {
      // Continues with TV data even if RHiD is temporarily unreachable
    }
  }

  const dossiers: WatchlistOperatorDossier[] = [];

  for (const ag of watchedAgents) {
    const opKey = normalizeWorkdeskOperatorKey(ag.name);
    const dailyMin = Number(ag.daily_minutes ?? 432);

    // 1) Resolve shift / off state
    const absence = absences.find((ab) => ab.person_id === ag.id) ?? null;
    const shift = shiftByAgent.get(ag.id) ?? null;

    let isOffToday = weekday === 0;
    let offReason: string | null = weekday === 0 ? "Domingo" : null;
    let scheduledStart: string | null = null;
    let scheduledEnd: string | null = null;

    if (absence) {
      isOffToday = true;
      offReason = ABSENCE_LABELS[absence.reason_type] || "OFF";
    } else if (weekday !== 0) {
      if (shift) {
        if (shift.is_off) {
          isOffToday = true;
          offReason = "Folga";
        } else {
          const st =
            (shift.start_time || "").trim() ||
            (weekday === 6 ? ag.saturday_start : ag.default_start);
          if (isValidHhmm(st)) {
            scheduledStart = st.trim();
            const en =
              (shift.end_time || "").trim() ||
              (weekday === 6 ? ag.saturday_end : ag.default_end) ||
              computeEndTime(scheduledStart, dailyMin);
            scheduledEnd = isValidHhmm(en)
              ? en.trim()
              : computeEndTime(scheduledStart, dailyMin);
          }
        }
      } else if (Number(ag.default_off_weekday ?? -1) === weekday) {
        isOffToday = true;
        offReason = "Folga 5×2";
      } else {
        const st = weekday === 6 ? ag.saturday_start : ag.default_start;
        if (isValidHhmm(st)) {
          scheduledStart = st.trim();
          const en =
            (weekday === 6 ? ag.saturday_end : ag.default_end) ||
            computeEndTime(scheduledStart, dailyMin);
          scheduledEnd = isValidHhmm(en)
            ? en.trim()
            : computeEndTime(scheduledStart, dailyMin);
        }
      }
    }

    // 2) RHiD entry / exit punches
    const person = personByOpKey.get(opKey) ?? null;
    const rhidDay = person ? rhidDayByPersonId.get(person.id) ?? null : null;
    const allPunches = rhidDay?.punches ?? [];
    const entryPunch = allPunches[0] ?? null;
    const entryDelayMinutes =
      entryPunch && scheduledStart
        ? timeToMinutes(entryPunch) - timeToMinutes(scheduledStart)
        : null;

    const scheduledEndMin = scheduledEnd ? timeToMinutes(scheduledEnd) : null;
    let exitPunch: string | null = null;
    let exitDiffMinutes: number | null = null;
    let exitStatusLabel = "—";

    if (allPunches.length >= 2 && allPunches.length % 2 === 0) {
      const lastPunch = allPunches[allPunches.length - 1];
      const lastPunchMin = timeToMinutes(lastPunch);
      const looksLikeExit =
        dateIso < todayIso ||
        (scheduledEndMin !== null &&
          (lastPunchMin >= scheduledEndMin - 90 || nowBrtMin >= scheduledEndMin)) ||
        scheduledEndMin === null;
      if (looksLikeExit) {
        exitPunch = lastPunch;
        exitDiffMinutes =
          scheduledEndMin !== null ? lastPunchMin - scheduledEndMin : null;
        exitStatusLabel = lastPunch;
      }
    }

    if (!exitPunch) {
      if (isOffToday && !entryPunch) {
        exitStatusLabel = offReason || "Folga";
      } else if (!person) {
        exitStatusLabel = "Sem vínculo RHiD";
      } else if (!entryPunch) {
        exitStatusLabel = "Sem batida";
      } else if (
        dateIso === todayIso &&
        scheduledEndMin !== null &&
        nowBrtMin < scheduledEndMin + 20
      ) {
        exitStatusLabel = "Em expediente";
      } else {
        exitStatusLabel = "Sem batida saída";
      }
    }

    // 3) Workdesk TV pauses (matches exact key or safe prefix fallback)
    const matchedPauses = pauseRows.filter((p) => {
      const pk = normalizeWorkdeskOperatorKey(p.operator_key || p.operator_name);
      return pk === opKey || (opKey.length >= 4 && (pk.startsWith(opKey) || opKey.startsWith(pk)));
    });

    const pauses: WatchlistPauseDetail[] = [];
    const reasonMap = new Map<string, WatchlistPauseReasonBreakdown>();
    let totalPauseSec = 0;
    let nr17PauseSec = 0;
    let nonNr17PauseSec = 0;

    for (const p of matchedPauses) {
      const startMs = Date.parse(p.pause_started_at);
      const isOpen = !p.pause_ended_at;
      const durationSec =
        p.duration_sec !== null && Number.isFinite(p.duration_sec)
          ? Math.max(0, Math.round(p.duration_sec))
          : isOpen && Number.isFinite(startMs)
            ? Math.max(0, Math.round((nowMs - startMs) / 1000))
            : 0;
      const reason = (p.pause_name || "Em pausa").replace(/\s+/g, " ").trim();
      const isNr17 = Boolean(p.is_nr17_pause);

      totalPauseSec += durationSec;
      if (isNr17) nr17PauseSec += durationSec;
      else nonNr17PauseSec += durationSec;

      pauses.push({
        pauseName: reason,
        isNr17,
        startHHMM: formatUtcIsoToBrtHhMm(p.pause_started_at),
        endHHMM: p.pause_ended_at ? formatUtcIsoToBrtHhMm(p.pause_ended_at) : null,
        durationSec,
        isOpen,
        rhidPunchOut: p.rhid_punch_out,
        rhidPunchIn: p.rhid_punch_in,
      });

      const agg = reasonMap.get(reason) ?? {
        reason,
        count: 0,
        totalSec: 0,
        isNr17,
      };
      agg.count += 1;
      agg.totalSec += durationSec;
      reasonMap.set(reason, agg);
    }

    const byReason = Array.from(reasonMap.values()).sort(
      (a, b) => b.totalSec - a.totalSec
    );

    // 4) Daily operator summary from Workdesk TV
    const dailyOp =
      dailyOpRows.find(
        (d) => normalizeWorkdeskOperatorKey(d.operator_key || d.operator_name) === opKey
      ) ??
      dailyOpRows.find((d) => {
        const dk = normalizeWorkdeskOperatorKey(d.operator_key || d.operator_name);
        return opKey.length >= 4 && (dk.startsWith(opKey) || opKey.startsWith(dk));
      }) ??
      null;

    const capturedPausesCount = pauses.length;
    const tvPausesCount = Math.max(
      capturedPausesCount,
      Number(dailyOp?.pauses_today ?? 0)
    );

    const ocStats =
      ocsResult.map.get(opKey) ??
      Array.from(ocsResult.map.entries()).find(
        ([k]) => opKey.length >= 4 && (k.startsWith(opKey) || opKey.startsWith(k))
      )?.[1] ??
      null;

    dossiers.push({
      agentId: ag.id,
      agentName: ag.name,
      operatorKey: opKey,
      dateIso,
      isOffToday,
      offReason,
      scheduledStart,
      scheduledEnd,
      rhidPersonName: person?.name ?? null,
      allPunches,
      entryPunch,
      entryDelayMinutes,
      exitPunch,
      exitDiffMinutes,
      exitStatusLabel,
      workedMinutes: rhidDay?.workedMinutes ?? 0,
      tvPausesCount,
      capturedPausesCount,
      totalPauseSec,
      nr17PauseSec,
      nonNr17PauseSec,
      byReason,
      pauses,
      answeredToday: Number(dailyOp?.answered ?? 0),
      overdueToday: Number(dailyOp?.overdue ?? 0),
      avgTalkSec: Number(dailyOp?.avg_talk_sec ?? 0),
      lastStatus: String(dailyOp?.last_status || "offline"),
      ocsClosedToday: ocStats?.closed ?? 0,
      ocsOpenNow: ocStats?.open ?? 0,
      ocsAvgMin: ocStats?.avgDurationMin ?? 0,
      ocsAvailable: ocsResult.available,
    });
  }

  return dossiers;
}
