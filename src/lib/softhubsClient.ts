import type { SupabaseClient } from "@supabase/supabase-js";
import { getSaoPauloTodayIso, shiftIsoDate } from "@/lib/rhidClient";
import { getMondayOfDate, timeToMinutes } from "@/lib/scheduleEngine";
import { normalizeWorkdeskOperatorKey } from "@/lib/workdeskTv";
import type {
  SofthubsAgentAgendaSummary,
  SofthubsConfigPublic,
  SofthubsDailyTrendPoint,
  SofthubsDashboardResponse,
  SofthubsOcItem,
  SofthubsPeriod,
  SofthubsProductivity360Row,
  SofthubsQueueSummary,
  SofthubsRechamadoClient,
} from "@/types/softhubs";

const DEFAULT_API_URL = "https://api.softhubs.com.br/query-data";
const DEFAULT_DATABASE = "[LORDVADER\\SQL2017STD].[BaseSoftcom]";

export interface SofthubsConfigInternal {
  enabled: boolean;
  apiUrl: string;
  databaseName: string;
  username: string;
  password: string;
  sectorName: string;
  dailyOcGoalPerAgent: number;
  eodReportEnabled: boolean;
  eodReportTime: string;
  updatedAt: string | null;
}

interface RawSofthubsConfigRow {
  id: string;
  enabled: boolean;
  api_url: string | null;
  database_name: string | null;
  username: string | null;
  password: string | null;
  sector_name: string | null;
  daily_oc_goal_per_agent: number | null;
  eod_report_enabled: boolean | null;
  eod_report_time: string | null;
  updated_at: string | null;
}

interface RawOcRow {
  id?: string | number | null;
  oc_id?: number | string | null;
  ticket?: number | string | null;
  cliente?: string | null;
  uf?: string | null;
  cidade?: string | null;
  pdv?: string | null;
  abertura_data?: string | null;
  abertura_hora?: string | null;
  encerramento?: string | null;
  inicio?: string | null;
  termino?: string | null;
  abriu?: string | null;
  fechou?: string | null;
  fechou_setor?: string | null;
  fechou_subsetor?: string | null;
  tipo_atendimento?: string | null;
  motivo?: string | null;
  solucao?: string | null;
  situacao?: string | null;
  comoUrgente?: string | null;
  comoIs?: string | null;
  versao?: string | null;
  nivel_servico?: string | null;
}

interface SofthubsQueryResponse<T> {
  data?: T[];
  meta?: {
    current_page?: number;
    last_page?: number;
    per_page?: number;
    total?: number;
  };
}

export async function loadSofthubsConfig(
  supabase: SupabaseClient
): Promise<SofthubsConfigInternal> {
  const res = await supabase
    .from("softhubs_config")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  const row = (res.data || null) as RawSofthubsConfigRow | null;
  const envUser = process.env.SOFTHUBS_USER?.trim() || "";
  const envPass = process.env.SOFTHUBS_PASS?.trim() || "";
  const envDb = process.env.SOFTHUBS_DATABASE?.trim() || "";
  const envUrl = process.env.SOFTHUBS_API_URL?.trim() || "";

  const apiUrlRaw = envUrl || row?.api_url?.trim() || DEFAULT_API_URL;
  // Segurança: garante que apenas o endpoint de leitura /query-data seja chamado
  const safeApiUrl = apiUrlRaw.toLowerCase().includes("execute-procedure")
    ? DEFAULT_API_URL
    : apiUrlRaw;

  const rawTime = (row?.eod_report_time || "19:05").trim();
  const safeTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : "19:05";

  return {
    enabled: row ? Boolean(row.enabled) : Boolean(envUser && envPass),
    apiUrl: safeApiUrl,
    databaseName: envDb || row?.database_name?.trim() || DEFAULT_DATABASE,
    username: envUser || row?.username?.trim() || "",
    password: envPass || row?.password?.trim() || "",
    sectorName: (row?.sector_name || "PITSTOP").trim().toUpperCase(),
    dailyOcGoalPerAgent: Math.max(
      1,
      Math.min(100, Number(row?.daily_oc_goal_per_agent ?? 12))
    ),
    eodReportEnabled: row ? Boolean(row.eod_report_enabled) : true,
    eodReportTime: safeTime,
    updatedAt: row?.updated_at ?? null,
  };
}

export function toPublicSofthubsConfig(
  cfg: SofthubsConfigInternal
): SofthubsConfigPublic {
  const hint = cfg.username
    ? cfg.username.length <= 4
      ? "••••"
      : `${cfg.username.slice(0, 3)}•••${cfg.username.slice(-2)}`
    : null;
  return {
    enabled: cfg.enabled,
    hasCredentials: Boolean(cfg.username && cfg.password),
    usernameHint: hint,
    apiUrl: cfg.apiUrl,
    databaseName: cfg.databaseName,
    sectorName: cfg.sectorName,
    dailyOcGoalPerAgent: cfg.dailyOcGoalPerAgent,
    eodReportEnabled: cfg.eodReportEnabled,
    eodReportTime: cfg.eodReportTime,
    updatedAt: cfg.updatedAt,
  };
}

