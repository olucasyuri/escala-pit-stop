import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrtClockInfo } from "@/lib/workdeskTv";
import { sendRechamadoReturnedToDiscord } from "@/lib/discordVoldemort";
import type { WorkdeskLiveSnapshot, WorkdeskRequester } from "@/types/workdesk";
import type {
  RechamadoChannel,
  RechamadoTratativa,
  RechamadoTratativaStatus,
  SameDayRechamadoClient,
} from "@/types/rechamados";

const MIN_ELAPSED_MS_AFTER_TREATMENT = 2 * 60_000; // 2 minutos anti-falso-positivo

interface RawTratativaWatcherRow {
  id: string;
  snapshot_date: string;
  client_key: string;
  client_id: string | null;
  client_name: string;
  city_uf: string | null;
  entries_count: number;
  tv_calls_today: number;
  tv_tickets_today: number;
  channels: unknown;
  current_handler: string | null;
  primary_reason: string | null;
  problem_summary: string | null;
  status: string;
  responsible_name: string;
  action_tags: unknown;
  action_taken: string;
  resolution_note: string | null;
  created_by: string;
  updated_by: string;
  discord_notified_at: string | null;
  discord_notified_targets: unknown;
  discord_last_error: string | null;
  baseline_entries_count: number | null;
  baseline_tv_calls: number | null;
  baseline_tv_tickets: number | null;
  baseline_last_oc_id: number | null;
  resolved_at: string | null;
  returned_after_resolved: boolean | null;
  returned_detected_at: string | null;
  returned_entries_count: number | null;
  return_alert_notified_at: string | null;
  return_alert_last_count: number | null;
  cycle_number?: number | null;
  parent_tratativa_id?: string | null;
  return_handled_at?: string | null;
  created_at: string;
  updated_at: string;
}

