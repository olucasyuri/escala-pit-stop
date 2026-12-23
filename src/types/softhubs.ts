export type SofthubsPeriod = "today" | "week" | "month";

export interface SofthubsConfigPublic {
  enabled: boolean;
  hasCredentials: boolean;
  usernameHint: string | null;
  apiUrl: string;
  databaseName: string;
  sectorName: string;
  dailyOcGoalPerAgent: number;
  eodReportEnabled: boolean;
  eodReportTime: string;
  updatedAt: string | null;
}

export interface SofthubsOcItem {
  ocId: number;
  clientId: string;
  clientName: string;
  ticket: number;
  uf: string;
  cidade: string;
  pdv: string;
  aberturaData: string;
  aberturaHora: string;
  encerramento: string;
  inicio: string | null;
  termino: string | null;
  isOpen: boolean;
  durationMin: number | null;
  abriu: string;
  fechou: string;
  fechouSetor: string;
  fechouSubsetor: string;
  tipoAtendimento: string;
  motivo: string;
  solucao: string;
  situacao: string;
  comoUrgente: boolean;
  comoIs: boolean;
  isFaltaContato: boolean;
  isQueue: boolean;
  versao: string;
  nivelServico: string;
  rechamadoSignals: string[];
}

export interface SofthubsQueueSummary {
  queueName: string;
  openCount: number;
  closedInPeriod: number;
  urgentOpen: number;
  totalInPeriod: number;
}

export interface SofthubsAgentAgendaSummary {
  agentId: string | null;
  operatorKey: string;
  name: string;
  subsetor: string;
  closedCount: number;
  openCount: number;
  totalCount: number;
  avgDurationMin: number;
  urgentOpen: number;
  faltaContatoCount: number;
  goalCount: number;
  goalPct: number;
}

export interface SofthubsProductivity360Row {
  agentId: string;
  agentName: string;
  operatorKey: string;
  roleLabel: string;
  ocsClosed: number;
  ocsOpen: number;
  ocsAvgMin: number;
  callsAnswered: number;
  callsOverdue9m: number;
  callsAvgTalkSec: number;
  totalDeliveries: number;
  pausesCount: number;
  pausesTotalSec: number;
  lateDaysCount: number;
  todayEntryPunch: string | null;
  todayDelayMinutes: number | null;
}

export interface SofthubsRechamadoClient {
  clientId: string;
  clientName: string;
  cityUf: string;
  ocCount: number;
  openCount: number;
  urgentCount: number;
  sectors: string[];
  owners: string[];
  signals: string[];
  lastDate: string;
  ocs: Array<{
    ocId: number;
    aberturaData: string;
    encerramento: string;
    isOpen: boolean;
    fechou: string;
    fechouSetor: string;
    motivoShort: string;
    solucaoShort: string;
    signals: string[];
  }>;
}

export interface SofthubsDailyTrendPoint {
  key: string;
  label: string;
  closed: number;
  open: number;
}

export interface SofthubsDashboardResponse {
  period: SofthubsPeriod;
  startDate: string;
  endDate: string;
  todayIso: string;
  syncedAt: string;
  config: SofthubsConfigPublic;
  kpis: {
    closedInPeriod: number;
    openTotalNow: number;
    openQueuesNow: number;
    openAgentsNow: number;
    urgentOpenNow: number;
    faltaContatoOpenNow: number;
    avgDurationMin: number;
    goalTotal: number;
    goalPct: number;
    rechamadoClientsCount: number;
    totalPeriodOcs: number;
    teamOcsClosed: number;
    teamCallsAnswered: number;
  };
  queues: SofthubsQueueSummary[];
  agentRanking: SofthubsAgentAgendaSummary[];
  productivity360: SofthubsProductivity360Row[];
  rechamados: SofthubsRechamadoClient[];
  trend: SofthubsDailyTrendPoint[];
  trendMode: "hourly" | "daily";
  recentOcs: SofthubsOcItem[];
  warning?: string | null;
}