function sqlEscapeString(raw: string): string {
  return String(raw || "").replace(/'/g, "''");
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSofthubsPage<T>(
  cfg: SofthubsConfigInternal,
  page: number,
  perPage: number,
  body: Record<string, string>,
  timeoutMs = 22000,
  maxRetries = 3
): Promise<SofthubsQueryResponse<T>> {
  const auth = Buffer.from(`${cfg.username}:${cfg.password}`, "utf-8").toString(
    "base64"
  );
  const sep = cfg.apiUrl.includes("?") ? "&" : "?";
  const url = `${cfg.apiUrl}${sep}page=${page}&per_page=${perPage}`;
  const payload = JSON.stringify(body);
  const attempts = Math.max(1, Math.min(4, maxRetries));
  const retryDelays = [1500, 3500, 6000];

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-API-Version": "3",
          Authorization: `Basic ${auth}`,
        },
        body: payload,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.ok) {
        return (await res.json()) as SofthubsQueryResponse<T>;
      }
      const txt = await res.text().catch(() => "");
      const err = new Error(
        `Softhubs HTTP ${res.status}: ${txt.slice(0, 160) || "erro na consulta"}`
      );
      // Erros definitivos de autenticação/permissão: não repetir
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw err;
      }
      // Oscilação transitória do SQL Server / gateway (429/500/502/503/504)
      lastErr = err;
      if ([429, 500, 502, 503, 504].includes(res.status) && attempt < attempts - 1) {
        await sleepMs(retryDelays[attempt] ?? 3500);
        continue;
      }
      throw err;
    } catch (err) {
      const isHardAuthErr =
        err instanceof Error &&
        /Softhubs HTTP (400|401|403):/.test(err.message);
      if (isHardAuthErr) throw err;
      lastErr = err instanceof Error ? err : new Error("Erro de rede no Softhubs.");
      if (attempt < attempts - 1) {
        await sleepMs(retryDelays[attempt] ?? 3500);
        continue;
      }
    }
  }
  throw lastErr || new Error("Falha ao consultar API Softhubs.");
}

export async function querySofthubs<T>(
  cfg: SofthubsConfigInternal,
  params: {
    entity: string;
    where?: string;
    orderBy?: string;
    perPage?: number;
    maxPages?: number;
    timeoutMs?: number;
    maxRetries?: number;
  }
): Promise<T[]> {
  if (!cfg.username || !cfg.password) {
    throw new Error("Credenciais do Softhubs não configuradas.");
  }
  const perPage = Math.max(10, Math.min(500, params.perPage ?? 500));
  const maxPages = Math.max(1, Math.min(12, params.maxPages ?? 4));
  const timeoutMs = params.timeoutMs ?? 22000;
  const maxRetries = params.maxRetries ?? 3;
  const rows: T[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const body: Record<string, string> = {
      database: cfg.databaseName,
      entity: params.entity,
    };
    if (params.where) body.where = params.where;
    if (params.orderBy) body.order_by = params.orderBy;

    const json = await fetchSofthubsPage<T>(
      cfg,
      page,
      perPage,
      body,
      timeoutMs,
      maxRetries
    );
    const data = Array.isArray(json.data) ? json.data : [];
    for (const item of data) rows.push(item);

    const lastPage = Number(json.meta?.last_page ?? page);
    if (data.length === 0 || page >= lastPage || data.length < perPage) {
      break;
    }
    await sleepMs(200);
  }
  return rows;
}

