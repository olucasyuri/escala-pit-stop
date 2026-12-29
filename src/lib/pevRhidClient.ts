import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildEmployeeSummary,
  fetchRhidActivePersons,
  fetchRhidApuracaoRange,
  isRhidConfigured,
  matchOperatorsToRhidPersons,
  type RawRhidPerson,
} from "@/lib/rhidClient";
import type { RhidDayRecord, RhidPunch } from "@/types/rhid";
import type {
  PevMember,
  PevRhidConfigPublic,
  PevRhidMode,
} from "@/types/pev";

const RHID_BASE = "https://www.rhid.com.br/v2/api.svc";

export interface PevRhidConfigInternal {
  rhidMode: PevRhidMode;
  rhidEmail: string;
  rhidPassword: string;
  firstResponseGapMin: number;
  idleGapBetweenOcsMin: number;
  discordNotifyEnabled: boolean;
  notifyVacationDay1: boolean;
  notifyDayoffDaily: boolean;
  notifyPointGapAlert: boolean;
  updatedAt: string | null;
}

interface RawPevRhidConfigRow {
  id: string;
  rhid_mode: string | null;
  rhid_email: string | null;
  rhid_password: string | null;
  first_response_gap_min: number | null;
  idle_gap_between_ocs_min: number | null;
  discord_notify_enabled: boolean | null;
  notify_vacation_day1: boolean | null;
  notify_dayoff_daily: boolean | null;
  notify_point_gap_alert: boolean | null;
  updated_at: string | null;
}

interface RawAfdtItem {
  dateTime?: string;
  hora?: number;
  _typeRegister?: string;
  oculto?: boolean;
  reason?: string | null;
}

interface RawApuracaoDay {
  date?: string;
  dateTimeStr?: string;
  strHorarioContratualSimples?: string | null;
  totalHorasTrabalhadas?: number;
  atrasoEntrada?: number;
  horasFaltaAtraso?: number;
  horasExtrasCalculadas?: number;
  saldoBancoCredDeb?: number;
  saldoBancoAjustado?: number;
  saldoBancoFinalDia?: number;
  folga?: boolean;
  faltaDiaInteiro?: boolean;
  possuiPendencias?: boolean;
  toolTipAlert?: string | null;
  listAfdtManutencao?: RawAfdtItem[] | null;
}

// Cache de token isolado do PEV (não colide com rhidClient.ts da Matriz)
let cachedPevToken: { email: string; token: string; expiresAt: number } | null =
  null;
let cachedPevPersons: {
  cacheKey: string;
  list: RawRhidPerson[];
  expiresAt: number;
} | null = null;

function maskEmailHint(email: string): string | null {
  const clean = (email || "").trim();
  if (!clean) return null;
  const at = clean.indexOf("@");
  if (at <= 2) return `•••${clean.slice(at)}`;
  return `${clean.slice(0, 3)}•••${clean.slice(at)}`;
}

export async function loadPevRhidConfig(
  supabase: SupabaseClient
): Promise<PevRhidConfigInternal> {
  const res = await supabase
    .from("pev_rhid_config")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  const row = (res.data || null) as RawPevRhidConfigRow | null;
  const rawMode = String(row?.rhid_mode || "same_env").toLowerCase();
  const rhidMode: PevRhidMode =
    rawMode === "dedicated" || rawMode === "disabled" ? rawMode : "same_env";

  return {
    rhidMode,
    rhidEmail: (row?.rhid_email || "").trim(),
    rhidPassword: (row?.rhid_password || "").trim(),
    firstResponseGapMin: Math.max(
      5,
      Math.min(240, Number(row?.first_response_gap_min ?? 30))
    ),
    idleGapBetweenOcsMin: Math.max(
      15,
      Math.min(360, Number(row?.idle_gap_between_ocs_min ?? 60))
    ),
    discordNotifyEnabled: row ? Boolean(row.discord_notify_enabled) : true,
    notifyVacationDay1: row ? Boolean(row.notify_vacation_day1) : true,
    notifyDayoffDaily: row ? Boolean(row.notify_dayoff_daily) : true,
    notifyPointGapAlert: row ? Boolean(row.notify_point_gap_alert) : true,
    updatedAt: row?.updated_at ?? null,
  };
}

