export type ShiftPeriod = "manhã" | "tarde" | "estagiário";

export interface PauseBlock {
  label: string;
  startMinuteOffset: number; // minutos após o início do turno
  durationMinutes: number;
}

export interface CallCenterAgent {
  id: string;
  name: string;
  period: ShiftPeriod;
  dailyMinutes: number; // 432 para 07:12 | 360 para estagiário 06:00
  defaultStart: string; // "HH:MM"
  defaultEnd: string; // "HH:MM"
  saturdayStart: string; // "HH:MM"
  saturdayEnd: string; // "HH:MM"
  defaultOffWeekday: number; // 1=Seg .. 6=Sáb
  pauses: PauseBlock[]; // NR-17 10-20-10 ou pausa estagiário (Seg–Sex)
  saturdayPauses?: PauseBlock[] | null; // pausas específicas de Sábado
  countsForVoice?: boolean; // false para quem apoia gestão e não atende fila de voz (ex: Diniz)
  active: boolean;
  sortOrder: number;
}

export interface CallCenterShift {
  id: string;
  agentId: string;
  shiftDate: string; // YYYY-MM-DD
  isOff: boolean;
  startTime: string | null; // "HH:MM"
  endTime: string | null; // "HH:MM"
  customPauses?: PauseBlock[] | null;
}

export interface AnalyticsSettings {
  id: string;
  tmaMinutes: number; // padrão 10 min
  discountPauses: boolean; // descontar pausas 10-20-10
  occupancyRate: number; // 0.5 a 1.0 (padrão 1.0 = 100%)
  hourlyDemand: Record<number, number>; // hora (7..19) -> meta de ligações/hora
  saturdayHourlyDemand: Record<number, number>; // meta específica de sábado
}

export interface ControlDeskMember {
  id: string;
  name: string;
  defaultSchedule: string; // ex: "08h às 18h"
  active: boolean;
  sortOrder: number;
}

export interface ControlDeskSaturdayShift {
  id: string;
  memberId: string;
  saturdayDate: string; // YYYY-MM-DD (sempre sábado)
  works: boolean;
  compOffDate: string | null; // YYYY-MM-DD (folga compensatória na semana)
  notes?: string | null;
}

export type SectorType = "call_center" | "control_desk";

export type AbsenceReasonType =
  | "ferias"
  | "atestado"
  | "folga_extra"
  | "licenca"
  | "falta"
  | "treinamento"
  | "outro";

export interface TeamAbsence {
  id: string;
  personId: string;
  personName: string;
  sector: SectorType;
  reasonType: AbsenceReasonType;
  reasonDetail: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  impactSchedule: boolean;
  createdAt: string;
}

export type AnnouncementCategory = "escala" | "operacao" | "meta" | "urgente" | "geral";
export type AnnouncementPriority = "alta" | "media" | "normal";
export type AnnouncementTarget = "todos" | "call_center" | "control_desk";

export interface TeamAnnouncement {
  id: string;
  title: string;
  content: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  pinned: boolean;
  targetSector: AnnouncementTarget;
  authorName: string;
  expiresAt: string | null;
  createdAt: string;
}

export type EmployeeNoteType =
  | "feedback"
  | "elogio"
  | "alerta"
  | "1on1"
  | "atestado_doc"
  | "observacao";

export interface EmployeeNote {
  id: string;
  personId: string;
  personName: string;
  sector: SectorType;
  noteType: EmployeeNoteType;
  title: string;
  content: string;
  rating: number | null; // 1..5 opcional
  authorName: string;
  createdAt: string;
}

export type TrainingCategory =
  | "tecnico"
  | "comportamental"
  | "tma_qualidade"
  | "sistema"
  | "processo";

export type TrainingPriority = "alta" | "media" | "normal";
export type TrainingStatus = "pendente" | "em_andamento" | "concluido";

export interface EmployeeTraining {
  id: string;
  personId: string;
  personName: string;
  sector: SectorType;
  title: string;
  category: TrainingCategory;
  priority: TrainingPriority;
  status: TrainingStatus;
  dueDate: string | null; // YYYY-MM-DD
  notes: string;
  completedAt: string | null;
  createdAt: string;
}

export type SpecialDateKind = "feriado" | "vespera" | "operacao" | "compensacao";

export interface SpecialDateItem {
  id: string;
  dateIso: string; // YYYY-MM-DD
  title: string;
  kind: SpecialDateKind;
  targetHeadcount: number | null;
  notes: string;
}

export interface WorkspaceState {
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  settings: AnalyticsSettings;
  controlDeskMembers: ControlDeskMember[];
  controlDeskShifts: ControlDeskSaturdayShift[];
  absences: TeamAbsence[];
  announcements: TeamAnnouncement[];
  notes: EmployeeNote[];
  trainings: EmployeeTraining[];
  specialDates: SpecialDateItem[];
}

export type StorageMode = "supabase" | "local";
