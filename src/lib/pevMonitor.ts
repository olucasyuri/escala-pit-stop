import type { SupabaseClient } from "@supabase/supabase-js";
import { getSaoPauloTodayIso, shiftIsoDate, type RawRhidPerson } from "@/lib/rhidClient";
import { loadSofthubsConfig, querySofthubs } from "@/lib/softhubsClient";
import { getBrtClockInfo } from "@/lib/workdeskTv";
import {
  buildEmployeeSummary,
  fetchPevRhidApuracaoRange,
  fetchPevRhidPersons,
  getPevRhidAvailability,
  loadPevRhidConfig,
  matchPevMembersToRhid,
  toPublicPevRhidConfig,
} from "@/lib/pevRhidClient";
import {
  PEV_REGIONS,
  type PevAbsence,
  type PevAbsenceType,
  type PevAgendaPeriod,
  type PevCollaboratorProduction,
  type PevDashboardResponse,
  type PevLiveStatus,
  type PevMember,
  type PevOcItem,
  type PevPointAuditFlag,
  type PevPointAuditRow,
  type PevPointDashboardResponse,
  type PevRegion,
  type PevRegionSummary,
  type PevRoleType,
  type PevStandbyQueue,
} from "@/types/pev";

interface RawPevOcRow {
  oc_id?: number | string | null;
  cliente?: string | null;
  uf?: string | null;
  cidade?: string | null;
  abertura_data?: string | null;
  abertura_hora?: string | null;
  encerramento?: string | null;
  abriu?: string | null;
  inicio?: string | null;
  termino?: string | null;
  fechou?: string | null;
  fechou_subsetor?: string | null;
  tipo_atendimento?: string | null;
  motivo?: string | null;
  solucao?: string | null;
}