export function toPublicPevRhidConfig(
  cfg: PevRhidConfigInternal
): PevRhidConfigPublic {
  return {
    rhidMode: cfg.rhidMode,
    hasDedicatedCredentials: Boolean(cfg.rhidEmail && cfg.rhidPassword),
    emailHint: maskEmailHint(cfg.rhidEmail),
    hasSameEnvCredentials: isRhidConfigured(),
    firstResponseGapMin: cfg.firstResponseGapMin,
    idleGapBetweenOcsMin: cfg.idleGapBetweenOcsMin,
    discordNotifyEnabled: cfg.discordNotifyEnabled,
    notifyVacationDay1: cfg.notifyVacationDay1,
    notifyDayoffDaily: cfg.notifyDayoffDaily,
    notifyPointGapAlert: cfg.notifyPointGapAlert,
    updatedAt: cfg.updatedAt,
  };
}

export function getPevRhidAvailability(cfg: PevRhidConfigInternal): {
  ready: boolean;
  status: "connected" | "pending_credentials" | "disabled";
  message: string;
} {
  if (cfg.rhidMode === "disabled") {
    return {
      ready: false,
      status: "disabled",
      message: "Integração de ponto RHiD do PEV está desativada manualmente.",
    };
  }
  if (cfg.rhidMode === "dedicated") {
    if (!cfg.rhidEmail || !cfg.rhidPassword) {
      return {
        ready: false,
        status: "pending_credentials",
        message:
          "Aguardando email e senha dedicados do RHiD PEV. Enquanto isso, a coluna da Agenda PEV funciona normalmente.",
      };
    }
    return {
      ready: true,
      status: "connected",
      message: "Conectado com credenciais RHiD dedicadas do PEV.",
    };
  }
  if (!isRhidConfigured()) {
    return {
      ready: false,
      status: "pending_credentials",
      message:
        "Credenciais do RHiD (RHID_EMAIL / RHID_PASSWORD) não estão configuradas na Vercel. Configure credenciais dedicadas abaixo quando receber o acesso do PEV.",
    };
  }
  return {
    ready: true,
    status: "connected",
    message: "Usando o mesmo acesso RHiD da Matriz (altere para dedicado quando receber o login exclusivo do PEV).",
  };
}

