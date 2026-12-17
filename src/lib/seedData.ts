import type {
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  PauseBlock,
  WorkspaceState,
} from "@/types/schedule";

/**
 * Pausas regulamentares NR-17 (10-20-10 = 40 min) dentro da jornada 07:12 (432 min).
 * Os offsets são escalonados levemente por onda (0, +15, +30 min) para evitar
 * que toda a operação saia em pausa no mesmo minuto.
 */
export function buildNr17Pauses(staggerMinutes = 0): PauseBlock[] {
  return [
    { label: "Pausa 1 (10m)", startMinuteOffset: 100 + staggerMinutes, durationMinutes: 10 },
    { label: "Lanche (20m)", startMinuteOffset: 205 + staggerMinutes, durationMinutes: 20 },
    { label: "Pausa 2 (10m)", startMinuteOffset: 315 + staggerMinutes, durationMinutes: 10 },
  ];
}

export function buildInternPauses(): PauseBlock[] {
  return [{ label: "Pausa Estágio (15m)", startMinuteOffset: 180, durationMinutes: 15 }];
}

export const INITIAL_WEEK_MONDAY = "2026-12-14";

export const SEED_AGENTS: CallCenterAgent[] = [
  {
    id: "ag-maicon",
    name: "Maicon Felipe",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "07:30",
    defaultEnd: "14:42",
    saturdayStart: "07:00",
    saturdayEnd: "14:12",
    defaultOffWeekday: 1, // Seg
    pauses: buildNr17Pauses(0),
    active: true,
    sortOrder: 1,
  },
  {
    id: "ag-fabricia",
    name: "Fabricia",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "08:00",
    defaultEnd: "15:12",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 2, // Ter
    pauses: buildNr17Pauses(10),
    active: true,
    sortOrder: 2,
  },
  {
    id: "ag-guilherme",
    name: "Guilherme",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "07:00",
    defaultEnd: "14:12",
    saturdayStart: "07:00",
    saturdayEnd: "14:12",
    defaultOffWeekday: 6, // Sáb
    pauses: buildNr17Pauses(0),
    active: true,
    sortOrder: 3,
  },
  {
    id: "ag-tony",
    name: "Tony",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "07:30",
    defaultEnd: "14:42",
    saturdayStart: "07:30",
    saturdayEnd: "14:42",
    defaultOffWeekday: 6, // Sáb
    pauses: buildNr17Pauses(20),
    active: true,
    sortOrder: 4,
  },
  {
    id: "ag-emanuel",
    name: "Emanuel",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "08:00",
    defaultEnd: "15:12",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 3, // Qua
    pauses: buildNr17Pauses(20),
    active: true,
    sortOrder: 5,
  },
  {
    id: "ag-henrique",
    name: "Henrique",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "08:00",
    defaultEnd: "15:12",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 4, // Qui
    pauses: buildNr17Pauses(30),
    active: true,
    sortOrder: 6,
  },
  {
    id: "ag-diniz",
    name: "Diniz",
    period: "manhã",
    dailyMinutes: 432,
    defaultStart: "08:00",
    defaultEnd: "15:12",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 5, // Sex
    pauses: buildNr17Pauses(0),
    countsForVoice: false, // Apoio à gestão — fora da fila de voz
    active: true,
    sortOrder: 7,
  },
  {
    id: "ag-santos",
    name: "Santos",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "10:50",
    defaultEnd: "18:02",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 6, // Sáb
    pauses: buildNr17Pauses(0),
    active: true,
    sortOrder: 8,
  },
  {
    id: "ag-leo",
    name: "Leo",
    period: "estagiário",
    dailyMinutes: 360,
    defaultStart: "07:00",
    defaultEnd: "13:00",
    saturdayStart: "07:00",
    saturdayEnd: "13:00",
    defaultOffWeekday: 6, // Sáb
    pauses: buildInternPauses(),
    active: true,
    sortOrder: 9,
  },
  {
    id: "ag-nanda",
    name: "Nanda",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "11:50",
    defaultEnd: "19:02",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 2, // Ter
    pauses: buildNr17Pauses(10),
    active: true,
    sortOrder: 10,
  },
  {
    id: "ag-maria-fernanda",
    name: "Maria Fernanda",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "11:10",
    defaultEnd: "18:22",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 3, // Qua
    pauses: buildNr17Pauses(20),
    active: true,
    sortOrder: 11,
  },
  {
    id: "ag-jonas",
    name: "Jonas",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "11:10",
    defaultEnd: "18:22",
    saturdayStart: "07:00",
    saturdayEnd: "14:12",
    defaultOffWeekday: 5, // Sex
    pauses: buildNr17Pauses(30),
    active: true,
    sortOrder: 12,
  },
  {
    id: "ag-marlisson",
    name: "Marlisson",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "11:50",
    defaultEnd: "19:02",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 1, // Seg
    pauses: buildNr17Pauses(20),
    active: true,
    sortOrder: 13,
  },
  {
    id: "ag-cavalcante",
    name: "Cavalcante",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "10:50",
    defaultEnd: "18:02",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 6, // Sáb
    pauses: buildNr17Pauses(10),
    active: true,
    sortOrder: 14,
  },
  {
    id: "ag-fabio",
    name: "Fabio",
    period: "tarde",
    dailyMinutes: 432,
    defaultStart: "11:50",
    defaultEnd: "19:02",
    saturdayStart: "08:00",
    saturdayEnd: "15:12",
    defaultOffWeekday: 4, // Qui
    pauses: buildNr17Pauses(30),
    active: true,
    sortOrder: 15,
  },
];

