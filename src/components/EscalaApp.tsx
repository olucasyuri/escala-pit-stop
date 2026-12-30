"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bot,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Cloud,
  CloudOff,
  Crown,
  Database,
  FileSpreadsheet,
  Fingerprint,
  GraduationCap,
  Headphones,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  Palmtree,
  PhoneCall,
  RefreshCw,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserMinus,
  Wand2,
  X,
} from "lucide-react";
import {
  OverviewAnalyticsTab,
  type AppSectionId,
} from "@/components/OverviewAnalyticsTab";
import { CallCenterGridTab } from "@/components/CallCenterGridTab";
import { HourlyCapacityTab } from "@/components/HourlyCapacityTab";
import { SmartDailyPlannerTab } from "@/components/SmartDailyPlannerTab";
import { ControlDeskTab } from "@/components/ControlDeskTab";
import { HolidaysPanelTab } from "@/components/HolidaysPanelTab";
import {
  TelephonyMonitorTab,
  type TelephonySubView,
} from "@/components/TelephonyMonitorTab";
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
import { ChangePasswordModal } from "@/components/ChangePasswordModal";
import { ChatTab } from "@/components/ChatTab";
import { NotificationBell } from "@/components/NotificationBell";
import { RhidAttendanceTab } from "@/components/RhidAttendanceTab";
import { SofthubsAgendaTab } from "@/components/SofthubsAgendaTab";
import { RechamadosMonitorTab } from "@/components/RechamadosMonitorTab";
import { PauseAuditTab } from "@/components/PauseAuditTab";
import { DiscordBotTab } from "@/components/DiscordBotTab";
import { PevAgendaTab } from "@/components/PevAgendaTab";
import { PevAbsencesTab } from "@/components/PevAbsencesTab";
import { PevRhidTab } from "@/components/PevRhidTab";
import { UserManagementTab } from "@/components/UserManagementTab";
import { HOGWARTS_HOUSES, type AuthUser } from "@/lib/hogwartsTheme";
import {
  createUnthrottledPoller,
  playDiscordLikeChime,
  registerNotificationServiceWorker,
  showDesktopPopup,
} from "@/lib/desktopNotifications";
import type { ChatChannelSummary } from "@/types/chat";
import {
  deleteCallCenterAgent,
  deleteControlDeskMember,
  deleteEmployeeNote,
  deleteEmployeeTraining,
  deleteSpecialDate,
  deleteTeamAbsence,
  deleteTeamAnnouncement,
  loadWorkspace,
  saveLocalState,
  seedWorkspaceToSupabase,
  upsertAnalyticsSettings,
  upsertCallCenterAgent,
  upsertCallCenterAgentsBulk,
  upsertCallCenterShift,
  upsertCallCenterShiftsBatch,
  upsertCallCenterShiftsBulk,
  upsertControlDeskMember,
  upsertControlDeskShift,
  upsertEmployeeNote,
  upsertEmployeeTraining,
  upsertSpecialDate,
  upsertTeamAbsence,
  upsertTeamAnnouncement,
} from "@/lib/repository";
import {
  addDays,
  buildShiftMap,
  computeWeekAnalytics,
  getAbsencePhase,
  getCurrentWeekMondayIso,
  getDefaultCompOffMonday,
  getTodayIso,
  getTodayWeekdayIndex,
  getWeekday,
  parseIsoDate,
  resolveAgentShiftForDate,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import { createSeedWorkspaceState } from "@/lib/seedData";
import {
  buildAgentCoachingInsights,
  buildScheduleOptimizationPlan,
} from "@/lib/scheduleOptimizer";
import {
  buildMonthlySmartPlan,
  buildWeeklySmartPlan,
  type DailySmartAgentItem,
  type DailySmartPlan,
  type MonthlySmartPlan,
  type WeeklySmartPlan,
} from "@/lib/dailySmartPlanner";
import type { TelephonyAnalyticsResponse } from "@/types/telephony";
import type {
  WorkdeskHistoryResponse,
  WorkdeskTvLiveResponse,
} from "@/types/workdesk";
import type {
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  EmployeeNote,
  EmployeeTraining,
  PauseBlock,
  SpecialDateItem,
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
    title: "Painel Geral — Capacidade & Operação",
    subtitle: "Resumo executivo do dia e quantas ligações comportamos por hora, dia, semana e mês",
  },
  callcenter: {
    title: "Escalas & Pausas — Grade 5×2",
    subtitle: "Grade semanal interativa, folgas 5×2, alertas OFF e edição rápida de operadores",
  },
  hourly: {
    title: "Escalas & Pausas — Linha do Tempo & TMA",
    subtitle: "Turnos em cascata, pausas NR-17 (10-20-10) e sobra/falta por hora",
  },
  smart_planner: {
    title: "Escalas & Pausas — Projeção Mensal",
    subtitle: "Sugestão mensal e diária de chegadas e pausas cruzando Central, folgas e férias",
  },
  controldesk: {
    title: "Escalas & Pausas — Control Desk",
    subtitle: "Escala 08h às 18h, revezamento de sábados e folgas compensatórias",
  },
  holidays: {
    title: "Escalas & Pausas — Feriados & Folgas",
    subtitle: "Feriados, vésperas, trocas de folga e meta de escalados por data",
  },
  telephony: {
    title: "Central Telefônica — TV Workdesk",
    subtitle: "Tempo real (30s), histórico Seg–Sex 07h–23:59, otimizador NR-17 e previsão",
  },
  agenda_ocs: {
    title: "Agenda & OCs — PITSTOP",
    subtitle: "Ocorrências abertas e fechadas, filas, Produtividade 360° e rechamados (15d)",
  },
  rechamados: {
    title: "Rechamados do Dia — Radar ao Vivo",
    subtitle: "Radar técnico ao vivo · padrão 3+ rechamados (exclui Financeiro e Comercial)",
  },
  rhid: {
    title: "Ponto & Pausas — RHiD",
    subtitle: "Batidas reais de ponto, atrasos e saldo consolidado do Banco de Horas",
  },
  pause_audit: {
    title: "Ponto & Pausas — Auditoria Pausa × Ponto",
    subtitle: "Cruzamento TV × RHiD em tempo real com tolerância de 5 min",
  },
  discord_bot: {
    title: "Central de Disparos — Discord (Lord Voldemort)",
    subtitle: "Controle unificado de todos os disparos, destinatários, diagnósticos de DM e regras do bot",
  },
  pev_agenda: {
    title: "PEV — Regiões — Agenda & Produção",
    subtitle: "Remoto (Interno) × Presencial (Externa) e Horário Marcado nas 7 regiões (separado da Matriz)",
  },
  pev_absences: {
    title: "PEV — Regiões — Férias, Folgas & Faltas",
    subtitle: "Ausências exclusivas do PEV com disparo automático ao Control Desk no dia 1º e no dia da folga",
  },
  pev_rhid: {
    title: "PEV — Regiões — Ponto & Auditoria",
    subtitle: "Entrada no ponto RHiD × 1ª resposta na Agenda PEV (detecção de demora pós-ponto)",
  },
  vacations: {
    title: "Pessoas, Férias & OFF — Férias",
    subtitle: "Períodos programados, previsão de retorno e integração na escala",
  },
  absences: {
    title: "Pessoas, Férias & OFF — Quem está OFF Hoje",
    subtitle: "Somente ausências ativas na data; faltas futuras entram automaticamente no dia",
  },
  people: {
    title: "Pessoas, Férias & OFF — Equipe & Treinamentos",
    subtitle: "Cadastro completo com feedbacks, avaliações e treinamentos específicos",
  },
  announcements: {
    title: "Comunicação — Mural de Avisos",
    subtitle: "Avisos fixados e cópia formatada em 1 clique para o WhatsApp",
  },
  chat: {
    title: "Comunicação — Corujal (Chat)",
    subtitle: "Mensagens diretas, grupos da operação e alertas internos",
  },
  users: {
    title: "Acessos & Usuários",
    subtitle: "Criação de novos logins, reset de senhas e permissões da gestão",
  },
};

