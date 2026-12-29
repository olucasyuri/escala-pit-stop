import { randomBytes, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildEmployeeSummary,
  fetchRhidApuracaoRange,
  getRhidPersonsCached,
  getSaoPauloTodayIso,
  isRhidConfigured,
  matchOperatorsToRhidPersons,
  shiftIsoDate,
  type RawRhidPerson,
} from "@/lib/rhidClient";
import {
  fetchPevRhidApuracaoRange,
  fetchPevRhidPersons,
  getPevRhidAvailability,
  loadPevRhidConfig,
} from "@/lib/pevRhidClient";
import { loadPevMembers } from "@/lib/pevMonitor";
import {
  fetchWorkdeskLiveSnapshot,
  getBrtClockInfo,
  normalizeWorkdeskOperatorKey,
} from "@/lib/workdeskTv";
import { buildSameDayRechamadosReport } from "@/lib/rechamadosMonitor";
import { buildSofthubsDashboard } from "@/lib/softhubsClient";
import { buildWatchedOperatorDossiers } from "@/lib/watchlistMonitor";
import { computeEndTime, getWeekday } from "@/lib/scheduleEngine";
import { formatSignedMinutes, formatUnsignedMinutes } from "@/types/rhid";
import type { RechamadoScope } from "@/types/rechamados";
import type { SofthubsPeriod } from "@/types/softhubs";
import type { WorkdeskTvOperator } from "@/types/workdesk";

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
      "Consulta atrasos acima da tolerância (5 min) e divergências de Pausa × Ponto (> 5 min) auditadas pelo Lord Voldemort. Para consultar horários de batida em tempo real, tempo restante de pausa/almoço ou se já bateu o final do expediente, use consultar_ponto_rhid.",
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
    name: "consultar_ponto_rhid",
    description:
      "Consulta em tempo real no RHiD as batidas de ponto de qualquer colaborador (Call Center, Control Desk, Gestão/Yuri ou PEV quando o RHiD PEV estiver conectado). Retorna todas as batidas do dia, se está em pausa ou almoço agora com tempo decorrido/restante/estouro e previsão de retorno, pausas/almoço já feitos e restantes, se já bateu o final do expediente (com horário previsto e quanto falta) e saldo do Banco de Horas.",
    inputSchema: {
      type: "object",
      properties: {
        colaborador: {
          type: "string",
          description:
            "Nome (ou nomes separados por vírgula) do colaborador no RHiD ou na escala (ex.: 'Yuri', 'Tony', 'Maria Fernanda', 'Zenaide', 'Gabriel Santos'). Se omitido ou 'todos', retorna toda a equipe ativa do setor.",
        },
        date: {
          type: "string",
          description: "Data no formato AAAA-MM-DD (padrão: hoje em Brasília).",
        },
        setor: {
          type: "string",
          enum: ["todos", "matriz", "pev"],
          description: "Filtro de setor: todos (padrão), matriz ou pev.",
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

function hhmmToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function minutesToHhmm(totalMin: number): string {
  const wrapped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface ParsedSchedule {
  times: string[];
  expectedStart: string | null;
  expectedEnd: string | null;
  expectedLunchMin: number | null;
  expectedPunches: number;
}

function parseContractualSchedule(scheduleLabel: string | null | undefined): ParsedSchedule {
  const matches = String(scheduleLabel || "").match(/\b\d{2}:\d{2}\b/g) || [];
  const expectedStart = matches[0] || null;
  const expectedEnd = matches.length >= 2 ? matches[matches.length - 1] : null;
  let expectedLunchMin: number | null = null;
  if (matches.length >= 4) {
    const outM = hhmmToMinutes(matches[1]);
    const inM = hhmmToMinutes(matches[2]);
    if (outM !== null && inM !== null && inM > outM) {
      const diff = inM - outM;
      if (diff >= 10 && diff <= 180) {
        expectedLunchMin = diff;
      }
    }
  }
  const expectedPunches = matches.length >= 4 ? matches.length : 4;
  return {
    times: matches,
    expectedStart,
    expectedEnd,
    expectedLunchMin,
    expectedPunches,
  };
}

function inferPauseLimitMinutes(
  pauseName: string | null | undefined,
  isCallCenter: boolean,
  expectedLunchMin: number | null,
  alreadyDoneBreakDurations: number[]
): { label: string; limitMin: number } {
  const norm = String(pauseName || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  if (norm.includes("almoc") || norm.includes("refeic")) {
    return { label: "Almoço", limitMin: expectedLunchMin ?? 60 };
  }
  if (norm.includes("20") || norm.includes("lanche") || norm.includes("intervalo")) {
    return { label: pauseName || "Pausa 20m", limitMin: 20 };
  }
  if (norm.includes("15") || norm.includes("estag")) {
    return { label: pauseName || "Pausa 15m", limitMin: 15 };
  }
  if (norm.includes("10")) {
    return { label: pauseName || "Pausa 10m", limitMin: 10 };
  }
  if (norm.includes("banheir") || norm.includes("pessoal") || norm.includes("agua")) {
    return { label: pauseName || "Pausa Pessoal", limitMin: 7 };
  }
  if (isCallCenter) {
    const took20 = alreadyDoneBreakDurations.some((d) => d >= 16 && d <= 30);
    if (!took20) return { label: "Pausa (NR-17 20m)", limitMin: 20 };
    return { label: "Pausa (NR-17 10m)", limitMin: 10 };
  }
  return { label: "Almoço", limitMin: expectedLunchMin ?? 60 };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function runNext() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => runNext())
  );
  return results;
}

function buildPointStatusForPerson(params: {
  displayName: string;
  rhidName: string;
  sectorLabel: "Call Center" | "Control Desk / Gestão" | "PEV" | "Matriz (Outro)";
  isCallCenter: boolean;
  dateIso: string;
  todayIso: string;
  nowMinBrt: number;
  nowMs: number;
  scheduleStartOverride: string | null;
  scheduleEndOverride: string | null;
  summary: ReturnType<typeof buildEmployeeSummary>;
  tvOp: WorkdeskTvOperator | null;
  tvPauseCountToday: number;
}) {
  const {
    displayName,
    rhidName,
    sectorLabel,
    isCallCenter,
    dateIso,
    todayIso,
    nowMinBrt,
    nowMs,
    scheduleStartOverride,
    scheduleEndOverride,
    summary,
    tvOp,
  } = params;

  const isToday = dateIso === todayIso;
  const parsed = parseContractualSchedule(summary.scheduleLabel);
  const expectedStart = scheduleStartOverride || parsed.expectedStart;
  const expectedEnd = scheduleEndOverride || parsed.expectedEnd;
  const punches = summary.realPunches || [];
  const punchTimes = punches.map((p) => p.time);

  // Calcula pares intermediários de pausas/almoço já realizados (2ª→3ª, 4ª→5ª, 6ª→7ª...)
  const completedBreaks: Array<{
    ordem: number;
    saiu: string;
    voltou: string;
    duracaoMin: number;
    tipo: string;
  }> = [];
  for (let i = 1; i + 1 < punches.length; i += 2) {
    const outM = hhmmToMinutes(punches[i].time);
    const inM = hhmmToMinutes(punches[i + 1].time);
    const durMin = outM !== null && inM !== null && inM >= outM ? inM - outM : 0;
    const tipo = isCallCenter
      ? durMin >= 16
        ? "Pausa 20m"
        : durMin >= 8
          ? "Pausa 10m"
          : "Pausa rápida"
      : durMin >= 30
        ? "Almoço"
        : "Intervalo";
    completedBreaks.push({
      ordem: completedBreaks.length + 1,
      saiu: punches[i].time,
      voltou: punches[i + 1].time,
      duracaoMin: durMin,
      tipo,
    });
  }

  const lastPunch = punches.length > 0 ? punches[punches.length - 1].time : null;
  const lastPunchMin = hhmmToMinutes(lastPunch);
  const expectedEndMin = hhmmToMinutes(expectedEnd);

  // Determina se já bateu o final do expediente
  const hasEvenPunches = punches.length >= 2 && punches.length % 2 === 0;
  const reachedExpectedCount =
    punches.length >= parsed.expectedPunches && hasEvenPunches;
  const nearOrAfterEnd =
    hasEvenPunches &&
    lastPunchMin !== null &&
    expectedEndMin !== null &&
    lastPunchMin >= expectedEndMin - 25;
  const jaBateuFinalExpediente = Boolean(
    hasEvenPunches && (!isToday || reachedExpectedCount || nearOrAfterEnd)
  );

  // Rótulo legível de cada batida
  const todasBatidas = punches.map((p, idx) => {
    let tipo = "Retorno";
    if (idx === 0) tipo = "Entrada";
    else if (jaBateuFinalExpediente && idx === punches.length - 1) {
      tipo = "Saída Final";
    } else if (idx % 2 === 1) {
      tipo = isCallCenter ? "Saída Pausa" : "Saída Almoço/Pausa";
    } else {
      tipo = isCallCenter ? "Retorno Pausa" : "Retorno Almoço/Pausa";
    }
    return { ordem: idx + 1, hora: p.time, tipo };
  });

  // Status de pausa / almoço em andamento
  const breakDurations = completedBreaks.map((b) => b.duracaoMin);
  let emPausaOuAlmocoAgora: {
    ativo: boolean;
    fonte: "tv_ao_vivo" | "ponto_rhid" | null;
    tipo: string | null;
    inicio: string | null;
    limiteMin: number | null;
    decorridoMin: number | null;
    tempoRestanteMin: number | null;
    estouradoMin: number | null;
    previsaoRetorno: string | null;
  } = {
    ativo: false,
    fonte: null,
    tipo: null,
    inicio: null,
    limiteMin: null,
    decorridoMin: null,
    tempoRestanteMin: null,
    estouradoMin: null,
    previsaoRetorno: null,
  };

  if (isToday && tvOp && tvOp.status === "paused" && tvOp.pauseStartedAt) {
    const startMs = Date.parse(tvOp.pauseStartedAt);
    if (Number.isFinite(startMs)) {
      const elapsedMin = Math.max(0, Math.round((nowMs - startMs) / 60000));
      const startBrt = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(startMs));
      const info = inferPauseLimitMinutes(
        tvOp.pauseName,
        isCallCenter,
        parsed.expectedLunchMin,
        breakDurations
      );
      const startMin = hhmmToMinutes(startBrt);
      const remaining = Math.max(0, info.limitMin - elapsedMin);
      const overrun = Math.max(0, elapsedMin - info.limitMin);
      emPausaOuAlmocoAgora = {
        ativo: true,
        fonte: "tv_ao_vivo",
        tipo: info.label,
        inicio: startBrt,
        limiteMin: info.limitMin,
        decorridoMin: elapsedMin,
        tempoRestanteMin: remaining,
        estouradoMin: overrun,
        previsaoRetorno: startMin !== null ? minutesToHhmm(startMin + info.limitMin) : null,
      };
    }
  } else if (isToday && hasEvenPunches && !jaBateuFinalExpediente && lastPunchMin !== null) {
    const elapsedMin = Math.max(0, nowMinBrt - lastPunchMin);
    const info = inferPauseLimitMinutes(
      null,
      isCallCenter,
      parsed.expectedLunchMin,
      breakDurations
    );
    const remaining = Math.max(0, info.limitMin - elapsedMin);
    const overrun = Math.max(0, elapsedMin - info.limitMin);
    emPausaOuAlmocoAgora = {
      ativo: true,
      fonte: "ponto_rhid",
      tipo: info.label,
      inicio: lastPunch,
      limiteMin: info.limitMin,
      decorridoMin: elapsedMin,
      tempoRestanteMin: remaining,
      estouradoMin: overrun,
      previsaoRetorno: minutesToHhmm(lastPunchMin + info.limitMin),
    };
  }

  // Cálculo de pausas NR-17 restantes (Call Center) / almoço (outros setores)
  const took20 = completedBreaks.filter((b) => b.duracaoMin >= 16 && b.duracaoMin <= 30).length;
  const took10 = completedBreaks.filter((b) => b.duracaoMin >= 8 && b.duracaoMin < 16).length;
  const jaAlmocou = completedBreaks.some((b) => b.duracaoMin >= 30);
  const lunchContractMin = parsed.expectedLunchMin ?? (isCallCenter ? 20 : 60);

  const faltaParaFimExpedienteMin =
    isToday && !jaBateuFinalExpediente && expectedEndMin !== null
      ? Math.max(0, expectedEndMin - nowMinBrt)
      : null;

  let statusAtualResumo = "Sem batida registrada";
  if (summary.isDayOff) {
    statusAtualResumo = "Folga no ponto";
  } else if (summary.isFullAbsence) {
    statusAtualResumo = "Falta registrada";
  } else if (jaBateuFinalExpediente) {
    statusAtualResumo = `Já bateu saída final às ${lastPunch}`;
  } else if (emPausaOuAlmocoAgora.ativo) {
    if ((emPausaOuAlmocoAgora.estouradoMin ?? 0) > 0) {
      statusAtualResumo = `Em ${emPausaOuAlmocoAgora.tipo} desde ${emPausaOuAlmocoAgora.inicio} — ESTOURADA em +${emPausaOuAlmocoAgora.estouradoMin} min`;
    } else {
      statusAtualResumo = `Em ${emPausaOuAlmocoAgora.tipo} desde ${emPausaOuAlmocoAgora.inicio} — restam ${emPausaOuAlmocoAgora.tempoRestanteMin} min (retorno previsto ${emPausaOuAlmocoAgora.previsaoRetorno})`;
    }
  } else if (punches.length > 0) {
    statusAtualResumo = `Trabalhando (entrada às ${summary.firstPunch}${expectedEnd ? `, saída prevista ${expectedEnd}` : ""})`;
  }

  return {
    colaborador: displayName,
    nomeNoRhid: rhidName,
    setor: sectorLabel,
    statusAtualResumo,
    escalaContratualRhid: summary.scheduleLabel,
    todasBatidas,
    horariosBatidasSimples: punchTimes,
    emPausaOuAlmocoAgora,
    pausasEAlmocoRealizados: completedBreaks,
    pausasRestantes: isCallCenter
      ? {
          modelo: "NR-17 (10 + 20 + 10)",
          pausa10Restantes: Math.max(0, 2 - took10),
          pausa20Restantes: Math.max(0, 1 - took20),
          pausasNaTvHoje: tvOp?.pausesToday ?? params.tvPauseCountToday,
        }
      : {
          modelo: `Almoço (${lunchContractMin} min)`,
          jaAlmocou,
          tempoAlmocoContratualMin: lunchContractMin,
          aindaTemAlmoco: !jaAlmocou && !emPausaOuAlmocoAgora.ativo && !jaBateuFinalExpediente,
        },
    expediente: {
      horarioPrevistoEntrada: expectedStart,
      horarioPrevistoSaida: expectedEnd,
      jaBateuFinalExpediente,
      horarioSaidaFinal: jaBateuFinalExpediente ? lastPunch : null,
      faltaParaFimExpedienteMin,
      faltaParaFimExpedienteTexto:
        faltaParaFimExpedienteMin !== null
          ? formatUnsignedMinutes(faltaParaFimExpedienteMin)
          : null,
    },
    bancoDeHoras: {
      saldoConsolidado: formatSignedMinutes(summary.bhConsolidatedMinutes),
      referenciaSaldo: summary.bhConsolidatedDate,
      trabalhadoHoje: formatUnsignedMinutes(summary.workedMinutes),
      atrasoEntradaMin: summary.lateEntryMinutes,
    },
  };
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

  if (toolName === "consultar_ponto_rhid") {
    const dateIso = safeDateArg(rawArgs.date);
    const todayIso = getSaoPauloTodayIso();
    const clock = getBrtClockInfo();
    const nowMinBrt = clock.hour * 60 + clock.minute;
    const nowMs = Date.now();
    const rangeStart = shiftIsoDate(dateIso, -2);
    const setorRaw = String(rawArgs.setor || "todos").toLowerCase();
    const setorFilter: "todos" | "matriz" | "pev" =
      setorRaw === "matriz" || setorRaw === "pev" ? setorRaw : "todos";
    const rawFilter = String(rawArgs.colaborador || "").trim();
    const filterLow = rawFilter.toLowerCase();
    const wantAll =
      !rawFilter ||
      filterLow === "todos" ||
      filterLow === "todas" ||
      filterLow === "equipe" ||
      filterLow === "all";

    const [ccAgentsRes, ccShiftsRes, cdMembersRes, pevMembersRes, pevCfg, tvLive] =
      await Promise.all([
        supabase
          .from("cc_agents")
          .select("id,name,default_start,default_end,saturday_start,saturday_end")
          .eq("active", true)
          .order("name", { ascending: true }),
        supabase
          .from("cc_shifts")
          .select("agent_id,start_time,end_time,is_off")
          .eq("shift_date", dateIso),
        supabase
          .from("cd_members")
          .select("id,name,default_schedule")
          .eq("active", true)
          .order("name", { ascending: true }),
        loadPevMembers(supabase, true).catch(() => []),
        loadPevRhidConfig(supabase).catch(() => null),
        dateIso === todayIso
          ? fetchWorkdeskLiveSnapshot().catch(() => null)
          : Promise.resolve(null),
      ]);

    const ccAgents = (ccAgentsRes.data || []) as Array<{
      id: string;
      name: string;
      default_start: string | null;
      default_end: string | null;
      saturday_start: string | null;
      saturday_end: string | null;
    }>;
    const ccShifts = (ccShiftsRes.data || []) as Array<{
      agent_id: string;
      start_time: string | null;
      end_time: string | null;
      is_off: boolean;
    }>;
    const cdMembers = (cdMembersRes.data || []) as Array<{
      id: string;
      name: string;
      default_schedule: string | null;
    }>;

    const weekday = getWeekday(dateIso);
    const shiftByAgent = new Map<string, (typeof ccShifts)[number]>();
    for (const sh of ccShifts) shiftByAgent.set(sh.agent_id, sh);

    const tvOpByKey = new Map<string, WorkdeskTvOperator>();
    if (tvLive) {
      for (const op of tvLive.telephony.operators) {
        tvOpByKey.set(op.normalizedKey, op);
      }
    }

    // Carrega pessoas do RHiD Matriz e (se dedicado e pronto) PEV
    let matrizPersons: RawRhidPerson[] = [];
    let matrizError: string | null = null;
    if (setorFilter !== "pev" && isRhidConfigured()) {
      try {
        matrizPersons = await getRhidPersonsCached();
      } catch (err) {
        matrizError = err instanceof Error ? err.message : "Erro ao acessar RHiD Matriz.";
      }
    }

    let pevPersons: RawRhidPerson[] = [];
    let pevReady = false;
    let pevNotice: string | null = null;
    if (setorFilter !== "matriz" && pevCfg) {
      const avail = getPevRhidAvailability(pevCfg);
      pevReady = avail.ready;
      if (avail.ready) {
        try {
          pevPersons =
            pevCfg.rhidMode === "dedicated"
              ? await fetchPevRhidPersons(pevCfg, false)
              : matrizPersons.length > 0
                ? matrizPersons
                : await fetchPevRhidPersons(pevCfg, false);
        } catch (err) {
          pevReady = false;
          pevNotice = err instanceof Error ? err.message : "Erro ao acessar RHiD PEV.";
        }
      } else {
        pevNotice = avail.message;
      }
    }

    interface TargetPerson {
      source: "matriz" | "pev";
      person: RawRhidPerson;
      displayName: string;
      sectorLabel: "Call Center" | "Control Desk / Gestão" | "PEV" | "Matriz (Outro)";
      isCallCenter: boolean;
      schedStart: string | null;
      schedEnd: string | null;
      tvOp: WorkdeskTvOperator | null;
    }

    const targets: TargetPerson[] = [];
    const seenMatrizIds = new Set<number>();
    const seenPevIds = new Set<number>();

    // Mapeia equipes conhecidas
    const ccMatch = matchOperatorsToRhidPersons(
      ccAgents.map((a) => ({ key: a.id, name: a.name })),
      matrizPersons
    );
    const cdMatch = matchOperatorsToRhidPersons(
      cdMembers.map((m) => ({ key: m.id, name: m.name })),
      matrizPersons
    );
    const pevMatch =
      pevReady && pevMembersRes.length > 0
        ? matchOperatorsToRhidPersons(
            pevMembersRes.map((m) => ({
              key: m.id,
              name: m.rhidPersonName || m.name,
            })),
            pevPersons
          )
        : new Map<string, RawRhidPerson | null>();

    const allKnownCandidates: TargetPerson[] = [];
    if (setorFilter !== "pev") {
      for (const ag of ccAgents) {
        const p = ccMatch.get(ag.id);
        if (!p || seenMatrizIds.has(p.id)) continue;
        seenMatrizIds.add(p.id);
        const sh = shiftByAgent.get(ag.id);
        const st =
          (sh?.start_time || "").trim() ||
          (weekday === 6 ? ag.saturday_start : ag.default_start) ||
          null;
        const en =
          (sh?.end_time || "").trim() ||
          (weekday === 6 ? ag.saturday_end : ag.default_end) ||
          (st ? computeEndTime(st, 432) : null);
        allKnownCandidates.push({
          source: "matriz",
          person: p,
          displayName: ag.name,
          sectorLabel: "Call Center",
          isCallCenter: true,
          schedStart: st,
          schedEnd: en,
          tvOp: tvOpByKey.get(normalizeWorkdeskOperatorKey(ag.name)) || null,
        });
      }
      for (const m of cdMembers) {
        const p = cdMatch.get(m.id);
        if (!p || seenMatrizIds.has(p.id)) continue;
        seenMatrizIds.add(p.id);
        const times = String(m.default_schedule || "").match(/\b\d{2}:\d{2}\b/g) || [];
        allKnownCandidates.push({
          source: "matriz",
          person: p,
          displayName: m.name,
          sectorLabel: "Control Desk / Gestão",
          isCallCenter: false,
          schedStart: times[0] || "08:00",
          schedEnd: times[1] || "18:00",
          tvOp: null,
        });
      }
    }

    if (setorFilter !== "matriz" && pevReady) {
      for (const pm of pevMembersRes) {
        const p = pevMatch.get(pm.id);
        if (!p || seenPevIds.has(p.id)) continue;
        if (pevCfg?.rhidMode !== "dedicated" && seenMatrizIds.has(p.id)) continue;
        seenPevIds.add(p.id);
        allKnownCandidates.push({
          source: "pev",
          person: p,
          displayName: `${pm.name} (${pm.region})`,
          sectorLabel: "PEV",
          isCallCenter: false,
          schedStart: pm.scheduledStart || "08:00",
          schedEnd: pm.scheduledEnd || "18:00",
          tvOp: null,
        });
      }
    }

    if (wantAll) {
      targets.push(...allKnownCandidates);
    } else {
      const queries = rawFilter
        .split(/[,;/]+/)
        .map((q) => normalizeWorkdeskOperatorKey(q))
        .filter(Boolean);

      const pickedKeys = new Set<string>();
      for (const qk of queries) {
        const matchedKnown = allKnownCandidates.filter((c) => {
          const nk1 = normalizeWorkdeskOperatorKey(c.displayName);
          const nk2 = normalizeWorkdeskOperatorKey(c.person.name);
          return nk1.includes(qk) || nk2.includes(qk) || (qk.length >= 4 && qk.includes(nk1));
        });
        for (const mk of matchedKnown) {
          const key = `${mk.source}:${mk.person.id}`;
          if (!pickedKeys.has(key)) {
            pickedKeys.add(key);
            targets.push(mk);
          }
        }
        // Fallback: procura qualquer pessoa ativa no RHiD (ex.: Yuri, gestores, outros setores)
        if (matchedKnown.length === 0 && setorFilter !== "pev") {
          const extra = matrizPersons.filter((p) => {
            const pk = normalizeWorkdeskOperatorKey(p.name);
            return pk.includes(qk) || (qk.length >= 4 && qk.includes(pk));
          });
          for (const ep of extra.slice(0, 5)) {
            const key = `matriz:${ep.id}`;
            if (!pickedKeys.has(key)) {
              pickedKeys.add(key);
              const isMgmt = normalizeWorkdeskOperatorKey(ep.name).includes("yuri");
              targets.push({
                source: "matriz",
                person: ep,
                displayName: ep.name,
                sectorLabel: isMgmt ? "Control Desk / Gestão" : "Matriz (Outro)",
                isCallCenter: false,
                schedStart: null,
                schedEnd: null,
                tvOp: null,
              });
            }
          }
        }
      }
    }

    if (!isRhidConfigured() && !pevReady) {
      return {
        data: dateIso,
        erro: "Credenciais do RHiD não configuradas no servidor.",
        avisoPev: pevNotice,
      };
    }

    if (targets.length === 0) {
      return {
        data: dateIso,
        horarioAtualBrt: clock.timeHHMM,
        filtro: rawFilter || "todos",
        erro: matrizError || `Nenhum colaborador encontrado no RHiD para "${rawFilter}".`,
        avisoPev: pevNotice,
        equipeDisponivel: allKnownCandidates.map((c) => c.displayName),
      };
    }

    const results = await mapWithConcurrency(targets, 8, async (t) => {
      try {
        const days =
          t.source === "pev" && pevCfg && pevCfg.rhidMode === "dedicated"
            ? await fetchPevRhidApuracaoRange(pevCfg, t.person.id, rangeStart, dateIso)
            : await fetchRhidApuracaoRange(t.person.id, rangeStart, dateIso);
        const summary = buildEmployeeSummary(t.person, days, dateIso, todayIso);
        return buildPointStatusForPerson({
          displayName: t.displayName,
          rhidName: t.person.name,
          sectorLabel: t.sectorLabel,
          isCallCenter: t.isCallCenter,
          dateIso,
          todayIso,
          nowMinBrt,
          nowMs,
          scheduleStartOverride: t.schedStart,
          scheduleEndOverride: t.schedEnd,
          summary,
          tvOp: t.tvOp,
          tvPauseCountToday: t.tvOp?.pausesToday ?? 0,
        });
      } catch {
        const emptySummary = buildEmployeeSummary(t.person, [], dateIso, todayIso);
        return buildPointStatusForPerson({
          displayName: t.displayName,
          rhidName: t.person.name,
          sectorLabel: t.sectorLabel,
          isCallCenter: t.isCallCenter,
          dateIso,
          todayIso,
          nowMinBrt,
          nowMs,
          scheduleStartOverride: t.schedStart,
          scheduleEndOverride: t.schedEnd,
          summary: emptySummary,
          tvOp: t.tvOp,
          tvPauseCountToday: t.tvOp?.pausesToday ?? 0,
        });
      }
    });

    return {
      data: dateIso,
      horarioAtualBrt: clock.timeHHMM,
      filtroColaborador: wantAll ? "equipe ativa" : rawFilter,
      setor: setorFilter,
      totalEncontrados: results.length,
      emPausaOuAlmocoAgora: results.filter((r) => r.emPausaOuAlmocoAgora.ativo).length,
      jaEncerraramExpediente: results.filter((r) => r.expediente.jaBateuFinalExpediente).length,
      avisoMatriz: matrizError,
      avisoPev: pevNotice,
      colaboradores: results,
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