/**
 * Gera os turnos exatos da semana 14/12/2026 a 19/12/2026 (conforme imagem 1),
 * incluindo o ajuste específico do Jonas na quarta 16/12 (11:20 - 18:32).
 */
export function buildInitialWeekShifts(): CallCenterShift[] {
  const weekDates = [
    { date: "2026-12-14", weekday: 1 },
    { date: "2026-12-15", weekday: 2 },
    { date: "2026-12-16", weekday: 3 },
    { date: "2026-12-17", weekday: 4 },
    { date: "2026-12-18", weekday: 5 },
    { date: "2026-12-19", weekday: 6 },
  ];

  const shifts: CallCenterShift[] = [];

  for (const agent of SEED_AGENTS) {
    for (const day of weekDates) {
      const isOff = agent.defaultOffWeekday === day.weekday;
      let startTime: string | null = isOff
        ? null
        : day.weekday === 6
          ? agent.saturdayStart
          : agent.defaultStart;
      let endTime: string | null = isOff
        ? null
        : day.weekday === 6
          ? agent.saturdayEnd
          : agent.defaultEnd;

      // Exceção exata da imagem: Jonas na quarta 16/12 faz 11:20 - 18:32
      if (agent.id === "ag-jonas" && day.date === "2026-12-16") {
        startTime = "11:20";
        endTime = "18:32";
      }

      shifts.push({
        id: `${agent.id}__${day.date}`,
        agentId: agent.id,
        shiftDate: day.date,
        isOff,
        startTime,
        endTime,
        customPauses: null,
      });
    }
  }

  return shifts;
}

export const SEED_SETTINGS: AnalyticsSettings = {
  id: "default",
  tmaMinutes: 10,
  discountPauses: true,
  occupancyRate: 0.45,
  hourlyDemand: {
    7: 3,
    8: 20,
    9: 24,
    10: 24,
    11: 23,
    12: 13,
    13: 15,
    14: 20,
    15: 21,
    16: 21,
    17: 16,
    18: 7,
    19: 0,
  },
  saturdayHourlyDemand: {
    7: 2,
    8: 10,
    9: 14,
    10: 13,
    11: 12,
    12: 9,
    13: 5,
    14: 3,
    15: 3,
    16: 4,
    17: 7,
    18: 5,
    19: 0,
  },
};

export const SEED_CONTROL_DESK_MEMBERS: ControlDeskMember[] = [
  {
    id: "cd-jannekeli",
    name: "Jannekeli",
    defaultSchedule: "08h às 18h",
    active: true,
    sortOrder: 1,
  },
  {
    id: "cd-zenaide",
    name: "Zenaide",
    defaultSchedule: "08h às 18h",
    active: true,
    sortOrder: 2,
  },
  {
    id: "cd-fernanda",
    name: "Fernanda",
    defaultSchedule: "08h às 18h",
    active: true,
    sortOrder: 3,
  },
];

/**
 * Escala exata do Excel Control Desk (Dezembro/2026 e Janeiro/2027)
 */