function cleanDateIso(raw: string | null | undefined): string {
  const s = String(raw || "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
}

function cleanHhMm(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  const m = s.match(/^(\d{2}:\d{2})/);
  return m ? m[1] : null;
}

function computeDurationMin(
  inicio: string | null,
  termino: string | null
): number | null {
  if (!inicio || !termino) return null;
  const diff = timeToMinutes(termino) - timeToMinutes(inicio);
  if (!Number.isFinite(diff) || diff < 0 || diff > 600) return null;
  return Math.round(diff);
}

function detectRechamadoSignals(
  fechou: string,
  motivo: string,
  solucao: string
): string[] {
  const signals: string[] = [];
  const text = `${motivo} ${solucao}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const fechouNorm = fechou
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (
    fechouNorm.includes("falta contato") ||
    text.includes("falta de contato") ||
    text.includes("sem contato") ||
    text.includes("tentativa de contato sem sucesso")
  ) {
    signals.push("Falta de contato");
  }
  if (text.includes("aguardando")) signals.push("Aguardando");
  if (text.includes("escalado")) signals.push("Escalado");
  if (/caso\s*\d{4,}/i.test(text)) signals.push("Caso aberto");
  if (text.includes("paliativo")) signals.push("Paliativo");
  if (text.includes("rechamado") || text.includes("retorno")) {
    signals.push("Retorno");
  }
  return signals;
}

const KNOWN_QUEUE_KEYWORDS = [
  "tefmigracao",
  "triagem",
  "faltacontato",
  "upgrade",
  "scanntech",
  "apoion1",
  "agendamentos",
  "standby",
  "saoluis",
];

function isLikelyQueueName(
  fechou: string,
  fechouSubsetor: string,
  agentKeySet: Set<string>
): boolean {
  const fk = normalizeWorkdeskOperatorKey(fechou);
  if (!fk) return true;
  if (agentKeySet.has(fk)) return false;

  const matchedAgent = Array.from(agentKeySet).some(
    (ak) => ak.length >= 4 && (fk.startsWith(ak) || ak.startsWith(fk))
  );
  if (matchedAgent) return false;

  if (KNOWN_QUEUE_KEYWORDS.some((kw) => fk.includes(kw))) return true;
  const sub = fechouSubsetor.trim().toUpperCase();
  if (
    sub === "CALL CENTER" ||
    sub === "TECNICO TELE" ||
    sub === "ESTAGIARIO" ||
    sub === "GESTAO"
  ) {
    // Mesmo em subsetor GESTAO, "Apoio N1" e "Agendamentos" são filas
    if (fk.includes("apoio") || fk.includes("agendamento")) return true;
    return false;
  }
  return true;
}

function normalizeOcRow(
  raw: RawOcRow,
  agentKeySet: Set<string>
): SofthubsOcItem {
  const inicio = cleanHhMm(raw.inicio);
  const termino = cleanHhMm(raw.termino);
  const fechou = String(raw.fechou || "").trim() || "Sem responsável";
  const fechouSubsetor = String(raw.fechou_subsetor || "").trim();
  const motivo = String(raw.motivo || "").trim();
  const solucao = String(raw.solucao || "").trim();
  const fechouKey = normalizeWorkdeskOperatorKey(fechou);
  const isFaltaContato =
    fechouKey.includes("faltacontato") ||
    motivo.toLowerCase().includes("falta de contato") ||
    solucao.toLowerCase().includes("falta de contato");

  return {
    ocId: Number(raw.oc_id ?? 0),
    clientId: String(raw.id ?? "").trim(),
    clientName: String(raw.cliente || "Cliente não informado").trim(),
    ticket: Number(raw.ticket ?? 0),
    uf: String(raw.uf || "").trim(),
    cidade: String(raw.cidade || "").trim(),
    pdv: String(raw.pdv || "").trim(),
    aberturaData: cleanDateIso(raw.abertura_data),
    aberturaHora: cleanHhMm(raw.abertura_hora) || "—",
    encerramento: cleanDateIso(raw.encerramento),
    inicio,
    termino,
    isOpen: !termino,
    durationMin: computeDurationMin(inicio, termino),
    abriu: String(raw.abriu || "").trim(),
    fechou,
    fechouSetor: String(raw.fechou_setor || "").trim(),
    fechouSubsetor,
    tipoAtendimento: String(raw.tipo_atendimento || "").trim(),
    motivo,
    solucao,
    situacao: String(raw.situacao || "").trim(),
    comoUrgente: String(raw.comoUrgente || "").trim().toUpperCase() === "SIM",
    comoIs: String(raw.comoIs || "").trim().toUpperCase() === "SIM",
    isFaltaContato,
    isQueue: isLikelyQueueName(fechou, fechouSubsetor, agentKeySet),
    versao: String(raw.versao || "").trim(),
    nivelServico: String(raw.nivel_servico || "").trim(),
    rechamadoSignals: detectRechamadoSignals(fechou, motivo, solucao),
  };
}

export interface AgentOcQuickStats {
  closed: number;
  open: number;
  avgDurationMin: number;
  urgentOpen: number;
}

export async function fetchPitstopAgentOcsForDate(
  supabase: SupabaseClient,
  dateIso: string
): Promise<{ available: boolean; map: Map<string, AgentOcQuickStats> }> {
  const map = new Map<string, AgentOcQuickStats>();
  try {
    const cfg = await loadSofthubsConfig(supabase);
    if (!cfg.enabled || !cfg.username || !cfg.password) {
      return { available: false, map };
    }
    const nextIso = shiftIsoDate(dateIso, 1);
    const sector = sqlEscapeString(cfg.sectorName);
    const [dayRows, openRows] = await Promise.all([
      querySofthubs<RawOcRow>(cfg, {
        entity: "vw_innovation_incidentes_2",
        where: `fechou_setor = '${sector}' AND encerramento >= '${dateIso}T00:00:00' AND encerramento < '${nextIso}T00:00:00'`,
        orderBy: "oc_id DESC",
        perPage: 500,
        maxPages: 2,
      }),
      querySofthubs<RawOcRow>(cfg, {
        entity: "vw_innovation_incidentes_2",
        where: `fechou_setor = '${sector}' AND termino IS NULL`,
        orderBy: "oc_id DESC",
        perPage: 500,
        maxPages: 2,
      }),
    ]);

    const seenOcIds = new Set<number>();
    const durSums = new Map<string, { sum: number; cnt: number }>();

    const getOrCreate = (key: string): AgentOcQuickStats => {
      const existing = map.get(key);
      if (existing) return existing;
      const fresh: AgentOcQuickStats = {
        closed: 0,
        open: 0,
        avgDurationMin: 0,
        urgentOpen: 0,
      };
      map.set(key, fresh);
      return fresh;
    };

    for (const r of dayRows) {
      const ocId = Number(r.oc_id ?? 0);
      if (ocId) seenOcIds.add(ocId);
      const fk = normalizeWorkdeskOperatorKey(String(r.fechou || ""));
      if (!fk) continue;
      const entry = getOrCreate(fk);
      const inicio = cleanHhMm(r.inicio);
      const termino = cleanHhMm(r.termino);
      if (termino) {
        entry.closed += 1;
        const dur = computeDurationMin(inicio, termino);
        if (dur !== null) {
          const ds = durSums.get(fk) || { sum: 0, cnt: 0 };
          ds.sum += dur;
          ds.cnt += 1;
          durSums.set(fk, ds);
        }
      } else {
        entry.open += 1;
        if (String(r.comoUrgente || "").trim().toUpperCase() === "SIM") {
          entry.urgentOpen += 1;
        }
      }
    }

    for (const r of openRows) {
      const ocId = Number(r.oc_id ?? 0);
      if (ocId && seenOcIds.has(ocId)) continue;
      const fk = normalizeWorkdeskOperatorKey(String(r.fechou || ""));
      if (!fk) continue;
      const entry = getOrCreate(fk);
      entry.open += 1;
      if (String(r.comoUrgente || "").trim().toUpperCase() === "SIM") {
        entry.urgentOpen += 1;
      }
    }

    for (const [fk, ds] of Array.from(durSums.entries())) {
      const st = map.get(fk);
      if (st && ds.cnt > 0) {
        st.avgDurationMin = Math.round(ds.sum / ds.cnt);
      }
    }
    return { available: true, map };
  } catch {
    return { available: false, map };
  }
}

function getDateRangeForPeriod(
  period: SofthubsPeriod,
  referenceDate: string
): { startDate: string; endDate: string; nextDate: string } {
  if (period === "week") {
    const start = getMondayOfDate(referenceDate);
    const end = referenceDate >= start ? referenceDate : start;
    return { startDate: start, endDate: end, nextDate: shiftIsoDate(end, 1) };
  }
  if (period === "month") {
    const start = `${referenceDate.slice(0, 7)}-01`;
    const end = referenceDate >= start ? referenceDate : start;
    return { startDate: start, endDate: end, nextDate: shiftIsoDate(end, 1) };
  }
  return {
    startDate: referenceDate,
    endDate: referenceDate,
    nextDate: shiftIsoDate(referenceDate, 1),
  };
}

function isExcludedFromRechamado(raw: RawOcRow): boolean {
  const abriuNorm = String(raw.abriu || "")
    .trim()
    .toLowerCase();
  if (abriuNorm === "pollyana") return true;

  const setor = String(raw.fechou_setor || "")
    .trim()
    .toUpperCase();
  if (
    setor === "ADMINISTRATIVO" ||
    setor === "COMERCIAL" ||
    setor === "UPGRADE" ||
    setor === "DESATIVADO"
  ) {
    return true;
  }

  const motivo = String(raw.motivo || "").toLowerCase();
  if (motivo.includes("sucesso do cliente: realizar pos remota")) return true;
  if (motivo.includes("sucesso do cliente: realizar pós remota")) return true;

  return false;
}

interface RawAgentRow {
  id: string;
  name: string;
  role_label?: string | null;
  active: boolean;
}

interface RawWorkdeskOpRow {
  snapshot_date: string;
  operator_key: string;
  operator_name: string;
  answered: number | null;
  overdue: number | null;
  pauses_today: number | null;
  avg_talk_sec: number | null;
}

interface RawPauseRow {
  snapshot_date: string;
  operator_key: string;
  duration_sec: number | null;
}

interface RawLatenessRow {
  shift_date: string;
  agent_id: string;
  first_punch: string | null;
  delay_minutes: number | null;
  status: string;
}

function countBusinessDaysInclusive(startDate: string, endDate: string): number {
  let count = 0;
  let cur = startDate;
  for (let i = 0; i < 40 && cur <= endDate; i++) {
    const [y, m, d] = cur.split("-").map(Number);
    const wd = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
    if (wd >= 1 && wd <= 6) count += 1;
    cur = shiftIsoDate(cur, 1);
  }
  return Math.max(1, count);
}

const DASHBOARD_CACHE_TTL_MS = 60_000;
const DASHBOARD_STALE_MAX_MS = 30 * 60_000;
const dashboardCache = new Map<
  string,
  { fetchedAt: number; data: SofthubsDashboardResponse }
>();

function formatBrtHhMm(ms: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

export async function buildSofthubsDashboard(
  supabase: SupabaseClient,
  options: {
    period?: SofthubsPeriod;
    referenceDate?: string;
    forceRefresh?: boolean;
  } = {}
): Promise<SofthubsDashboardResponse> {
  const todayIso = getSaoPauloTodayIso();
  const refDate =
    options.referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDate)
      ? options.referenceDate
      : todayIso;
  const period: SofthubsPeriod =
    options.period === "week" || options.period === "month"
      ? options.period
      : "today";

  const cacheKey = `${period}:${refDate}`;
  const cached = dashboardCache.get(cacheKey) || null;
  if (
    !options.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < DASHBOARD_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  const { startDate, endDate, nextDate } = getDateRangeForPeriod(period, refDate);
  const cfg = await loadSofthubsConfig(supabase);

  const [agentsRes, wdOpsRes, pausesRes, lateRes] = await Promise.all([
    supabase
      .from("cc_agents")
      .select("id,name,role_label,active")
      .eq("active", true)
      .order("name", { ascending: true }),
    supabase
      .from("workdesk_daily_operators")
      .select(
        "snapshot_date,operator_key,operator_name,answered,overdue,pauses_today,avg_talk_sec"
      )
      .gte("snapshot_date", startDate)
      .lte("snapshot_date", endDate),
    supabase
      .from("workdesk_pause_events")
      .select("snapshot_date,operator_key,duration_sec")
      .gte("snapshot_date", startDate)
      .lte("snapshot_date", endDate),
    supabase
      .from("shift_lateness_events")
      .select("shift_date,agent_id,first_punch,delay_minutes,status")
      .gte("shift_date", startDate)
      .lte("shift_date", endDate),
  ]);

  const activeAgents = (agentsRes.data || []) as RawAgentRow[];
  const wdOps = (wdOpsRes.data || []) as RawWorkdeskOpRow[];
  const pauseRows = (pausesRes.data || []) as RawPauseRow[];
  const lateRows = (lateRes.data || []) as RawLatenessRow[];

  const agentByKey = new Map<string, RawAgentRow>();
  for (const ag of activeAgents) {
    agentByKey.set(normalizeWorkdeskOperatorKey(ag.name), ag);
  }
  const agentKeySet = new Set<string>(Array.from(agentByKey.keys()));

  let periodOcs: SofthubsOcItem[] = [];
  let openNowOcs: SofthubsOcItem[] = [];
  let warning: string | null = null;

  if (!cfg.enabled || !cfg.username || !cfg.password) {
    warning = "Integração Softhubs desativada ou sem credenciais configuradas.";
  } else {
    const sector = sqlEscapeString(cfg.sectorName);
    const maxPages = period === "month" ? 8 : period === "week" ? 5 : 3;
    const [periodRes, openRes] = await Promise.allSettled([
      querySofthubs<RawOcRow>(cfg, {
        entity: "vw_innovation_incidentes_2",
        where: `fechou_setor = '${sector}' AND ((encerramento >= '${startDate}T00:00:00' AND encerramento < '${nextDate}T00:00:00') OR (abertura_data >= '${startDate}T00:00:00' AND abertura_data < '${nextDate}T00:00:00'))`,
        orderBy: "oc_id DESC",
        perPage: 500,
        maxPages,
      }),
      querySofthubs<RawOcRow>(cfg, {
        entity: "vw_innovation_incidentes_2",
        where: `fechou_setor = '${sector}' AND termino IS NULL`,
        orderBy: "oc_id DESC",
        perPage: 500,
        maxPages: 3,
      }),
    ]);

    if (periodRes.status === "fulfilled") {
      const periodSeen = new Set<number>();
      for (const r of periodRes.value) {
        const oc = normalizeOcRow(r, agentKeySet);
        if (oc.ocId && periodSeen.has(oc.ocId)) continue;
        if (oc.ocId) periodSeen.add(oc.ocId);
        periodOcs.push(oc);
      }
    }
    if (openRes.status === "fulfilled") {
      const openSeen = new Set<number>();
      for (const r of openRes.value) {
        const oc = normalizeOcRow(r, agentKeySet);
        if (oc.ocId && openSeen.has(oc.ocId)) continue;
        if (oc.ocId) openSeen.add(oc.ocId);
        openNowOcs.push(oc);
      }
    }

    if (periodRes.status === "rejected" && openRes.status === "rejected") {
      if (cached && Date.now() - cached.fetchedAt < DASHBOARD_STALE_MAX_MS) {
        return {
          ...cached.data,
          warning: `Softhubs oscilou ao conectar ao banco agora — exibindo última leitura válida (${formatBrtHhMm(cached.fetchedAt)}). Clique em 'Atualizar' em alguns segundos.`,
        };
      }
      const reason =
        periodRes.reason instanceof Error
          ? periodRes.reason.message
          : "Erro ao conectar ao banco do Softhubs.";
      warning = `${reason} (tente clicar em Atualizar em alguns segundos).`;
    } else if (periodRes.status === "rejected" || openRes.status === "rejected") {
      warning =
        "Parte dos dados oscilou no Softhubs neste instante — clique em 'Atualizar' em alguns segundos para completar.";
    }
  }

  // OCs efetivamente fechadas no período (encerramento dentro de [startDate, endDate] e termino preenchido)
  const closedInPeriodOcs = periodOcs.filter(
    (oc) =>
      !oc.isOpen &&
      oc.encerramento >= startDate &&
      oc.encerramento <= endDate
  );

  // Separa filas vs agentes
  const queueMap = new Map<string, SofthubsQueueSummary>();
  const ensureQueue = (name: string): SofthubsQueueSummary => {
    const k = normalizeWorkdeskOperatorKey(name) || "semfila";
    const existing = queueMap.get(k);
    if (existing) return existing;
    const fresh: SofthubsQueueSummary = {
      queueName: name,
      openCount: 0,
      closedInPeriod: 0,
      urgentOpen: 0,
      totalInPeriod: 0,
    };
    queueMap.set(k, fresh);
    return fresh;
  };

  for (const oc of openNowOcs) {
    if (!oc.isQueue) continue;
    const q = ensureQueue(oc.fechou);
    q.openCount += 1;
    if (oc.comoUrgente) q.urgentOpen += 1;
  }
  for (const oc of periodOcs) {
    if (!oc.isQueue) continue;
    const q = ensureQueue(oc.fechou);
    q.totalInPeriod += 1;
    if (!oc.isOpen && oc.encerramento >= startDate && oc.encerramento <= endDate) {
      q.closedInPeriod += 1;
    }
  }
  const queues = Array.from(queueMap.values()).sort((a, b) =>
    b.openCount !== a.openCount
      ? b.openCount - a.openCount
      : b.totalInPeriod - a.totalInPeriod
  );

  // Ranking por colaborador (equipe ativa + gestão que fecha OCs no setor)
  const opDaysCount = countBusinessDaysInclusive(startDate, endDate);
  const goalPerPerson = cfg.dailyOcGoalPerAgent * opDaysCount;

  const agentStatsMap = new Map<
    string,
    {
      agentId: string | null;
      operatorKey: string;
      name: string;
      subsetor: string;
      closedCount: number;
      openCount: number;
      totalCount: number;
      durSum: number;
      durCnt: number;
      urgentOpen: number;
      faltaContatoCount: number;
    }
  >();

  const resolveAgentKey = (fechou: string): string => {
    const fk = normalizeWorkdeskOperatorKey(fechou);
    if (agentByKey.has(fk)) return fk;
    for (const ak of Array.from(agentByKey.keys())) {
      if (ak.length >= 4 && (fk.startsWith(ak) || ak.startsWith(fk))) {
        return ak;
      }
    }
    return fk;
  };

  for (const ag of activeAgents) {
    const ak = normalizeWorkdeskOperatorKey(ag.name);
    agentStatsMap.set(ak, {
      agentId: ag.id,
      operatorKey: ak,
      name: ag.name,
      subsetor: ag.role_label || "CALL CENTER",
      closedCount: 0,
      openCount: 0,
      totalCount: 0,
      durSum: 0,
      durCnt: 0,
      urgentOpen: 0,
      faltaContatoCount: 0,
    });
  }

  for (const oc of openNowOcs) {
    if (oc.isQueue) continue;
    const ak = resolveAgentKey(oc.fechou);
    if (!agentStatsMap.has(ak)) {
      agentStatsMap.set(ak, {
        agentId: null,
        operatorKey: ak,
        name: oc.fechou,
        subsetor: oc.fechouSubsetor || "GESTAO",
        closedCount: 0,
        openCount: 0,
        totalCount: 0,
        durSum: 0,
        durCnt: 0,
        urgentOpen: 0,
        faltaContatoCount: 0,
      });
    }
    const st = agentStatsMap.get(ak)!;
    st.openCount += 1;
    if (oc.comoUrgente) st.urgentOpen += 1;
  }

  for (const oc of periodOcs) {
    if (oc.isQueue) continue;
    const ak = resolveAgentKey(oc.fechou);
    if (!agentStatsMap.has(ak)) {
      agentStatsMap.set(ak, {
        agentId: null,
        operatorKey: ak,
        name: oc.fechou,
        subsetor: oc.fechouSubsetor || "GESTAO",
        closedCount: 0,
        openCount: 0,
        totalCount: 0,
        durSum: 0,
        durCnt: 0,
        urgentOpen: 0,
        faltaContatoCount: 0,
      });
    }
    const st = agentStatsMap.get(ak)!;
    st.totalCount += 1;
    if (oc.isFaltaContato) st.faltaContatoCount += 1;
    if (!oc.isOpen && oc.encerramento >= startDate && oc.encerramento <= endDate) {
      st.closedCount += 1;
      if (oc.durationMin !== null) {
        st.durSum += oc.durationMin;
        st.durCnt += 1;
      }
    }
  }

  const agentRanking: SofthubsAgentAgendaSummary[] = Array.from(
    agentStatsMap.values()
  )
    .filter((st) => st.agentId !== null || st.closedCount > 0 || st.openCount > 0)
    .map((st) => ({
      agentId: st.agentId,
      operatorKey: st.operatorKey,
      name: st.name,
      subsetor: st.subsetor,
      closedCount: st.closedCount,
      openCount: st.openCount,
      totalCount: st.totalCount,
      avgDurationMin: st.durCnt > 0 ? Math.round(st.durSum / st.durCnt) : 0,
      urgentOpen: st.urgentOpen,
      faltaContatoCount: st.faltaContatoCount,
      goalCount: goalPerPerson,
      goalPct:
        goalPerPerson > 0 ? Math.round((st.closedCount / goalPerPerson) * 100) : 0,
    }))
    .sort((a, b) =>
      b.closedCount !== a.closedCount
        ? b.closedCount - a.closedCount
        : b.openCount - a.openCount
    );

  // Produtividade 360° (cruzando OCs + TV Workdesk + Pausas + Ponto RHiD)
  const productivity360: SofthubsProductivity360Row[] = activeAgents
    .map((ag) => {
      const ak = normalizeWorkdeskOperatorKey(ag.name);
      const agStats = agentStatsMap.get(ak);

      const matchedWd = wdOps.filter((w) => {
        const wk = normalizeWorkdeskOperatorKey(w.operator_key || w.operator_name);
        return (
          wk === ak ||
          (ak.length >= 4 && (wk.startsWith(ak) || ak.startsWith(wk)))
        );
      });
      let callsAnswered = 0;
      let callsOverdue9m = 0;
      let talkWeightedSum = 0;
      for (const w of matchedWd) {
        const ans = Number(w.answered ?? 0);
        callsAnswered += ans;
        callsOverdue9m += Number(w.overdue ?? 0);
        talkWeightedSum += Number(w.avg_talk_sec ?? 0) * Math.max(0, ans);
      }
      const callsAvgTalkSec =
        callsAnswered > 0 ? Math.round(talkWeightedSum / callsAnswered) : 0;

      const matchedPauses = pauseRows.filter((p) => {
        const pk = normalizeWorkdeskOperatorKey(p.operator_key);
        return (
          pk === ak ||
          (ak.length >= 4 && (pk.startsWith(ak) || ak.startsWith(pk)))
        );
      });
      const pausesCount = matchedPauses.length;
      let pausesTotalSec = 0;
      for (const p of matchedPauses) {
        pausesTotalSec += Math.max(0, Number(p.duration_sec ?? 0));
      }

      const matchedLate = lateRows.filter((l) => l.agent_id === ag.id);
      const lateDaysCount = matchedLate.filter((l) => l.status === "late").length;
      const todayLateRow = matchedLate.find((l) => l.shift_date === refDate);

      const ocsClosed = agStats?.closedCount ?? 0;
      const ocsOpen = agStats?.openCount ?? 0;
      const ocsAvgMin =
        agStats && agStats.durCnt > 0
          ? Math.round(agStats.durSum / agStats.durCnt)
          : 0;

      return {
        agentId: ag.id,
        agentName: ag.name,
        operatorKey: ak,
        roleLabel: ag.role_label || "Operador",
        ocsClosed,
        ocsOpen,
        ocsAvgMin,
        callsAnswered,
        callsOverdue9m,
        callsAvgTalkSec,
        totalDeliveries: ocsClosed + callsAnswered,
        pausesCount,
        pausesTotalSec,
        lateDaysCount,
        todayEntryPunch: todayLateRow?.first_punch ?? null,
        todayDelayMinutes: todayLateRow?.delay_minutes ?? null,
      };
    })
    .sort((a, b) => b.totalDeliveries - a.totalDeliveries);

  // Detector de Rechamados (15 dias) nos clientes mais ativos do período
  const rechamados: SofthubsRechamadoClient[] = [];
  if (cfg.enabled && cfg.username && cfg.password && !warning) {
    try {
      const candidateIds: string[] = [];
      const seenCids = new Set<string>();
      const prioritized = [...openNowOcs, ...periodOcs].filter(
        (oc) => oc.clientId && /^\d+$/.test(oc.clientId)
      );
      for (const oc of prioritized) {
        if (seenCids.has(oc.clientId)) continue;
        seenCids.add(oc.clientId);
        candidateIds.push(oc.clientId);
        if (candidateIds.length >= 40) break;
      }

      if (candidateIds.length > 0) {
        const minus15 = shiftIsoDate(refDate, -14);
        const inList = candidateIds.map((id) => `'${sqlEscapeString(id)}'`).join(",");
        const histRaw = await querySofthubs<RawOcRow>(cfg, {
          entity: "vw_innovation_incidentes_2",
          where: `id IN (${inList}) AND (abertura_data >= '${minus15}T00:00:00' OR encerramento >= '${minus15}T00:00:00')`,
          orderBy: "oc_id DESC",
          perPage: 500,
          maxPages: 3,
        });

        const byClient = new Map<string, SofthubsOcItem[]>();
        const seenHistOc = new Set<number>();
        for (const r of histRaw) {
          if (isExcludedFromRechamado(r)) continue;
          const oc = normalizeOcRow(r, agentKeySet);
          if (!oc.clientId || (oc.ocId && seenHistOc.has(oc.ocId))) continue;
          if (oc.ocId) seenHistOc.add(oc.ocId);
          const arr = byClient.get(oc.clientId) || [];
          arr.push(oc);
          byClient.set(oc.clientId, arr);
        }

        for (const [cid, list] of Array.from(byClient.entries())) {
          if (list.length < 2) continue;
          const sortedOcs = list.sort((a, b) => b.ocId - a.ocId);
          const sectors = Array.from(
            new Set(sortedOcs.map((o) => o.fechouSetor).filter(Boolean))
          );
          const owners = Array.from(
            new Set(sortedOcs.map((o) => o.fechou).filter(Boolean))
          );
          const signals = Array.from(
            new Set(sortedOcs.reduce<string[]>((acc, o) => acc.concat(o.rechamadoSignals), []))
          );
          const first = sortedOcs[0];
          rechamados.push({
            clientId: cid,
            clientName: first.clientName,
            cityUf: [first.cidade, first.uf].filter(Boolean).join(" / "),
            ocCount: sortedOcs.length,
            openCount: sortedOcs.filter((o) => o.isOpen).length,
            urgentCount: sortedOcs.filter((o) => o.comoUrgente).length,
            sectors,
            owners,
            signals,
            lastDate: first.aberturaData || first.encerramento,
            ocs: sortedOcs.slice(0, 8).map((o) => ({
              ocId: o.ocId,
              aberturaData: o.aberturaData,
              encerramento: o.encerramento,
              isOpen: o.isOpen,
              fechou: o.fechou,
              fechouSetor: o.fechouSetor,
              motivoShort: o.motivo.replace(/\s+/g, " ").slice(0, 140),
              solucaoShort: o.solucao.replace(/\s+/g, " ").slice(0, 140),
              signals: o.rechamadoSignals,
            })),
          });
        }

        rechamados.sort((a, b) =>
          b.ocCount !== a.ocCount
            ? b.ocCount - a.ocCount
            : b.openCount - a.openCount
        );
      }
    } catch {
      // detector de rechamados não bloqueia o dashboard
    }
  }

  // Evolução (por hora no modo "today", por dia em "week" / "month")
  const trend: SofthubsDailyTrendPoint[] = [];
  let trendMode: "hourly" | "daily" = period === "today" ? "hourly" : "daily";
  if (trendMode === "hourly") {
    const byHour = new Map<number, { closed: number; open: number }>();
    for (let h = 7; h <= 19; h++) byHour.set(h, { closed: 0, open: 0 });
    for (const oc of periodOcs) {
      const refHh = !oc.isOpen && oc.termino ? oc.termino : oc.aberturaHora;
      const h = Number((refHh || "").slice(0, 2));
      if (!Number.isFinite(h) || h < 7 || h > 19) continue;
      const slot = byHour.get(h)!;
      if (oc.isOpen) slot.open += 1;
      else slot.closed += 1;
    }
    for (let h = 7; h <= 19; h++) {
      const slot = byHour.get(h)!;
      trend.push({
        key: String(h).padStart(2, "0"),
        label: `${String(h).padStart(2, "0")}h`,
        closed: slot.closed,
        open: slot.open,
      });
    }
  } else {
    const byDay = new Map<string, { closed: number; open: number }>();
    let cur = startDate;
    for (let i = 0; i < 40 && cur <= endDate; i++) {
      byDay.set(cur, { closed: 0, open: 0 });
      cur = shiftIsoDate(cur, 1);
    }
    for (const oc of periodOcs) {
      const dKey =
        !oc.isOpen && oc.encerramento ? oc.encerramento : oc.aberturaData;
      const slot = byDay.get(dKey);
      if (!slot) continue;
      if (oc.isOpen) slot.open += 1;
      else slot.closed += 1;
    }
    for (const [dKey, slot] of Array.from(byDay.entries())) {
      trend.push({
        key: dKey,
        label: `${dKey.slice(8, 10)}/${dKey.slice(5, 7)}`,
        closed: slot.closed,
        open: slot.open,
      });
    }
  }

  // KPIs consolidados
  const durList = closedInPeriodOcs
    .map((o) => o.durationMin)
    .filter((d): d is number => d !== null);
  const avgDurationMin =
    durList.length > 0
      ? Math.round(durList.reduce((acc, v) => acc + v, 0) / durList.length)
      : 0;

  const openQueuesNow = openNowOcs.filter((o) => o.isQueue).length;
  const openAgentsNow = openNowOcs.length - openQueuesNow;
  const urgentOpenNow = openNowOcs.filter((o) => o.comoUrgente).length;
  const faltaContatoOpenNow = openNowOcs.filter((o) => o.isFaltaContato).length;
  const teamOcsClosed = agentRanking
    .filter((a) => a.agentId !== null)
    .reduce((acc, a) => acc + a.closedCount, 0);
  const teamCallsAnswered = productivity360.reduce(
    (acc, r) => acc + r.callsAnswered,
    0
  );
  const goalTotal = cfg.dailyOcGoalPerAgent * opDaysCount * Math.max(1, activeAgents.length);
  const goalPct =
    goalTotal > 0 ? Math.round((teamOcsClosed / goalTotal) * 100) : 0;

  // Lista mesclada (abertas primeiro + fechadas recentes) para exploração no frontend
  const mergedMap = new Map<number, SofthubsOcItem>();
  for (const oc of openNowOcs) {
    if (oc.ocId) mergedMap.set(oc.ocId, oc);
  }
  for (const oc of periodOcs) {
    if (oc.ocId && !mergedMap.has(oc.ocId)) mergedMap.set(oc.ocId, oc);
  }
  const recentOcs = Array.from(mergedMap.values())
    .sort((a, b) => {
      if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
      if (a.comoUrgente !== b.comoUrgente) return a.comoUrgente ? -1 : 1;
      return b.ocId - a.ocId;
    })
    .slice(0, 260);

  const response: SofthubsDashboardResponse = {
    period,
    startDate,
    endDate,
    todayIso,
    syncedAt: new Date().toISOString(),
    config: toPublicSofthubsConfig(cfg),
    kpis: {
      closedInPeriod: closedInPeriodOcs.length,
      openTotalNow: openNowOcs.length,
      openQueuesNow,
      openAgentsNow,
      urgentOpenNow,
      faltaContatoOpenNow,
      avgDurationMin,
      goalTotal,
      goalPct,
      rechamadoClientsCount: rechamados.length,
      totalPeriodOcs: periodOcs.length,
      teamOcsClosed,
      teamCallsAnswered,
    },
    queues,
    agentRanking,
    productivity360,
    rechamados: rechamados.slice(0, 30),
    trend,
    trendMode,
    recentOcs,
    warning,
  };

  if (!warning) {
    dashboardCache.set(cacheKey, { fetchedAt: Date.now(), data: response });
  }

  return response;
}