interface EscalaAppProps {
  currentUser: AuthUser;
  onUserChange: (user: AuthUser) => void;
  onLogout: () => Promise<void>;
}

export function EscalaApp({
  currentUser,
  onUserChange,
  onLogout,
}: EscalaAppProps) {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    createSeedWorkspaceState()
  );
  const [mode, setMode] = useState<StorageMode>("local");
  const [needsSeedInSupabase, setNeedsSeedInSupabase] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const initialAppVersionRef = useRef<string | null>(null);
  const lastVersionCheckRef = useRef<number>(0);
  const [appUpdate, setAppUpdate] = useState<{
    version: string;
    note: string | null;
  } | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<
    string | null
  >(null);

  const [activeTab, setActiveTab] = useState<AppSectionId>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [weekMonday, setWeekMonday] = useState<string>(() =>
    getCurrentWeekMondayIso()
  );
  const [hourlyDayIdx, setHourlyDayIdx] = useState<number>(() =>
    getTodayWeekdayIndex()
  );
  const [plannerMonth, setPlannerMonth] = useState<{ year: number; month: number }>(() => {
    const { year, month, day } = parseIsoDate(getTodayIso());
    if (day >= 15) {
      return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
    }
    return { year, month };
  });
  const lastCalendarDayRef = useRef<string>(getTodayIso());

  // Ao virar o dia com o site aberto, acompanha automaticamente o calendário
  useEffect(() => {
    const syncCalendarDay = () => {
      const nowIso = getTodayIso();
      if (nowIso !== lastCalendarDayRef.current) {
        lastCalendarDayRef.current = nowIso;
        setWeekMonday(getCurrentWeekMondayIso());
        setHourlyDayIdx(getTodayWeekdayIndex(nowIso));
      }
    };
    const onVis = () => {
      if (document.visibilityState === "visible") syncCalendarDay();
    };
    const timer = setInterval(syncCalendarDay, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  const [absencePreselectId, setAbsencePreselectId] = useState<string | null>(null);
  const [vacationPreselectId, setVacationPreselectId] = useState<string | null>(null);
  const [downloadingExcel, setDownloadingExcel] = useState(false);

  // Hub Central Telefônica compartilhado entre todas as telas de gestão
  const [telephonyData, setTelephonyData] = useState<TelephonyAnalyticsResponse | null>(
    null
  );
  const [workdeskLive, setWorkdeskLive] = useState<WorkdeskTvLiveResponse | null>(null);
  const [workdeskHistory, setWorkdeskHistory] =
    useState<WorkdeskHistoryResponse | null>(null);
  const [telephonySubView, setTelephonySubView] =
    useState<TelephonySubView>("live");
  const [applyingOptimization, setApplyingOptimization] = useState(false);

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
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [chatTargetChannel, setChatTargetChannel] = useState<string | null>(null);
  const [activeChatChannel, setActiveChatChannel] = useState<string>("geral");
  const [livePopup, setLivePopup] = useState<{
    id: string;
    title: string;
    body: string;
    actionLabel: string;
    targetTab: AppSectionId;
    channelKey?: string;
  } | null>(null);

  const settingsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenChatMsgIdsRef = useRef<Set<string> | null>(null);
  const seenAnnIdsRef = useRef<Set<string> | null>(null);
  const activeTabRef = useRef<AppSectionId>(activeTab);
  activeTabRef.current = activeTab;
  const activeChatChannelRef = useRef<string>(activeChatChannel);
  activeChatChannelRef.current = activeChatChannel;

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

  const refreshTelephonyHub = useCallback(async () => {
    try {
      const res = await fetch("/api/telephony?minSec=10", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as TelephonyAnalyticsResponse;
      if (json && json.kpis) {
        setTelephonyData(json);
      }
    } catch {
      // silencioso — se ainda não houver dados ou offline, a UI continua operando
    }
  }, []);

  useEffect(() => {
    void refreshTelephonyHub();
  }, [refreshTelephonyHub]);

  // Histórico consolidado da Central Workdesk (para ponderar desempenho diário)
  useEffect(() => {
    let mounted = true;
    const loadWorkdeskHist = async () => {
      try {
        const res = await fetch("/api/telephony/workdesk-history", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as WorkdeskHistoryResponse;
        if (mounted && json && Array.isArray(json.operators)) {
          setWorkdeskHistory(json);
        }
      } catch {
        // silencioso
      }
    };
    void loadWorkdeskHist();
    return () => {
      mounted = false;
    };
  }, []);

  // Pulso ao vivo da nova Central (TV Workdesk) para o Painel Geral
  useEffect(() => {
    let mounted = true;
    const loadLivePulse = async () => {
      try {
        const res = await fetch(`/api/telephony/live?t=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as WorkdeskTvLiveResponse;
        if (mounted && json?.live) setWorkdeskLive(json);
      } catch {
        // silencioso
      }
    };
    void loadLivePulse();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void loadLivePulse();
      }
    }, 60_000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  // Registra Service Worker (/sw.js) e escuta cliques nos pop-ups nativos do Windows
  useEffect(() => {
    void registerNotificationServiceWorker();
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        targetTab?: AppSectionId;
        channelKey?: string | null;
      } | null;
      if (data?.type === "HP_NOTIFICATION_CLICK") {
        if (data.channelKey) {
          setChatTargetChannel(data.channelKey);
        }
        if (data.targetTab) {
          setActiveTab(data.targetTab);
        }
      }
    };
    navigator.serviceWorker.addEventListener("message", handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", handleSwMessage);
    };
  }, []);

  // Atualiza título da aba do navegador com contador de não lidas: "(3) 🦉 Mapa do Maroto Ops"
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title =
      chatUnreadCount > 0
        ? `(${chatUnreadCount}) 🦉 Mapa do Maroto Ops`
        : "Mapa do Maroto Ops — Escala 5×2, Call Center & Control Desk";
  }, [chatUnreadCount]);

  // Polling via Web Worker (não sofre redução em abas em segundo plano!) -> dispara Pop-up Desktop + Som + Card In-App
  useEffect(() => {
    let active = true;
    const me = currentUser.username.toLowerCase();

    const triggerInAppPopup = (popup: {
      id: string;
      title: string;
      body: string;
      actionLabel: string;
      targetTab: AppSectionId;
      channelKey?: string;
    }) => {
      setLivePopup(popup);
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      popupTimerRef.current = setTimeout(() => {
        setLivePopup((cur) => (cur?.id === popup.id ? null : cur));
      }, 7500);
    };

    const pollUnread = async () => {
      try {
        const res = await fetch(`/api/chat?summaryOnly=1&t=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          totalUnread?: number;
          inbox?: ChatChannelSummary[];
        };
        if (!active) return;

        if (typeof json.totalUnread === "number") {
          setChatUnreadCount(json.totalUnread);
        }

        const inboxList = json.inbox || [];
        if (!seenChatMsgIdsRef.current) {
          seenChatMsgIdsRef.current = new Set(
            inboxList.map((i) => i.lastMessageId).filter(Boolean)
          );
          return;
        }

        for (const item of inboxList) {
          if (!item.lastMessageId) continue;
          if (seenChatMsgIdsRef.current.has(item.lastMessageId)) continue;
          seenChatMsgIdsRef.current.add(item.lastMessageId);

          if (item.lastSenderUsername.toLowerCase() === me) continue;
          if (item.unreadCount <= 0) continue;

          const isViewingSameChannel =
            activeTabRef.current === "chat" &&
            activeChatChannelRef.current === item.channelKey &&
            typeof document !== "undefined" &&
            !document.hidden;

          if (isViewingSameChannel) continue;

          const channelLabel =
            item.channelKey === "geral"
              ? "Alinhamento Geral"
              : item.channelKey === "grp:voldemort-alertas"
                ? "🐍 Lord Voldemort · Pausa × Ponto"
                : item.channelKey.startsWith("grp:")
                  ? "Grupo do Corujal"
                  : "Mensagem Direta";

          const previewText =
            item.lastHasImage && !item.lastBody
              ? "📷 Enviou uma imagem"
              : item.lastHasImage
                ? `📷 ${item.lastBody}`
                : item.lastBody;

          playDiscordLikeChime();

          void showDesktopPopup({
            title: `🦉 ${item.lastSenderName} · ${channelLabel}`,
            body: previewText.slice(0, 140),
            tag: `chat-${item.lastMessageId}`,
            targetTab: "chat",
            channelKey: item.channelKey,
            onClick: () => {
              setChatTargetChannel(item.channelKey);
              setActiveTab("chat");
            },
          });

          triggerInAppPopup({
            id: item.lastMessageId,
            title: `🦉 ${item.lastSenderName} (${channelLabel})`,
            body: previewText.slice(0, 140),
            actionLabel: "Responder →",
            targetTab: "chat",
            channelKey: item.channelKey,
          });
        }
      } catch {
        // silencioso
      }
    };

    void pollUnread();
    const stopPoller = createUnthrottledPoller(4000, () => {
      void pollUnread();
    });
    return () => {
      active = false;
      stopPoller();
    };
  }, [currentUser.username]);

  // Atualiza o título da aba igual ao WhatsApp Web: "(N) 🦉 Mapa do Maroto Ops"
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title =
      chatUnreadCount > 0
        ? `(${chatUnreadCount}) 🦉 Mapa do Maroto Ops`
        : "Mapa do Maroto Ops — Gestão 5×2 & Corujal";
  }, [chatUnreadCount]);

  // Monitora novos avisos publicados no Mural (via Web Worker a cada 45s) e dispara Pop-up Desktop
  useEffect(() => {
    if (loading) return;
    if (!seenAnnIdsRef.current) {
      seenAnnIdsRef.current = new Set(workspace.announcements.map((a) => a.id));
    }
    const stopAnnPoller = createUnthrottledPoller(45000, () => {
      void (async () => {
        try {
          const res = await loadWorkspace();
          const latestAnns = res.state.announcements || [];
          if (!seenAnnIdsRef.current) {
            seenAnnIdsRef.current = new Set(latestAnns.map((a) => a.id));
            return;
          }
          let foundNew = false;
          for (const ann of latestAnns) {
            if (seenAnnIdsRef.current.has(ann.id)) continue;
            seenAnnIdsRef.current.add(ann.id);
            foundNew = true;
            playDiscordLikeChime();
            void showDesktopPopup({
              title: `📢 Novo Aviso: ${ann.title}`,
              body: ann.content.slice(0, 140),
              tag: `ann-${ann.id}`,
              targetTab: "announcements",
              onClick: () => setActiveTab("announcements"),
            });
            setLivePopup({
              id: `ann-${ann.id}`,
              title: `📢 Novo Aviso: ${ann.title}`,
              body: ann.content.slice(0, 140),
              actionLabel: "Ver aviso →",
              targetTab: "announcements",
            });
            if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
            popupTimerRef.current = setTimeout(() => setLivePopup(null), 8000);
          }
          if (foundNew) {
            setWorkspace((prev) => ({ ...prev, announcements: latestAnns }));
          }
        } catch {
          // silencioso
        }
      })();
    });
    return () => stopAnnPoller();
  }, [loading, workspace.announcements]);

  // Monitoramento global de nova versão / hotfix publicado (avisa todos os usuários logados)
  useEffect(() => {
    let cancelled = false;

    const checkAppVersion = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastVersionCheckRef.current < 15_000) return;
      lastVersionCheckRef.current = now;
      try {
        const res = await fetch(`/api/version?t=${now}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          version?: string;
          note?: string | null;
        };
        const ver = String(json.version || "").trim();
        if (!ver || cancelled) return;
        if (initialAppVersionRef.current === null) {
          initialAppVersionRef.current = ver;
        } else if (ver !== initialAppVersionRef.current) {
          setAppUpdate({ version: ver, note: json.note || null });
        }
      } catch {
        // silencioso — tenta novamente no próximo ciclo
      }
    };

    void checkAppVersion(true);

    const intervalId = window.setInterval(() => {
      if (
        typeof document === "undefined" ||
        document.visibilityState === "visible"
      ) {
        void checkAppVersion(true);
      }
    }, 45_000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkAppVersion(false);
      }
    };
    const onFocus = () => {
      void checkAppVersion(false);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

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
      workspace.absences.filter(
        (a) =>
          a.reasonType !== "ferias" && getAbsencePhase(a, todayIso) === "ativo"
      ).length,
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

  const optimizationPlan = useMemo(
    () =>
      telephonyData && telephonyData.kpis.totalCalls > 0
        ? buildScheduleOptimizationPlan(
            workspace.agents,
            telephonyData,
            workspace.settings.tmaMinutes
          )
        : null,
    [workspace.agents, telephonyData, workspace.settings.tmaMinutes]
  );

  const coachingInsights = useMemo(
    () =>
      buildAgentCoachingInsights(
        workspace.agents,
        telephonyData,
        workspace.settings.tmaMinutes
      ),
    [workspace.agents, telephonyData, workspace.settings.tmaMinutes]
  );

  const isSmartPlannerActive = activeTab === "smart_planner";

  const weeklySmartPlan = useMemo(() => {
    if (!isSmartPlannerActive) return null;
    return buildWeeklySmartPlan({
      agents: workspace.agents,
      shifts: workspace.shifts,
      absences: workspace.absences,
      specialDates: workspace.specialDates,
      weekMonday,
      settings: workspace.settings,
      telephony: telephonyData,
      workdeskHistory,
    });
  }, [
    isSmartPlannerActive,
    workspace.agents,
    workspace.shifts,
    workspace.absences,
    workspace.specialDates,
    weekMonday,
    workspace.settings,
    telephonyData,
    workdeskHistory,
  ]);

  const monthlySmartPlan = useMemo(() => {
    if (!isSmartPlannerActive) return null;
    return buildMonthlySmartPlan({
      year: plannerMonth.year,
      month: plannerMonth.month,
      agents: workspace.agents,
      shifts: workspace.shifts,
      absences: workspace.absences,
      specialDates: workspace.specialDates,
      settings: workspace.settings,
      telephony: telephonyData,
      workdeskHistory,
    });
  }, [
    isSmartPlannerActive,
    plannerMonth.year,
    plannerMonth.month,
    workspace.agents,
    workspace.shifts,
    workspace.absences,
    workspace.specialDates,
    workspace.settings,
    telephonyData,
    workdeskHistory,
  ]);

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

  const openTelephonySection = useCallback((subView: TelephonySubView = "live") => {
    setTelephonySubView(subView);
    setActiveTab("telephony");
    setMobileMenuOpen(false);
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

  const handleSaveSpecialDate = useCallback(
    async (item: SpecialDateItem, markAllOff: boolean) => {
      const res = await upsertSpecialDate(item, mode);
      if (res.error) {
        showToast(`Erro ao salvar data: ${res.error}`);
        return;
      }

      let extraShifts: CallCenterShift[] = [];
      if (markAllOff) {
        extraShifts = workspace.agents
          .filter((a) => a.active)
          .map((a) => ({
            id: `${a.id}__${item.dateIso}`,
            agentId: a.id,
            shiftDate: item.dateIso,
            isOff: true,
            startTime: null,
            endTime: null,
            customPauses: null,
          }));
        await upsertCallCenterShiftsBatch(extraShifts, mode);
      }

      setWorkspace((prev) => {
        const filteredDates = prev.specialDates.filter(
          (d) => d.id !== item.id && d.dateIso !== item.dateIso
        );
        const nextDates = [...filteredDates, item].sort((a, b) =>
          a.dateIso.localeCompare(b.dateIso)
        );
        let nextShifts = prev.shifts;
        if (extraShifts.length > 0) {
          const overrideKeys = new Set(
            extraShifts.map((s) => `${s.agentId}__${s.shiftDate}`)
          );
          nextShifts = [
            ...prev.shifts.filter(
              (s) => !overrideKeys.has(`${s.agentId}__${s.shiftDate}`)
            ),
            ...extraShifts,
          ];
        }
        const next: WorkspaceState = {
          ...prev,
          specialDates: nextDates,
          shifts: nextShifts,
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      showToast(
        markAllOff
          ? `${item.title} salva e toda a equipe marcada como Feriado/OFF`
          : `${item.title} salva no painel`
      );
    },
    [workspace.agents, mode, persistLocalIfNeeded, showToast]
  );

  const handleDeleteSpecialDate = useCallback(
    async (id: string) => {
      const res = await deleteSpecialDate(id, mode);
      if (res.error) {
        showToast(`Erro ao remover data: ${res.error}`);
        return;
      }
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          specialDates: prev.specialDates.filter((d) => d.id !== id),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });
      showToast("Data removida do painel");
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleSwapDayOff = useCallback(
    async (
      agent: CallCenterAgent,
      workDateIso: string,
      offDateIso: string
    ) => {
      const workWd = getWeekday(workDateIso);
      const workShift: CallCenterShift = {
        id: `${agent.id}__${workDateIso}`,
        agentId: agent.id,
        shiftDate: workDateIso,
        isOff: false,
        startTime: workWd === 6 ? agent.saturdayStart : agent.defaultStart,
        endTime: workWd === 6 ? agent.saturdayEnd : agent.defaultEnd,
        customPauses: null,
      };
      const offShift: CallCenterShift = {
        id: `${agent.id}__${offDateIso}`,
        agentId: agent.id,
        shiftDate: offDateIso,
        isOff: true,
        startTime: null,
        endTime: null,
        customPauses: null,
      };

      const res = await upsertCallCenterShiftsBatch([workShift, offShift], mode);
      if (res.error) {
        showToast(`Erro ao aplicar troca: ${res.error}`);
        return;
      }

      setWorkspace((prev) => {
        const filtered = prev.shifts.filter(
          (s) =>
            !(
              s.agentId === agent.id &&
              (s.shiftDate === workDateIso || s.shiftDate === offDateIso)
            )
        );
        const next: WorkspaceState = {
          ...prev,
          shifts: [...filtered, workShift, offShift],
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      showToast(
        `Troca aplicada: ${agent.name} trabalha em ${workDateIso
          .split("-")
          .reverse()
          .join("/")} e folga em ${offDateIso.split("-").reverse().join("/")}`
      );
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleOpenWeekForDate = useCallback((dateIso: string) => {
    const wd = getWeekday(dateIso);
    const deltaToMonday = wd === 0 ? -6 : 1 - wd;
    setWeekMonday(addDays(dateIso, deltaToMonday));
    setActiveTab("callcenter");
  }, []);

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
  // Handlers: Aplicação em 1 Clique das Sugestões da Central Telefônica
  // ============================================================================
  const handleApplyOptimizationAll = useCallback(
    async (scope: "pauses_only" | "shifts_and_pauses" | "saturday_only") => {
      if (!optimizationPlan || optimizationPlan.items.length === 0) return;
      setApplyingOptimization(true);
      try {
        const itemById = new Map(
          optimizationPlan.items.map((it) => [it.agentId, it])
        );
        const updatedAgents: CallCenterAgent[] = [];
        const updatedAgentMap = new Map<string, CallCenterAgent>();

        for (const ag of workspace.agents) {
          const sug = itemById.get(ag.id);
          if (!sug) continue;
          let nextAg: CallCenterAgent;
          if (scope === "pauses_only") {
            nextAg = {
              ...ag,
              pauses: sug.suggestedPausesForCurrentShift,
              saturdayPauses: sug.suggestedSatPauses,
            };
          } else if (scope === "saturday_only") {
            nextAg = {
              ...ag,
              saturdayStart: sug.suggestedSatStart,
              saturdayEnd: sug.suggestedSatEnd,
              saturdayPauses: sug.suggestedSatPauses,
            };
          } else {
            nextAg = {
              ...ag,
              defaultStart: sug.suggestedStart,
              defaultEnd: sug.suggestedEnd,
              pauses: sug.suggestedPausesForNewShift,
            };
          }
          updatedAgents.push(nextAg);
          updatedAgentMap.set(ag.id, nextAg);
        }

        if (updatedAgents.length === 0) return;

        const syncedShifts: CallCenterShift[] = [];
        for (const s of workspace.shifts) {
          if (s.isOff) continue;
          const nextAg = updatedAgentMap.get(s.agentId);
          if (!nextAg) continue;
          const isSat = getWeekday(s.shiftDate) === 6;
          if (scope === "saturday_only" && !isSat) continue;
          if (scope === "shifts_and_pauses" && isSat) continue;
          syncedShifts.push({
            ...s,
            startTime: isSat ? nextAg.saturdayStart : nextAg.defaultStart,
            endTime: isSat ? nextAg.saturdayEnd : nextAg.defaultEnd,
            customPauses: null,
          });
        }

        const agRes = await upsertCallCenterAgentsBulk(updatedAgents, mode);
        if (agRes.error) {
          showToast(`Erro ao aplicar otimização: ${agRes.error}`);
          return;
        }
        if (syncedShifts.length > 0) {
          const shRes = await upsertCallCenterShiftsBulk(syncedShifts, mode);
          if (shRes.error) {
            showToast(`Turnos parcialmente atualizados: ${shRes.error}`);
            return;
          }
        }

        const shiftById = new Map(syncedShifts.map((s) => [s.id, s]));
        setWorkspace((prev) => {
          const next: WorkspaceState = {
            ...prev,
            agents: prev.agents.map((a) => updatedAgentMap.get(a.id) ?? a),
            shifts: prev.shifts.map((s) => shiftById.get(s.id) ?? s),
          };
          persistLocalIfNeeded(next, mode);
          return next;
        });

        showToast(
          scope === "pauses_only"
            ? `Pausas 10-20-10 anti-pico aplicadas em ${updatedAgents.length} operadores!`
            : scope === "saturday_only"
              ? `Escala e pausas de Sábado otimizadas para ${updatedAgents.length} operadores!`
              : `Entradas, saídas e pausas Seg–Sex otimizadas para ${updatedAgents.length} operadores!`
        );
      } finally {
        setApplyingOptimization(false);
      }
    },
    [optimizationPlan, workspace.agents, workspace.shifts, mode, persistLocalIfNeeded, showToast]
  );

  const handleApplyOptimizationSingle = useCallback(
    async (
      agentId: string,
      scope: "pauses_only" | "shift_and_pauses" | "saturday_only"
    ) => {
      if (!optimizationPlan) return;
      const ag = workspace.agents.find((a) => a.id === agentId);
      const sug = optimizationPlan.items.find((it) => it.agentId === agentId);
      if (!ag || !sug) return;

      const nextAg: CallCenterAgent =
        scope === "pauses_only"
          ? {
              ...ag,
              pauses: sug.suggestedPausesForCurrentShift,
              saturdayPauses: sug.suggestedSatPauses,
            }
          : scope === "saturday_only"
            ? {
                ...ag,
                saturdayStart: sug.suggestedSatStart,
                saturdayEnd: sug.suggestedSatEnd,
                saturdayPauses: sug.suggestedSatPauses,
              }
            : {
                ...ag,
                defaultStart: sug.suggestedStart,
                defaultEnd: sug.suggestedEnd,
                pauses: sug.suggestedPausesForNewShift,
              };

      const syncedShifts: CallCenterShift[] = [];
      for (const s of workspace.shifts) {
        if (s.agentId !== ag.id || s.isOff) continue;
        const isSat = getWeekday(s.shiftDate) === 6;
        if (scope === "saturday_only" && !isSat) continue;
        if (scope === "shift_and_pauses" && isSat) continue;
        syncedShifts.push({
          ...s,
          startTime: isSat ? nextAg.saturdayStart : nextAg.defaultStart,
          endTime: isSat ? nextAg.saturdayEnd : nextAg.defaultEnd,
          customPauses: null,
        });
      }

      const agRes = await upsertCallCenterAgent(nextAg, mode);
      if (agRes.error) {
        showToast(`Erro ao salvar ${ag.name}: ${agRes.error}`);
        return;
      }
      if (syncedShifts.length > 0) {
        const shRes = await upsertCallCenterShiftsBulk(syncedShifts, mode);
        if (shRes.error) {
          showToast(`Erro ao sincronizar turnos de ${ag.name}: ${shRes.error}`);
          return;
        }
      }

      const shiftById = new Map(syncedShifts.map((s) => [s.id, s]));
      setWorkspace((prev) => {
        const next: WorkspaceState = {
          ...prev,
          agents: prev.agents.map((a) => (a.id === nextAg.id ? nextAg : a)),
          shifts: prev.shifts.map((s) => shiftById.get(s.id) ?? s),
        };
        persistLocalIfNeeded(next, mode);
        return next;
      });

      showToast(
        scope === "pauses_only"
          ? `${ag.name}: pausas 10-20-10 anti-pico aplicadas!`
          : scope === "saturday_only"
            ? `${ag.name}: sábado (${nextAg.saturdayStart}–${nextAg.saturdayEnd}) aplicado!`
            : `${ag.name}: novo turno (${nextAg.defaultStart}–${nextAg.defaultEnd}) + pausas aplicados!`
      );
    },
    [optimizationPlan, workspace.agents, workspace.shifts, mode, persistLocalIfNeeded, showToast]
  );

  // ============================================================================
  // Handlers: Escala Inteligente Diária (Chegadas & Pausas por Dia)
  // ============================================================================
  const applySmartShiftsBulk = useCallback(
    async (shiftsToSave: CallCenterShift[], successMessage: string) => {
      if (shiftsToSave.length === 0) return;
      setApplyingOptimization(true);
      try {
        const CHUNK_SIZE = 100;
        for (let i = 0; i < shiftsToSave.length; i += CHUNK_SIZE) {
          const chunk = shiftsToSave.slice(i, i + CHUNK_SIZE);
          const res = await upsertCallCenterShiftsBulk(chunk, mode);
          if (res.error) {
            showToast(`Erro ao gravar escala sugerida: ${res.error}`);
            return;
          }
        }
        const byId = new Map(shiftsToSave.map((s) => [s.id, s]));
        setWorkspace((prev) => {
          const updatedIds = new Set(shiftsToSave.map((s) => s.id));
          const remaining = prev.shifts.filter((s) => !updatedIds.has(s.id));
          const next: WorkspaceState = {
            ...prev,
            shifts: [...remaining, ...Array.from(byId.values())],
          };
          persistLocalIfNeeded(next, mode);
          return next;
        });
        showToast(successMessage);
      } finally {
        setApplyingOptimization(false);
      }
    },
    [mode, persistLocalIfNeeded, showToast]
  );

  const handleApplySmartDay = useCallback(
    async (dayPlan: DailySmartPlan) => {
      const payload: CallCenterShift[] = dayPlan.items.map((item) => ({
        id: `${item.agentId}__${dayPlan.date}`,
        agentId: item.agentId,
        shiftDate: dayPlan.date,
        isOff: false,
        startTime: item.suggestedStart,
        endTime: item.suggestedEnd,
        customPauses: item.suggestedPauses,
      }));
      await applySmartShiftsBulk(
        payload,
        `Chegadas e pausas NR-17 de ${dayPlan.shortLabel} (${dayPlan.dayMonth}) aplicadas em ${payload.length} operadores!`
      );
    },
    [applySmartShiftsBulk]
  );

  const handleApplySmartWeek = useCallback(
    async (plan: WeeklySmartPlan) => {
      const payload: CallCenterShift[] = [];
      for (const d of plan.days) {
        if (d.isHoliday) continue;
        for (const item of d.items) {
          payload.push({
            id: `${item.agentId}__${d.date}`,
            agentId: item.agentId,
            shiftDate: d.date,
            isOff: false,
            startTime: item.suggestedStart,
            endTime: item.suggestedEnd,
            customPauses: item.suggestedPauses,
          });
        }
      }
      await applySmartShiftsBulk(
        payload,
        `Semana inteira atualizada com chegadas e pausas NR-17 (${payload.length} turnos)!`
      );
    },
    [applySmartShiftsBulk]
  );

  const handleApplySmartMonth = useCallback(
    async (plan: MonthlySmartPlan) => {
      const payload: CallCenterShift[] = [];
      for (const d of plan.days) {
        if (d.isHoliday) continue;
        for (const item of d.items) {
          payload.push({
            id: `${item.agentId}__${d.date}`,
            agentId: item.agentId,
            shiftDate: d.date,
            isOff: false,
            startTime: item.suggestedStart,
            endTime: item.suggestedEnd,
            customPauses: item.suggestedPauses,
          });
        }
      }
      await applySmartShiftsBulk(
        payload,
        `${plan.monthLabel} aplicado na escala (${payload.length} turnos · férias e feriados respeitados)!`
      );
    },
    [applySmartShiftsBulk]
  );

  const handleApplySmartSingle = useCallback(
    async (dateIso: string, item: DailySmartAgentItem) => {
      const shiftObj: CallCenterShift = {
        id: `${item.agentId}__${dateIso}`,
        agentId: item.agentId,
        shiftDate: dateIso,
        isOff: false,
        startTime: item.suggestedStart,
        endTime: item.suggestedEnd,
        customPauses: item.suggestedPauses,
      };
      await applySmartShiftsBulk(
        [shiftObj],
        `${item.agentName}: ${item.suggestedStart}–${item.suggestedEnd} e pausas NR-17 salvos neste dia!`
      );
    },
    [applySmartShiftsBulk]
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
      matchTabs: AppSectionId[];
      label: string;
      icon: React.ReactNode;
      badge?: { text: string; tone: "rose" | "navy" | "slate" };
    }[];
  }[] = [
    {
      groupLabel: "Operação ao Vivo",
      items: [
        {
          id: "overview",
          matchTabs: ["overview"],
          label: "Painel Geral",
          icon: <BarChart3 className="h-4 w-4" />,
        },
        {
          id: "telephony",
          matchTabs: ["telephony"],
          label: "Central Telefônica",
          icon: <PhoneCall className="h-4 w-4" />,
          badge: workdeskLive
            ? { text: "Live", tone: "navy" }
            : undefined,
        },
        {
          id: "agenda_ocs",
          matchTabs: ["agenda_ocs"],
          label: "Agenda & OCs",
          icon: <ClipboardList className="h-4 w-4" />,
          badge: { text: "PITSTOP", tone: "navy" },
        },
        {
          id: "rechamados",
          matchTabs: ["rechamados"],
          label: "Rechamados Hoje",
          icon: <Repeat className="h-4 w-4" />,
          badge: { text: "Radar", tone: "rose" },
        },
        {
          id: "rhid",
          matchTabs: ["rhid", "pause_audit"],
          label: "Ponto & Pausas",
          icon: <Fingerprint className="h-4 w-4" />,
        },
        {
          id: "discord_bot",
          matchTabs: ["discord_bot"],
          label: "Central de Disparos",
          icon: <Bot className="h-4 w-4" />,
          badge: { text: "Discord", tone: "rose" },
        },
      ],
    },
    {
      groupLabel: "PEV — Regiões",
      items: [
        {
          id: "pev_agenda",
          matchTabs: ["pev_agenda"],
          label: "Agenda PEV",
          icon: <MapPin className="h-4 w-4" />,
          badge: { text: "7 Regiões", tone: "navy" },
        },
        {
          id: "pev_absences",
          matchTabs: ["pev_absences"],
          label: "Férias & Folgas PEV",
          icon: <Palmtree className="h-4 w-4" />,
        },
        {
          id: "pev_rhid",
          matchTabs: ["pev_rhid"],
          label: "Ponto & Auditoria PEV",
          icon: <Fingerprint className="h-4 w-4" />,
          badge: { text: "RHiD", tone: "slate" },
        },
      ],
    },
    {
      groupLabel: "Escala & Equipe",
      items: [
        {
          id: "callcenter",
          matchTabs: ["callcenter", "hourly", "smart_planner", "holidays", "controldesk"],
          label: "Escalas & Pausas",
          icon: <Headphones className="h-4 w-4" />,
        },
        {
          id: "absences",
          matchTabs: ["absences", "vacations", "people"],
          label: "Pessoas, Férias & OFF",
          icon: <GraduationCap className="h-4 w-4" />,
          badge:
            activeOffTodayCount > 0
              ? { text: `${activeOffTodayCount} OFF`, tone: "rose" }
              : activeVacationsCount > 0
                ? { text: `${activeVacationsCount} fér.`, tone: "navy" }
                : undefined,
        },
        {
          id: "chat",
          matchTabs: ["chat", "announcements"],
          label: "Comunicação",
          icon: <MessageSquare className="h-4 w-4" />,
          badge:
            chatUnreadCount > 0
              ? { text: String(chatUnreadCount), tone: "rose" }
              : workspace.announcements.length > 0
                ? { text: String(workspace.announcements.length), tone: "slate" }
                : undefined,
        },
      ],
    },
    ...(currentUser.isAdmin
      ? [
          {
            groupLabel: "Administração",
            items: [
              {
                id: "users" as AppSectionId,
                matchTabs: ["users" as AppSectionId],
                label: "Acessos & Usuários",
                icon: <Crown className="h-4 w-4" />,
                badge: { text: "Gerente", tone: "navy" as const },
              },
            ],
          },
        ]
      : []),
  ];

  const hubSubTabs: Array<{
    id: AppSectionId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: "rose" | "navy" | "slate";
  }> = useMemo(() => {
    if (
      activeTab === "callcenter" ||
      activeTab === "hourly" ||
      activeTab === "smart_planner" ||
      activeTab === "holidays" ||
      activeTab === "controldesk"
    ) {
      return [
        { id: "callcenter", label: "Grade 5×2", icon: <Headphones className="h-3.5 w-3.5" /> },
        { id: "hourly", label: "Linha do Tempo & Pausas", icon: <Clock className="h-3.5 w-3.5" /> },
        { id: "smart_planner", label: "Projeção Mensal", icon: <Wand2 className="h-3.5 w-3.5" /> },
        {
          id: "holidays",
          label: "Feriados & Folgas",
          icon: <CalendarDays className="h-3.5 w-3.5" />,
          badge: workspace.specialDates.length || undefined,
          badgeTone: "slate",
        },
        { id: "controldesk", label: "Control Desk", icon: <ShieldCheck className="h-3.5 w-3.5" /> },
      ];
    }
    if (activeTab === "rhid" || activeTab === "pause_audit") {
      return [
        { id: "rhid", label: "Ponto & Banco (RHiD)", icon: <Fingerprint className="h-3.5 w-3.5" /> },
        { id: "pause_audit", label: "Auditoria Pausa × Ponto", icon: <ShieldAlert className="h-3.5 w-3.5" /> },
      ];
    }
    if (
      activeTab === "pev_agenda" ||
      activeTab === "pev_absences" ||
      activeTab === "pev_rhid"
    ) {
      return [
        { id: "pev_agenda", label: "Agenda PEV (Remoto × Presencial)", icon: <MapPin className="h-3.5 w-3.5" /> },
        { id: "pev_absences", label: "Férias & Folgas PEV", icon: <Palmtree className="h-3.5 w-3.5" /> },
        { id: "pev_rhid", label: "Ponto & Auditoria PEV", icon: <Fingerprint className="h-3.5 w-3.5" /> },
      ];
    }
    if (activeTab === "absences" || activeTab === "vacations" || activeTab === "people") {
      return [
        {
          id: "absences",
          label: "Quem está OFF Hoje",
          icon: <UserMinus className="h-3.5 w-3.5" />,
          badge: activeOffTodayCount || undefined,
          badgeTone: "rose",
        },
        {
          id: "vacations",
          label: "Férias",
          icon: <Palmtree className="h-3.5 w-3.5" />,
          badge: activeVacationsCount || undefined,
          badgeTone: "navy",
        },
        {
          id: "people",
          label: "Equipe & Treinamentos",
          icon: <GraduationCap className="h-3.5 w-3.5" />,
          badge: pendingTrainingsCount || undefined,
          badgeTone: "navy",
        },
      ];
    }
    if (activeTab === "chat" || activeTab === "announcements") {
      return [
        {
          id: "chat",
          label: "Corujal (Chat)",
          icon: <MessageSquare className="h-3.5 w-3.5" />,
          badge: chatUnreadCount || undefined,
          badgeTone: "rose",
        },
        {
          id: "announcements",
          label: "Mural de Avisos",
          icon: <Megaphone className="h-3.5 w-3.5" />,
          badge: workspace.announcements.length || undefined,
          badgeTone: "slate",
        },
      ];
    }
    return [];
  }, [
    activeTab,
    workspace.specialDates.length,
    workspace.announcements.length,
    activeOffTodayCount,
    activeVacationsCount,
    pendingTrainingsCount,
    chatUnreadCount,
  ]);

  const currentMeta = SECTION_META[activeTab];
  const isScheduleTab =
    activeTab === "callcenter" ||
    activeTab === "hourly" ||
    activeTab === "smart_planner" ||
    activeTab === "holidays" ||
    activeTab === "controldesk";
  const userHouse = HOGWARTS_HOUSES[currentUser.house];

  const handleLogoutClick = async () => {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col border-r border-amber-400/20 bg-gradient-to-b from-[#140e24] via-[#18112b] to-[#110c1e] text-amber-50">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between border-b border-amber-400/20 px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/45 bg-gradient-to-br from-[#740001] to-[#2a1230] text-amber-300 shadow-sm">
            <svg
              viewBox="0 0 64 64"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="32,8 56,52 8,52" />
              <circle cx="32" cy="37" r="13.5" />
              <line x1="32" y1="8" x2="32" y2="52" />
            </svg>
          </div>
          <div>
            <p className="font-display text-sm font-bold tracking-wide text-amber-100">
              Mapa do Maroto
            </p>
            <p className="text-[10px] font-medium text-amber-300/70">
              Call Center &amp; Control Desk
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-amber-200/70 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Logged-in Wizard Card */}
      <div className="border-b border-amber-400/15 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-white/[0.04] px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/35 bg-[#241638] text-base">
              {userHouse.emoji}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-amber-50">
                {currentUser.displayName}
              </p>
              <p className="truncate text-[10px] font-medium text-amber-300/75">
                {userHouse.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setShowPasswordModal(true);
            }}
            className="relative rounded-lg border border-amber-400/30 bg-amber-400/10 p-1.5 text-amber-200 transition hover:bg-amber-400/25"
            title="Alterar minha senha e Casa de Hogwarts"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {currentUser.mustChangePassword && (
              <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#18112b]" />
            )}
          </button>
        </div>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.groupLabel}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300/65">
              {group.groupLabel}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const active = item.matchTabs.includes(activeTab);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? "border border-amber-300/70 bg-gradient-to-r from-[#f8eed6] to-[#f1dfba] text-[#1c1328] shadow-md shadow-amber-950/30"
                        : "text-amber-100/80 hover:bg-amber-400/10 hover:text-amber-50"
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
                            ? "bg-rose-600 text-white"
                            : active
                              ? "bg-[#740001] text-amber-100"
                              : "bg-amber-400/20 text-amber-200"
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

      {/* Footer status & controls */}
      <div className="space-y-2 border-t border-amber-400/20 p-3.5 text-[11px]">
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-amber-400/15 bg-white/[0.04] p-2.5">
          <div>
            <span className="block text-[10px] text-amber-200/60">Setor Ativo</span>
            <strong className="font-mono text-xs text-amber-50">
              {totalStaffCount} bruxos
            </strong>
          </div>
          <div>
            <span className="block text-[10px] text-amber-200/60">TMA Atual</span>
            <strong className="font-mono text-xs text-amber-300">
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

        <button
          type="button"
          disabled={loggingOut}
          onClick={() => void handleLogoutClick()}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-2.5 py-2 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-60"
          title="Malfeito Feito! Encerrar sessão"
        >
          <LogOut className="h-3.5 w-3.5" />
          Encerrar Sessão
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f6f1e6]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 max-w-[82vw] shadow-2xl">{renderSidebarContent()}</div>
          <div
            className="flex-1 bg-[#0c0916]/60 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Header */}
        <header className="sticky top-0 z-30 border-b border-amber-300/60 bg-[#fffdf8]/95 backdrop-blur-sm">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-xl border border-amber-300/70 bg-amber-50/70 p-2 text-stone-700 hover:bg-amber-100/70 lg:hidden"
                aria-label="Abrir menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display truncate text-sm font-bold tracking-wide text-[#1f1630] sm:text-base">
                  {currentMeta.title}
                </h1>
                <p className="hidden truncate text-[11px] text-stone-500 sm:block">
                  {currentMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <NotificationBell
                username={currentUser.username}
                absences={workspace.absences}
                announcements={workspace.announcements}
                chatUnreadCount={chatUnreadCount}
                onNavigate={navigateTo}
              />

              <button
                type="button"
                onClick={() => navigateTo("chat")}
                className={`relative inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === "chat" || activeTab === "announcements"
                    ? "border-amber-500 bg-[#1a132b] text-amber-100"
                    : "border-amber-300/70 bg-white text-stone-700 hover:bg-amber-50"
                }`}
                title="Abrir Corujal (Chat da Operação)"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Chat</span>
                {chatUnreadCount > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[10px] font-bold text-white">
                    {chatUnreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowPasswordModal(true)}
                className={`hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition md:inline-flex ${userHouse.badgeClass} hover:brightness-95`}
                title="Perfil do bruxo, Casa de Hogwarts e troca de senha"
              >
                <span>{userHouse.emoji}</span>
                <span>{currentUser.displayName}</span>
                {currentUser.mustChangePassword && (
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                )}
              </button>

              {isScheduleTab && (
                <button
                  type="button"
                  disabled={downloadingExcel}
                  onClick={() => void handleDownloadExcel()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1a472a] to-[#236139] px-3 py-2 text-xs font-semibold text-amber-50 shadow-sm ring-1 ring-amber-400/35 transition hover:brightness-110 disabled:opacity-60"
                  title="Baixar planilha Excel (.xlsx) formatada com Escala, Operação Sábado, Pausas Seg–Sex e Control Desk"
                >
                  {downloadingExcel ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5 text-amber-200" />
                  )}
                  <span className="hidden sm:inline">
                    {downloadingExcel ? "Gerando Excel..." : "Baixar Excel (.xlsx)"}
                  </span>
                  <span className="sm:hidden">Excel</span>
                </button>
              )}

              {mode === "supabase" && (
                <button
                  type="button"
                  onClick={() => void refreshFromBackend()}
                  title="Sincronizar com Supabase"
                  className="rounded-xl border border-amber-300/70 bg-white p-2 text-stone-600 transition hover:bg-amber-50 hover:text-stone-900"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>
          </div>

          {appUpdate && dismissedUpdateVersion !== appUpdate.version && (
            <div className="flex flex-col items-start justify-between gap-2 border-t border-sky-300/80 bg-gradient-to-r from-sky-600 via-indigo-600 to-sky-700 px-4 py-2 text-xs text-white sm:flex-row sm:items-center sm:px-6">
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-200" />
                <p className="min-w-0 leading-snug">
                  <strong>Nova atualização disponível!</strong>{" "}
                  <span className="text-sky-100">
                    Salve o que estiver editando e recarregue para aplicar as melhorias.
                  </span>{" "}
                  <span className="ml-1 inline-block rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    {appUpdate.version}
                  </span>
                  {appUpdate.note && (
                    <span
                      title={appUpdate.note}
                      className="ml-1.5 hidden text-[11px] text-sky-100/90 xl:inline"
                    >
                      · {appUpdate.note}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-extrabold text-indigo-800 shadow-sm transition hover:bg-sky-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Recarregar agora
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedUpdateVersion(appUpdate.version)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-white/20"
                  title="Ocultar aviso até a próxima atualização"
                >
                  <X className="h-3 w-3" />
                  Depois
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {currentUser.mustChangePassword && (
            <div className="mb-5 flex flex-col items-start justify-between gap-2.5 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-[#fff9eb] to-amber-50/80 px-4 py-3 text-xs text-amber-950 shadow-sm sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <strong>Bem-vindo(a), {currentUser.displayName}!</strong> Você
                  ainda está com a senha padrão. Defina sua senha secreta pessoal
                  quando quiser.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswordModal(true)}
                className="shrink-0 rounded-xl bg-gradient-to-r from-[#740001] to-[#b8860b] px-3.5 py-1.5 text-xs font-bold text-amber-50 shadow-sm transition hover:brightness-110"
              >
                Atualizar Minha Senha
              </button>
            </div>
          )}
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

          {hubSubTabs.length > 0 && (
            <div className="mb-5 flex flex-wrap items-center gap-1.5 rounded-2xl border border-amber-200/80 bg-[#fffdf8] p-1.5 shadow-sm">
              {hubSubTabs.map((sub) => {
                const isActive = activeTab === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => navigateTo(sub.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                      isActive
                        ? "bg-gradient-to-r from-[#1a132b] to-[#271d3f] text-amber-100 shadow-sm"
                        : "text-slate-600 hover:bg-amber-50 hover:text-slate-900"
                    }`}
                  >
                    {sub.icon}
                    <span>{sub.label}</span>
                    {typeof sub.badge === "number" && sub.badge > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          sub.badgeTone === "rose"
                            ? "bg-rose-600 text-white"
                            : isActive
                              ? "bg-amber-400/25 text-amber-200"
                              : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {sub.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === "overview" && (
            <OverviewAnalyticsTab
              weekSummary={weekSummary}
              settings={workspace.settings}
              absences={workspace.absences}
              announcements={workspace.announcements}
              trainings={workspace.trainings}
              telephonyData={telephonyData}
              workdeskLive={workdeskLive}
              optimizationPlan={optimizationPlan}
              onChangeSettings={handleChangeSettings}
              onNavigateTab={navigateTo}
              onOpenOptimizer={() => openTelephonySection("optimizer")}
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
              telephonyData={telephonyData}
              optimizationPlan={optimizationPlan}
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
              onOpenOptimizer={() => openTelephonySection("optimizer")}
            />
          )}

          {activeTab === "hourly" && (
            <HourlyCapacityTab
              weekSummary={weekSummary}
              selectedDayIdx={hourlyDayIdx}
              settings={workspace.settings}
              telephonyData={telephonyData}
              optimizationPlan={optimizationPlan}
              applyingOptimization={applyingOptimization}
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
              onApplyPausesOnly={() => void handleApplyOptimizationAll("pauses_only")}
              onOpenOptimizer={() => openTelephonySection("optimizer")}
            />
          )}

          {activeTab === "smart_planner" && weeklySmartPlan && monthlySmartPlan && (
            <SmartDailyPlannerTab
              weekMonday={weekMonday}
              weekPlan={weeklySmartPlan}
              selectedDayIdx={hourlyDayIdx}
              plannerMonth={plannerMonth}
              monthlyPlan={monthlySmartPlan}
              applying={applyingOptimization}
              onChangeWeekMonday={setWeekMonday}
              onSelectDayIdx={setHourlyDayIdx}
              onChangePlannerMonth={setPlannerMonth}
              onApplyDay={handleApplySmartDay}
              onApplyWeek={handleApplySmartWeek}
              onApplyMonth={handleApplySmartMonth}
              onApplySingle={handleApplySmartSingle}
              onOpenVacations={() => navigateTo("vacations")}
              onToast={showToast}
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

          {activeTab === "holidays" && (
            <HolidaysPanelTab
              agents={workspace.agents}
              shifts={workspace.shifts}
              absences={workspace.absences}
              specialDates={workspace.specialDates}
              onToggleShiftOff={handleToggleShiftOff}
              onSaveSpecialDate={handleSaveSpecialDate}
              onDeleteSpecialDate={handleDeleteSpecialDate}
              onSwapDayOff={handleSwapDayOff}
              onOpenWeekForDate={handleOpenWeekForDate}
            />
          )}

          {activeTab === "telephony" && (
            <TelephonyMonitorTab
              isManager={currentUser.isAdmin}
              settings={workspace.settings}
              initialSubView={telephonySubView}
              telephonyBaseData={telephonyData}
              optimizationPlan={optimizationPlan}
              applyingOptimization={applyingOptimization}
              onApplyRealDemandToSchedule={(wdDemand, satDemand) => {
                handleChangeSettings({
                  ...workspace.settings,
                  hourlyDemand: wdDemand,
                  saturdayHourlyDemand: satDemand,
                });
                showToast(
                  "Curva real hora a hora aplicada nas metas da escala!"
                );
              }}
              onApplyOptimizationAll={handleApplyOptimizationAll}
              onApplyOptimizationSingle={handleApplyOptimizationSingle}
              onLiveUpdated={setWorkdeskLive}
              onToast={showToast}
            />
          )}

          {activeTab === "agenda_ocs" && (
            <SofthubsAgendaTab
              isAdmin={currentUser.isAdmin}
              agents={workspace.agents}
              onToast={showToast}
            />
          )}

          {activeTab === "rechamados" && (
            <RechamadosMonitorTab
              currentUser={currentUser}
              controlDeskMembers={workspace.controlDeskMembers}
              onOpenDispatchHub={() => navigateTo("discord_bot")}
              onToast={showToast}
            />
          )}

          {activeTab === "rhid" && (
            <RhidAttendanceTab
              agents={workspace.agents}
              controlDeskMembers={workspace.controlDeskMembers}
            />
          )}

          {activeTab === "pause_audit" && (
            <PauseAuditTab
              isAdmin={currentUser.isAdmin}
              onOpenVoldemortChat={() => {
                setChatTargetChannel("grp:voldemort-alertas");
                setActiveTab("chat");
              }}
              onToast={showToast}
            />
          )}

          {activeTab === "discord_bot" && (
            <DiscordBotTab
              isAdmin={currentUser.isAdmin}
              agents={workspace.agents}
              onToast={showToast}
            />
          )}

          {activeTab === "pev_agenda" && (
            <PevAgendaTab
              isAdmin={currentUser.isAdmin}
              onOpenAbsences={() => navigateTo("pev_absences")}
              onOpenRhid={() => navigateTo("pev_rhid")}
              onToast={showToast}
            />
          )}

          {activeTab === "pev_absences" && (
            <PevAbsencesTab onToast={showToast} />
          )}

          {activeTab === "pev_rhid" && (
            <PevRhidTab isAdmin={currentUser.isAdmin} onToast={showToast} />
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
              onOpenVacations={() => navigateTo("vacations")}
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
              coachingInsights={coachingInsights}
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
          {activeTab === "chat" && (
            <ChatTab
              currentUser={currentUser}
              initialChannelKey={chatTargetChannel}
              onActiveChannelChange={setActiveChatChannel}
              onUnreadCountChange={setChatUnreadCount}
              onNotify={showToast}
            />
          )}

          {activeTab === "users" && currentUser.isAdmin && (
            <UserManagementTab
              currentUser={currentUser}
              onNotify={showToast}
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

      {showPasswordModal && (
        <ChangePasswordModal
          user={currentUser}
          onClose={() => setShowPasswordModal(false)}
          onUserUpdated={(updated) => {
            onUserChange(updated);
            showToast("Perfil / senha atualizados com sucesso!");
          }}
        />
      )}

      {/* Pop-up flutuante estilo Discord para novas mensagens e avisos */}
      {livePopup && (
        <div className="fixed bottom-5 right-5 z-50 w-80 max-w-[90vw] overflow-hidden rounded-2xl border border-amber-400/60 bg-[#1a132b] text-amber-50 shadow-2xl">
          <div className="flex items-start justify-between gap-2 p-3.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-extrabold text-amber-200">
                {livePopup.title}
              </p>
              <p className="mt-1 line-clamp-2 text-xs text-amber-50/90">
                {livePopup.body}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLivePopup(null)}
              className="rounded-lg p-1 text-amber-200/70 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex justify-end border-t border-white/10 bg-white/5 px-3.5 py-2">
            <button
              type="button"
              onClick={() => {
                if (livePopup.channelKey) {
                  setChatTargetChannel(livePopup.channelKey);
                }
                setActiveTab(livePopup.targetTab);
                setLivePopup(null);
              }}
              className="rounded-lg bg-gradient-to-r from-[#740001] to-[#b8860b] px-3 py-1 text-[11px] font-bold text-amber-50 hover:brightness-110"
            >
              {livePopup.actionLabel}
            </button>
          </div>
        </div>
      )}

      {/* Toast flutuante */}
      {toast && !livePopup && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-amber-400/45 bg-[#1a132b] px-4 py-2.5 text-xs font-semibold text-amber-50 shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-amber-300" />
          {toast}
        </div>
      )}
    </div>
  );
}