export const SEED_CONTROL_DESK_SHIFTS: ControlDeskSaturdayShift[] = [
  // Dezembro 2026
  { id: "cd-jannekeli__2026-12-19", memberId: "cd-jannekeli", saturdayDate: "2026-12-19", works: false, compOffDate: null },
  { id: "cd-zenaide__2026-12-19", memberId: "cd-zenaide", saturdayDate: "2026-12-19", works: true, compOffDate: "2026-12-21" },
  { id: "cd-fernanda__2026-12-19", memberId: "cd-fernanda", saturdayDate: "2026-12-19", works: false, compOffDate: null },

  { id: "cd-jannekeli__2026-12-26", memberId: "cd-jannekeli", saturdayDate: "2026-12-26", works: false, compOffDate: null },
  { id: "cd-zenaide__2026-12-26", memberId: "cd-zenaide", saturdayDate: "2026-12-26", works: false, compOffDate: null },
  { id: "cd-fernanda__2026-12-26", memberId: "cd-fernanda", saturdayDate: "2026-12-26", works: true, compOffDate: "2026-12-28" },

  // Janeiro 2027
  { id: "cd-jannekeli__2027-01-02", memberId: "cd-jannekeli", saturdayDate: "2027-01-02", works: false, compOffDate: null },
  { id: "cd-zenaide__2027-01-02", memberId: "cd-zenaide", saturdayDate: "2027-01-02", works: true, compOffDate: "2027-01-04" },
  { id: "cd-fernanda__2027-01-02", memberId: "cd-fernanda", saturdayDate: "2027-01-02", works: false, compOffDate: null },

  { id: "cd-jannekeli__2027-01-09", memberId: "cd-jannekeli", saturdayDate: "2027-01-09", works: false, compOffDate: null },
  { id: "cd-zenaide__2027-01-09", memberId: "cd-zenaide", saturdayDate: "2027-01-09", works: false, compOffDate: null },
  { id: "cd-fernanda__2027-01-09", memberId: "cd-fernanda", saturdayDate: "2027-01-09", works: true, compOffDate: "2027-01-11" },

  { id: "cd-jannekeli__2027-01-16", memberId: "cd-jannekeli", saturdayDate: "2027-01-16", works: false, compOffDate: null },
  { id: "cd-zenaide__2027-01-16", memberId: "cd-zenaide", saturdayDate: "2027-01-16", works: false, compOffDate: null },
  { id: "cd-fernanda__2027-01-16", memberId: "cd-fernanda", saturdayDate: "2027-01-16", works: true, compOffDate: "2027-01-18" },

  { id: "cd-jannekeli__2027-01-23", memberId: "cd-jannekeli", saturdayDate: "2027-01-23", works: false, compOffDate: null },
  { id: "cd-zenaide__2027-01-23", memberId: "cd-zenaide", saturdayDate: "2027-01-23", works: true, compOffDate: "2027-01-25" },
  { id: "cd-fernanda__2027-01-23", memberId: "cd-fernanda", saturdayDate: "2027-01-23", works: false, compOffDate: null },

  { id: "cd-jannekeli__2027-01-30", memberId: "cd-jannekeli", saturdayDate: "2027-01-30", works: true, compOffDate: "2027-02-01" },
  { id: "cd-zenaide__2027-01-30", memberId: "cd-zenaide", saturdayDate: "2027-01-30", works: false, compOffDate: null },
  { id: "cd-fernanda__2027-01-30", memberId: "cd-fernanda", saturdayDate: "2027-01-30", works: false, compOffDate: null },
];

export function createSeedWorkspaceState(): WorkspaceState {
  return {
    agents: SEED_AGENTS.map((a) => ({
      ...a,
      pauses: a.pauses.map((p) => ({ ...p })),
    })),
    shifts: buildInitialWeekShifts(),
    settings: {
      ...SEED_SETTINGS,
      hourlyDemand: { ...SEED_SETTINGS.hourlyDemand },
      saturdayHourlyDemand: { ...SEED_SETTINGS.saturdayHourlyDemand },
    },
    controlDeskMembers: SEED_CONTROL_DESK_MEMBERS.map((m) => ({ ...m })),
    controlDeskShifts: SEED_CONTROL_DESK_SHIFTS.map((s) => ({ ...s })),
    absences: [],
    announcements: [
      {
        id: "ann-welcome-5x2",
        title: "Nova Escala 5×2 e Pausas NR-17 (10-20-10) em vigor",
        content:
          "Pessoal, a nova escala 5×2 já está disponível no painel e no Excel. Respeitem os horários das pausas 10-20-10 (e o quadro específico de sábado) para mantermos nossa capacidade de atendimento equilibrada. Em caso de necessidade de troca, alinhe previamente com a supervisão.",
        category: "escala",
        priority: "alta",
        pinned: true,
        targetSector: "todos",
        authorName: "Gestão",
        expiresAt: null,
        createdAt: new Date().toISOString(),
      },
    ],
    notes: [],
    trainings: [],
    specialDates: [],
  };
}
