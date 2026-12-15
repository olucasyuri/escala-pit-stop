"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Database,
  FileSpreadsheet,
  GraduationCap,
  Headphones,
  Loader2,
  Megaphone,
  Menu,
  Palmtree,
  RefreshCw,
  ShieldCheck,
  UserMinus,
  X,
} from "lucide-react";
import {
  OverviewAnalyticsTab,
  type AppSectionId,
} from "@/components/OverviewAnalyticsTab";
import { CallCenterGridTab } from "@/components/CallCenterGridTab";
import { HourlyCapacityTab } from "@/components/HourlyCapacityTab";
import { ControlDeskTab } from "@/components/ControlDeskTab";
import { VacationsTab } from "@/components/VacationsTab";
import { AbsencesTab } from "@/components/AbsencesTab";
import { AnnouncementsTab } from "@/components/AnnouncementsTab";
import { PeopleNotesTab } from "@/components/PeopleNotesTab";
import {
  AgentModal,
  ControlDeskMemberModal,
  DayShiftModal,
  SupabaseSetupModal,
  type ShiftApplyScope,
} from "@/components/Modals";
import {
  deleteCallCenterAgent,
  deleteControlDeskMember,
  deleteEmployeeNote,
  deleteEmployeeTraining,
  deleteTeamAbsence,
  deleteTeamAnnouncement,
  loadWorkspace,
  saveLocalState,
  seedWorkspaceToSupabase,
  upsertAnalyticsSettings,
  upsertCallCenterAgent,
  upsertCallCenterShift,
  upsertCallCenterShiftsBulk,
  upsertControlDeskMember,
  upsertControlDeskShift,
  upsertEmployeeNote,
  upsertEmployeeTraining,
  upsertTeamAbsence,
  upsertTeamAnnouncement,
} from "@/lib/repository";
import {
  buildShiftMap,
  computeWeekAnalytics,
  getAbsencePhase,
  getDefaultCompOffMonday,
  getTodayIso,
  getWeekday,
  resolveAgentShiftForDate,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import { INITIAL_WEEK_MONDAY, createSeedWorkspaceState } from "@/lib/seedData";
import type {
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  EmployeeNote,
  EmployeeTraining,
  PauseBlock,
  StorageMode,
  TeamAbsence,
  TeamAnnouncement,
  WorkspaceState,
} from "@/types/schedule";

const SECTION_META: Record<
  AppSectionId,
  { title: string; subtitle: string }
> = {
  overview: {
    title: "Painel Geral — Capacidade",
    subtitle: "Quantas ligações comportamos por hora, dia, semana e mês",
  },
  callcenter: {
    title: "Escala Call Center (5×2)",
    subtitle: "Grade semanal interativa, folgas 5×2, alertas OFF e edição de operadores",
  },
  hourly: {
    title: "Por Horário, Pausas 10-20-10 & TMA",
    subtitle: "Linha do tempo em cascata, ajuste rápido de horários/pausas e sobra/falta",
  },
  controldesk: {
    title: "Control Desk — Sábados & Folgas",
    subtitle: "Escala 08h às 18h, revezamento de sábados e folgas compensatórias",
  },
  vacations: {
    title: "Férias da Equipe",
    subtitle: "Períodos de férias, previsão de retorno, alerta de sobreposições e integração na escala",
  },
  absences: {
    title: "Quem está OFF (Ausências)",
    subtitle: "Atestados, licenças, folgas extras, faltas, contagem de dias e impacto no TMA",
  },
  people: {
    title: "Equipe, Feedbacks & Treinamentos",
    subtitle: "Equipe completa com lançamento de feedbacks, avaliações e treinamentos específicos",
  },
  announcements: {
    title: "Mural de Avisos & Comunicados",
    subtitle: "Avisos fixados e cópia formatada em 1 clique para o WhatsApp da equipe",
  },
};

export function EscalaApp() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    createSeedWorkspaceState()
  );
  const [mode, setMode] = useState<StorageMode>("local");
  const [needsSeedInSupabase, setNeedsSeedInSupabase] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppSectionId>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [weekMonday, setWeekMonday] = useState<string>(INITIAL_WEEK_MONDAY);
  const [hourlyDayIdx, setHourlyDayIdx] = useState<number>(0);
  const [absencePreselectId, setAbsencePreselectId] = useState<string | null>(null);
  const [vacationPreselectId, setVacationPreselectId] = useState<string | null>(null);
  const [downloadingExcel, setDownloadingExcel] = useState(false);

  // Modais / Drawers
  const [editingAgent, setEditingAgent] = useState<CallCenterAgent | null>(null);
  const [showNewAgentModal, setShowNewAgentModal] = useState(false);
  const [editingDayShift, setEditingDayShift] = useState<{
    agentId: string;
    shiftDate: string;
    dayLabel: string;
    fromTimeline: boolean;
  } | null>(null);
  const [editingCdMember, setEditingCdMember] = useState<ControlDeskMember | null>(null);
  const [showNewCdModal, setShowNewCdModal] = useState(false);
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);

  const settingsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const refreshFromBackend = useCallback(async () => {
    setLoading(true);
    const res = await loadWorkspace();
    setWorkspace(res.state);
    setMode(res.mode);
    setNeedsSeedInSupabase(res.needsSeedInSupabase);
    setBannerError(res.errorMessage);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshFromBackend();
  }, [refreshFromBackend]);

  const persistLocalIfNeeded = useCallback(
    (next: WorkspaceState, currentMode: StorageMode) => {
      if (currentMode === "local") {
        saveLocalState(next);
      }
    },
    []
  );

  const todayIso = useMemo(() => getTodayIso(), []);

  const activeOffTodayCount = useMemo(
    () =>
      workspace.absences.filter((a) => getAbsencePhase(a, todayIso) === "ativo").length,
    [workspace.absences, todayIso]
  );

  const activeVacationsCount = useMemo(
    () =>
      workspace.absences.filter(
        (a) => a.reasonType === "ferias" && getAbsencePhase(a, todayIso) !== "encerrado"
      ).length,
    [workspace.absences, todayIso]
  );

  const pendingTrainingsCount = useMemo(
    () => workspace.trainings.filter((t) => t.status !== "concluido").length,
    [workspace.trainings]
  );

  const weekSummary = useMemo(
    () =>
      computeWeekAnalytics(
        workspace.agents,
        weekMonday,
        workspace.shifts,
        workspace.settings,
        workspace.absences
      ),
    [
      workspace.agents,
      weekMonday,
      workspace.shifts,
      workspace.settings,
      workspace.absences,
    ]
  );

  const totalStaffCount =
    workspace.agents.filter((a) => a.active).length +
    workspace.controlDeskMembers.filter((m) => m.active).length;

  const navigateTo = useCallback((section: AppSectionId) => {
    setActiveTab(section);
    setMobileMenuOpen(false);
    if (section !== "absences") {
      setAbsencePreselectId(null);
    }
    if (section !== "vacations") {
      setVacationPreselectId(null);
    }
  }, []);

  // ============================================================================
  // Handlers: Call Center
  // ============================================================================
  const handleToggleShiftOff = useCallback(
    (agent: CallCenterAgent, dateIso: string, weekday: number) => {
      const shiftMap = buildShiftMap(workspace.shifts);
      const current = resolveAgentShiftForDate(agent, dateIso, weekday, shiftMap);
      const nextIsOff = !current.isOff;

      const updatedShift: CallCenterShift = {
        id: `${agent.id}__${dateIso}`,
        agentId: agent.id,
        shiftDate: dateIso,
        isOff: nextIsOff,
        startTime: nextIsOff
          ? null
          : weekday === 6
            ? agent.saturdayStart
            : agent.defaultStart,
        endTime: nextIsOff
          ? null
          : weekday === 6
            ? agent.saturdayEnd
            : agent.defaultEnd,
        customPauses: current.customPauses ?? null,
      };

      setWorkspace((prev) => {
        const filtered = prev.shifts.filter(
          (s) => !(s.agentId === agent.id && s.shiftDate === dateIso)
        );
        const next: WorkspaceState = { ...prev, shifts: [...filtered, updatedShift] };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      void upsertCallCenterShift(updatedShift, mode);
      showToast(
        nextIsOff
          ? `${agent.name}: folga marcada em ${dateIso.split("-").reverse().join("/")}`
          : `${agent.name}: escalado (${updatedShift.startTime}–${updatedShift.endTime})`
      );
    },
    [workspace.shifts, mode, persistLocalIfNeeded, showToast]
  );

  const handleSaveDayShift = useCallback(
    async ({
      updatedShift,
      scope,
      pauses,
    }: {
      updatedShift: CallCenterShift;
      scope: ShiftApplyScope;
      pauses: PauseBlock[];
    }): Promise<{ error: string | null }> => {
      const targetAgent = workspace.agents.find((a) => a.id === updatedShift.agentId);
      if (!targetAgent) return { error: "Operador não encontrado." };

      if (scope === "day" || updatedShift.isOff) {
        const res = await upsertCallCenterShift(updatedShift, mode);
        if (res.error) return res;

        setWorkspace((prev) => {
          const filtered = prev.shifts.filter(
            (s) =>
              !(
                s.agentId === updatedShift.agentId &&
                s.shiftDate === updatedShift.shiftDate
              )
          );
          const next: WorkspaceState = { ...prev, shifts: [...filtered, updatedShift] };
          persistLocalIfNeeded(next, mode);
          return next;
        });

        showToast(
          updatedShift.isOff
            ? `${targetAgent.name}: folga salva`
            : `${targetAgent.name}: turno e pausas salvos neste dia`
        );
        return { error: null };
      }

      const newStart = updatedShift.startTime || targetAgent.defaultStart;
      const newEnd = updatedShift.endTime || targetAgent.defaultEnd;
      const computedDaily = Math.max(60, timeToMinutes(newEnd) - timeToMinutes(newStart));

      const updatedAgent: CallCenterAgent =
        scope === "saturday"
          ? {
              ...targetAgent,
              saturdayStart: newStart,
              saturdayEnd: newEnd,
              saturdayPauses: pauses,
            }
          : {
              ...targetAgent,
              dailyMinutes: computedDaily,
              defaultStart: newStart,
              defaultEnd: newEnd,
              pauses,
            };

      const isMatchingScopeDate = (iso: string) =>
        scope === "saturday" ? getWeekday(iso) === 6 : getWeekday(iso) !== 6;

      const syncedShiftsMap = new Map<string, CallCenterShift>();
      for (const s of workspace.shifts) {
        if (s.agentId !== targetAgent.id || s.isOff) continue;
        if (!isMatchingScopeDate(s.shiftDate)) continue;
        syncedShiftsMap.set(s.id, {
          ...s,
          startTime: newStart,
          endTime: newEnd,
          customPauses: null,
        });
      }

      syncedShiftsMap.set(updatedShift.id, {
        ...updatedShift,
        isOff: false,
        startTime: newStart,
        endTime: newEnd,
        customPauses: null,
      });

      const syncedShifts = Array.from(syncedShiftsMap.values());

      const agentRes = await upsertCallCenterAgent(updatedAgent, mode);
      if (agentRes.error) return agentRes;

      const shiftsRes = await upsertCallCenterShiftsBulk(syncedShifts, mode);
      if (shiftsRes.error) return shiftsRes;

      setWorkspace((prev) => {
        const nextAgents = prev.agents.map((a) =>
          a.id === updatedAgent.id ? updatedAgent : a
        );
        const remaining = prev.shifts.filter((s) => !syncedShiftsMap.has(s.id));
        const next: WorkspaceState = {
          ...prev,
          agents: nextAgents,
          shifts: [...remaining, ...syncedShifts],
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      showToast(
        scope === "saturday"
          ? `${updatedAgent.name}: padrão de sábado e pausas salvos`
          : `${updatedAgent.name}: Seg–Sex (${newStart}–${newEnd}) e pausas salvos`
      );
      return { error: null };
    },
    [workspace.agents, workspace.shifts, mode, persistLocalIfNeeded, showToast]
  );

  const handleSaveAgent = useCallback(
    async (
      agent: CallCenterAgent,
      applyToExistingShifts = true
    ): Promise<{ error: string | null }> => {
      const updatedAgentShifts: CallCenterShift[] = applyToExistingShifts
        ? workspace.shifts
            .filter((s) => s.agentId === agent.id && !s.isOff)
            .map((s) => {
              const isSat = getWeekday(s.shiftDate) === 6;
              return {
                ...s,
                startTime: isSat ? agent.saturdayStart : agent.defaultStart,
                endTime: isSat ? agent.saturdayEnd : agent.defaultEnd,
                customPauses: null,
              };
            })
        : [];

      const agentRes = await upsertCallCenterAgent(agent, mode);
      if (agentRes.error) return agentRes;

      if (updatedAgentShifts.length > 0) {
        const shiftsRes = await upsertCallCenterShiftsBulk(updatedAgentShifts, mode);
        if (shiftsRes.error) return shiftsRes;
      }

      const updatedById = new Map(updatedAgentShifts.map((s) => [s.id, s]));

      setWorkspace((prev) => {
        const exists = prev.agents.some((a) => a.id === agent.id);
        const nextAgents = exists
          ? prev.agents.map((a) => (a.id === agent.id ? agent : a))
          : [...prev.agents, agent];

        const nextShifts =
          updatedById.size > 0
            ? prev.shifts.map((s) => updatedById.get(s.id) ?? s)
            : prev.shifts;

        const next: WorkspaceState = {
          ...prev,
          agents: nextAgents,
          shifts: nextShifts,
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      showToast(
        updatedAgentShifts.length > 0
          ? `${agent.name} salvo e ${updatedAgentShifts.length} turno(s) sincronizados`
          : `Colaborador ${agent.name} salvo`
      );
      return { error: null };
    },
    [workspace.shifts, mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteAgent = useCallback(
    (agentId: string) => {
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          agents: prev.agents.filter((a) => a.id !== agentId),
          shifts: prev.shifts.filter((s) => s.agentId !== agentId),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      void deleteCallCenterAgent(agentId, mode);
      setEditingAgent(null);
      showToast("Colaborador removido");
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  // ============================================================================
  // Handlers: Parâmetros Analíticos (TMA, Pausas, Metas/Hora)
  // ============================================================================
  const handleChangeSettings = useCallback(
    (nextSettings: AnalyticsSettings) => {
      setWorkspace((prev) => {
        const next: WorkspaceState = { ...prev, settings: nextSettings };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
      settingsTimerRef.current = setTimeout(() => {
        void upsertAnalyticsSettings(nextSettings, mode);
      }, 450);
    },
    [mode, persistLocalIfNeeded]
  );

  const handleChangeDemandHour = useCallback(
    (isSaturday: boolean, hour: number, value: number) => {
      const nextSettings: AnalyticsSettings = isSaturday
        ? {
            ...workspace.settings,
            saturdayHourlyDemand: {
              ...workspace.settings.saturdayHourlyDemand,
              [hour]: value,
            },
          }
        : {
            ...workspace.settings,
            hourlyDemand: {
              ...workspace.settings.hourlyDemand,
              [hour]: value,
            },
          };
      handleChangeSettings(nextSettings);
    },
    [workspace.settings, handleChangeSettings]
  );

  // ============================================================================
  // Handlers: Control Desk
  // ============================================================================
  const handleToggleControlDeskSaturday = useCallback(
    (memberId: string, saturdayDate: string) => {
      const existing = workspace.controlDeskShifts.find(
        (s) => s.memberId === memberId && s.saturdayDate === saturdayDate
      );
      const nextWorks = !(existing?.works ?? false);

      const updated: ControlDeskSaturdayShift = {
        id: `${memberId}__${saturdayDate}`,
        memberId,
        saturdayDate,
        works: nextWorks,
        compOffDate: nextWorks
          ? existing?.compOffDate || getDefaultCompOffMonday(saturdayDate)
          : null,
        notes: existing?.notes ?? null,
      };

      setWorkspace((prev) => {
        const filtered = prev.controlDeskShifts.filter(
          (s) => !(s.memberId === memberId && s.saturdayDate === saturdayDate)
        );
        const next: WorkspaceState = {
          ...prev,
          controlDeskShifts: [...filtered, updated],
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      void upsertControlDeskShift(updated, mode);
      const memberName =
        workspace.controlDeskMembers.find((m) => m.id === memberId)?.name || "Analista";
      showToast(
        nextWorks
          ? `${memberName}: sábado marcado (folga comp. ${updated.compOffDate
              ?.split("-")
              .reverse()
              .join("/")})`
          : `${memberName}: folga no sábado`
      );
    },
    [
      workspace.controlDeskShifts,
      workspace.controlDeskMembers,
      mode,
      persistLocalIfNeeded,
      showToast,
    ]
  );

  const handleUpdateCompOffDate = useCallback(
    (memberId: string, saturdayDate: string, compOffDate: string) => {
      const existing = workspace.controlDeskShifts.find(
        (s) => s.memberId === memberId && s.saturdayDate === saturdayDate
      );
      const updated: ControlDeskSaturdayShift = {
        id: `${memberId}__${saturdayDate}`,
        memberId,
        saturdayDate,
        works: true,
        compOffDate,
        notes: existing?.notes ?? null,
      };

      setWorkspace((prev) => {
        const filtered = prev.controlDeskShifts.filter(
          (s) => !(s.memberId === memberId && s.saturdayDate === saturdayDate)
        );
        const next: WorkspaceState = {
          ...prev,
          controlDeskShifts: [...filtered, updated],
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      void upsertControlDeskShift(updated, mode);
      showToast("Data da folga compensatória atualizada");
    },
    [workspace.controlDeskShifts, mode, persistLocalIfNeeded, showToast]
  );

  const handleSaveCdMember = useCallback(
    (member: ControlDeskMember) => {
      setWorkspace((prev) => {
        const exists = prev.controlDeskMembers.some((m) => m.id === member.id);
        const nextMembers = exists
          ? prev.controlDeskMembers.map((m) => (m.id === member.id ? member : m))
          : [...prev.controlDeskMembers, member];
        const next: WorkspaceState = { ...prev, controlDeskMembers: nextMembers };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      void upsertControlDeskMember(member, mode);
      setEditingCdMember(null);
      setShowNewCdModal(false);
      showToast(`Control Desk: ${member.name} salvo`);
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteCdMember = useCallback(
    (memberId: string) => {
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          controlDeskMembers: prev.controlDeskMembers.filter((m) => m.id !== memberId),
          controlDeskShifts: prev.controlDeskShifts.filter(
            (s) => s.memberId !== memberId
          ),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      void deleteControlDeskMember(memberId, mode);
      setEditingCdMember(null);
      showToast("Analista removido do Control Desk");
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  // ============================================================================
  // Handlers: Gestão (Ausências OFF, Mural de Avisos, Notas de Colaboradores)
  // ============================================================================
  const handleSaveAbsence = useCallback(
    async (absence: TeamAbsence): Promise<{ error: string | null }> => {
      const res = await upsertTeamAbsence(absence, mode);
      if (res.error) return res;

      setWorkspace((prev) => {
        const exists = prev.absences.some((a) => a.id === absence.id);
        const nextAbsences = exists
          ? prev.absences.map((a) => (a.id === absence.id ? absence : a))
          : [absence, ...prev.absences];
        const next: WorkspaceState = { ...prev, absences: nextAbsences };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast(`Ausência de ${absence.personName} salva`);
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteAbsence = useCallback(
    async (id: string): Promise<{ error: string | null }> => {
      const res = await deleteTeamAbsence(id, mode);
      if (res.error) {
        showToast(`Erro ao remover: ${res.error}`);
        return res;
      }
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          absences: prev.absences.filter((a) => a.id !== id),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast("Registro de ausência removido");
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleSaveAnnouncement = useCallback(
    async (ann: TeamAnnouncement): Promise<{ error: string | null }> => {
      const res = await upsertTeamAnnouncement(ann, mode);
      if (res.error) return res;

      setWorkspace((prev) => {
        const exists = prev.announcements.some((a) => a.id === ann.id);
        const nextAnn = exists
          ? prev.announcements.map((a) => (a.id === ann.id ? ann : a))
          : [ann, ...prev.announcements];
        const next: WorkspaceState = { ...prev, announcements: nextAnn };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast("Aviso salvo no mural");
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteAnnouncement = useCallback(
    async (id: string): Promise<{ error: string | null }> => {
      const res = await deleteTeamAnnouncement(id, mode);
      if (res.error) {
        showToast(`Erro ao remover aviso: ${res.error}`);
        return res;
      }
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          announcements: prev.announcements.filter((a) => a.id !== id),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast("Aviso excluído");
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleSaveNote = useCallback(
    async (note: EmployeeNote): Promise<{ error: string | null }> => {
      const res = await upsertEmployeeNote(note, mode);
      if (res.error) return res;

      setWorkspace((prev) => {
        const exists = prev.notes.some((n) => n.id === note.id);
        const nextNotes = exists
          ? prev.notes.map((n) => (n.id === note.id ? note : n))
          : [note, ...prev.notes];
        const next: WorkspaceState = { ...prev, notes: nextNotes };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast(`Nota adicionada ao dossiê de ${note.personName}`);
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteNote = useCallback(
    async (id: string): Promise<{ error: string | null }> => {
      const res = await deleteEmployeeNote(id, mode);
      if (res.error) {
        showToast(`Erro ao remover nota: ${res.error}`);
        return res;
      }
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          notes: prev.notes.filter((n) => n.id !== id),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast("Nota removida");
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleSaveTraining = useCallback(
    async (training: EmployeeTraining): Promise<{ error: string | null }> => {
      const res = await upsertEmployeeTraining(training, mode);
      if (res.error) return res;

      setWorkspace((prev) => {
        const exists = prev.trainings.some((t) => t.id === training.id);
        const nextTrainings = exists
          ? prev.trainings.map((t) => (t.id === training.id ? training : t))
          : [training, ...prev.trainings];
        const next: WorkspaceState = { ...prev, trainings: nextTrainings };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast(`Treinamento de ${training.personName} atualizado`);
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteTraining = useCallback(
    async (id: string): Promise<{ error: string | null }> => {
      const res = await deleteEmployeeTraining(id, mode);
      if (res.error) {
        showToast(`Erro ao remover treinamento: ${res.error}`);
        return res;
      }
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          trainings: prev.trainings.filter((t) => t.id !== id),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast("Treinamento removido");
      return { error: null };
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleDownloadExcel = useCallback(async () => {
    setDownloadingExcel(true);
    try {
      const url = `/api/export-excel?week=${encodeURIComponent(
        weekMonday
      )}&t=${Date.now()}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `Escala_5x2_CallCenter_ControlDesk_${weekMonday}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
      showToast("Excel (.xlsx) atualizado baixado com sucesso!");
    } catch {
      showToast("Erro ao gerar o Excel. Tente novamente.");
    } finally {
      setDownloadingExcel(false);
    }
  }, [weekMonday, showToast]);

  const handleSeedSupabase = useCallback(async () => {
    const res = await seedWorkspaceToSupabase(workspace);
    if (res.error) {
      showToast(`Erro ao gravar no Supabase: ${res.error}`);
      return;
    }
    setNeedsSeedInSupabase(false);
    setShowSupabaseModal(false);
    showToast("Dados sincronizados com sucesso no Supabase!");
  }, [workspace, showToast]);

  const handleResetLocalSeed = useCallback(() => {
    const fresh = createSeedWorkspaceState();
    setWorkspace(fresh);
    saveLocalState(fresh);
    setShowSupabaseModal(false);
    showToast("Dados originais das planilhas restaurados");
  }, [showToast]);

  const navGroups: {
    groupLabel: string;
    items: {
      id: AppSectionId;
      label: string;
      icon: React.ReactNode;
      badge?: { text: string; tone: "rose" | "navy" | "slate" };
    }[];
  }[] = [
    {
      groupLabel: "Operação & Escala",
      items: [
        {
          id: "overview",
          label: "Painel Geral",
          icon: <BarChart3 className="h-4 w-4" />,
        },
        {
          id: "callcenter",
          label: "Escala Call Center",
          icon: <Headphones className="h-4 w-4" />,
        },
        {
          id: "hourly",
          label: "Por Horário & TMA",
          icon: <Clock className="h-4 w-4" />,
        },
        {
          id: "controldesk",
          label: "Control Desk",
          icon: <ShieldCheck className="h-4 w-4" />,
        },
      ],
    },
    {
      groupLabel: "Gestão de Pessoas",
      items: [
        {
          id: "vacations",
          label: "Férias",
          icon: <Palmtree className="h-4 w-4" />,
          badge:
            activeVacationsCount > 0
              ? { text: String(activeVacationsCount), tone: "navy" }
              : undefined,
        },
        {
          id: "absences",
          label: "Quem está OFF",
          icon: <UserMinus className="h-4 w-4" />,
          badge:
            activeOffTodayCount > 0
              ? { text: String(activeOffTodayCount), tone: "rose" }
              : undefined,
        },
        {
          id: "people",
          label: "Equipe & Treinamentos",
          icon: <GraduationCap className="h-4 w-4" />,
          badge:
            pendingTrainingsCount > 0
              ? { text: String(pendingTrainingsCount), tone: "navy" }
              : undefined,
        },
        {
          id: "announcements",
          label: "Mural de Avisos",
          icon: <Megaphone className="h-4 w-4" />,
          badge:
            workspace.announcements.length > 0
              ? { text: String(workspace.announcements.length), tone: "slate" }
              : undefined,
        },
      ],
    },
  ];

  const currentMeta = SECTION_META[activeTab];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-navy-950 text-slate-200">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
            <CalendarRange className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold tracking-tight text-white">
              Central de Gestão
            </p>
            <p className="text-[10px] font-medium text-slate-400">
              Call Center &amp; Control Desk
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {navGroups.map((group) => (
          <div key={group.groupLabel}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {group.groupLabel}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? "bg-white text-navy-950 shadow-sm"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      {item.label}
                    </span>
                    {item.badge && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          item.badge.tone === "rose"
                            ? "bg-rose-500 text-white"
                            : active
                              ? "bg-navy-100 text-navy-900"
                              : "bg-white/15 text-slate-200"
                        }`}
                      >
                        {item.badge.text}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer status card */}
      <div className="space-y-2.5 border-t border-white/10 p-3.5 text-[11px]">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/5 p-2.5">
          <div>
            <span className="block text-[10px] text-slate-400">Setor Ativo</span>
            <strong className="font-mono text-xs text-white">
              {totalStaffCount} pessoas
            </strong>
          </div>
          <div>
            <span className="block text-[10px] text-slate-400">TMA Atual</span>
            <strong className="font-mono text-xs text-sky-300">
              {workspace.settings.tmaMinutes} min
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setShowSupabaseModal(true);
          }}
          className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
            mode === "supabase"
              ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30 hover:bg-emerald-500/25"
              : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30 hover:bg-amber-500/25"
          }`}
        >
          {mode === "supabase" ? (
            <>
              <Cloud className="h-3.5 w-3.5" />
              Supabase Conectado
            </>
          ) : (
            <>
              <CloudOff className="h-3.5 w-3.5" />
              Modo Local
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 max-w-[82vw] shadow-2xl">{renderSidebarContent()}</div>
          <div
            className="flex-1 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Header */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
                aria-label="Abrir menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">
                  {currentMeta.title}
                </h1>
                <p className="hidden truncate text-[11px] text-slate-500 sm:block">
                  {currentMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={downloadingExcel}
                onClick={() => void handleDownloadExcel()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                title="Baixar planilha Excel (.xlsx) formatada com Escala, Operação Sábado, Pausas Seg–Sex e Control Desk"
              >
                {downloadingExcel ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {downloadingExcel ? "Gerando Excel..." : "Baixar Excel (.xlsx)"}
                </span>
                <span className="sm:hidden">Excel</span>
              </button>

              {mode === "supabase" && (
                <button
                  type="button"
                  onClick={() => void refreshFromBackend()}
                  title="Sincronizar com Supabase"
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {needsSeedInSupabase && mode === "supabase" && (
            <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 shrink-0 text-emerald-700" />
                <div>
                  <p className="font-bold">
                    Supabase conectado, mas as tabelas ainda estão vazias!
                  </p>
                  <p className="text-emerald-800">
                    Clique no botão ao lado para gravar os colaboradores do Call Center +
                    Control Desk diretamente no banco.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSeedSupabase()}
                className="shrink-0 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
              >
                Popular dados iniciais no Supabase
              </button>
            </div>
          )}

          {bannerError && (
            <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              {bannerError}
            </div>
          )}

          {activeTab === "overview" && (
            <OverviewAnalyticsTab
              weekSummary={weekSummary}
              settings={workspace.settings}
              absences={workspace.absences}
              announcements={workspace.announcements}
              trainings={workspace.trainings}
              onChangeSettings={handleChangeSettings}
              onNavigateTab={navigateTo}
              onSelectHourlyDay={setHourlyDayIdx}
            />
          )}

          {activeTab === "callcenter" && (
            <CallCenterGridTab
              agents={workspace.agents}
              shifts={workspace.shifts}
              absences={workspace.absences}
              weekMonday={weekMonday}
              weekSummary={weekSummary}
              onChangeWeekMonday={setWeekMonday}
              onToggleShiftOff={handleToggleShiftOff}
              onEditAgent={(agent) => setEditingAgent(agent)}
              onAddAgent={() => setShowNewAgentModal(true)}
              onEditDayShift={(agent, shift, dayLabel) =>
                setEditingDayShift({
                  agentId: agent.id,
                  shiftDate: shift.shiftDate,
                  dayLabel,
                  fromTimeline: false,
                })
              }
              onOpenAbsences={() => navigateTo("absences")}
            />
          )}

          {activeTab === "hourly" && (
            <HourlyCapacityTab
              weekSummary={weekSummary}
              selectedDayIdx={hourlyDayIdx}
              settings={workspace.settings}
              onSelectDayIdx={setHourlyDayIdx}
              onChangeDemandHour={handleChangeDemandHour}
              onEditDayShift={(agent, shift, dayLabel) =>
                setEditingDayShift({
                  agentId: agent.id,
                  shiftDate: shift.shiftDate,
                  dayLabel,
                  fromTimeline: true,
                })
              }
            />
          )}

          {activeTab === "controldesk" && (
            <ControlDeskTab
              members={workspace.controlDeskMembers}
              shifts={workspace.controlDeskShifts}
              onToggleSaturdayWork={handleToggleControlDeskSaturday}
              onUpdateCompOffDate={handleUpdateCompOffDate}
              onAddMember={() => setShowNewCdModal(true)}
              onEditMember={(member) => setEditingCdMember(member)}
            />
          )}

          {activeTab === "vacations" && (
            <VacationsTab
              absences={workspace.absences}
              agents={workspace.agents}
              controlDeskMembers={workspace.controlDeskMembers}
              initialPersonId={vacationPreselectId}
              onSaveVacation={handleSaveAbsence}
              onDeleteVacation={handleDeleteAbsence}
            />
          )}

          {activeTab === "absences" && (
            <AbsencesTab
              absences={workspace.absences}
              agents={workspace.agents}
              controlDeskMembers={workspace.controlDeskMembers}
              initialPersonId={absencePreselectId}
              onSaveAbsence={handleSaveAbsence}
              onDeleteAbsence={handleDeleteAbsence}
            />
          )}

          {activeTab === "announcements" && (
            <AnnouncementsTab
              announcements={workspace.announcements}
              onSaveAnnouncement={handleSaveAnnouncement}
              onDeleteAnnouncement={handleDeleteAnnouncement}
            />
          )}

          {activeTab === "people" && (
            <PeopleNotesTab
              agents={workspace.agents}
              controlDeskMembers={workspace.controlDeskMembers}
              absences={workspace.absences}
              notes={workspace.notes}
              trainings={workspace.trainings}
              onSaveNote={handleSaveNote}
              onDeleteNote={handleDeleteNote}
              onSaveTraining={handleSaveTraining}
              onDeleteTraining={handleDeleteTraining}
              onQuickRegisterAbsence={(personId) => {
                setAbsencePreselectId(personId);
                setActiveTab("absences");
              }}
              onQuickRegisterVacation={(personId) => {
                setVacationPreselectId(personId);
                setActiveTab("vacations");
              }}
            />
          )}
        </main>
      </div>

      {/* Modais e Drawer lateral */}
      {(editingAgent || showNewAgentModal) && (
        <AgentModal
          agent={editingAgent}
          nextSortOrder={workspace.agents.length + 1}
          tmaMinutes={workspace.settings.tmaMinutes}
          onSave={handleSaveAgent}
          onDelete={editingAgent ? handleDeleteAgent : undefined}
          onClose={() => {
            setEditingAgent(null);
            setShowNewAgentModal(false);
          }}
        />
      )}

      {editingDayShift &&
        (() => {
          const activeAgent = workspace.agents.find(
            (a) => a.id === editingDayShift.agentId
          );
          if (!activeAgent) return null;
          const wd = getWeekday(editingDayShift.shiftDate);
          const shiftMap = buildShiftMap(workspace.shifts);
          const resolvedShift = resolveAgentShiftForDate(
            activeAgent,
            editingDayShift.shiftDate,
            wd,
            shiftMap
          );
          const timelineRows = editingDayShift.fromTimeline
            ? weekSummary.days[hourlyDayIdx]?.timeline ?? []
            : [];
          const currentTimelineIdx = editingDayShift.fromTimeline
            ? timelineRows.findIndex((r) => r.agent.id === activeAgent.id)
            : -1;

          return (
            <DayShiftModal
              agent={activeAgent}
              shift={resolvedShift}
              dayLabel={editingDayShift.dayLabel}
              isSaturday={wd === 6}
              tmaMinutes={workspace.settings.tmaMinutes}
              hasPrev={currentTimelineIdx > 0}
              hasNext={
                currentTimelineIdx >= 0 &&
                currentTimelineIdx < timelineRows.length - 1
              }
              onNavigateSibling={
                editingDayShift.fromTimeline && currentTimelineIdx >= 0
                  ? (dir) => {
                      const nextRow = timelineRows[currentTimelineIdx + dir];
                      if (!nextRow) return;
                      setEditingDayShift({
                        agentId: nextRow.agent.id,
                        shiftDate: editingDayShift.shiftDate,
                        dayLabel: editingDayShift.dayLabel,
                        fromTimeline: true,
                      });
                    }
                  : undefined
              }
              onSave={handleSaveDayShift}
              onClose={() => setEditingDayShift(null)}
            />
          );
        })()}

      {(editingCdMember || showNewCdModal) && (
        <ControlDeskMemberModal
          member={editingCdMember}
          nextSortOrder={workspace.controlDeskMembers.length + 1}
          onSave={handleSaveCdMember}
          onDelete={editingCdMember ? handleDeleteCdMember : undefined}
          onClose={() => {
            setEditingCdMember(null);
            setShowNewCdModal(false);
          }}
        />
      )}

      {showSupabaseModal && (
        <SupabaseSetupModal
          mode={mode}
          needsSeed={needsSeedInSupabase}
          onSeedSupabase={handleSeedSupabase}
          onResetLocalSeed={handleResetLocalSeed}
          onClose={() => setShowSupabaseModal(false)}
        />
      )}

      {/* Toast flutuante */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
