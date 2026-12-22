import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchRhidActivePersons,
  fetchRhidApuracaoRange,
  getSaoPauloTodayIso,
  isRhidConfigured,
  shiftIsoDate,
  type RawRhidPerson,
} from "@/lib/rhidClient";
import { normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import { dispatchPauseAuditDiscordAlert } from "@/lib/discordVoldemort";
import type {
  PauseAuditEvent,
  PauseAuditRankingItem,
  PauseAuditResponse,
  PauseAuditStatus,
} from "@/types/pauseAudit";
import type { RhidPunch } from "@/types/rhid";

export const PAUSE_POINT_TOLERANCE_SEC = 300; // 5 minutos exatos
export const VOLDEMORT_CHANNEL_KEY = "grp:voldemort-alertas";
const NO_PUNCH_GRACE_SEC = 8 * 60; // espera 8 min após fechar pausa para tolerar sync do relógio REP
const ATTENTION_THRESHOLD_SEC = 210; // 3m30s a 5m00s = Atenção

interface RawPauseEventRow {
  id: string;
  snapshot_date: string;
  operator_key: string;
  operator_name: string;
  pause_name: string;
  is_nr17_pause: boolean;
  pause_started_at: string;
  pause_ended_at: string | null;
  duration_sec: number | null;
  last_seen_at: string;
  rhid_person_id: number | null;
  rhid_person_name: string | null;
  rhid_punch_out: string | null;
  rhid_punch_in: string | null;
  rhid_punch_out_at: string | null;
  rhid_punch_in_at: string | null;
  exit_gap_sec: number | null;
  return_gap_sec: number | null;
  hidden_extra_sec: number | null;
  audit_status: string;
  alert_exit_sent_at: string | null;
  alert_return_sent_at: string | null;
  alert_nopunch_sent_at: string | null;
}

let cachedPersons: { list: RawRhidPerson[]; expiresAt: number } | null = null;

async function getRhidPersonsCached(): Promise<RawRhidPerson[]> {
  if (cachedPersons && cachedPersons.expiresAt > Date.now()) {
    return cachedPersons.list;
  }
  const list = await fetchRhidActivePersons();
  cachedPersons = {
    list,
    expiresAt: Date.now() + 30 * 60 * 1000, // 30 min
  };
  return list;
}

function tokenizeName(raw: string): string[] {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bsoftcom\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

const OPERATOR_NAME_ALIASES: Record<string, string[]> = {
  nanda: ["fernanda"],
};

export function matchRhidPersonForOperator(
  operatorName: string,
  operatorKey: string,
  persons: RawRhidPerson[]
): RawRhidPerson | null {
  if (persons.length === 0) return null;
  const opNorm = normalizeWorkdeskOperatorKey(operatorName || operatorKey);
  if (!opNorm) return null;

  // 1) Exact normalized match
  for (const p of persons) {
    if (normalizeWorkdeskOperatorKey(p.name) === opNorm) return p;
  }

  // 2) All operator tokens contained in RHiD person tokens (unique match preferred)
  const opTokens = tokenizeName(operatorName);
  if (opTokens.length > 0) {
    const allTokenMatches = persons.filter((p) => {
      const pTokens = tokenizeName(p.name);
      return opTokens.every((tok) => pTokens.includes(tok));
    });
    if (allTokenMatches.length === 1) return allTokenMatches[0];
    if (allTokenMatches.length > 1) {
      // prefer starts-with first token
      const starts = allTokenMatches.find(
        (p) => tokenizeName(p.name)[0] === opTokens[0]
      );
      if (starts) return starts;
      return allTokenMatches[0];
    }
  }

  // 3) Substring match on normalized name
  const subMatches = persons.filter((p) => {
    const pk = normalizeWorkdeskOperatorKey(p.name);
    return pk.includes(opNorm) || opNorm.includes(pk);
  });
  if (subMatches.length === 1) return subMatches[0];

  // 4) Single-token alias (ex: Nanda -> Fernanda if unique among non-control-desk)
  if (opTokens.length === 1) {
    const aliases = OPERATOR_NAME_ALIASES[opTokens[0]] || [];
    for (const al of aliases) {
      const hit = persons.filter((p) => tokenizeName(p.name).includes(al));
      if (hit.length === 1) return hit[0];
    }
    const partial = persons.filter((p) =>
      tokenizeName(p.name).some((pt) => pt.includes(opTokens[0]))
    );
    if (partial.length === 1) return partial[0];
  }

  return null;
}

export function parseRhidPunchToUtcMs(
  dateIso: string,
  hhmm: string
): number | null {
  if (!dateIso || !hhmm || !/^\d{2}:\d{2}$/.test(hhmm.trim())) return null;
  const ms = Date.parse(`${dateIso}T${hhmm.trim()}:00-03:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function formatUtcMsAsBrtHhMmSs(ms: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

export function formatUtcMsAsBrtHhMm(ms: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

function formatDurationPtBr(sec: number): string {
  const abs = Math.max(0, Math.round(Math.abs(sec)));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m}min`;
  return `${m}min ${String(s).padStart(2, "0")}s`;
}

function mapRowToEvent(row: RawPauseEventRow, nowMs: number): PauseAuditEvent {
  const isOpen = !row.pause_ended_at;
  const startMs = Date.parse(row.pause_started_at);
  const liveElapsedSec =
    isOpen && Number.isFinite(startMs)
      ? Math.max(0, Math.round((nowMs - startMs) / 1000))
      : null;

  return {
    id: row.id,
    snapshotDate: String(row.snapshot_date).slice(0, 10),
    operatorKey: row.operator_key,
    operatorName: row.operator_name,
    pauseName: row.pause_name || "Em pausa",
    isNr17Pause: Boolean(row.is_nr17_pause),
    pauseStartedAt: row.pause_started_at,
    pauseEndedAt: row.pause_ended_at,
    durationSec: row.duration_sec,
    isOpen,
    liveElapsedSec,
    rhidPersonId: row.rhid_person_id,
    rhidPersonName: row.rhid_person_name,
    rhidPunchOut: row.rhid_punch_out,
    rhidPunchIn: row.rhid_punch_in,
    rhidPunchOutAt: row.rhid_punch_out_at,
    rhidPunchInAt: row.rhid_punch_in_at,
    exitGapSec: row.exit_gap_sec,
    returnGapSec: row.return_gap_sec,
    hiddenExtraSec: row.hidden_extra_sec,
    auditStatus: (row.audit_status || "pendente") as PauseAuditStatus,
    alertExitSentAt: row.alert_exit_sent_at,
    alertReturnSentAt: row.alert_return_sent_at,
    alertNoPunchSentAt: row.alert_nopunch_sent_at,
  };
}

async function sendVoldemortAlert(
  supabase: SupabaseClient,
  body: string
): Promise<boolean> {
  const res = await supabase.rpc("chat_post_voldemort_alert", {
    p_body: body,
    p_category: "urgente",
  });
  return !res.error;
}

export async function auditPauseEventsWithRhid(
  supabase: SupabaseClient,
  dateIso: string,
  options: { sendAlerts?: boolean; onlyRecentMinutes?: number } = {}
): Promise<{
  checkedCount: number;
  alertsSent: number;
  rhidError: string | null;
}> {
  if (!isRhidConfigured()) {
    return {
      checkedCount: 0,
      alertsSent: 0,
      rhidError: "RHiD não configurado no servidor.",
    };
  }

  const todayIso = getSaoPauloTodayIso();
  const canSendAlerts = Boolean(options.sendAlerts) && dateIso === todayIso;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const evRes = await supabase
    .from("workdesk_pause_events")
    .select("*")
    .eq("snapshot_date", dateIso)
    .order("pause_started_at", { ascending: false });

  if (evRes.error) {
    return { checkedCount: 0, alertsSent: 0, rhidError: evRes.error.message };
  }

  let rows = (evRes.data || []) as RawPauseEventRow[];
  if (rows.length === 0) {
    return { checkedCount: 0, alertsSent: 0, rhidError: null };
  }

  // On 1-minute cron ticks, focus on open pauses + pauses closed/started recently (to stay blazing fast on RHiD API)
  if (options.onlyRecentMinutes && options.onlyRecentMinutes > 0) {
    const cutoffMs = nowMs - options.onlyRecentMinutes * 60 * 1000;
    rows = rows.filter((r) => {
      if (!r.pause_ended_at) return true;
      const endedMs = Date.parse(r.pause_ended_at);
      const startedMs = Date.parse(r.pause_started_at);
      const needsCheck =
        r.audit_status === "pendente" ||
        !r.rhid_punch_in ||
        (r.is_nr17_pause && !r.alert_nopunch_sent_at && !r.rhid_punch_out);
      return (
        needsCheck ||
        (Number.isFinite(endedMs) && endedMs >= cutoffMs) ||
        (Number.isFinite(startedMs) && startedMs >= cutoffMs)
      );
    });
  }

  if (rows.length === 0) {
    return { checkedCount: 0, alertsSent: 0, rhidError: null };
  }

  let persons: RawRhidPerson[] = [];
  try {
    persons = await getRhidPersonsCached();
  } catch (err) {
    return {
      checkedCount: 0,
      alertsSent: 0,
      rhidError: err instanceof Error ? err.message : "Erro ao listar pessoas do RHiD.",
    };
  }

  // Map unique operators to RHiD persons & fetch punches ONCE per person
  const personByOpKey = new Map<string, RawRhidPerson | null>();
  const punchesByPersonId = new Map<number, RhidPunch[]>();

  for (const r of rows) {
    if (!personByOpKey.has(r.operator_key)) {
      const matched = matchRhidPersonForOperator(
        r.operator_name,
        r.operator_key,
        persons
      );
      personByOpKey.set(r.operator_key, matched);
    }
  }

  const uniquePersonIds = Array.from(
    new Set(
      Array.from(personByOpKey.values())
        .filter((p): p is RawRhidPerson => Boolean(p))
        .map((p) => p.id)
    )
  );

  // Fetch with small concurrency (<= 5) to be gentle with RHiD
  let cursor = 0;
  let rhidFetchErrors = 0;
  const workers = Array.from({ length: Math.min(5, uniquePersonIds.length) }, async () => {
    while (cursor < uniquePersonIds.length) {
      const pid = uniquePersonIds[cursor++];
      try {
        const dayRecords = await fetchRhidApuracaoRange(pid, dateIso, dateIso);
        const dayRec = dayRecords.find((d) => d.date === dateIso) ?? dayRecords[0];
        punchesByPersonId.set(pid, dayRec?.realPunches ?? []);
      } catch {
        rhidFetchErrors += 1;
        punchesByPersonId.set(pid, []);
      }
    }
  });
  await Promise.all(workers);

  let checkedCount = 0;
  let alertsSent = 0;

  for (const ev of rows) {
    checkedCount += 1;
    const person = personByOpKey.get(ev.operator_key) ?? null;

    if (!ev.is_nr17_pause) {
      if (ev.audit_status !== "nao_nr17") {
        await supabase
          .from("workdesk_pause_events")
          .update({
            audit_status: "nao_nr17",
            rhid_person_id: person?.id ?? null,
            rhid_person_name: person?.name ?? null,
            updated_at: nowIso,
          })
          .eq("id", ev.id);
      }
      continue;
    }

    const startMs = Date.parse(ev.pause_started_at);
    const endMs = ev.pause_ended_at ? Date.parse(ev.pause_ended_at) : null;
    if (!Number.isFinite(startMs)) continue;

    if (!person) {
      await supabase
        .from("workdesk_pause_events")
        .update({
          audit_status: "pendente",
          updated_at: nowIso,
        })
        .eq("id", ev.id);
      continue;
    }

    const punches = (punchesByPersonId.get(person.id) ?? []).filter(
      (p) => /^\d{2}:\d{2}$/.test(p.time)
    );

    // Exclude index 0 (shift clock-in). Pause-out candidates are odd indices (1, 3, 5, ...)
    let bestIdx = -1;
    let bestDiffMs = Number.POSITIVE_INFINITY;
    const MIN_BEFORE_MS = -10 * 60 * 1000;
    const MAX_AFTER_MS = 25 * 60 * 1000;

    for (let i = 1; i < punches.length; i += 2) {
      const pMs = parseRhidPunchToUtcMs(dateIso, punches[i].time);
      if (pMs === null) continue;
      const diff = pMs - startMs;
      if (diff >= MIN_BEFORE_MS && diff <= MAX_AFTER_MS) {
        const abs = Math.abs(diff);
        if (abs < bestDiffMs) {
          bestDiffMs = abs;
          bestIdx = i;
        }
      }
    }

    const pOut = bestIdx >= 0 ? punches[bestIdx] : null;
    const pIn = bestIdx >= 0 && bestIdx + 1 < punches.length ? punches[bestIdx + 1] : null;
    const pOutMs = pOut ? parseRhidPunchToUtcMs(dateIso, pOut.time) : null;
    const pInMs = pIn ? parseRhidPunchToUtcMs(dateIso, pIn.time) : null;

    // Conservative precision gap math (accounts for RHiD HH:MM truncating seconds 00..59)
    let exitGapSec: number | null = null;
    let exitViolation = false;
    let exitAttention = false;

    if (pOutMs !== null) {
      exitGapSec = Math.round((pOutMs - startMs) / 1000);
      const lateExitMs = pOutMs - startMs; // even if swiped at :00, already >= this
      const earlyExitMs = startMs - (pOutMs + 59_000); // even if swiped at :59, still >= this
      if (lateExitMs > PAUSE_POINT_TOLERANCE_SEC * 1000 || earlyExitMs > PAUSE_POINT_TOLERANCE_SEC * 1000) {
        exitViolation = true;
      } else if (Math.abs(exitGapSec) > ATTENTION_THRESHOLD_SEC) {
        exitAttention = true;
      }
    }

    let returnGapSec: number | null = null;
    let returnViolation = false;
    let returnAttention = false;
    let liveReturnViolation = false;

    if (pInMs !== null) {
      if (endMs !== null) {
        returnGapSec = Math.round((endMs - pInMs) / 1000);
        const lateReturnMs = endMs - (pInMs + 59_000);
        const earlyReturnMs = pInMs - endMs;
        if (
          lateReturnMs > PAUSE_POINT_TOLERANCE_SEC * 1000 ||
          earlyReturnMs > PAUSE_POINT_TOLERANCE_SEC * 1000
        ) {
          returnViolation = true;
        } else if (Math.abs(returnGapSec) > ATTENTION_THRESHOLD_SEC) {
          returnAttention = true;
        }
      } else {
        // Pausa AINDA ABERTA na TV, mas o operador JÁ bateu o ponto de volta!
        const liveLateMs = nowMs - (pInMs + 59_000);
        if (liveLateMs > PAUSE_POINT_TOLERANCE_SEC * 1000) {
          returnGapSec = Math.round((nowMs - pInMs) / 1000);
          returnViolation = true;
          liveReturnViolation = true;
        }
      }
    }

    let hiddenExtraSec: number | null = null;
    if (endMs !== null && pOutMs !== null && pInMs !== null) {
      const tvDurSec = Math.max(0, Math.round((endMs - startMs) / 1000));
      const rhidDurSec = Math.max(0, Math.round((pInMs - pOutMs) / 1000));
      hiddenExtraSec = tvDurSec - rhidDurSec;
    }

    // Check missing punch after pause closed + 8 min grace (only if RHiD returned >=1 punch today confirming sync)
    const closedAgoSec = endMs !== null ? (nowMs - endMs) / 1000 : 0;
    const missingPunch =
      endMs !== null && !pOut && punches.length >= 1 && closedAgoSec >= NO_PUNCH_GRACE_SEC;

    let auditStatus: PauseAuditStatus = "pendente";
    if (exitViolation || returnViolation) {
      auditStatus = "critico";
    } else if (missingPunch) {
      auditStatus = "sem_ponto";
    } else if (exitAttention || returnAttention) {
      auditStatus = "atencao";
    } else if (endMs !== null && pOut && pIn) {
      auditStatus = "ok";
    }

    const updatePayload: Record<string, unknown> = {
      rhid_person_id: person.id,
      rhid_person_name: person.name,
      rhid_punch_out: pOut?.time ?? null,
      rhid_punch_in: pIn?.time ?? null,
      rhid_punch_out_at: pOutMs !== null ? new Date(pOutMs).toISOString() : null,
      rhid_punch_in_at: pInMs !== null ? new Date(pInMs).toISOString() : null,
      exit_gap_sec: exitGapSec,
      return_gap_sec: returnGapSec,
      hidden_extra_sec: hiddenExtraSec,
      audit_status: auditStatus,
      updated_at: nowIso,
    };

    // Idempotent Lord Voldemort Alerts (Yuri, Zenaide, Fernanda, Jannekeli)
    if (canSendAlerts) {
      const startBrtStr = formatUtcMsAsBrtHhMmSs(startMs);
      const endBrtStr = endMs !== null ? formatUtcMsAsBrtHhMmSs(endMs) : null;

      if (exitViolation && !ev.alert_exit_sent_at && exitGapSec !== null && pOut) {
        const direction =
          exitGapSec > 0
            ? `só registrou saída no ponto às ${pOut.time} (${formatDurationPtBr(exitGapSec)} depois)`
            : `registrou saída no ponto às ${pOut.time} (${formatDurationPtBr(exitGapSec)} antes de pausar no ramal)`;
        const msg = [
          `🐍 ALERTA — DIVERGÊNCIA NA SAÍDA DE PAUSA (> 5 min)`,
          `• Operador: ${ev.operator_name} (${ev.pause_name})`,
          `• Pausa iniciada no ramal (TV): ${startBrtStr}`,
          `• Ponto RHiD: ${direction}`,
          `• Tolerância permitida: 5 min`,
          `CC: @Yuri @Zenaide @Fernanda @Jannekeli`,
        ].join("\n");
        const ok = await sendVoldemortAlert(supabase, msg);
        if (ok) {
          updatePayload.alert_exit_sent_at = nowIso;
          alertsSent += 1;
          try {
            await dispatchPauseAuditDiscordAlert({
              supabase,
              snapshotDate: dateIso,
              eventId: ev.id,
              kind: "exit",
              operatorName: ev.operator_name,
              title: `🐍 Pausa × Ponto — Saída (> 5 min): ${ev.operator_name}`,
              bodyText: msg,
            });
          } catch {
            // não bloqueia auditoria se Discord falhar
          }
        }
      }

      if (returnViolation && !ev.alert_return_sent_at && returnGapSec !== null && pIn) {
        const extraLine =
          hiddenExtraSec !== null && hiddenExtraSec > 60
            ? `\n• Tempo oculto fora da fila: +${formatDurationPtBr(hiddenExtraSec)}`
            : "";
        const msg = liveReturnViolation
          ? [
              `🐍 ALERTA AO VIVO — VOLTOU NO PONTO, MAS SEGUE EM PAUSA (> 5 min)`,
              `• Operador: ${ev.operator_name} (${ev.pause_name})`,
              `• Ponto de volta registrado (RHiD): ${pIn.time}`,
              `• Situação atual: AINDA EM PAUSA no ramal (+${formatDurationPtBr(returnGapSec)} desde a batida!)`,
              `• Tolerância permitida: 5 min`,
              `CC: @Yuri @Zenaide @Fernanda @Jannekeli`,
            ].join("\n")
          : [
              `🐍 ALERTA — DIVERGÊNCIA NA VOLTA PARA A CABINE (> 5 min)`,
              `• Operador: ${ev.operator_name} (${ev.pause_name})`,
              `• Ponto de volta (RHiD): ${pIn.time}`,
              `• Retirou a pausa no ramal (TV): ${endBrtStr} (${returnGapSec > 0 ? `+${formatDurationPtBr(returnGapSec)} depois` : `${formatDurationPtBr(returnGapSec)} antes`})${extraLine}`,
              `• Tolerância permitida: 5 min`,
              `CC: @Yuri @Zenaide @Fernanda @Jannekeli`,
            ].join("\n");
        const ok = await sendVoldemortAlert(supabase, msg);
        if (ok) {
          updatePayload.alert_return_sent_at = nowIso;
          alertsSent += 1;
          try {
            await dispatchPauseAuditDiscordAlert({
              supabase,
              snapshotDate: dateIso,
              eventId: ev.id,
              kind: "return",
              operatorName: ev.operator_name,
              title: liveReturnViolation
                ? `🐍 ALERTA AO VIVO — Segue em Pausa (> 5 min): ${ev.operator_name}`
                : `🐍 Pausa × Ponto — Volta (> 5 min): ${ev.operator_name}`,
              bodyText: msg,
            });
          } catch {
            // silencioso
          }
        }
      }

      if (missingPunch && !ev.alert_nopunch_sent_at && endBrtStr) {
        const tvDur = Math.max(0, Math.round((endMs! - startMs) / 1000));
        const msg = [
          `🐍 ALERTA — PAUSA NR-17 SEM BATIDA NO RHiD`,
          `• Operador: ${ev.operator_name} (${ev.pause_name})`,
          `• Pausa na TV: ${formatUtcMsAsBrtHhMm(startMs)}–${formatUtcMsAsBrtHhMm(endMs!)} (${formatDurationPtBr(tvDur)})`,
          `• Nenhuma batida de ponto encontrada próxima a este horário (verificado após 8 min).`,
          `CC: @Yuri @Zenaide @Fernanda @Jannekeli`,
        ].join("\n");
        const ok = await sendVoldemortAlert(supabase, msg);
        if (ok) {
          updatePayload.alert_nopunch_sent_at = nowIso;
          alertsSent += 1;
          try {
            await dispatchPauseAuditDiscordAlert({
              supabase,
              snapshotDate: dateIso,
              eventId: ev.id,
              kind: "nopunch",
              operatorName: ev.operator_name,
              title: `🐍 Pausa NR-17 sem Batida no RHiD: ${ev.operator_name}`,
              bodyText: msg,
            });
          } catch {
            // silencioso
          }
        }
      }
    }

    await supabase
      .from("workdesk_pause_events")
      .update(updatePayload)
      .eq("id", ev.id);
  }

  return {
    checkedCount,
    alertsSent,
    rhidError:
      rhidFetchErrors > 0 && rhidFetchErrors === uniquePersonIds.length
        ? "Não foi possível consultar as batidas do RHiD neste instante."
        : null,
  };
}

export async function getPauseAuditReport(
  supabase: SupabaseClient,
  dateIso: string,
  rhidError: string | null = null
): Promise<PauseAuditResponse> {
  const todayIso = getSaoPauloTodayIso();
  const nowMs = Date.now();
  const start14d = shiftIsoDate(dateIso, -13);

  const [dayRes, rankRes] = await Promise.all([
    supabase
      .from("workdesk_pause_events")
      .select("*")
      .eq("snapshot_date", dateIso)
      .order("pause_started_at", { ascending: false }),
    supabase
      .from("workdesk_pause_events")
      .select(
        "operator_key,operator_name,is_nr17_pause,audit_status,alert_exit_sent_at,alert_return_sent_at,alert_nopunch_sent_at,hidden_extra_sec"
      )
      .gte("snapshot_date", start14d)
      .lte("snapshot_date", dateIso),
  ]);

  const dayRows = (dayRes.data || []) as RawPauseEventRow[];
  const events = dayRows.map((r) => mapRowToEvent(r, nowMs));
  const livePaused = events.filter((e) => e.isOpen);

  const nr17Events = events.filter((e) => e.isNr17Pause);
  const exitViolationsCount = nr17Events.filter(
    (e) => Boolean(e.alertExitSentAt) || (e.exitGapSec !== null && Math.abs(e.exitGapSec) > PAUSE_POINT_TOLERANCE_SEC)
  ).length;
  const returnViolationsCount = nr17Events.filter(
    (e) => Boolean(e.alertReturnSentAt) || (e.returnGapSec !== null && Math.abs(e.returnGapSec) > PAUSE_POINT_TOLERANCE_SEC)
  ).length;
  const noPunchCount = nr17Events.filter((e) => e.auditStatus === "sem_ponto").length;
  const violationsCount = nr17Events.filter(
    (e) => e.auditStatus === "critico" || e.auditStatus === "sem_ponto"
  ).length;
  const okCount = nr17Events.filter((e) => e.auditStatus === "ok").length;
  const pendingCount = nr17Events.filter(
    (e) => e.auditStatus === "pendente" || e.auditStatus === "atencao"
  ).length;
  const nonNr17Count = events.filter((e) => !e.isNr17Pause).length;
  const totalHiddenExtraSec = nr17Events.reduce(
    (acc, e) => acc + (e.hiddenExtraSec !== null && e.hiddenExtraSec > 0 ? e.hiddenExtraSec : 0),
    0
  );
  const alertsSentCount = events.reduce(
    (acc, e) =>
      acc +
      (e.alertExitSentAt ? 1 : 0) +
      (e.alertReturnSentAt ? 1 : 0) +
      (e.alertNoPunchSentAt ? 1 : 0),
    0
  );

  // Aggregate 14-day ranking
  const rankMap = new Map<string, PauseAuditRankingItem>();
  const rRows = (rankRes.data || []) as Array<{
    operator_key: string;
    operator_name: string;
    is_nr17_pause: boolean;
    audit_status: string;
    alert_exit_sent_at: string | null;
    alert_return_sent_at: string | null;
    alert_nopunch_sent_at: string | null;
    hidden_extra_sec: number | null;
  }>;

  for (const rr of rRows) {
    const existing = rankMap.get(rr.operator_key) ?? {
      operatorKey: rr.operator_key,
      operatorName: rr.operator_name,
      totalNr17Pauses: 0,
      violationsCount: 0,
      exitViolationsCount: 0,
      returnViolationsCount: 0,
      noPunchCount: 0,
      totalHiddenExtraSec: 0,
      nonNr17PausesCount: 0,
    };

    if (rr.is_nr17_pause) {
      existing.totalNr17Pauses += 1;
      if (rr.audit_status === "critico" || rr.audit_status === "sem_ponto") {
        existing.violationsCount += 1;
      }
      if (rr.alert_exit_sent_at) existing.exitViolationsCount += 1;
      if (rr.alert_return_sent_at) existing.returnViolationsCount += 1;
      if (rr.audit_status === "sem_ponto") existing.noPunchCount += 1;
      if (rr.hidden_extra_sec !== null && rr.hidden_extra_sec > 0) {
        existing.totalHiddenExtraSec += rr.hidden_extra_sec;
      }
    } else {
      existing.nonNr17PausesCount += 1;
    }

    rankMap.set(rr.operator_key, existing);
  }

  const ranking14d = Array.from(rankMap.values()).sort((a, b) => {
    if (b.violationsCount !== a.violationsCount) {
      return b.violationsCount - a.violationsCount;
    }
    if (b.totalHiddenExtraSec !== a.totalHiddenExtraSec) {
      return b.totalHiddenExtraSec - a.totalHiddenExtraSec;
    }
    return b.totalNr17Pauses - a.totalNr17Pauses;
  });

  return {
    selectedDate: dateIso,
    todayIso,
    toleranceMinutes: 5,
    syncedAt: new Date().toISOString(),
    rhidConfigured: isRhidConfigured(),
    rhidError,
    kpis: {
      totalEvents: events.length,
      nr17Count: nr17Events.length,
      violationsCount,
      exitViolationsCount,
      returnViolationsCount,
      noPunchCount,
      okCount,
      pendingCount,
      nonNr17Count,
      totalHiddenExtraSec,
      alertsSentCount,
      livePausedCount: livePaused.length,
    },
    livePaused,
    events,
    ranking14d,
  };
}
