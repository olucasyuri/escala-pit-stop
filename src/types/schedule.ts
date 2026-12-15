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
  pauses: PauseBlock[]; // NR-17 10-20-10 ou pausa estagiário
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

export interface WorkspaceState {
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  settings: AnalyticsSettings;
  controlDeskMembers: ControlDeskMember[];
  controlDeskShifts: ControlDeskSaturdayShift[];
}

export type StorageMode = "supabase" | "local";
