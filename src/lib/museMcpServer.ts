import { randomBytes, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import { fetchWorkdeskLiveSnapshot, normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import { buildSameDayRechamadosReport } from "@/lib/rechamadosMonitor";
import { buildSofthubsDashboard } from "@/lib/softhubsClient";
import { buildWatchedOperatorDossiers } from "@/lib/watchlistMonitor";
import { computeEndTime, getWeekday } from "@/lib/scheduleEngine";
import type { RechamadoScope } from "@/types/rechamados";
import type { SofthubsPeriod } from "@/types/softhubs";

export const MUSE_ENDPOINT_URL = "https://escala-pit-stop.vercel.app/api/mcp";

export interface MuseConfigRecord {
  enabled: boolean;
  apiKey: string;
  lastUsedAt: string | null;
  requestCount: number;
  updatedAt: string | null;
}

interface RawMuseConfigRow {
  id: string;
  enabled: boolean;
  api_key: string;
  last_used_at: string | null;
  request_count: number | null;
  updated_at: string | null;
}

export function generateMuseApiKey(): string {
  return `mm_live_${randomBytes(20).toString("hex")}`;
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function loadMuseConfig(
  supabase: SupabaseClient
): Promise<MuseConfigRecord> {
  const res = await supabase
    .from("muse_api_config")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  const row = (res.data || null) as RawMuseConfigRow | null;
  const envKey = process.env.MUSE_API_KEY?.trim() || "";

  if (!row) {
    const newKey = envKey || generateMuseApiKey();
    await supabase.from("muse_api_config").upsert(
      {
        id: "default",
        enabled: true,
        api_key: newKey,
        request_count: 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );
    return {
      enabled: true,
      apiKey: newKey,
      lastUsedAt: null,
      requestCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    enabled: Boolean(row.enabled),
    apiKey: envKey || String(row.api_key || "").trim(),
    lastUsedAt: row.last_used_at ?? null,
    requestCount: Number(row.request_count ?? 0),
    updatedAt: row.updated_at ?? null,
  };
}

export async function rotateMuseApiKey(
  supabase: SupabaseClient
): Promise<MuseConfigRecord> {
  const nextKey = generateMuseApiKey();
  const nowIso = new Date().toISOString();
  await supabase.from("muse_api_config").upsert(
    {
      id: "default",
      enabled: true,
      api_key: nextKey,
      updated_at: nowIso,
    },
    { onConflict: "id" }
  );
  return loadMuseConfig(supabase);
}

export async function setMuseEnabled(
  supabase: SupabaseClient,
  enabled: boolean
): Promise<MuseConfigRecord> {
  const current = await loadMuseConfig(supabase);
  await supabase.from("muse_api_config").upsert(
    {
      id: "default",
      enabled: Boolean(enabled),
      api_key: current.apiKey,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );
  return loadMuseConfig(supabase);
}

export async function verifyMuseApiKey(
  supabase: SupabaseClient,
  suppliedKey: string | null
): Promise<{ ok: boolean; status: number; error?: string }> {
  const key = (suppliedKey || "").trim();
  if (!key) {
    return {
      ok: false,
      status: 401,
      error: "API Key ausente. Envie Authorization: Bearer <API_KEY> ou x-api-key.",
    };
  }

  const cfg = await loadMuseConfig(supabase);
  if (!cfg.enabled) {
    return {
      ok: false,
      status: 403,
      error: "Conector Meta Muse está desativado pelo administrador.",
    };
  }
  if (!cfg.apiKey || !safeCompareStrings(key, cfg.apiKey)) {
    return {
      ok: false,
      status: 401,
      error: "API Key inválida.",
    };
  }
  return { ok: true, status: 200 };
}

export async function recordMuseUsage(supabase: SupabaseClient): Promise<void> {
  try {
    const res = await supabase
      .from("muse_api_config")
      .select("request_count")
      .eq("id", "default")
      .maybeSingle();
    const curCount = Number(
      (res.data as { request_count?: number } | null)?.request_count ?? 0
    );
    await supabase
      .from("muse_api_config")
      .update({
        request_count: curCount + 1,
        last_used_at: new Date().toISOString(),
      })
      .eq("id", "default");
  } catch {
    // registro de uso nunca bloqueia consulta
  }
}

export interface MuseToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MUSE_TOOLS: MuseToolDefinition[] = [
  {
    name: "operacao_agora",
    description:
      "Mostra a situação ao vivo da Central Telefônica (TV Workdesk): clientes em fila, maior espera, ligações atendidas/abandonadas hoje, taxa de desistência, TMA e quem está em ligação ou pausa agora.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "rechamados_hoje",
    description:
      "Lista clientes que entraram 2 ou mais vezes no mesmo dia (cruzando Telefone TV + Chat + PITSTOP + Especialista), quem está atendendo agora, motivo principal, resumo do problema e se cruzaram Chat + Telefone.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data no formato AAAA-MM-DD (padrão: hoje em Brasília).",
        },
        scope: {
          type: "string",
          enum: ["pitstop_involved", "all"],
          description:
            "pitstop_involved = clientes da operação PITSTOP + cruzamentos (padrão); all = todos os setores.",
        },
      },
    },
  },
  {
    name: "agenda_pitstop",
    description:
      "Consulta ocorrências (OCs) do setor PITSTOP no Softhubs: total fechadas × meta, abertas agora, principais filas gargalo (Triagem, TEF MIGRACAO, Falta Contato, etc.), ranking da equipe e clientes com rechamado em 15 dias.",
    inputSchema: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: ["today", "week", "month"],
          description: "Período: today (padrão), week ou month.",
        },
      },
    },
  },
  {
    name: "escala_e_off_hoje",
    description:
      "Mostra a escala do dia (Call Center 5×2 + Control Desk): quem trabalha hoje com horário de entrada/saída, quem está de folga, quem está OFF (com motivo) e quem está de férias.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data no formato AAAA-MM-DD (padrão: hoje em Brasília).",
        },
      },
    },
  },
  {
    name: "ponto_e_atrasos_hoje",
    description:
      "Consulta batidas de entrada registradas no RHiD, atrasos acima da tolerância (5 min) e divergências de Pausa × Ponto (> 5 min) auditadas pelo Lord Voldemort.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data no formato AAAA-MM-DD (padrão: hoje em Brasília).",
        },
      },
    },
  },
  {
    name: "dossie_pausas_colaborador",
    description:
      "Retorna o dossiê completo e detalhado de pausas (horários de início/fim, duração, motivo, pausas pessoais/extras vs NR-17 10-20-10), batidas de ponto RHiD (entrada/saída), ligações e OCs de um colaborador específico (ex.: Tony, Maicon) ou de toda a equipe do setor.",
    inputSchema: {
      type: "object",
      properties: {
        colaborador: {
          type: "string",
          description:
            "Nome do colaborador (ex.: 'Tony', 'Maicon Felipe' ou vários separados por vírgula 'Tony, Maicon'). Se omitido ou 'todos', retorna toda a equipe ativa do setor ordenada por tempo total de pausa.",
        },
        date: {
          type: "string",
          description: "Data no formato AAAA-MM-DD (padrão: hoje em Brasília).",
        },
        somente_pausas_extras: {
          type: "boolean",
          description:
            "Se true, filtra a lista detalhada para exibir apenas pausas extras/pessoais (fora das 3 pausas regulamentares NR-17).",
        },
      },
    },
  },
];

