import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import {
  loadDiscordConfig,
  normalizeDiscordManagerList,
  normalizeRechamadoActionRecipients,
  sendRechamadoActionTestToDiscord,
  sendRechamadoActionToDiscord,
} from "@/lib/discordVoldemort";
import type {
  RechamadoChannel,
  RechamadoEditLock,
  RechamadoTratativa,
  RechamadoTratativaStatus,
  RechamadoTratativasResponse,
} from "@/types/rechamados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

const APP_VERSION = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  "dev"
).slice(0, 12);

interface RawTratativaRow {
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
  baseline_entries_count?: number | null;
  baseline_tv_calls?: number | null;
  baseline_tv_tickets?: number | null;
  baseline_last_oc_id?: number | null;
  resolved_at?: string | null;
  returned_after_resolved?: boolean | null;
  returned_detected_at?: string | null;
  returned_entries_count?: number | null;
  return_alert_notified_at?: string | null;
  return_alert_last_count?: number | null;
  cycle_number?: number | null;
  parent_tratativa_id?: string | null;
  return_handled_at?: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_STATUSES = new Set<RechamadoTratativaStatus>([
  "pendente",
  "em_acompanhamento",
  "em_andamento",
  "escalonado",
  "aguardando_cliente",
  "resolvido",
]);

const VALID_CHANNELS = new Set<RechamadoChannel>([
  "PITSTOP",
  "CHAT",
  "ESPECIALISTA",
  "TV_LIVE",
  "OUTRO_SETOR",
]);

function normalizeStatus(raw: unknown): RechamadoTratativaStatus {
  const s = String(raw || "").trim() as RechamadoTratativaStatus;
  return VALID_STATUSES.has(s) ? s : "em_andamento";
}

function normalizeChannels(raw: unknown): RechamadoChannel[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((c) => String(c || "").trim().toUpperCase() as RechamadoChannel)
        .filter((c) => VALID_CHANNELS.has(c))
    )
  );
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((item) => String(item || "").trim())
        .filter(Boolean)
    )
  );
}

