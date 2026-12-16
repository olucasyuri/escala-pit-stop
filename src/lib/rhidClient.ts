import type {
  RhidDayRecord,
  RhidEmployeeSummary,
  RhidPunch,
} from "@/types/rhid";

const RHID_BASE = "https://www.rhid.com.br/v2/api.svc";

interface CachedToken {
  token: string;
  expiresAt: number;
}

let cachedRhidToken: CachedToken | null = null;

export interface RawRhidPerson {
  id: number;
  name: string;
  registration?: string | null;
  idDepartment?: number | null;
  status?: number;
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
  name?: string;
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

export function isRhidConfigured(): boolean {
  return Boolean(
    process.env.RHID_EMAIL?.trim() && process.env.RHID_PASSWORD?.trim()
  );
}

export function getSaoPauloTodayIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "12";
  const d = parts.find((p) => p.type === "day")?.value || "16";
  return `${y}-${m}-${d}`;
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

async function loginRhid(forceRefresh = false): Promise<string> {
  const email = process.env.RHID_EMAIL?.trim();
  const password = process.env.RHID_PASSWORD?.trim();
  if (!email || !password) {
    throw new Error(
      "Credenciais do RHiD (RHID_EMAIL / RHID_PASSWORD) não configuradas no servidor."
    );
  }

  if (
    !forceRefresh &&
    cachedRhidToken &&
    cachedRhidToken.expiresAt > Date.now()
  ) {
    return cachedRhidToken.token;
  }

  const res = await fetch(`${RHID_BASE}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
  });

  if (!res.ok) {
    cachedRhidToken = null;
    throw new Error(`Falha ao autenticar no RHiD (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as { accessToken?: string };
  if (!json.accessToken) {
    throw new Error("RHiD não retornou accessToken.");
  }

  cachedRhidToken = {
    token: json.accessToken,
    expiresAt: Date.now() + 20 * 60 * 1000, // 20 minutos
  };
  return json.accessToken;
}

async function rhidFetchJson<T>(pathWithQuery: string): Promise<T> {
  let token = await loginRhid(false);

  const attempt = async (t: string) =>
    fetch(`${RHID_BASE}${pathWithQuery}`, {
      headers: {
        Authorization: `Bearer ${t}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

  let res = await attempt(token);
  if (res.status === 401) {
    token = await loginRhid(true);
    res = await attempt(token);
  }

  if (!res.ok) {
    throw new Error(`Erro na API do RHiD (${res.status}) em ${pathWithQuery}`);
  }

  const rawText = await res.text();
  let parsed: unknown = JSON.parse(rawText);
  if (typeof parsed === "string") {
    parsed = JSON.parse(parsed);
  }
  return parsed as T;
}

export async function fetchRhidActivePersons(): Promise<RawRhidPerson[]> {
  const data = await rhidFetchJson<{ records?: RawRhidPerson[] }>("/person");
  const list = Array.isArray(data?.records) ? data.records : [];
  return list
    .filter((p) => Number(p.status) === 1 && p.id && p.name)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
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

export async function fetchRhidApuracaoRange(
  personId: number,
  startDate: string,
  endDate: string
): Promise<RhidDayRecord[]> {
  const qs = `/apuracao_ponto?dataIni=${encodeURIComponent(
    startDate
  )}&dataFinal=${encodeURIComponent(endDate)}&idPerson=${encodeURIComponent(
    String(personId)
  )}`;
  const rawList = await rhidFetchJson<RawApuracaoDay[]>(qs);
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map(normalizeApuracaoDay)
    .filter((d) => Boolean(d.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function buildEmployeeSummary(
  person: RawRhidPerson,
  days: RhidDayRecord[],
  selectedDate: string,
  todayIso: string
): RhidEmployeeSummary {
  const isTodaySelected = selectedDate === todayIso;
  const selectedDay =
    days.find((d) => d.date === selectedDate) || days[days.length - 1];

  // Se a data selecionada for HOJE, o saldo consolidado vem do último dia FECHADO (< hoje)
  // para não distorcer o Banco de Horas enquanto o colaborador ainda está no meio do expediente.
  const closedDays = days.filter((d) => d.date < todayIso);
  const consolidatedDay = isTodaySelected
    ? closedDays[closedDays.length - 1] || selectedDay
    : selectedDay;

  const realPunches = selectedDay?.realPunches || [];
  const punchesCount = realPunches.length;
  const firstPunch = punchesCount > 0 ? realPunches[0].time : null;
  const lastPunch = punchesCount > 0 ? realPunches[punchesCount - 1].time : null;
  const oddPunchesAlert = !isTodaySelected && punchesCount > 0 && punchesCount % 2 === 1;

  const isDayOff = Boolean(selectedDay?.isDayOff);
  const isFullAbsence =
    Boolean(selectedDay?.isFullAbsence) && !isTodaySelected && punchesCount === 0;
  const hasPending = Boolean(selectedDay?.hasPending) || oddPunchesAlert;
  const lateEntryMinutes = selectedDay?.lateEntryMinutes || 0;
  const absenceDelayMinutes = selectedDay?.absenceDelayMinutes || 0;

  let statusTag: RhidEmployeeSummary["statusTag"] = "sem_batida";
  if (isDayOff) {
    statusTag = "folga";
  } else if (hasPending) {
    statusTag = "pendencia";
  } else if (isFullAbsence) {
    statusTag = "falta";
  } else if (lateEntryMinutes > 5 || (!isTodaySelected && absenceDelayMinutes > 10)) {
    statusTag = "atraso";
  } else if (punchesCount > 0) {
    statusTag = isTodaySelected ? "trabalhando" : "concluido";
  } else {
    statusTag = "sem_batida";
  }

  return {
    id: person.id,
    name: person.name,
    registration: person.registration ? String(person.registration) : "",
    departmentId: person.idDepartment ?? null,
    selectedDate,
    isTodaySelected,
    scheduleLabel: selectedDay?.scheduleLabel || "—",
    realPunches,
    firstPunch,
    lastPunch,
    punchesCount,
    oddPunchesAlert,
    workedMinutes: selectedDay?.workedMinutes || 0,
    lateEntryMinutes,
    absenceDelayMinutes,
    extraMinutes: selectedDay?.extraMinutes || 0,
    bhConsolidatedMinutes: consolidatedDay?.bhBalanceMinutes || 0,
    bhConsolidatedDate: consolidatedDay?.date || selectedDate,
    bhLiveDayMinutes: selectedDay?.bhBalanceMinutes || 0,
    bhDailyCredDebMinutes:
      (isTodaySelected
        ? consolidatedDay?.bhDailyMinutes
        : selectedDay?.bhDailyMinutes) || 0,
    isDayOff,
    isFullAbsence,
    hasPending,
    alertTooltip: selectedDay?.alertTooltip || null,
    statusTag,
  };
}