interface RawPevMemberRow {
  id: string;
  name: string;
  agenda_name: string;
  region: string;
  role_type: string;
  scheduled_start: string;
  scheduled_end: string;
  rhid_person_name: string | null;
  active: boolean;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

interface RawPevAbsenceRow {
  id: string;
  member_id: string | null;
  member_name: string;
  region: string;
  type: string;
  start_date: string;
  end_date: string;
  announced_in_advance: boolean;
  reason: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_REGION_SET = new Set<string>(PEV_REGIONS);
const VALID_ROLE_SET = new Set<PevRoleType>([
  "EFETIVO",
  "ESTAGIARIO",
  "EXTERNO",
  "RETAGUARDA",
]);
const VALID_ABSENCE_SET = new Set<PevAbsenceType>([
  "ferias",
  "folga",
  "falta",
  "atestado",
  "licenca",
]);

function normKey(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeRegion(raw: string | null | undefined): PevRegion {
  const s = String(raw || "").trim();
  if (VALID_REGION_SET.has(s)) return s as PevRegion;
  const nk = normKey(s);
  if (nk.includes("cuiab") || nk.includes("varzea grande") || nk === "mt") {
    return "Cuiabá";
  }
  if (
    nk.includes("ipatinga") ||
    nk.includes("teofilo") ||
    nk.includes("otoni") ||
    nk === "mg"
  ) {
    return "Ipatinga / Teófilo Otoni";
  }
  if (nk.includes("sao luis") || nk.includes("ribamar") || nk === "ma") {
    return "São Luís";
  }
  if (nk.includes("ribeirao") || nk.includes("serrana") || nk === "sp") {
    return "Ribeirão Preto";
  }
  if (nk.includes("goiani") || nk === "go") {
    return "Goiânia";
  }
  if (nk.includes("arapiraca") || nk === "al") {
    return "Arapiraca";
  }
  return "Aracaju";
}

function normalizeRoleType(raw: string | null | undefined): PevRoleType {
  const up = String(raw || "EFETIVO")
    .trim()
    .toUpperCase() as PevRoleType;
  return VALID_ROLE_SET.has(up) ? up : "EFETIVO";
}

function normalizeAbsenceType(raw: string | null | undefined): PevAbsenceType {
  const low = String(raw || "folga")
    .trim()
    .toLowerCase() as PevAbsenceType;
  return VALID_ABSENCE_SET.has(low) ? low : "folga";
}

export function mapPevMemberRow(r: RawPevMemberRow): PevMember {
  return {
    id: r.id,
    name: r.name,
    agendaName: r.agenda_name,
    region: normalizeRegion(r.region),
    roleType: normalizeRoleType(r.role_type),
    scheduledStart: (r.scheduled_start || "08:00").slice(0, 5),
    scheduledEnd: (r.scheduled_end || "18:00").slice(0, 5),
    rhidPersonName: r.rhid_person_name || null,
    active: Boolean(r.active),
    notes: r.notes || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function mapPevAbsenceRow(r: RawPevAbsenceRow): PevAbsence {
  return {
    id: r.id,
    memberId: r.member_id || null,
    memberName: r.member_name,
    region: normalizeRegion(r.region),
    type: normalizeAbsenceType(r.type),
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date).slice(0, 10),
    announcedInAdvance: Boolean(r.announced_in_advance),
    reason: r.reason || null,
    notes: r.notes || null,
    createdBy: r.created_by || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function loadPevMembers(
  supabase: SupabaseClient,
  onlyActive = false
): Promise<PevMember[]> {
  let query = supabase
    .from("pev_members")
    .select("*")
    .order("region", { ascending: true })
    .order("name", { ascending: true });
  if (onlyActive) {
    query = query.eq("active", true);
  }
  const res = await query;
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as RawPevMemberRow[]).map(mapPevMemberRow);
}

export async function loadPevAbsences(
  supabase: SupabaseClient,
  options: { activeOnDate?: string; monthIso?: string } = {}
): Promise<PevAbsence[]> {
  let query = supabase
    .from("pev_absences")
    .select("*")
    .order("start_date", { ascending: false });

  if (options.activeOnDate && /^\d{4}-\d{2}-\d{2}$/.test(options.activeOnDate)) {
    query = query
      .lte("start_date", options.activeOnDate)
      .gte("end_date", options.activeOnDate);
  } else if (options.monthIso && /^\d{4}-\d{2}$/.test(options.monthIso)) {
    const startMonth = `${options.monthIso}-01`;
    const [y, m] = options.monthIso.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const endMonth = `${options.monthIso}-${String(lastDay).padStart(2, "0")}`;
    query = query.lte("start_date", endMonth).gte("end_date", startMonth);
  }

  const res = await query;
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as RawPevAbsenceRow[]).map(mapPevAbsenceRow);
}

export function isPresencialOc(
  motivo: string | null | undefined,
  solucao: string | null | undefined
): boolean {
  const m = String(motivo || "")
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  const s = String(solucao || "")
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  if (m.includes("PRESENCIAL") || s.includes("VISITA PRESENCIAL")) {
    return true;
  }
  if (m.startsWith("VIAGEM:") || m.startsWith("VIAGEM ") || m.startsWith("VISITA PRESENCIAL")) {
    return true;
  }
  return false;
}

export function isScheduledTimeOc(
  motivo: string | null | undefined,
  tipo: string | null | undefined
): boolean {
  const t = String(tipo || "").trim().toUpperCase();
  if (t === "TREINAMENTO") return true;
  const m = String(motivo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (m.includes("agendad") || m.includes("horario marcado")) {
    return true;
  }
  if (/\bas\s+\d{1,2}[:h]\d{0,2}\b/.test(m)) {
    return true;
  }
  return false;
}

function isStandbyQueueName(name: string): boolean {
  const nk = normKey(name);
  return nk.includes("stand by") || nk.includes("standby") || nk.includes("fila ");
}

function isIgnoredPevOwner(name: string): boolean {
  const nk = normKey(name);
  return nk === "desativado" || nk.startsWith("desativado");
}

function cleanMotivoTitle(raw: string | null | undefined): string {
  const lines = String(raw || "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return "Motivo não informado";
  let first = lines[0].replace(/\s+/g, " ").trim();
  if (first.length > 130) first = `${first.slice(0, 127).trim()}...`;
  return first;
}

function cleanSolucaoSnippet(raw: string | null | undefined): string {
  const clean = String(raw || "")
    .replace(/\r/g, " ")
    .replace(/\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length > 180) return `${clean.slice(0, 177).trim()}...`;
  return clean;
}

function extractHHMM(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  const match = s.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function hhmmToMin(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function extractWorkedTimeInRange(
  r: RawPevOcRow,
  startDate: string,
  endDate: string
): string | null {
  const encDate = String(r.encerramento || "").slice(0, 10);
  const openDate = String(r.abertura_data || "").slice(0, 10);
  const inicioHH = extractHHMM(r.inicio);
  const terminoHH = extractHHMM(r.termino);
  const openHH = extractHHMM(r.abertura_hora);
  const inRange = (d: string) => Boolean(d && d >= startDate && d <= endDate);

  // 1) OC iniciada ou finalizada no período (mesmo que tenha sido aberta em dias anteriores)
  if (inRange(encDate) && (inicioHH || terminoHH)) {
    return inicioHH || terminoHH;
  }
  // 2) OC aberta no período e já iniciada/finalizada
  if (inRange(openDate) && (inicioHH || terminoHH)) {
    return inicioHH || terminoHH;
  }
  // 3) OC aberta pelo próprio técnico no período
  const abriuKey = normKey(r.abriu);
  const fechouKey = normKey(r.fechou);
  if (inRange(openDate) && abriuKey && abriuKey === fechouKey && openHH) {
    return openHH;
  }
  // Caso contrário, é apenas uma OC agendada/na fila sem início registrado no período
  return null;
}

function inferRegionFromCityUf(cityUfPairs: Array<{ cidade: string; uf: string }>): PevRegion {
  const counts = new Map<PevRegion, number>();
  for (const p of cityUfPairs) {
    const uf = String(p.uf || "").trim().toUpperCase();
    const cid = normKey(p.cidade);
    let reg: PevRegion | null = null;
    if (uf === "MT" || cid.includes("cuiab") || cid.includes("varzea grande")) reg = "Cuiabá";
    else if (uf === "MG" || cid.includes("ipatinga") || cid.includes("teofilo")) reg = "Ipatinga / Teófilo Otoni";
    else if (uf === "MA" || cid.includes("sao luis") || cid.includes("ribamar")) reg = "São Luís";
    else if (uf === "SP" || cid.includes("ribeirao")) reg = "Ribeirão Preto";
    else if (uf === "GO" || cid.includes("goiani")) reg = "Goiânia";
    else if (uf === "AL" || cid.includes("arapiraca")) reg = "Arapiraca";
    else if (uf === "SE" || cid.includes("aracaju")) reg = "Aracaju";
    if (reg) counts.set(reg, (counts.get(reg) || 0) + 1);
  }
  let best: PevRegion = "Aracaju";
  let bestCount = -1;
  for (const [r, c] of Array.from(counts.entries())) {
    if (c > bestCount) {
      best = r;
      bestCount = c;
    }
  }
  return best;
}

function resolvePeriodRange(
  period: PevAgendaPeriod,
  dateIsoParam?: string
): { startDate: string; endDate: string; todayIso: string } {
  const todayIso = getSaoPauloTodayIso();
  if (period === "date" && dateIsoParam && /^\d{4}-\d{2}-\d{2}$/.test(dateIsoParam)) {
    return { startDate: dateIsoParam, endDate: dateIsoParam, todayIso };
  }
  if (period === "yesterday") {
    const y = shiftIsoDate(todayIso, -1);
    return { startDate: y, endDate: y, todayIso };
  }
  if (period === "7d") {
    return { startDate: shiftIsoDate(todayIso, -6), endDate: todayIso, todayIso };
  }
  if (period === "month") {
    return { startDate: `${todayIso.slice(0, 7)}-01`, endDate: todayIso, todayIso };
  }
  return { startDate: todayIso, endDate: todayIso, todayIso };
}

function mapOcRow(raw: RawPevOcRow): PevOcItem {
  const motivoFull = String(raw.motivo || "").trim();
  const solucaoFull = String(raw.solucao || "").trim();
  const termino = String(raw.termino || "").trim();
  const tipo = String(raw.tipo_atendimento || "PEV").trim().toUpperCase();
  const cityUf = [String(raw.cidade || "").trim(), String(raw.uf || "").trim()]
    .filter(Boolean)
    .join("/");

  return {
    ocId: raw.oc_id ? Number(raw.oc_id) : null,
    clientName: String(raw.cliente || "Cliente não informado").trim(),
    cityUf,
    openDate: String(raw.abertura_data || "").slice(0, 10),
    openTimeHHMM: extractHHMM(raw.abertura_hora) || "--:--",
    startHHMM: extractHHMM(raw.inicio) || "--:--",
    endHHMM: extractHHMM(termino) || "",
    isOpen: !termino,
    isPresencial: isPresencialOc(motivoFull, solucaoFull),
    isScheduled: isScheduledTimeOc(motivoFull, tipo),
    subsetor: String(raw.fechou_subsetor || "").trim().toUpperCase(),
    tipo,
    owner: String(raw.fechou || "Sem responsável").trim(),
    motivoTitle: cleanMotivoTitle(motivoFull),
    motivoFull,
    solucaoSnippet: cleanSolucaoSnippet(solucaoFull),
  };
}

const AGENDA_CACHE_TTL_MS = 90_000;
const agendaCache = new Map<
  string,
  { fetchedAt: number; data: PevDashboardResponse }
>();

const pointCache = new Map<
  string,
  { fetchedAt: number; data: PevPointDashboardResponse }
>();

export async function fetchRawPevPeriodAndOpenOcs(
  supabase: SupabaseClient,
  startDate: string,
  endDate: string,
  todayIso: string
): Promise<{ periodRows: RawPevOcRow[]; openRows: RawPevOcRow[]; warning: string | null }> {
  const cfg = await loadSofthubsConfig(supabase);
  if (!cfg.enabled || !cfg.username || !cfg.password) {
    return {
      periodRows: [],
      openRows: [],
      warning: "Integração Softhubs desativada — configure as credenciais na aba Agenda & OCs.",
    };
  }

  const nextDate = shiftIsoDate(endDate, 1);
  const openSince = shiftIsoDate(todayIso, -30);

  let warning: string | null = null;
  let periodRows: RawPevOcRow[] = [];
  let openRows: RawPevOcRow[] = [];

  const [periodRes, openRes] = await Promise.allSettled([
    querySofthubs<RawPevOcRow>(cfg, {
      entity: "vw_innovation_incidentes_2",
      where: `fechou_setor = 'PEV' AND ((encerramento >= '${startDate}T00:00:00' AND encerramento < '${nextDate}T00:00:00') OR (abertura_data >= '${startDate}T00:00:00' AND abertura_data < '${nextDate}T00:00:00'))`,
      perPage: 500,
      maxPages: 4,
      timeoutMs: 22000,
      maxRetries: 3,
    }),
    querySofthubs<RawPevOcRow>(cfg, {
      entity: "vw_innovation_incidentes_2",
      where: `fechou_setor = 'PEV' AND abertura_data >= '${openSince}T00:00:00' AND termino IS NULL`,
      perPage: 500,
      maxPages: 2,
      timeoutMs: 22000,
      maxRetries: 2,
    }),
  ]);

  if (periodRes.status === "fulfilled") {
    periodRows = periodRes.value;
  } else {
    warning = `Softhubs (período PEV): ${periodRes.reason instanceof Error ? periodRes.reason.message : "oscilação temporária."}`;
  }
  if (openRes.status === "fulfilled") {
    openRows = openRes.value;
  } else {
    warning = warning
      ? `${warning} | Abertas PEV indisponíveis agora.`
      : `Softhubs (OCs abertas PEV): ${openRes.reason instanceof Error ? openRes.reason.message : "oscilação temporária."}`;
  }

  return { periodRows, openRows, warning };
}

function findActiveAbsenceForMember(
  member: { id?: string | null; name: string; agendaName: string },
  absences: PevAbsence[]
): PevAbsence | null {
  if (member.id) {
    const byId = absences.find((a) => a.memberId === member.id);
    if (byId) return byId;
  }
  const n1 = normKey(member.name);
  const n2 = normKey(member.agendaName);
  return (
    absences.find((a) => {
      const ak = normKey(a.memberName);
      return ak && (ak === n1 || ak === n2 || ak.includes(n1) || n1.includes(ak));
    }) || null
  );
}

export async function buildPevAgendaDashboard(
  supabase: SupabaseClient,
  options: {
    period?: PevAgendaPeriod;
    dateIso?: string;
    region?: string;
    forceRefresh?: boolean;
  } = {}
): Promise<PevDashboardResponse> {
  const period: PevAgendaPeriod = options.period || "today";
  const selectedRegion = (options.region || "all").trim();
  const { startDate, endDate, todayIso } = resolvePeriodRange(
    period,
    options.dateIso
  );

  const cacheKey = `${period}:${startDate}:${endDate}:${selectedRegion}`;
  const cached = agendaCache.get(cacheKey);
  if (
    !options.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < AGENDA_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  const refAbsenceDate = endDate;
  const [members, activeAbsences, ocData] = await Promise.all([
    loadPevMembers(supabase, false),
    loadPevAbsences(supabase, { activeOnDate: refAbsenceDate }),
    fetchRawPevPeriodAndOpenOcs(supabase, startDate, endDate, todayIso),
  ]);

  const activeMembers = members.filter((m) => m.active);
  const memberByAgendaKey = new Map<string, PevMember>();
  for (const m of members) {
    memberByAgendaKey.set(normKey(m.agendaName), m);
    memberByAgendaKey.set(normKey(m.name), m);
  }

  // Deduplica OCs entre periodRows e openRows
  const seenPeriodOcIds = new Set<number>();
  const periodByOwner = new Map<string, { display: string; rows: RawPevOcRow[] }>();
  const openByOwner = new Map<string, { display: string; rows: RawPevOcRow[] }>();
  const seenOpenOcIds = new Set<number>();

  for (const r of ocData.periodRows) {
    const ocId = Number(r.oc_id ?? 0);
    if (ocId && seenPeriodOcIds.has(ocId)) continue;
    if (ocId) seenPeriodOcIds.add(ocId);
    const owner = String(r.fechou || "Sem responsável").trim();
    const ok = normKey(owner);
    const entry = periodByOwner.get(ok) || { display: owner, rows: [] };
    entry.rows.push(r);
    periodByOwner.set(ok, entry);
  }

  for (const r of ocData.openRows) {
    const ocId = Number(r.oc_id ?? 0);
    if (ocId && seenOpenOcIds.has(ocId)) continue;
    if (ocId) seenOpenOcIds.add(ocId);
    const owner = String(r.fechou || "Sem responsável").trim();
    const ok = normKey(owner);
    const entry = openByOwner.get(ok) || { display: owner, rows: [] };
    entry.rows.push(r);
    openByOwner.set(ok, entry);
  }

  const allCollabMap = new Map<string, PevCollaboratorProduction>();
  const standbyQueues: PevStandbyQueue[] = [];

  const buildProdFromRows = (
    base: {
      memberId: string | null;
      name: string;
      agendaName: string;
      region: PevRegion;
      roleType: PevRoleType;
      scheduledStart: string;
      scheduledEnd: string;
      rhidPersonName: string | null;
      isRegistered: boolean;
    },
    pRows: RawPevOcRow[],
    oRows: RawPevOcRow[]
  ): PevCollaboratorProduction => {
    const mergedMap = new Map<string, PevOcItem>();
    const dedupPeriodRows: RawPevOcRow[] = [];
    const seenLocalOcIds = new Set<number>();
    for (const r of pRows) {
      const ocId = Number(r.oc_id ?? 0);
      if (ocId && seenLocalOcIds.has(ocId)) continue;
      if (ocId) seenLocalOcIds.add(ocId);
      dedupPeriodRows.push(r);
      const item = mapOcRow(r);
      const k = item.ocId ? `id:${item.ocId}` : `${item.openDate}:${item.openTimeHHMM}:${item.clientName}`;
      mergedMap.set(k, item);
    }
    const openOnlyCountIds = new Set<number>();
    for (const r of oRows) {
      const item = mapOcRow(r);
      if (item.ocId) openOnlyCountIds.add(item.ocId);
      const k = item.ocId ? `id:${item.ocId}` : `${item.openDate}:${item.openTimeHHMM}:${item.clientName}`;
      if (!mergedMap.has(k)) {
        // Mantém contagem de OCs abertas antigas visível dentro do expansor
        mergedMap.set(k, item);
      }
    }

    const workedEntries = dedupPeriodRows
      .map((r) => ({ r, time: extractWorkedTimeInRange(r, startDate, endDate) }))
      .filter((x): x is { r: RawPevOcRow; time: string } => x.time !== null);
    const periodItems = workedEntries.map((x) => mapOcRow(x.r));
    const allItems = Array.from(mergedMap.values()).sort((a, b) => {
      if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
      const dCmp = b.openDate.localeCompare(a.openDate);
      if (dCmp !== 0) return dCmp;
      return b.openTimeHHMM.localeCompare(a.openTimeHHMM);
    });

    const openPeriodCount = dedupPeriodRows.filter((r) => !String(r.termino || "").trim()).length;
    const totalOcs = periodItems.length;
    const closedOcs = periodItems.filter((i) => !i.isOpen).length;
    const openOcs = Math.max(
      openPeriodCount,
      openOnlyCountIds.size || oRows.length
    );
    const remotoCount = periodItems.filter((i) => !i.isPresencial).length;
    const presencialCount = periodItems.filter((i) => i.isPresencial).length;
    const scheduledCount = periodItems.filter((i) => i.isScheduled).length;

    const times = workedEntries
      .map((x) => x.time)
      .sort();

    const firstActivityHHMM = times[0] || null;
    const lastActivityHHMM = times[times.length - 1] || null;

    const absence = findActiveAbsenceForMember(
      { id: base.memberId, name: base.name, agendaName: base.agendaName },
      activeAbsences
    );

    let liveStatus: PevLiveStatus = "sem_producao";
    if (absence) {
      liveStatus = "off";
    } else if (periodItems.some((i) => i.isOpen && i.isPresencial) || (presencialCount > 0 && presencialCount >= remotoCount)) {
      liveStatus = "presencial";
    } else if (totalOcs > 0) {
      liveStatus = "remoto";
    }

    return {
      ...base,
      liveStatus,
      activeAbsence: absence,
      totalOcs,
      closedOcs,
      openOcs,
      remotoCount,
      presencialCount,
      scheduledCount,
      firstActivityHHMM,
      lastActivityHHMM,
      ocs: allItems.slice(0, 60),
    };
  };

  // 1) Todos os membros ativos cadastrados
  for (const m of activeMembers) {
    const mk = normKey(m.agendaName);
    const pRows = periodByOwner.get(mk)?.rows || [];
    const oRows = openByOwner.get(mk)?.rows || [];
    allCollabMap.set(
      mk,
      buildProdFromRows(
        {
          memberId: m.id,
          name: m.name,
          agendaName: m.agendaName,
          region: m.region,
          roleType: m.roleType,
          scheduledStart: m.scheduledStart,
          scheduledEnd: m.scheduledEnd,
          rhidPersonName: m.rhidPersonName,
          isRegistered: true,
        },
        pRows,
        oRows
      )
    );
  }

  // 2) Colaboradores/filas vindos da Agenda mas não cadastrados
  const allOwnerKeys = new Set<string>([
    ...Array.from(periodByOwner.keys()),
    ...Array.from(openByOwner.keys()),
  ]);

  for (const ok of Array.from(allOwnerKeys)) {
    if (!ok || allCollabMap.has(ok) || memberByAgendaKey.has(ok)) continue;
    const displayName =
      periodByOwner.get(ok)?.display || openByOwner.get(ok)?.display || ok;
    if (isIgnoredPevOwner(displayName)) continue;
    const pRows = periodByOwner.get(ok)?.rows || [];
    const oRows = openByOwner.get(ok)?.rows || [];
    const combinedCities = [...pRows, ...oRows].map((r) => ({
      cidade: String(r.cidade || ""),
      uf: String(r.uf || ""),
    }));
    const inferredRegion = inferRegionFromCityUf(combinedCities);

    if (isStandbyQueueName(displayName)) {
      const items = [...oRows, ...pRows]
        .map(mapOcRow)
        .filter((item, idx, arr) => {
          if (!item.ocId) return true;
          return arr.findIndex((x) => x.ocId === item.ocId) === idx;
        });
      standbyQueues.push({
        name: displayName,
        region: inferredRegion,
        openOcs: oRows.length,
        totalOcs: pRows.length,
        ocs: items.slice(0, 40),
      });
      continue;
    }

    if (pRows.length === 0 && oRows.length === 0) continue;

    allCollabMap.set(
      ok,
      buildProdFromRows(
        {
          memberId: null,
          name: displayName,
          agendaName: displayName,
          region: inferredRegion,
          roleType: "EFETIVO",
          scheduledStart: "08:00",
          scheduledEnd: "18:00",
          rhidPersonName: null,
          isRegistered: false,
        },
        pRows,
        oRows
      )
    );
  }

  const allCollabs = Array.from(allCollabMap.values());

  // Resumo sempre calculado sobre as 7 regiões
  const regions: PevRegionSummary[] = PEV_REGIONS.map((region) => {
    const rCollabs = allCollabs.filter((c) => c.region === region);
    const totalOcs = rCollabs.reduce((a, c) => a + c.totalOcs, 0);
    const closedOcs = rCollabs.reduce((a, c) => a + c.closedOcs, 0);
    const openOcs = rCollabs.reduce((a, c) => a + c.openOcs, 0);
    const remotoCount = rCollabs.reduce((a, c) => a + c.remotoCount, 0);
    const presencialCount = rCollabs.reduce((a, c) => a + c.presencialCount, 0);
    const scheduledCount = rCollabs.reduce((a, c) => a + c.scheduledCount, 0);
    return {
      region,
      collaboratorsCount: rCollabs.length,
      activeTodayCount: rCollabs.filter((c) => c.totalOcs > 0 && c.liveStatus !== "off").length,
      offTodayCount: rCollabs.filter((c) => c.liveStatus === "off").length,
      totalOcs,
      closedOcs,
      openOcs,
      remotoCount,
      presencialCount,
      scheduledCount,
      presencialPct: totalOcs > 0 ? Math.round((presencialCount / totalOcs) * 100) : 0,
    };
  });

  const filteredCollabs = allCollabs
    .filter((c) => selectedRegion === "all" || c.region === selectedRegion)
    .sort((a, b) => {
      const aAlert = a.liveStatus === "off" && a.openOcs > 0 ? 1 : 0;
      const bAlert = b.liveStatus === "off" && b.openOcs > 0 ? 1 : 0;
      if (aAlert !== bAlert) return bAlert - aAlert;
      if (b.totalOcs !== a.totalOcs) return b.totalOcs - a.totalOcs;
      if (b.openOcs !== a.openOcs) return b.openOcs - a.openOcs;
      return a.name.localeCompare(b.name, "pt-BR");
    });

  const filteredStandby = standbyQueues
    .filter((q) => selectedRegion === "all" || q.region === selectedRegion)
    .sort((a, b) => b.openOcs - a.openOcs);

  const offWithOpenOcsAlerts = allCollabs
    .filter((c) => c.liveStatus === "off" && c.openOcs > 0 && c.activeAbsence)
    .map((c) => ({
      memberName: c.name,
      region: c.region,
      absenceType: c.activeAbsence!.type,
      announcedInAdvance: c.activeAbsence!.announcedInAdvance,
      openOcs: c.openOcs,
    }));

  const totalOcs = filteredCollabs.reduce((a, c) => a + c.totalOcs, 0);
  const presencialCount = filteredCollabs.reduce((a, c) => a + c.presencialCount, 0);

  const response: PevDashboardResponse = {
    period,
    startDate,
    endDate,
    todayIso,
    selectedRegion,
    syncedAt: new Date().toISOString(),
    warning: ocData.warning,
    kpis: {
      totalOcs,
      closedOcs: filteredCollabs.reduce((a, c) => a + c.closedOcs, 0),
      openOcs: filteredCollabs.reduce((a, c) => a + c.openOcs, 0),
      presencialCount,
      remotoCount: filteredCollabs.reduce((a, c) => a + c.remotoCount, 0),
      scheduledCount: filteredCollabs.reduce((a, c) => a + c.scheduledCount, 0),
      presencialPct: totalOcs > 0 ? Math.round((presencialCount / totalOcs) * 100) : 0,
      offTodayCount: filteredCollabs.filter((c) => c.liveStatus === "off").length,
      offWithOpenOcsCount: offWithOpenOcsAlerts.filter(
        (a) => selectedRegion === "all" || a.region === selectedRegion
      ).length,
      activeCollaborators: filteredCollabs.filter((c) => c.totalOcs > 0).length,
      registeredCollaborators: activeMembers.filter(
        (m) => selectedRegion === "all" || m.region === selectedRegion
      ).length,
    },
    regions,
    collaborators: filteredCollabs,
    standbyQueues: filteredStandby,
    offWithOpenOcsAlerts,
    members,
  };

  if (!ocData.warning) {
    agendaCache.set(cacheKey, { fetchedAt: Date.now(), data: response });
  }
  return response;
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

function computeMaxIdleBetweenOcs(
  timeStrings: string[],
  lunchStartMin: number,
  lunchEndMin: number
): number | null {
  const times = timeStrings
    .map((t) => hhmmToMin(t))
    .filter((m): m is number => m !== null)
    .sort((a, b) => a - b);
  if (times.length < 2) return null;

  let maxGap = 0;
  for (let i = 1; i < times.length; i++) {
    const prev = times[i - 1];
    const curr = times[i];
    if (curr <= prev) continue;
    // Desconta sobreposição com janela de almoço
    const overlapStart = Math.max(prev, lunchStartMin);
    const overlapEnd = Math.min(curr, lunchEndMin);
    const lunchOverlap = overlapEnd > overlapStart ? overlapEnd - overlapStart : 0;
    const effectiveGap = Math.max(0, curr - prev - lunchOverlap);
    if (effectiveGap > maxGap) maxGap = effectiveGap;
  }
  return maxGap > 0 ? maxGap : null;
}

export async function buildPevPointAuditDashboard(
  supabase: SupabaseClient,
  options: {
    dateIso?: string;
    region?: string;
    forceRefresh?: boolean;
  } = {}
): Promise<PevPointDashboardResponse> {
  const todayIso = getSaoPauloTodayIso();
  const dateIso =
    options.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.dateIso)
      ? options.dateIso
      : todayIso;
  const selectedRegion = (options.region || "all").trim();
  const isToday = dateIso === todayIso;
  const clock = getBrtClockInfo();
  const nowMin = clock.hour * 60 + clock.minute;

  const cacheKey = `${dateIso}:${selectedRegion}`;
  const cached = pointCache.get(cacheKey);
  if (
    !options.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < AGENDA_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  const [cfg, members, activeAbsences, ocData] = await Promise.all([
    loadPevRhidConfig(supabase),
    loadPevMembers(supabase, true),
    loadPevAbsences(supabase, { activeOnDate: dateIso }),
    fetchRawPevPeriodAndOpenOcs(supabase, dateIso, dateIso, todayIso),
  ]);

  const avail = getPevRhidAvailability(cfg);
  let connectionStatus: PevPointDashboardResponse["connectionStatus"] = avail.status;
  let connectionMessage = avail.message;
  let rhidPersons: RawRhidPerson[] = [];
  let warning: string | null = ocData.warning;

  if (avail.ready) {
    try {
      rhidPersons = await fetchPevRhidPersons(cfg, Boolean(options.forceRefresh));
    } catch (err) {
      connectionStatus = "error";
      connectionMessage =
        err instanceof Error
          ? err.message
          : "Erro ao conectar na API do RHiD para os PEVs.";
      warning = warning ? `${warning} | ${connectionMessage}` : connectionMessage;
    }
  }

  const filteredMembers = members.filter(
    (m) => selectedRegion === "all" || m.region === selectedRegion
  );
  const rhidMatchMap = matchPevMembersToRhid(filteredMembers, rhidPersons);
  const rangeStart = shiftIsoDate(dateIso, -2);

  // Agrupa OCs efetivamente iniciadas/fechadas no dia (inclui abertas em dias anteriores e iniciadas hoje)
  const workedOcsByOwner = new Map<string, Array<{ item: PevOcItem; time: string }>>();
  const openIdsByOwner = new Map<string, Set<string>>();
  const seenPeriodIds = new Set<number>();

  const registerOpenId = (ownerKey: string, r: RawPevOcRow) => {
    const ocId = Number(r.oc_id ?? 0);
    const key = ocId
      ? `id:${ocId}`
      : `${String(r.abertura_data || "").slice(0, 10)}:${String(r.abertura_hora || "")}:${String(r.cliente || "")}`;
    const set = openIdsByOwner.get(ownerKey) || new Set<string>();
    set.add(key);
    openIdsByOwner.set(ownerKey, set);
  };

  for (const r of ocData.periodRows) {
    const ocId = Number(r.oc_id ?? 0);
    if (ocId && seenPeriodIds.has(ocId)) continue;
    if (ocId) seenPeriodIds.add(ocId);
    const ok = normKey(String(r.fechou || ""));
    if (!ok) continue;
    if (!String(r.termino || "").trim()) {
      registerOpenId(ok, r);
    }
    const workedHHMM = extractWorkedTimeInRange(r, dateIso, dateIso);
    if (!workedHHMM) continue;
    const list = workedOcsByOwner.get(ok) || [];
    list.push({ item: mapOcRow(r), time: workedHHMM });
    workedOcsByOwner.set(ok, list);
  }
  for (const r of ocData.openRows) {
    const ok = normKey(String(r.fechou || ""));
    if (!ok) continue;
    registerOpenId(ok, r);
  }

  const rows: PevPointAuditRow[] = await mapWithConcurrency(
    filteredMembers,
    6,
    async (member) => {
      const absence = findActiveAbsenceForMember(member, activeAbsences);
      const matchedPerson = rhidMatchMap.get(member.id) || null;
      let rhidSummary = null;

      if (matchedPerson && connectionStatus === "connected") {
        try {
          const days = await fetchPevRhidApuracaoRange(
            cfg,
            matchedPerson.id,
            rangeStart,
            dateIso
          );
          rhidSummary = buildEmployeeSummary(matchedPerson, days, dateIso, todayIso);
        } catch {
          rhidSummary = buildEmployeeSummary(matchedPerson, [], dateIso, todayIso);
        }
      }

      const ownerKey = normKey(member.agendaName);
      const sortedByStart = [...(workedOcsByOwner.get(ownerKey) || [])].sort(
        (a, b) => a.time.localeCompare(b.time)
      );
      const items = sortedByStart.map((x) => x.item);

      const firstEntry = sortedByStart[0] || null;
      const lastEntry = sortedByStart[sortedByStart.length - 1] || null;
      const firstAgendaHHMM = firstEntry?.time || null;
      const lastAgendaHHMM = lastEntry?.time || null;
      const firstOcIsPresencial = Boolean(firstEntry?.item.isPresencial);

      const remotoCount = items.filter((i) => !i.isPresencial).length;
      const presencialCount = items.filter((i) => i.isPresencial).length;
      const openOcsToday = openIdsByOwner.get(ownerKey)?.size || 0;

      // Almoço vindo das batidas (2ª -> 3ª batida) ou fallback 12:00-14:00
      const punches = rhidSummary?.realPunches || [];
      const lunchStartMin =
        punches.length >= 3 ? (hhmmToMin(punches[1].time) ?? 12 * 60) : 12 * 60;
      const lunchEndMin =
        punches.length >= 3 ? (hhmmToMin(punches[2].time) ?? 14 * 60) : 14 * 60;
      const maxIdleBetweenOcsMin = computeMaxIdleBetweenOcs(
        sortedByStart.map((x) => x.time),
        lunchStartMin,
        lunchEndMin
      );

      const firstPunchMin = hhmmToMin(rhidSummary?.firstPunch);
      const firstAgendaMin = hhmmToMin(firstAgendaHHMM);
      let gapPunchToFirstOcMin: number | null = null;
      let flag: PevPointAuditFlag = "ok";
      let flagLabel = "Regular";

      if (absence) {
        flag = "off";
        flagLabel =
          absence.type === "ferias"
            ? "Férias"
            : absence.type === "folga"
              ? "Folga"
              : absence.type === "falta"
                ? "Falta"
                : absence.type === "atestado"
                  ? "Atestado"
                  : "Licença";
      } else if (!matchedPerson || connectionStatus !== "connected") {
        flag = "rhid_pending";
        flagLabel =
          connectionStatus === "pending_credentials" || connectionStatus === "disabled"
            ? "Aguardando RHiD PEV"
            : "Sem vínculo RHiD";
      } else if (firstPunchMin === null) {
        flag = "no_punch";
        flagLabel = "Sem batida";
      } else if (firstAgendaMin !== null) {
        gapPunchToFirstOcMin = Math.max(0, firstAgendaMin - firstPunchMin);
        if (gapPunchToFirstOcMin > cfg.firstResponseGapMin) {
          if (firstOcIsPresencial) {
            flag = "presencial_start";
            flagLabel = `Externa (+${gapPunchToFirstOcMin}m)`;
          } else {
            flag = "slow_start";
            flagLabel = `🚨 +${gapPunchToFirstOcMin}m pós-ponto`;
          }
        } else if (
          maxIdleBetweenOcsMin !== null &&
          maxIdleBetweenOcsMin > cfg.idleGapBetweenOcsMin
        ) {
          flag = "idle_between_ocs";
          flagLabel = `Gap ${maxIdleBetweenOcsMin}m entre OCs`;
        } else {
          flag = "ok";
          flagLabel = `OK (${gapPunchToFirstOcMin}m)`;
        }
      } else {
        // Bateu ponto, mas 0 OCs até agora
        const elapsedSincePunch = isToday ? Math.max(0, nowMin - firstPunchMin) : null;
        gapPunchToFirstOcMin = elapsedSincePunch;
        if (isToday && elapsedSincePunch !== null && elapsedSincePunch > cfg.firstResponseGapMin) {
          flag = "no_activity_after_punch";
          flagLabel = `🚨 ${elapsedSincePunch}m sem 1ª OC`;
        } else if (!isToday) {
          flag = "no_activity_after_punch";
          flagLabel = "Bateu ponto, 0 OCs";
        } else {
          flag = "ok";
          flagLabel = "Aguardando 1ª OC";
        }
      }

      return {
        memberId: member.id,
        name: member.name,
        agendaName: member.agendaName,
        region: member.region,
        roleType: member.roleType,
        scheduledStart: member.scheduledStart,
        scheduledEnd: member.scheduledEnd,
        rhidPersonId: matchedPerson?.id ?? null,
        rhidPersonName: matchedPerson?.name ?? member.rhidPersonName,
        rhidSummary,
        activeAbsence: absence,
        firstAgendaHHMM,
        lastAgendaHHMM,
        firstOcIsPresencial,
        totalOcsToday: items.length,
        openOcsToday,
        remotoCount,
        presencialCount,
        gapPunchToFirstOcMin,
        maxIdleBetweenOcsMin,
        flag,
        flagLabel,
      };
    }
  );

  // Ordena alertas críticos primeiro (slow_start / no_activity_after_punch)
  const flagOrder: Record<PevPointAuditFlag, number> = {
    no_activity_after_punch: 0,
    slow_start: 1,
    idle_between_ocs: 2,
    presencial_start: 3,
    no_punch: 4,
    ok: 5,
    rhid_pending: 6,
    off: 7,
  };
  rows.sort((a, b) => {
    if (flagOrder[a.flag] !== flagOrder[b.flag]) {
      return flagOrder[a.flag] - flagOrder[b.flag];
    }
    return (b.gapPunchToFirstOcMin ?? -1) - (a.gapPunchToFirstOcMin ?? -1);
  });

  const response: PevPointDashboardResponse = {
    dateIso,
    todayIso,
    selectedRegion,
    syncedAt: new Date().toISOString(),
    connectionStatus,
    connectionMessage,
    config: toPublicPevRhidConfig(cfg),
    kpis: {
      totalMembers: rows.length,
      linkedToRhid: rows.filter((r) => r.rhidPersonId !== null).length,
      punchedToday: rows.filter((r) => (r.rhidSummary?.punchesCount ?? 0) > 0).length,
      slowStartCount: rows.filter((r) => r.flag === "slow_start").length,
      noActivityCount: rows.filter((r) => r.flag === "no_activity_after_punch").length,
      offCount: rows.filter((r) => r.flag === "off").length,
    },
    rows,
    warning,
  };

  if (connectionStatus === "connected" && !warning) {
    pointCache.set(cacheKey, { fetchedAt: Date.now(), data: response });
  }
  return response;
}