function baseClientKey(raw: string | null | undefined): string {
  return String(raw || "").replace(/#c\d+$/i, "").trim();
}

function normalizeClientMatchKey(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function slugClientKey(name: string): string {
  const norm = normalizeClientMatchKey(name);
  return `manual:${norm || Date.now()}`;
}

function mapRow(row: RawTratativaRow): RechamadoTratativa {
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
    channels: normalizeChannels(row.channels),
    currentHandler: row.current_handler,
    primaryReason: row.primary_reason,
    problemSummary: row.problem_summary,
    status: normalizeStatus(row.status),
    responsibleName: row.responsible_name,
    actionTags: normalizeStringArray(row.action_tags),
    actionTaken: row.action_taken,
    resolutionNote: row.resolution_note,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    discordNotifiedAt: row.discord_notified_at,
    discordNotifiedTargets: normalizeStringArray(row.discord_notified_targets),
    discordLastError: row.discord_last_error,
    baselineEntriesCount: Number(
      row.baseline_entries_count ?? row.entries_count ?? 0
    ),
    baselineTvCalls: Number(row.baseline_tv_calls ?? row.tv_calls_today ?? 0),
    baselineTvTickets: Number(
      row.baseline_tv_tickets ?? row.tv_tickets_today ?? 0
    ),
    baselineLastOcId:
      row.baseline_last_oc_id !== null && row.baseline_last_oc_id !== undefined
        ? Number(row.baseline_last_oc_id)
        : null,
    resolvedAt: row.resolved_at ?? null,
    returnedAfterResolved: Boolean(row.returned_after_resolved),
    returnedDetectedAt: row.returned_detected_at ?? null,
    returnedEntriesCount:
      row.returned_entries_count !== null &&
      row.returned_entries_count !== undefined
        ? Number(row.returned_entries_count)
        : null,
    returnAlertNotifiedAt: row.return_alert_notified_at ?? null,
    returnAlertLastCount: Number(
      row.return_alert_last_count ?? row.entries_count ?? 0
    ),
    cycleNumber: Number(row.cycle_number ?? 1),
    parentTratativaId: row.parent_tratativa_id ?? null,
    returnHandledAt: row.return_handled_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface RawLockRow {
  snapshot_date: string;
  client_key: string;
  client_name: string | null;
  locked_by_user_id: string;
  locked_by_name: string;
  locked_at: string;
  expires_at: string;
}

function mapLockRow(row: RawLockRow): RechamadoEditLock {
  return {
    snapshotDate: String(row.snapshot_date).slice(0, 10),
    clientKey: row.client_key,
    clientName: row.client_name,
    lockedByUserId: row.locked_by_user_id,
    lockedByName: row.locked_by_name,
    lockedAt: row.locked_at,
    expiresAt: row.expires_at,
  };
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const rawDate = request.nextUrl.searchParams.get("date");
    const dateIso =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getSaoPauloTodayIso();
    const nowIso = new Date().toISOString();

    const [rowsRes, locksRes, cfg] = await Promise.all([
      supabase
        .from("rechamado_tratativas")
        .select("*")
        .eq("snapshot_date", dateIso)
        .order("updated_at", { ascending: false }),
      supabase
        .from("rechamado_locks")
        .select("*")
        .eq("snapshot_date", dateIso)
        .gt("expires_at", nowIso),
      loadDiscordConfig(supabase),
    ]);

    if (rowsRes.error) {
      return NextResponse.json({ error: rowsRes.error.message }, { status: 500 });
    }

    const isV2 = request.nextUrl.searchParams.get("v") === "2";
    const mappedTratativas = ((rowsRes.data || []) as RawTratativaRow[]).map(
      mapRow
    );

    let responseTratativas = mappedTratativas;
    if (!isV2) {
      // Compatibilidade com abas abertas antes do deploy de ciclos (#c2, #c3...):
      // expõe o ciclo mais recente na clientKey base para que o bundle antigo exiba
      // imediatamente o texto mais novo salvo pelo Control Desk.
      const latestByClient = new Map<string, RechamadoTratativa>();
      for (const t of mappedTratativas) {
        const groupKey =
          normalizeClientMatchKey(t.clientName) || baseClientKey(t.clientKey);
        const prev = latestByClient.get(groupKey);
        if (
          !prev ||
          (t.cycleNumber || 1) > (prev.cycleNumber || 1) ||
          ((t.cycleNumber || 1) === (prev.cycleNumber || 1) &&
            (t.updatedAt || "") > (prev.updatedAt || ""))
        ) {
          latestByClient.set(groupKey, t);
        }
      }

      responseTratativas = mappedTratativas.map((t) => {
        const groupKey =
          normalizeClientMatchKey(t.clientName) || baseClientKey(t.clientKey);
        const latest = latestByClient.get(groupKey);
        if (!latest || (latest.cycleNumber || 1) <= 1) return t;
        const bk = baseClientKey(t.clientKey);
        if (t.id === latest.id) {
          return { ...t, clientKey: bk };
        }
        return { ...t, clientKey: `${bk}#c${t.cycleNumber || 1}` };
      });
    }

    const payload: RechamadoTratativasResponse = {
      dateIso,
      tratativas: responseTratativas,
      locks: ((locksRes.data || []) as RawLockRow[]).map(mapLockRow),
      discordRecipients: cfg.rechamadoActionRecipients,
      controlDeskDiscordIds: cfg.managerDiscordIds.map((m) => ({
        name: m.name,
        discordUserId: m.discordUserId || "",
      })),
      discordChannelId: cfg.rechamadoActionChannelId,
      hasBotToken: Boolean(cfg.botToken),
      appVersion: APP_VERSION,
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao carregar tratativas de rechamados.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      action?: "save" | "resend_discord" | "test_recipients";
      id?: string;
      tratativaId?: string | null;
      createNewCycle?: boolean;
      snapshotDate?: string;
      clientKey?: string;
      clientId?: string | null;
      clientName?: string;
      cityUf?: string | null;
      entriesCount?: number;
      tvCallsToday?: number;
      tvTicketsToday?: number;
      channels?: RechamadoChannel[];
      currentHandler?: string | null;
      primaryReason?: string | null;
      problemSummary?: string | null;
      status?: RechamadoTratativaStatus;
      responsibleName?: string;
      actionTags?: string[];
      actionTaken?: string;
      resolutionNote?: string | null;
      lastOcId?: number | null;
      notifyDiscord?: boolean;
    };

    // Teste de envio para Yuri & Diretor
    if (body.action === "test_recipients") {
      if (!user.isAdmin) {
        return NextResponse.json(
          { error: "Apenas administradores podem testar os destinatários." },
          { status: 403 }
        );
      }
      const discord = await sendRechamadoActionTestToDiscord(
        supabase,
        user.displayName
      );
      return NextResponse.json(
        {
          ok: discord.sent,
          discord,
          results: discord.results,
          error: discord.error,
        },
        { status: discord.sent ? 200 : 400 }
      );
    }

    // Reenvio rápido de uma tratativa existente
    if (body.action === "resend_discord") {
      const targetId = String(body.id || "").trim();
      if (!targetId) {
        return NextResponse.json(
          { error: "ID da tratativa não informado." },
          { status: 400 }
        );
      }
      const fetchRes = await supabase
        .from("rechamado_tratativas")
        .select("*")
        .eq("id", targetId)
        .maybeSingle();
      if (fetchRes.error || !fetchRes.data) {
        return NextResponse.json(
          { error: fetchRes.error?.message || "Tratativa não encontrada." },
          { status: 404 }
        );
      }
      const current = mapRow(fetchRes.data as RawTratativaRow);
      const discord = await sendRechamadoActionToDiscord(supabase, current, {
        isUpdate: true,
      });

      const metaUpdate: Record<string, unknown> = {
        discord_last_error: discord.error,
        updated_at: new Date().toISOString(),
      };
      if (discord.sent) {
        metaUpdate.discord_notified_at = new Date().toISOString();
        metaUpdate.discord_notified_targets = discord.targets;
      }

      const updRes = await supabase
        .from("rechamado_tratativas")
        .update(metaUpdate)
        .eq("id", targetId)
        .select("*")
        .single();

      return NextResponse.json({
        ok: true,
        tratativa: updRes.data
          ? mapRow(updRes.data as RawTratativaRow)
          : current,
        discord,
      });
    }

    // Salvar / atualizar tratativa
    const clientName = String(body.clientName || "").trim();
    const actionTaken = String(body.actionTaken || "").trim();
    if (!clientName) {
      return NextResponse.json(
        { error: "Informe o nome do cliente." },
        { status: 400 }
      );
    }
    if (!actionTaken) {
      return NextResponse.json(
        { error: "Descreva qual ação foi tomada pelo Control Desk." },
        { status: 400 }
      );
    }

    const snapshotDate =
      body.snapshotDate && /^\d{4}-\d{2}-\d{2}$/.test(body.snapshotDate)
        ? body.snapshotDate
        : getSaoPauloTodayIso();
    const clientKey =
      body.clientKey && body.clientKey.trim()
        ? body.clientKey.trim()
        : slugClientKey(clientName);
    const reqBaseKey = baseClientKey(clientKey);
    const nameKey = normalizeClientMatchKey(clientName);

    const dayTratativasRes = await supabase
      .from("rechamado_tratativas")
      .select(
        "id, client_key, client_name, created_by, baseline_last_oc_id, discord_notified_at, discord_notified_targets, cycle_number, returned_after_resolved, return_handled_at"
      )
      .eq("snapshot_date", snapshotDate);

    const dayTratativas = (dayTratativasRes.data || []) as Array<{
      id: string;
      client_key: string;
      client_name: string;
      created_by: string;
      baseline_last_oc_id: number | null;
      discord_notified_at: string | null;
      discord_notified_targets: unknown;
      cycle_number: number | null;
      returned_after_resolved: boolean | null;
      return_handled_at: string | null;
    }>;

    const targetId =
      body.tratativaId && body.tratativaId.trim()
        ? body.tratativaId.trim()
        : null;
    const targetById = targetId
      ? dayTratativas.find((r) => r.id === targetId) || null
      : null;

    // Todos os ciclos existentes deste cliente nesta data (reconcilia por baseKey ou nome normalizado)
    const matchingRows = dayTratativas
      .filter(
        (r) =>
          baseClientKey(r.client_key) === reqBaseKey ||
          (nameKey && normalizeClientMatchKey(r.client_name) === nameKey)
      )
      .sort((a, b) => {
        const ac = Number(a.cycle_number ?? 1);
        const bc = Number(b.cycle_number ?? 1);
        if (ac !== bc) return bc - ac;
        return b.id.localeCompare(a.id);
      });

    const latest = matchingRows[0] || null;

    // Mantém a chave base canônica (prefere id:... sobre tv:... / manual:...)
    const idPrefRow = matchingRows.find((r) =>
      baseClientKey(r.client_key).startsWith("id:")
    );
    const canonicalBaseKey = idPrefRow
      ? baseClientKey(idPrefRow.client_key)
      : reqBaseKey;

    const shouldCreateNewCycle = Boolean(
      !targetById &&
        latest &&
        (body.createNewCycle === true ||
          (latest.returned_after_resolved && !latest.return_handled_at))
    );

    const isUpdate = Boolean(!shouldCreateNewCycle && (targetById || latest));
    const nowIso = new Date().toISOString();
    const responsibleName =
      String(body.responsibleName || "").trim() || user.displayName;
    const normalizedStatus = normalizeStatus(body.status);
    const entriesCount = Math.max(1, Number(body.entriesCount ?? 2));
    const tvCallsToday = Math.max(0, Number(body.tvCallsToday ?? 0));
    const tvTicketsToday = Math.max(0, Number(body.tvTicketsToday ?? 0));
    const refRowForOc = targetById || latest;
    const nextLastOcId =
      body.lastOcId !== undefined &&
      body.lastOcId !== null &&
      Number.isFinite(Number(body.lastOcId)) &&
      Number(body.lastOcId) > 0
        ? Math.round(Number(body.lastOcId))
        : refRowForOc?.baseline_last_oc_id ?? null;

    const commonPayload = {
      snapshot_date: snapshotDate,
      client_id: body.clientId ? String(body.clientId).trim() : null,
      client_name: clientName,
      city_uf: body.cityUf ? String(body.cityUf).trim() : null,
      entries_count: entriesCount,
      tv_calls_today: tvCallsToday,
      tv_tickets_today: tvTicketsToday,
      channels: normalizeChannels(body.channels),
      current_handler: body.currentHandler
        ? String(body.currentHandler).trim()
        : null,
      primary_reason: body.primaryReason
        ? String(body.primaryReason).trim()
        : null,
      problem_summary: body.problemSummary
        ? String(body.problemSummary).trim()
        : null,
      status: normalizedStatus,
      responsible_name: responsibleName,
      action_tags: normalizeStringArray(body.actionTags),
      action_taken: actionTaken,
      resolution_note: body.resolutionNote
        ? String(body.resolutionNote).trim()
        : null,
      baseline_entries_count: entriesCount,
      baseline_tv_calls: tvCallsToday,
      baseline_tv_tickets: tvTicketsToday,
      baseline_last_oc_id: nextLastOcId,
      resolved_at: normalizedStatus === "em_acompanhamento" ? null : nowIso,
      return_alert_last_count: entriesCount,
      updated_by: user.displayName,
      updated_at: nowIso,
    };

    let saveRes;
    if (targetById) {
      // Case A: edição direta de um ciclo específico por tratativaId
      const preserveReturnedHistory = Boolean(
        targetById.returned_after_resolved && targetById.return_handled_at
      );
      const updatePayload: Record<string, unknown> = {
        ...commonPayload,
        created_by: targetById.created_by || user.displayName,
      };
      if (preserveReturnedHistory) {
        updatePayload.returned_after_resolved = true;
        updatePayload.return_handled_at = targetById.return_handled_at;
      } else {
        updatePayload.returned_after_resolved = false;
        updatePayload.returned_detected_at = null;
        updatePayload.returned_entries_count = null;
      }
      saveRes = await supabase
        .from("rechamado_tratativas")
        .update(updatePayload)
        .eq("id", targetById.id)
        .select("*")
        .single();
    } else if (shouldCreateNewCycle && latest) {
      // Case B1: novo ciclo de retorno (2ª, 3ª...) usando sufixo #cN
      const nextCycle =
        Math.max(1, ...matchingRows.map((r) => Number(r.cycle_number ?? 1))) + 1;
      const newRowClientKey = `${canonicalBaseKey}#c${nextCycle}`;
      saveRes = await supabase
        .from("rechamado_tratativas")
        .insert({
          ...commonPayload,
          client_key: newRowClientKey,
          cycle_number: nextCycle,
          parent_tratativa_id: latest.id,
          returned_after_resolved: false,
          returned_detected_at: null,
          returned_entries_count: null,
          return_handled_at: null,
          created_by: user.displayName,
        })
        .select("*")
        .single();

      if (!saveRes.error && saveRes.data) {
        const pendingReturnIds = matchingRows
          .filter((r) => r.returned_after_resolved && !r.return_handled_at)
          .map((r) => r.id);
        if (pendingReturnIds.length > 0) {
          await supabase
            .from("rechamado_tratativas")
            .update({ return_handled_at: nowIso })
            .in("id", pendingReturnIds);
        }
      }
    } else if (latest) {
      // Case B2: ciclo existente sem retorno pendente (evita duplicidade em clique duplo)
      saveRes = await supabase
        .from("rechamado_tratativas")
        .update({
          ...commonPayload,
          returned_after_resolved: false,
          returned_detected_at: null,
          returned_entries_count: null,
          created_by: latest.created_by || user.displayName,
        })
        .eq("id", latest.id)
        .select("*")
        .single();
    } else {
      // Case B3: primeira tratativa (ciclo 1)
      saveRes = await supabase
        .from("rechamado_tratativas")
        .upsert(
          {
            ...commonPayload,
            client_key: canonicalBaseKey,
            cycle_number: 1,
            parent_tratativa_id: null,
            returned_after_resolved: false,
            returned_detected_at: null,
            returned_entries_count: null,
            return_handled_at: null,
            created_by: user.displayName,
          },
          { onConflict: "snapshot_date,client_key" }
        )
        .select("*")
        .single();
    }

    if (saveRes.error || !saveRes.data) {
      return NextResponse.json(
        { error: saveRes.error?.message || "Erro ao salvar tratativa." },
        { status: 500 }
      );
    }

    // Libera imediatamente o lock de edição desse cliente (por baseKey e por nome normalizado)
    const lockRowsRes = await supabase
      .from("rechamado_locks")
      .select("client_key, client_name")
      .eq("snapshot_date", snapshotDate);
    const lockKeysToDelete = (
      (lockRowsRes.data || []) as Array<{
        client_key: string;
        client_name: string | null;
      }>
    )
      .filter(
        (l) =>
          baseClientKey(l.client_key) === reqBaseKey ||
          baseClientKey(l.client_key) === canonicalBaseKey ||
          (nameKey &&
            l.client_name &&
            normalizeClientMatchKey(l.client_name) === nameKey)
      )
      .map((l) => l.client_key);

    if (lockKeysToDelete.length > 0) {
      await supabase
        .from("rechamado_locks")
        .delete()
        .eq("snapshot_date", snapshotDate)
        .in("client_key", lockKeysToDelete);
    } else {
      await supabase
        .from("rechamado_locks")
        .delete()
        .eq("snapshot_date", snapshotDate)
        .eq("client_key", canonicalBaseKey);
    }

    let savedTratativa = mapRow(saveRes.data as RawTratativaRow);
    let discord: { sent: boolean; targets: string[]; error: string | null } | null =
      null;

    if (body.notifyDiscord !== false) {
      discord = await sendRechamadoActionToDiscord(supabase, savedTratativa, {
        isUpdate,
      });
      const metaUpdate: Record<string, unknown> = {
        discord_last_error: discord.error,
      };
      if (discord.sent) {
        metaUpdate.discord_notified_at = new Date().toISOString();
        metaUpdate.discord_notified_targets = discord.targets;
      }
      const metaRes = await supabase
        .from("rechamado_tratativas")
        .update(metaUpdate)
        .eq("id", savedTratativa.id)
        .select("*")
        .single();
      if (metaRes.data) {
        savedTratativa = mapRow(metaRes.data as RawTratativaRow);
      }
    }

    return NextResponse.json({
      ok: true,
      tratativa: savedTratativa,
      discord,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Erro ao processar tratativa.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas administradores podem configurar os destinatários." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      discordRecipients?: unknown;
      controlDeskDiscordIds?: Array<{ name?: string; discordUserId?: string }>;
      discordChannelId?: string;
    };
    const recipients = normalizeRechamadoActionRecipients(body.discordRecipients);
    const channelId = (body.discordChannelId || "").trim() || null;

    const updateObj: Record<string, unknown> = {
      rechamado_action_recipients: recipients,
      rechamado_action_channel_id: channelId,
      updated_at: new Date().toISOString(),
    };

    let nextControlDeskIds: Array<{ name: string; discordUserId: string }> | undefined;
    if (Array.isArray(body.controlDeskDiscordIds)) {
      const cfgRes = await supabase
        .from("discord_bot_config")
        .select("manager_discord_ids")
        .eq("id", "default")
        .maybeSingle();
      const existingManagers = normalizeDiscordManagerList(
        (cfgRes.data as { manager_discord_ids?: unknown } | null)
          ?.manager_discord_ids
      );
      const merged = [...existingManagers];
      for (const item of body.controlDeskDiscordIds) {
        const nm = String(item?.name || "").trim();
        const uid = String(item?.discordUserId || "").trim();
        if (!nm) continue;
        const idx = merged.findIndex(
          (m) =>
            normalizeClientMatchKey(m.name) === normalizeClientMatchKey(nm)
        );
        if (idx >= 0) {
          // Preserva intacto o array `alerts` de cada gestor!
          merged[idx] = { ...merged[idx], discordUserId: uid };
        } else {
          merged.push({ name: nm, discordUserId: uid, alerts: [] });
        }
      }
      updateObj.manager_discord_ids = merged;
      nextControlDeskIds = merged.map((m) => ({
        name: m.name,
        discordUserId: m.discordUserId || "",
      }));
    }

    const upRes = await supabase
      .from("discord_bot_config")
      .update(updateObj)
      .eq("id", "default");

    if (upRes.error) {
      return NextResponse.json({ error: upRes.error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      discordRecipients: recipients,
      controlDeskDiscordIds: nextControlDeskIds,
      discordChannelId: channelId || "",
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao salvar destinatários Discord.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  const id = (request.nextUrl.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ error: "ID não informado." }, { status: 400 });
  }

  try {
    const fetchRes = await supabase
      .from("rechamado_tratativas")
      .select("id, created_by, responsible_name")
      .eq("id", id)
      .maybeSingle();

    if (fetchRes.error || !fetchRes.data) {
      return NextResponse.json(
        { error: "Tratativa não encontrada." },
        { status: 404 }
      );
    }
    const row = fetchRes.data as {
      id: string;
      created_by: string;
      responsible_name: string;
    };
    const isAuthor =
      row.created_by.toLowerCase() === user.displayName.toLowerCase() ||
      row.responsible_name.toLowerCase() === user.displayName.toLowerCase();

    if (!user.isAdmin && !isAuthor) {
      return NextResponse.json(
        { error: "Sem permissão para excluir esta tratativa." },
        { status: 403 }
      );
    }

    const delRes = await supabase
      .from("rechamado_tratativas")
      .delete()
      .eq("id", id);

    if (delRes.error) {
      return NextResponse.json({ error: delRes.error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Erro ao excluir tratativa.",
      },
      { status: 500 }
    );
  }
}
