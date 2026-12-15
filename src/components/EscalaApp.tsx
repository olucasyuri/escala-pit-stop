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
  Headphones,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { OverviewAnalyticsTab } from "@/components/OverviewAnalyticsTab";
import { CallCenterGridTab } from "@/components/CallCenterGridTab";
import { HourlyCapacityTab } from "@/components/HourlyCapacityTab";
import { ControlDeskTab } from "@/components/ControlDeskTab";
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
  loadWorkspace,
  saveLocalState,
  seedWorkspaceToSupabase,
  upsertAnalyticsSettings,
  upsertCallCenterAgent,
  upsertCallCenterShift,
  upsertCallCenterShiftsBulk,
  upsertControlDeskMember,
  upsertControlDeskShift,
} from "@/lib/repository";
import {
  buildShiftMap,
  computeWeekAnalytics,
  getDefaultCompOffMonday,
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
  PauseBlock,
  StorageMode,
  WorkspaceState,
} from "@/types/schedule";

type ActiveTab = "overview" | "callcenter" | "hourly" | "controldesk";

export function EscalaApp() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    createSeedWorkspaceState()
  );
  const [mode, setMode] = useState<StorageMode>("local");
  const [needsSeedInSupabase, setNeedsSeedInSupabase] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [weekMonday, setWeekMonday] = useState<string>(INITIAL_WEEK_MONDAY);
  const [hourlyDayIdx, setHourlyDayIdx] = useState<number>(0);

  // Modais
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
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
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

  // Sempre espelha no localStorage quando em modo local
  const persistLocalIfNeeded = useCallback(
    (next: WorkspaceState, currentMode: StorageMode) => {
      if (currentMode === "local") {
        saveLocalState(next);
      }
    },
    []
  );

  const weekSummary = useMemo(
    () =>
      computeWeekAnalytics(
        workspace.agents,
        weekMonday,
        workspace.shifts,
        workspace.settings
      ),
    [workspace.agents, weekMonday, workspace.shifts, workspace.settings]
  );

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
              pauses,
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

  const tabs: {
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: "overview",
      label: "Visão Geral & Analítico",
      shortLabel: "Analítico",
      icon: <BarChart3 className="h-4 w-4" />,
    },
    {
      id: "callcenter",
      label: "Escala Call Center (5×2)",
      shortLabel: "Call Center",
      icon: <Headphones className="h-4 w-4" />,
    },
    {
      id: "hourly",
      label: "Por Horário & TMA",
      shortLabel: "Por Horário",
      icon: <Clock className="h-4 w-4" />,
    },
    {
      id: "controldesk",
      label: "Control Desk (Sábados)",
      shortLabel: "Control Desk",
      icon: <ShieldCheck className="h-4 w-4" />,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex h-16 items-center justify-between gap-3">
            {/* Marca */}
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-white shadow-sm">
                <CalendarRange className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">
                  Escala 5×2 — Operação Integrada
                </h1>
                <p className="hidden text-[11px] text-slate-500 sm:block">
                  Call Center (07:12 · TMA {workspace.settings.tmaMinutes}m) &amp; Control
                  Desk (08h–18h)
                </p>
              </div>
            </div>

            {/* Ações: Baixar Excel (.xlsx) + Status Supabase + Sync */}
            <div className="flex items-center gap-2">
              <a
                href={`/api/export-excel?week=${encodeURIComponent(weekMonday)}`}
                download={`Escala_5x2_CallCenter_ControlDesk_${weekMonday}.xlsx`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                title="Baixar planilha Excel (.xlsx) formatada com Escala, Pausas 10-20-10 e Control Desk"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Baixar Excel (.xlsx)</span>
                <span className="sm:hidden">Excel</span>
              </a>

              <button
                type="button"
                onClick={() => setShowSupabaseModal(true)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  mode === "supabase"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                }`}
              >
                {mode === "supabase" ? (
                  <>
                    <Cloud className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Supabase Conectado</span>
                    <span className="sm:hidden">Nuvem</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Modo Local (Config. Supabase)</span>
                    <span className="sm:hidden">Local</span>
                  </>
                )}
              </button>

              {mode === "supabase" && (
                <button
                  type="button"
                  onClick={() => void refreshFromBackend()}
                  title="Recarregar do Supabase"
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>
          </div>

          {/* Navegação por Abas */}
          <nav className="-mb-px flex gap-1 overflow-x-auto pb-0.5">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition sm:text-sm ${
                    active
                      ? "border-navy-900 text-navy-900"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                  }`}
                >
                  {tab.icon}
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Banners informativos (Seed inicial Supabase / Erros) */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {needsSeedInSupabase && mode === "supabase" && (
          <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <Database className="h-5 w-5 shrink-0 text-emerald-700" />
              <div>
                <p className="font-bold">
                  Supabase conectado, mas as tabelas ainda estão vazias!
                </p>
                <p className="text-emerald-800">
                  Clique no botão ao lado para gravar os 15 colaboradores do Call Center
                  + 3 analistas do Control Desk (Dez/26 e Jan/27) diretamente no banco.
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

        {/* Conteúdo da Aba Ativa */}
        {activeTab === "overview" && (
          <OverviewAnalyticsTab
            weekSummary={weekSummary}
            settings={workspace.settings}
            controlDeskMembers={workspace.controlDeskMembers}
            controlDeskShifts={workspace.controlDeskShifts}
            onChangeSettings={handleChangeSettings}
            onNavigateTab={setActiveTab}
            onSelectHourlyDay={setHourlyDayIdx}
          />
        )}

        {activeTab === "callcenter" && (
          <CallCenterGridTab
            agents={workspace.agents}
            shifts={workspace.shifts}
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
      </main>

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