function baseClientKey(raw: string | null | undefined): string {
  return String(raw || "").replace(/#c\d+$/i, "").trim();
}

function normClientName(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function toStringArr(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => String(x || "").trim()).filter(Boolean);
}

function mapWatcherRow(row: RawTratativaWatcherRow): RechamadoTratativa {
  return {
    id: row.id,
    snapshotDate: String(row.snapshot_date).slice(0, 10),
    clientKey: row.client_key,
    clientId: row.client_id,
    clientName: row.client_name,
    cityUf: row.city_uf,
    entriesCount: Number(row.entries_count ?? 2),
    tvCallsToday: Number(row.tv_calls_today ?? 0),
    tvTicketsToday: Number(row.tv_tickets_today ?? 0),
    channels: toStringArr(row.channels) as RechamadoChannel[],
    currentHandler: row.current_handler,
    primaryReason: row.primary_reason,
    problemSummary: row.problem_summary,
    status: (row.status || "em_andamento") as RechamadoTratativaStatus,
    responsibleName: row.responsible_name,
    actionTags: toStringArr(row.action_tags),
    actionTaken: row.action_taken,
    resolutionNote: row.resolution_note,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    discordNotifiedAt: row.discord_notified_at,
    discordNotifiedTargets: toStringArr(row.discord_notified_targets),
    discordLastError: row.discord_last_error,
    baselineEntriesCount: Number(row.baseline_entries_count ?? row.entries_count ?? 0),
    baselineTvCalls: Number(row.baseline_tv_calls ?? row.tv_calls_today ?? 0),
    baselineTvTickets: Number(row.baseline_tv_tickets ?? row.tv_tickets_today ?? 0),
    baselineLastOcId:
      row.baseline_last_oc_id !== null && row.baseline_last_oc_id !== undefined
        ? Number(row.baseline_last_oc_id)
        : null,
    resolvedAt: row.resolved_at,
    returnedAfterResolved: Boolean(row.returned_after_resolved),
    returnedDetectedAt: row.returned_detected_at,
    returnedEntriesCount:
      row.returned_entries_count !== null &&
      row.returned_entries_count !== undefined
        ? Number(row.returned_entries_count)
        : null,
    returnAlertNotifiedAt: row.return_alert_notified_at,
    returnAlertLastCount: Number(row.return_alert_last_count ?? row.entries_count ?? 0),
    cycleNumber: Number(row.cycle_number ?? 1),
    parentTratativaId: row.parent_tratativa_id ?? null,
    returnHandledAt: row.return_handled_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getReferenceMs(row: RawTratativaWatcherRow): number {
  const ref = row.resolved_at || row.updated_at;
  const parsed = ref ? Date.parse(ref) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function getLatestRowsByClient(rows: RawTratativaWatcherRow[]): RawTratativaWatcherRow[] {
  const byClient = new Map<string, RawTratativaWatcherRow>();
  for (const row of rows) {
    const key = normClientName(row.client_name) || baseClientKey(row.client_key);
    const prev = byClient.get(key);
    if (!prev) {
      byClient.set(key, row);
      continue;
    }
    const curCycle = Number(row.cycle_number ?? 1);
    const prevCycle = Number(prev.cycle_number ?? 1);
    if (
      curCycle > prevCycle ||
      (curCycle === prevCycle && (row.updated_at || "") > (prev.updated_at || ""))
    ) {
      byClient.set(key, row);
    }
  }
  return Array.from(byClient.values());
}

export async function checkSameDayReturnsFromTv(
  supabase: SupabaseClient,
  live: WorkdeskLiveSnapshot,
  chatRequesters: WorkdeskRequester[] = []
): Promise<{ checked: number; returnedFound: number; alertsSent: number }> {
  try {
    const clock = getBrtClockInfo();
    const res = await supabase
      .from("rechamado_tratativas")
      .select("*")
      .eq("snapshot_date", clock.dateIso);

    const allRows = (res.data || []) as RawTratativaWatcherRow[];
    // Avalia APENAS o ciclo mais recente de cada cliente; se o ciclo atual for em_acompanhamento, ignora
    const rows = getLatestRowsByClient(allRows).filter(
      (r) => r.status !== "em_acompanhamento"
    );
    if (rows.length === 0) {
      return { checked: 0, returnedFound: 0, alertsSent: 0 };
    }

    interface MergedTvRequester {
      callsToday: number;
      ticketsToday: number;
      totalCount: number;
      activeOperators: WorkdeskRequester["activeOperators"];
      fromVoice: boolean;
      fromChat: boolean;
    }

    const reqByName = new Map<string, MergedTvRequester>();
    const findOrCreate = (rawName: string): MergedTvRequester | null => {
      const nk = normClientName(rawName);
      if (!nk) return null;
      let existing = reqByName.get(nk);
      if (!existing && nk.length >= 6) {
        for (const [rk, rv] of Array.from(reqByName.entries())) {
          if (rk.length >= 6 && (rk.includes(nk) || nk.includes(rk))) {
            existing = rv;
            break;
          }
        }
      }
      if (!existing) {
        existing = {
          callsToday: 0,
          ticketsToday: 0,
          totalCount: 0,
          activeOperators: [],
          fromVoice: false,
          fromChat: false,
        };
        reqByName.set(nk, existing);
      }
      return existing;
    };

    const voiceReqs = Array.isArray(live.requestersList) ? live.requestersList : [];
    for (const r of voiceReqs) {
      const entry = findOrCreate(r.name);
      if (!entry) continue;
      const tvCalls = Math.max(0, Number(r.callsToday ?? 0));
      const tvTotal = Math.max(0, Number(r.count ?? 0));
      const activeTickets = Math.max(0, Number(r.activeTicketCount ?? 0));
      const tvTickets = tvTotal > tvCalls ? tvTotal - tvCalls : activeTickets;
      entry.fromVoice = true;
      entry.callsToday = Math.max(entry.callsToday, tvCalls);
      entry.ticketsToday = Math.max(entry.ticketsToday, tvTickets);
      entry.totalCount = Math.max(entry.totalCount, tvCalls + tvTickets, tvTotal, tvCalls);
      if (Array.isArray(r.activeOperators)) {
        entry.activeOperators.push(...r.activeOperators);
      }
    }

    for (const r of chatRequesters) {
      const entry = findOrCreate(r.name);
      if (!entry) continue;
      const chatCount = Math.max(
        0,
        Number(r.count ?? 0),
        Number(r.activeTicketCount ?? 0)
      );
      entry.fromChat = true;
      entry.ticketsToday = Math.max(entry.ticketsToday, chatCount);
      entry.totalCount = Math.max(
        entry.totalCount,
        entry.callsToday + entry.ticketsToday,
        chatCount
      );
      if (Array.isArray(r.activeOperators)) {
        entry.activeOperators.push(...r.activeOperators);
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let returnedFound = 0;
    let alertsSent = 0;

    for (const raw of rows) {
      const refMs = getReferenceMs(raw);
      if (refMs > 0 && nowMs - refMs < MIN_ELAPSED_MS_AFTER_TREATMENT) {
        continue;
      }

      const nk = normClientName(raw.client_name);
      if (!nk) continue;
      let match = reqByName.get(nk) || null;
      if (!match && nk.length >= 6) {
        for (const [rk, rv] of Array.from(reqByName.entries())) {
          if (rk.length >= 6 && (rk.includes(nk) || nk.includes(rk))) {
            match = rv;
            break;
          }
        }
      }
      if (!match) continue;

      const tvCalls = match.callsToday;
      const tvTickets = match.ticketsToday;
      const newCount = match.totalCount;

      const baseEntries = Math.max(
        Number(raw.baseline_entries_count ?? 0),
        Number(raw.entries_count ?? 0)
      );
      const baseCalls = Number(raw.baseline_tv_calls ?? raw.tv_calls_today ?? 0);
      const lastAlertedCount = Math.max(
        baseEntries,
        Number(raw.return_alert_last_count ?? 0)
      );

      const grew = tvCalls > baseCalls || newCount > baseEntries;
      if (!grew || newCount <= lastAlertedCount) continue;

      returnedFound += 1;
      const tratativa = mapWatcherRow(raw);
      const isLiveNow = match.activeOperators.some((o) => o.inCall || o.inChat);
      const currentHandler =
        match.activeOperators[0]?.name || tratativa.currentHandler;
      const channels: RechamadoChannel[] = [];
      if (match.fromVoice) channels.push("TV_LIVE");
      if (match.fromChat) channels.push("CHAT");
      if (channels.length === 0) channels.push("TV_LIVE");
      const sourceLabel =
        match.fromVoice && match.fromChat
          ? "TV Voz + TV Chat"
          : match.fromChat
            ? "TV Chat"
            : "TV Workdesk";

      const dispatch = await sendRechamadoReturnedToDiscord(supabase, {
        tratativa,
        newEntriesCount: newCount,
        newCallsToday: tvCalls,
        newTicketsToday: tvTickets,
        currentHandler,
        isLiveNow,
        latestReason: isLiveNow
          ? `Cliente voltou a entrar na ${sourceLabel} e está em atendimento agora.`
          : `Novo contato detectado na ${sourceLabel} após finalização.`,
        channels,
      });

      const updPayload: Record<string, unknown> = {
        returned_after_resolved: true,
        return_handled_at: null,
        returned_detected_at: raw.returned_detected_at || nowIso,
        returned_entries_count: newCount,
        return_alert_last_count: newCount,
      };
      if (dispatch.sent) {
        updPayload.return_alert_notified_at = nowIso;
        alertsSent += 1;
      }

      await supabase
        .from("rechamado_tratativas")
        .update(updPayload)
        .eq("id", raw.id);
    }

    return { checked: rows.length, returnedFound, alertsSent };
  } catch {
    return { checked: 0, returnedFound: 0, alertsSent: 0 };
  }
}

export async function checkSameDayReturnsFromReport(
  supabase: SupabaseClient,
  dateIso: string,
  clients: SameDayRechamadoClient[]
): Promise<{ checked: number; returnedFound: number; alertsSent: number }> {
  try {
    if (!clients || clients.length === 0) {
      return { checked: 0, returnedFound: 0, alertsSent: 0 };
    }
    const res = await supabase
      .from("rechamado_tratativas")
      .select("*")
      .eq("snapshot_date", dateIso);

    const allRows = (res.data || []) as RawTratativaWatcherRow[];
    // Avalia APENAS o ciclo mais recente de cada cliente; se o ciclo atual for em_acompanhamento, ignora
    const rows = getLatestRowsByClient(allRows).filter(
      (r) => r.status !== "em_acompanhamento"
    );
    if (rows.length === 0) {
      return { checked: 0, returnedFound: 0, alertsSent: 0 };
    }

    const byKey = new Map<string, SameDayRechamadoClient>();
    const byName = new Map<string, SameDayRechamadoClient>();
    for (const c of clients) {
      byKey.set(c.clientKey, c);
      const nk = normClientName(c.clientName);
      if (nk && !byName.has(nk)) byName.set(nk, c);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let returnedFound = 0;
    let alertsSent = 0;

    for (const raw of rows) {
      const refMs = getReferenceMs(raw);
      if (refMs > 0 && nowMs - refMs < MIN_ELAPSED_MS_AFTER_TREATMENT) {
        continue;
      }

      const nk = normClientName(raw.client_name);
      const client =
        byKey.get(baseClientKey(raw.client_key)) || (nk ? byName.get(nk) || null : null);
      if (!client) continue;

      const baseEntries = Math.max(
        Number(raw.baseline_entries_count ?? 0),
        Number(raw.entries_count ?? 0)
      );
      const lastAlertedCount = Math.max(
        baseEntries,
        Number(raw.return_alert_last_count ?? 0)
      );

      const maxOcId = client.entries.reduce<number>(
        (max, e) => (e.ocId && e.ocId > max ? e.ocId : max),
        0
      );
      const baseOcId = Number(raw.baseline_last_oc_id ?? 0);
      const hasNewOc = baseOcId > 0 && maxOcId > baseOcId;
      const newCount = client.entriesCount;

      if (newCount <= lastAlertedCount) continue;
      if (!hasNewOc && newCount <= baseEntries) continue;

      returnedFound += 1;
      const tratativa = mapWatcherRow(raw);
      const dispatch = await sendRechamadoReturnedToDiscord(supabase, {
        tratativa,
        newEntriesCount: newCount,
        newCallsToday: client.tvCallsToday,
        newTicketsToday: client.tvTicketsToday,
        currentHandler: client.currentHandler,
        isLiveNow: client.inLiveCallNow || client.inLiveChatNow,
        latestReason: client.primaryReason,
        channels: client.channels,
      });

      const updPayload: Record<string, unknown> = {
        returned_after_resolved: true,
        return_handled_at: null,
        returned_detected_at: raw.returned_detected_at || nowIso,
        returned_entries_count: newCount,
        return_alert_last_count: newCount,
      };
      if (dispatch.sent) {
        updPayload.return_alert_notified_at = nowIso;
        alertsSent += 1;
      }

      await supabase
        .from("rechamado_tratativas")
        .update(updPayload)
        .eq("id", raw.id);
    }

    return { checked: rows.length, returnedFound, alertsSent };
  } catch {
    return { checked: 0, returnedFound: 0, alertsSent: 0 };
  }
}
