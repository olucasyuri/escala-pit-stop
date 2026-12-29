import type { RhidEmployeeSummary } from "@/types/rhid";

export const PEV_REGIONS = [
  "Aracaju",
  "São Luís",
  "Ribeirão Preto",
  "Goiânia",
  "Arapiraca",
  "Cuiabá",
  "Ipatinga / Teófilo Otoni",
] as const;

export type PevRegion = (typeof PEV_REGIONS)[number];

export type PevRoleType = "EFETIVO" | "ESTAGIARIO" | "EXTERNO" | "RETAGUARDA";

export type PevAbsenceType =
  | "ferias"
  | "folga"
  | "falta"
  | "atestado"
  | "licenca";

export type PevRhidMode = "same_env" | "dedicated" | "disabled";

export type PevAgendaPeriod = "today" | "yesterday" | "7d" | "month" | "date";

export interface PevMember {
  id: string;
  name: string;
  agendaName: string;
  region: PevRegion;
  roleType: PevRoleType;
  scheduledStart: string;
  scheduledEnd: string;
  rhidPersonName: string | null;
  active: boolean;
  notes: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface PevAbsence {
  id: string;
  memberId: string | null;
  memberName: string;
  region: PevRegion;
  type: PevAbsenceType;
  startDate: string;
  endDate: string;
  announcedInAdvance: boolean;
  reason: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PevRhidConfigPublic {
  rhidMode: PevRhidMode;
  hasDedicatedCredentials: boolean;
  emailHint: string | null;
  hasSameEnvCredentials: boolean;
  firstResponseGapMin: number;
  idleGapBetweenOcsMin: number;
  discordNotifyEnabled: boolean;
  notifyVacationDay1: boolean;
  notifyDayoffDaily: boolean;
  notifyPointGapAlert: boolean;
  updatedAt: string | null;
}

export interface PevOcItem {
  ocId: number | null;
  clientName: string;
  cityUf: string;
  openDate: string;
  openTimeHHMM: string;
  startHHMM: string;
  endHHMM: string;
  isOpen: boolean;
  isPresencial: boolean;
  isScheduled: boolean;
  subsetor: string;
  tipo: string;
  owner: string;
  motivoTitle: string;
  motivoFull: string;
  solucaoSnippet: string;
}

export type PevLiveStatus = "off" | "presencial" | "remoto" | "sem_producao";

export interface PevCollaboratorProduction {
  memberId: string | null;
  name: string;
  agendaName: string;
  region: PevRegion;
  roleType: PevRoleType;
  scheduledStart: string;
  scheduledEnd: string;
  rhidPersonName: string | null;
  isRegistered: boolean;
  liveStatus: PevLiveStatus;
  activeAbsence: PevAbsence | null;
  totalOcs: number;
  closedOcs: number;
  openOcs: number;
  remotoCount: number;
  presencialCount: number;
  scheduledCount: number;
  firstActivityHHMM: string | null;
  lastActivityHHMM: string | null;
  ocs: PevOcItem[];
}

export interface PevStandbyQueue {
  name: string;
  region: PevRegion;
  openOcs: number;
  totalOcs: number;
  ocs: PevOcItem[];
}

export interface PevRegionSummary {
  region: PevRegion;
  collaboratorsCount: number;
  activeTodayCount: number;
  offTodayCount: number;
  totalOcs: number;
  closedOcs: number;
  openOcs: number;
  remotoCount: number;
  presencialCount: number;
  scheduledCount: number;
  presencialPct: number;
}

export interface PevDashboardResponse {
  period: PevAgendaPeriod;
  startDate: string;
  endDate: string;
  todayIso: string;
  selectedRegion: string;
  syncedAt: string;
  warning: string | null;
  kpis: {
    totalOcs: number;
    closedOcs: number;
    openOcs: number;
    presencialCount: number;
    remotoCount: number;
    scheduledCount: number;
    presencialPct: number;
    offTodayCount: number;
    offWithOpenOcsCount: number;
    activeCollaborators: number;
    registeredCollaborators: number;
  };
  regions: PevRegionSummary[];
  collaborators: PevCollaboratorProduction[];
  standbyQueues: PevStandbyQueue[];
  offWithOpenOcsAlerts: Array<{
    memberName: string;
    region: PevRegion;
    absenceType: PevAbsenceType;
    announcedInAdvance: boolean;
    openOcs: number;
  }>;
  members: PevMember[];
}

export type PevPointAuditFlag =
  | "ok"
  | "slow_start"
  | "no_activity_after_punch"
  | "idle_between_ocs"
  | "off"
  | "no_punch"
  | "rhid_pending"
  | "presencial_start";

export interface PevPointAuditRow {
  memberId: string;
  name: string;
  agendaName: string;
  region: PevRegion;
  roleType: PevRoleType;
  scheduledStart: string;
  scheduledEnd: string;
  rhidPersonId: number | null;
  rhidPersonName: string | null;
  rhidSummary: RhidEmployeeSummary | null;
  activeAbsence: PevAbsence | null;
  firstAgendaHHMM: string | null;
  lastAgendaHHMM: string | null;
  firstOcIsPresencial: boolean;
  totalOcsToday: number;
  openOcsToday: number;
  remotoCount: number;
  presencialCount: number;
  gapPunchToFirstOcMin: number | null;
  maxIdleBetweenOcsMin: number | null;
  flag: PevPointAuditFlag;
  flagLabel: string;
}

export interface PevPointDashboardResponse {
  dateIso: string;
  todayIso: string;
  selectedRegion: string;
  syncedAt: string;
  connectionStatus: "connected" | "pending_credentials" | "disabled" | "error";
  connectionMessage: string;
  config: PevRhidConfigPublic;
  kpis: {
    totalMembers: number;
    linkedToRhid: number;
    punchedToday: number;
    slowStartCount: number;
    noActivityCount: number;
    offCount: number;
  };
  rows: PevPointAuditRow[];
  warning: string | null;
}