async function loginDedicatedPevRhid(
  cfg: PevRhidConfigInternal,
  forceRefresh = false
): Promise<string> {
  if (
    !forceRefresh &&
    cachedPevToken &&
    cachedPevToken.email === cfg.rhidEmail &&
    cachedPevToken.expiresAt > Date.now()
  ) {
    return cachedPevToken.token;
  }

  const res = await fetch(`${RHID_BASE}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      email: cfg.rhidEmail,
      password: cfg.rhidPassword,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    cachedPevToken = null;
    throw new Error(`Falha ao autenticar no RHiD PEV (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as { accessToken?: string };
  if (!json.accessToken) {
    throw new Error("RHiD PEV não retornou accessToken.");
  }

  cachedPevToken = {
    email: cfg.rhidEmail,
    token: json.accessToken,
    expiresAt: Date.now() + 20 * 60 * 1000,
  };
  return json.accessToken;
}

async function dedicatedRhidFetchJson<T>(
  cfg: PevRhidConfigInternal,
  pathWithQuery: string
): Promise<T> {
  let token = await loginDedicatedPevRhid(cfg, false);
  const attempt = async (t: string) =>
    fetch(`${RHID_BASE}${pathWithQuery}`, {
      headers: {
        Authorization: `Bearer ${t}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

  let res = await attempt(token);
  if (res.status === 401) {
    token = await loginDedicatedPevRhid(cfg, true);
    res = await attempt(token);
  }
  if (!res.ok) {
    throw new Error(`Erro na API RHiD PEV (${res.status}) em ${pathWithQuery}`);
  }
  const rawText = await res.text();
  let parsed: unknown = JSON.parse(rawText);
  if (typeof parsed === "string") {
    parsed = JSON.parse(parsed);
  }
  return parsed as T;
}

function parseDateIso(day: RawApuracaoDay): string {
  if (day.dateTimeStr && /^\d{8}$/.test(day.dateTimeStr)) {
    return `${day.dateTimeStr.slice(0, 4)}-${day.dateTimeStr.slice(
      4,
      6
    )}-${day.dateTimeStr.slice(6, 8)}`;
  }
  if (day.date && day.date.length >= 10) {
    return day.date.slice(0, 10);
  }
  return "";
}

function parseHoraToHhmm(item: RawAfdtItem): string {
  if (item.dateTime && item.dateTime.length >= 16) {
    return item.dateTime.slice(11, 16);
  }
  if (typeof item.hora === "number") {
    const h = Math.floor(item.hora / 100);
    const m = item.hora % 100;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  return "--:--";
}

function normalizeApuracaoDay(raw: RawApuracaoDay): RhidDayRecord {
  const allPunches: RhidPunch[] = (raw.listAfdtManutencao || [])
    .filter((m) => !m.oculto)
    .map((m) => {
      const reg = String(m._typeRegister || "O").toUpperCase();
      return {
        time: parseHoraToHhmm(m),
        dateTime: String(m.dateTime || ""),
        registerType: reg,
        isProjected: reg === "I",
        reason: m.reason ? String(m.reason) : null,
      };
    });

  const realPunches = allPunches.filter((p) => !p.isProjected);
  const projectedPunches = allPunches.filter((p) => p.isProjected);
  const scheduleLabel = (raw.strHorarioContratualSimples || "")
    .replace(/\r\n/g, " · ")
    .replace(/\n/g, " · ")
    .trim();

  return {
    date: parseDateIso(raw),
    scheduleLabel: scheduleLabel || "—",
    realPunches,
    projectedPunches,
    workedMinutes: Number(raw.totalHorasTrabalhadas || 0),
    lateEntryMinutes: Number(raw.atrasoEntrada || 0),
    absenceDelayMinutes: Number(raw.horasFaltaAtraso || 0),
    extraMinutes: Number(raw.horasExtrasCalculadas || 0),
    bhDailyMinutes: Number(raw.saldoBancoCredDeb || 0),
    bhAdjustmentMinutes: Number(raw.saldoBancoAjustado || 0),
    bhBalanceMinutes: Number(raw.saldoBancoFinalDia || 0),
    isDayOff: Boolean(raw.folga),
    isFullAbsence: Boolean(raw.faltaDiaInteiro),
    hasPending: Boolean(raw.possuiPendencias),
    alertTooltip: raw.toolTipAlert ? String(raw.toolTipAlert) : null,
  };
}

export async function fetchPevRhidPersons(
  cfg: PevRhidConfigInternal,
  forceRefresh = false
): Promise<RawRhidPerson[]> {
  const cacheKey =
    cfg.rhidMode === "dedicated" ? `ded:${cfg.rhidEmail}` : "same_env";
  if (
    !forceRefresh &&
    cachedPevPersons &&
    cachedPevPersons.cacheKey === cacheKey &&
    cachedPevPersons.expiresAt > Date.now()
  ) {
    return cachedPevPersons.list;
  }

  let list: RawRhidPerson[];
  if (cfg.rhidMode === "dedicated") {
    const data = await dedicatedRhidFetchJson<{ records?: RawRhidPerson[] }>(
      cfg,
      "/person"
    );
    const raw = Array.isArray(data?.records) ? data.records : [];
    list = raw
      .filter((p) => Number(p.status) === 1 && p.id && p.name)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  } else {
    list = await fetchRhidActivePersons();
  }

  cachedPevPersons = {
    cacheKey,
    list,
    expiresAt: Date.now() + 20 * 60 * 1000,
  };
  return list;
}

export async function fetchPevRhidApuracaoRange(
  cfg: PevRhidConfigInternal,
  personId: number,
  startDate: string,
  endDate: string
): Promise<RhidDayRecord[]> {
  if (cfg.rhidMode === "dedicated") {
    const qs = `/apuracao_ponto?dataIni=${encodeURIComponent(
      startDate
    )}&dataFinal=${encodeURIComponent(endDate)}&idPerson=${encodeURIComponent(
      String(personId)
    )}`;
    const rawList = await dedicatedRhidFetchJson<RawApuracaoDay[]>(cfg, qs);
    if (!Array.isArray(rawList)) return [];
    return rawList
      .map(normalizeApuracaoDay)
      .filter((d) => Boolean(d.date))
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  return fetchRhidApuracaoRange(personId, startDate, endDate);
}

export function matchPevMembersToRhid(
  members: PevMember[],
  persons: RawRhidPerson[]
): Map<string, RawRhidPerson | null> {
  const items = members.map((m) => ({
    key: m.id,
    name: (m.rhidPersonName || m.name || "").trim(),
  }));
  return matchOperatorsToRhidPersons(items, persons);
}

export { buildEmployeeSummary };