function formatDurHuman(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  if (m === 0) return `${s}s`;
  return s > 0 ? `${m}m${String(s).padStart(2, "0")}s` : `${m}m`;
}

function cleanPauseName(raw: string): string {
  let s = String(raw || "Em pausa").replace(/\s+/g, " ").trim();
  const emPausaNum = s.match(/^em\s+pausa\s*\|\s*(\d+)$/i);
  if (emPausaNum) return `Pausa ${emPausaNum[1]}`;
  const emPausaText = s.match(/^em\s+pausa\s*\|\s*(.+)$/i);
  if (emPausaText) return emPausaText[1].replace(/\|/g, " ").replace(/\s+/g, " ").trim();
  const pipeNum = s.match(/^([^|]+?)\s*\|\s*(\d+)$/);
  if (pipeNum) return `${pipeNum[1].trim()} ${pipeNum[2]}`;
  s = s.replace(/\|/g, " ").replace(/\s+/g, " ").trim();
  return s || "Pausa";
}

function safeDateArg(raw: unknown): string {
  const s = String(raw || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : getSaoPauloTodayIso();
}

export async function executeMuseTool(
  supabase: SupabaseClient,
  toolName: string,
  rawArgs: Record<string, unknown> = {}
): Promise<unknown> {
  if (toolName === "operacao_agora") {
    const live = await fetchWorkdeskLiveSnapshot();
    const opsTalking = live.telephony.operators
      .filter((o) => o.status === "talking" || o.status === "busy")
      .map((o) => ({
        nome: o.name,
        atendidasHoje: o.answered,
        tempoEmLinhaSeg: o.liveTalkSeconds ?? null,
      }));
    const opsPaused = live.telephony.operators
      .filter((o) => o.status === "paused")
      .map((o) => ({
        nome: o.name,
        pausa: o.pauseName || "Em pausa",
        pausasHoje: o.pausesToday,
      }));

    return {
      atualizadoEm: live.generatedAt,
      setor: live.sectorName,
      fila: {
        esperandoAgora: live.telephony.waiting,
        maiorEsperaSeg: live.metrics.maxCurrentQueueSeconds,
        picoHoje: live.metrics.peakQueueToday,
      },
      ligacoesHoje: {
        recebidas: live.telephony.received,
        atendidas: live.telephony.answered,
        abandonadas: live.telephony.abandoned,
        taxaAbandonoPct: Number(live.telephony.abandonRate.toFixed(1)),
        tmaSeg: live.telephony.averageTalkSeconds,
        tmeSeg: live.telephony.averageQueueSeconds,
      },
      equipeAgora: {
        online: live.metrics.onlineCount,
        livres: live.metrics.freeCount,
        emLigacao: live.telephony.talking,
        emPausa: live.metrics.pausedCount,
        offline: live.metrics.offlineCount,
        emLigacaoLista: opsTalking,
        emPausaLista: opsPaused,
      },
    };
  }

  if (toolName === "rechamados_hoje") {
    const dateIso = safeDateArg(rawArgs.date);
    const scope: RechamadoScope =
      rawArgs.scope === "all" ? "all" : "pitstop_involved";
    const rep = await buildSameDayRechamadosReport(supabase, { dateIso, scope });
    return {
      data: rep.dateIso,
      escopo: rep.scope,
      resumo: rep.kpis,
      aviso: rep.warning || null,
      clientes: rep.clients.slice(0, 25).map((c) => ({
        cliente: c.clientName,
        id: c.clientId,
        entradasHoje: c.entriesCount,
        emLinhaAgora: c.inLiveCallNow,
        emChatAgora: c.inLiveChatNow,
        cruzouChatETelefone: c.crossedChatAndPhone,
        ocsAbertas: c.openOcsCount,
        atendendoAgora: c.currentHandler,
        todosAtendentesHoje: c.allHandlers,
        canais: c.channels,
        motivoPrincipal: c.primaryReason,
        resumoProblema: c.problemSummary,
        alertas: c.signals,
      })),
    };
  }

  if (toolName === "agenda_pitstop") {
    const rawPeriod = String(rawArgs.period || "today");
    const period: SofthubsPeriod =
      rawPeriod === "week" || rawPeriod === "month" ? rawPeriod : "today";
    const dash = await buildSofthubsDashboard(supabase, { period });
    return {
      periodo: dash.period,
      inicio: dash.startDate,
      fim: dash.endDate,
      aviso: dash.warning || null,
      kpis: dash.kpis,
      maioresFilasAbertas: dash.queues.slice(0, 10).map((q) => ({
        fila: q.queueName,
        abertas: q.openCount,
        fechadasNoPeriodo: q.closedInPeriod,
        urgentesAbertas: q.urgentOpen,
      })),
      rankingEquipe: dash.agentRanking.slice(0, 15).map((a) => ({
        nome: a.name,
        fechadas: a.closedCount,
        abertas: a.openCount,
        tempoMedioMin: a.avgDurationMin,
        metaPct: a.goalPct,
      })),
      rechamados15Dias: dash.rechamados.slice(0, 10).map((r) => ({
        cliente: r.clientName,
        ocs15d: r.ocCount,
        abertas: r.openCount,
        setores: r.sectors,
        sinais: r.signals,
      })),
    };
  }

  if (toolName === "escala_e_off_hoje") {
    const dateIso = safeDateArg(rawArgs.date);
    const weekday = getWeekday(dateIso);
    const [agentsRes, shiftsRes, absencesRes] = await Promise.all([
      supabase
        .from("cc_agents")
        .select(
          "id,name,daily_minutes,default_start,default_end,saturday_start,saturday_end,default_off_weekday,role_label"
        )
        .eq("active", true)
        .order("name", { ascending: true }),
      supabase
        .from("cc_shifts")
        .select("agent_id,is_off,start_time,end_time")
        .eq("shift_date", dateIso),
      supabase
        .from("team_absences")
        .select("person_id,person_name,reason_type,start_date,end_date,notes")
        .eq("impact_schedule", true)
        .lte("start_date", dateIso)
        .gte("end_date", dateIso),
    ]);

    const agents = (agentsRes.data || []) as Array<{
      id: string;
      name: string;
      daily_minutes: number | null;
      default_start: string | null;
      default_end: string | null;
      saturday_start: string | null;
      saturday_end: string | null;
      default_off_weekday: number | null;
      role_label: string | null;
    }>;
    const shifts = (shiftsRes.data || []) as Array<{
      agent_id: string;
      is_off: boolean;
      start_time: string | null;
      end_time: string | null;
    }>;
    const absences = (absencesRes.data || []) as Array<{
      person_id: string;
      person_name: string;
      reason_type: string;
      start_date: string;
      end_date: string;
      notes: string | null;
    }>;

    const shiftByAgent = new Map<string, (typeof shifts)[number]>();
    for (const s of shifts) shiftByAgent.set(s.agent_id, s);

    const trabalhando: Array<{ nome: string; entrada: string; saida: string }> = [];
    const folgas: string[] = [];
    const ferias: Array<{ nome: string; ate: string }> = [];
    const offHoje: Array<{ nome: string; motivo: string; ate: string }> = [];

    for (const ag of agents) {
      const ab = absences.find((a) => a.person_id === ag.id);
      if (ab) {
        if (ab.reason_type === "ferias") {
          ferias.push({ nome: ag.name, ate: ab.end_date });
        } else {
          offHoje.push({ nome: ag.name, motivo: ab.reason_type, ate: ab.end_date });
        }
        continue;
      }
      if (weekday === 0) {
        folgas.push(ag.name);
        continue;
      }
      const sh = shiftByAgent.get(ag.id);
      if (sh?.is_off || (!sh && Number(ag.default_off_weekday ?? -1) === weekday)) {
        folgas.push(ag.name);
        continue;
      }
      const start =
        (sh?.start_time || "").trim() ||
        (weekday === 6 ? ag.saturday_start : ag.default_start) ||
        "—";
      const end =
        (sh?.end_time || "").trim() ||
        (weekday === 6 ? ag.saturday_end : ag.default_end) ||
        (start !== "—" ? computeEndTime(start, Number(ag.daily_minutes ?? 432)) : "—");
      trabalhando.push({ nome: ag.name, entrada: start, saida: end });
    }

    return {
      data: dateIso,
      totalEscalados: trabalhando.length,
      trabalhando,
      folgas,
      offHoje,
      ferias,
    };
  }

  if (toolName === "ponto_e_atrasos_hoje") {
    const dateIso = safeDateArg(rawArgs.date);
    const [lateRes, pauseRes] = await Promise.all([
      supabase
        .from("shift_lateness_events")
        .select("agent_name,scheduled_start,first_punch,delay_minutes,status")
        .eq("shift_date", dateIso)
        .order("agent_name", { ascending: true }),
      supabase
        .from("workdesk_pause_events")
        .select(
          "operator_name,pause_name,is_nr17_pause,duration_sec,rhid_punch_out,rhid_punch_in,exit_gap_sec,return_gap_sec,audit_status"
        )
        .eq("snapshot_date", dateIso)
        .in("audit_status", ["critico", "sem_ponto"])
        .order("pause_started_at", { ascending: false })
        .limit(20),
    ]);

    const lateRows = (lateRes.data || []) as Array<{
      agent_name: string;
      scheduled_start: string;
      first_punch: string | null;
      delay_minutes: number | null;
      status: string;
    }>;
    const pauseRows = (pauseRes.data || []) as Array<{
      operator_name: string;
      pause_name: string | null;
      is_nr17_pause: boolean;
      duration_sec: number | null;
      rhid_punch_out: string | null;
      rhid_punch_in: string | null;
      exit_gap_sec: number | null;
      return_gap_sec: number | null;
      audit_status: string;
    }>;

    return {
      data: dateIso,
      atrasosAcima5Min: lateRows
        .filter((l) => l.status === "late")
        .map((l) => ({
          nome: l.agent_name,
          escala: l.scheduled_start,
          bateuAs: l.first_punch,
          atrasoMin: l.delay_minutes,
        })),
      batidasRegistradas: lateRows.map((l) => ({
        nome: l.agent_name,
        escala: l.scheduled_start,
        entrada: l.first_punch,
        status: l.status,
      })),
      divergenciasPausaXPonto: pauseRows.map((p) => ({
        nome: p.operator_name,
        pausa: p.pause_name,
        status: p.audit_status,
        duracaoSeg: p.duration_sec,
        pontoSaida: p.rhid_punch_out,
        pontoVolta: p.rhid_punch_in,
        difSaidaSeg: p.exit_gap_sec,
        difVoltaSeg: p.return_gap_sec,
      })),
    };
  }

  if (toolName === "dossie_pausas_colaborador") {
    const dateIso = safeDateArg(rawArgs.date);
    const onlyExtra = Boolean(rawArgs.somente_pausas_extras);
    const rawFilter = String(rawArgs.colaborador || "").trim();
    const filterNorm = rawFilter.toLowerCase();
    const wantAll =
      !rawFilter ||
      filterNorm === "todos" ||
      filterNorm === "todas" ||
      filterNorm === "equipe" ||
      filterNorm === "setor" ||
      filterNorm === "all";

    const agentsRes = await supabase
      .from("cc_agents")
      .select("id,name")
      .eq("active", true)
      .order("name", { ascending: true });
    const allAgents = (agentsRes.data || []) as Array<{ id: string; name: string }>;

    let targetAgents = allAgents;
    if (!wantAll) {
      const queries = rawFilter
        .split(/[,;/]+/)
        .map((q) => normalizeWorkdeskOperatorKey(q))
        .filter(Boolean);
      const matched = new Map<string, { id: string; name: string }>();
      for (const qk of queries) {
        const exact = allAgents.find(
          (a) => normalizeWorkdeskOperatorKey(a.name) === qk
        );
        if (exact) {
          matched.set(exact.id, exact);
          continue;
        }
        const partial = allAgents.filter((a) => {
          const ak = normalizeWorkdeskOperatorKey(a.name);
          return ak.startsWith(qk) || ak.includes(qk) || (qk.length >= 4 && qk.includes(ak));
        });
        for (const p of partial) matched.set(p.id, p);
      }
      targetAgents = Array.from(matched.values());
      if (targetAgents.length === 0) {
        return {
          erro: `Colaborador "${rawFilter}" não encontrado na equipe ativa.`,
          colaboradoresDisponiveis: allAgents.map((a) => a.name),
        };
      }
    }

    const dossiers = await buildWatchedOperatorDossiers(
      supabase,
      dateIso,
      targetAgents.map((a) => a.id)
    );

    const formatted = dossiers
      .map((d) => {
        // Agrupa motivos já limpos
        const reasonAgg = new Map<
          string,
          { motivo: string; quantidade: number; totalSec: number; isNr17: boolean }
        >();
        let extraCount = 0;
        for (const r of d.byReason) {
          const clean = cleanPauseName(r.reason);
          if (!r.isNr17) extraCount += r.count;
          const prev = reasonAgg.get(clean);
          if (prev) {
            prev.quantidade += r.count;
            prev.totalSec += r.totalSec;
            prev.isNr17 = prev.isNr17 && r.isNr17;
          } else {
            reasonAgg.set(clean, {
              motivo: clean,
              quantidade: r.count,
              totalSec: r.totalSec,
              isNr17: r.isNr17,
            });
          }
        }
        const motivosResumo = Array.from(reasonAgg.values())
          .sort((a, b) => b.totalSec - a.totalSec)
          .map((m) => ({
            motivo: m.motivo,
            tipo: m.isNr17 ? "NR-17" : "Extra/Pessoal",
            quantidade: m.quantidade,
            tempoTotal: formatDurHuman(m.totalSec),
          }));

        const detailedPauses = d.pauses
          .filter((p) => (onlyExtra ? !p.isNr17 : true))
          .map((p) => ({
            inicio: p.startHHMM,
            fim: p.endHHMM || "em andamento",
            duracao: formatDurHuman(p.durationSec),
            motivo: cleanPauseName(p.pauseName),
            tipo: p.isNr17 ? "NR-17" : "Extra/Pessoal",
            emAndamento: p.isOpen,
            pontoSaida: p.rhidPunchOut || null,
            pontoVolta: p.rhidPunchIn || null,
          }));

        return {
          colaborador: d.agentName,
          escala: d.isOffToday
            ? d.offReason || "Folga"
            : `${d.scheduledStart || "—"}–${d.scheduledEnd || "—"}`,
          pontoRhid: {
            vinculado: Boolean(d.rhidPersonName),
            entrada: d.entryPunch || (d.rhidPersonName ? "sem batida" : "sem vínculo ativo no RHiD"),
            atrasoMin: d.entryDelayMinutes,
            saida: d.exitPunch || d.exitStatusLabel,
            todasBatidas: d.allPunches,
          },
          resumoPausas: {
            totalNaTv: d.tvPausesCount,
            capturadasComDetalhe: d.capturedPausesCount,
            tempoTotal: formatDurHuman(d.totalPauseSec),
            tempoTotalSeg: d.totalPauseSec,
            tempoNr17: formatDurHuman(d.nr17PauseSec),
            tempoExtrasPessoais: formatDurHuman(d.nonNr17PauseSec),
            quantidadeExtrasPessoais: extraCount,
          },
          motivosAgrupados: motivosResumo,
          pausasDetalhadas: detailedPauses,
          produtividadeHoje: {
            ligacoesAtendidas: d.answeredToday,
            ligacoesAcima9m: d.overdueToday,
            tmaVoz: d.avgTalkSec > 0 ? formatDurHuman(d.avgTalkSec) : "—",
            ocsFechadas: d.ocsAvailable ? d.ocsClosedToday : null,
            ocsAbertas: d.ocsAvailable ? d.ocsOpenNow : null,
            tempoMedioOcMin: d.ocsAvailable && d.ocsAvgMin > 0 ? d.ocsAvgMin : null,
          },
        };
      })
      .sort((a, b) => b.resumoPausas.tempoTotalSeg - a.resumoPausas.tempoTotalSeg);

    return {
      data: dateIso,
      filtroColaborador: wantAll ? "toda a equipe" : rawFilter,
      somentePausasExtras: onlyExtra,
      totalColaboradores: formatted.length,
      dossies: formatted,
    };
  }

  throw new Error(`Ferramenta desconhecida: ${toolName}`);
}
