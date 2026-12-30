"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  FileSpreadsheet,
  FolderOpen,
  History,
  Loader2,
  Lock,
  MessageSquare,
  PenLine,
  PhoneCall,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Save,
  Search,
  Send,
  Settings2,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import type { AuthUser } from "@/lib/hogwartsTheme";
import type { ControlDeskMember } from "@/types/schedule";
import type {
  RechamadoActionRecipient,
  RechamadoChannel,
  RechamadoEditLock,
  RechamadoScope,
  RechamadoTratativa,
  RechamadoTratativasResponse,
  RechamadoTratativaStatus,
  RechamadosMonitorResponse,
  SameDayRechamadoClient,
} from "@/types/rechamados";

type QueueTab = "pending" | "watching" | "treated";
type EntriesFilter = "three_plus" | "only_2" | "all_2plus";
type PendingFilter = "all" | "returned" | "live" | "crossed" | "three_plus";
type TreatedStatusFilter = "all" | "returned" | RechamadoTratativaStatus;

function matchesEntriesFilter(count: number, filter: EntriesFilter): boolean {
  if (filter === "three_plus") return count >= 3;
  if (filter === "only_2") return count <= 2;
  return true;
}

interface RechamadosMonitorTabProps {
  currentUser: AuthUser;
  controlDeskMembers: ControlDeskMember[];
  onOpenDispatchHub?: () => void;
  onToast?: (message: string) => void;
}

interface MergedSheetRow {
  rowId: string;
  clientKey: string;
  clientId: string | null;
  clientName: string;
  cityUf: string;
  entriesCount: number;
  tvCallsToday: number;
  tvTicketsToday: number;
  openOcsCount: number;
  inLiveCallNow: boolean;
  inLiveChatNow: boolean;
  liveTalkSeconds: number | null;
  crossedChatAndPhone: boolean;
  hasUrgent: boolean;
  channels: RechamadoChannel[];
  currentHandler: string;
  allHandlers: string[];
  primaryReason: string;
  problemSummary: string;
  firstTime: string;
  lastTime: string;
  radarClient: SameDayRechamadoClient | null;
  tratativa: RechamadoTratativa | null;
  isManualOnly: boolean;
  isReturnRound: boolean;
  nextCycleNumber: number;
  previousTratativa: RechamadoTratativa | null;
}

interface TratativaDraft {
  isManual: boolean;
  tratativaId: string | null;
  createNewCycle: boolean;
  cycleNumber: number;
  previousTratativa: RechamadoTratativa | null;
  clientKey: string;
  clientId: string | null;
  clientName: string;
  cityUf: string;
  entriesCount: number;
  tvCallsToday: number;
  tvTicketsToday: number;
  channels: RechamadoChannel[];
  currentHandler: string;
  primaryReason: string;
  problemSummary: string;
  status: RechamadoTratativaStatus;
  responsibleName: string;
  actionTags: string[];
  actionTaken: string;
  resolutionNote: string;
  notifyDiscord: boolean;
}

const ACTION_QUICK_TAGS: string[] = [
  "Retorno ativo ao cliente",
  "Alinhado com atendente",
  "Prioridade na fila",
  "Ajuste técnico remoto",
  "Escalonado N2 / Dev",
  "Problema resolvido",
  "Acompanhamento pós-atendimento",
];

const STATUS_META: Record<
  RechamadoTratativaStatus,
  { label: string; shortLabel: string; emoji: string; badgeCls: string; btnCls: string }
> = {
  pendente: {
    label: "Pendente",
    shortLabel: "Pendente",
    emoji: "📌",
    badgeCls: "border-rose-200 bg-rose-50 text-rose-800",
    btnCls: "border-rose-400 bg-rose-600 text-white",
  },
  em_acompanhamento: {
    label: "Em Acompanhamento",
    shortLabel: "Acompanhando",
    emoji: "👀",
    badgeCls: "border-cyan-300 bg-cyan-50 text-cyan-900",
    btnCls: "border-cyan-500 bg-cyan-600 text-white",
  },
  em_andamento: {
    label: "Em Andamento",
    shortLabel: "Em andamento",
    emoji: "🛠️",
    badgeCls: "border-sky-200 bg-sky-50 text-sky-900",
    btnCls: "border-sky-500 bg-sky-600 text-white",
  },
  escalonado: {
    label: "Escalonado N2 / Dev",
    shortLabel: "Escalonado N2",
    emoji: "🚀",
    badgeCls: "border-purple-200 bg-purple-50 text-purple-900",
    btnCls: "border-purple-500 bg-purple-600 text-white",
  },
  aguardando_cliente: {
    label: "Aguardando Cliente",
    shortLabel: "Aguardando",
    emoji: "⏳",
    badgeCls: "border-amber-200 bg-amber-50 text-amber-900",
    btnCls: "border-amber-500 bg-amber-600 text-white",
  },
  resolvido: {
    label: "Resolvido",
    shortLabel: "Resolvido",
    emoji: "✅",
    badgeCls: "border-emerald-200 bg-emerald-50 text-emerald-900",
    btnCls: "border-emerald-500 bg-emerald-600 text-white",
  },
};

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

function fmtTalkSec(sec: number | null): string {
  if (!sec || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtShortTimeBrt(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function fmtShortTimeSecBrt(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function channelBadge(ch: RechamadoChannel): { label: string; cls: string } {
  if (ch === "CHAT") {
    return {
      label: "Chat",
      cls: "bg-indigo-50 text-indigo-800 border-indigo-200",
    };
  }
  if (ch === "ESPECIALISTA") {
    return {
      label: "Especialista",
      cls: "bg-amber-50 text-amber-900 border-amber-200",
    };
  }
  if (ch === "TV_LIVE") {
    return {
      label: "Telefone",
      cls: "bg-rose-50 text-rose-800 border-rose-200",
    };
  }
  if (ch === "OUTRO_SETOR") {
    return {
      label: "Outros Setores",
      cls: "bg-slate-100 text-slate-700 border-slate-300",
    };
  }
  return {
    label: "PITSTOP",
    cls: "bg-sky-50 text-sky-800 border-sky-200",
  };
}

function isValidSnowflake(id: string): boolean {
  return /^\d{15,22}$/.test((id || "").trim());
}

function baseClientKey(raw: string | null | undefined): string {
  return String(raw || "").replace(/#c\d+$/i, "").trim();
}

function normalizeClientMatchKey(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export function RechamadosMonitorTab({
  currentUser,
  controlDeskMembers,
  onOpenDispatchHub,
  onToast,
}: RechamadosMonitorTabProps) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [scope, setScope] = useState<RechamadoScope>("pitstop_involved");
  const [entriesFilter, setEntriesFilter] =
    useState<EntriesFilter>("three_plus");
  const [queueTab, setQueueTab] = useState<QueueTab>("pending");
  const [pendingFilter, setPendingFilter] = useState<PendingFilter>("all");
  const [treatedStatusFilter, setTreatedStatusFilter] =
    useState<TreatedStatusFilter>("all");
  const [treatedOwnerFilter, setTreatedOwnerFilter] = useState<string>("all");
  const [watchingOwnerFilter, setWatchingOwnerFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const [data, setData] = useState<RechamadosMonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [enriching, setEnriching] = useState(false);
  const [enrichFailed, setEnrichFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tratativas + Locks colaborativos em tempo real (polling 6s)
  const [tratativas, setTratativas] = useState<RechamadoTratativa[]>([]);
  const [locks, setLocks] = useState<RechamadoEditLock[]>([]);
  const [tratativasLoading, setTratativasLoading] = useState(true);
  const [discordRecipients, setDiscordRecipients] = useState<
    RechamadoActionRecipient[]
  >([]);

  // Slide-over Drawer de registro/edição de tratativa
  const [draft, setDraft] = useState<TratativaDraft | null>(null);
  const [acquiringKey, setAcquiringKey] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dismissedDiscordErr, setDismissedDiscordErr] = useState<string | null>(
    null
  );
  const actionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const reqSeqRef = useRef(0);
  const silentRadarBusyRef = useRef(false);
  const lastRadarSyncRef = useRef(0);
  const lastTratSyncRef = useRef(0);
  const heldLockRef = useRef<{
    snapshotDate: string;
    clientKey: string;
    clientName: string;
  } | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const draftClientNameRef = useRef("");
  const draftDirtyRef = useRef(false);
  const initialDraftTextRef = useRef({ actionTaken: "", resolutionNote: "" });

  const openDrawerSessionKey = draft
    ? draft.isManual
      ? "manual"
      : `${draft.clientKey}:${
          draft.tratativaId ||
          (draft.createNewCycle ? `ret${draft.cycleNumber}` : "new")
        }`
    : null;
  const isDrawerOpen = Boolean(draft);
  const draftLockKey = draft && !draft.isManual ? draft.clientKey : null;

  useEffect(() => {
    draftClientNameRef.current = draft?.clientName || "";
    draftDirtyRef.current = Boolean(
      draft &&
        (draft.actionTaken !== initialDraftTextRef.current.actionTaken ||
          draft.resolutionNote !== initialDraftTextRef.current.resolutionNote)
    );
  }, [draft]);

  const notify = useCallback((msg: string) => {
    if (onToastRef.current) onToastRef.current(msg);
  }, []);

  const releaseLock = useCallback(
    async (
      target: {
        snapshotDate: string;
        clientKey: string;
        clientName?: string;
      } | null,
      useBeacon = false
    ) => {
      if (!target || !target.clientKey) return;
      const payload = JSON.stringify({
        action: "release",
        snapshotDate: target.snapshotDate,
        clientKey: target.clientKey,
        clientName: target.clientName || null,
      });
      if (
        useBeacon &&
        typeof navigator !== "undefined" &&
        typeof navigator.sendBeacon === "function"
      ) {
        const blob = new Blob([payload], { type: "text/plain" });
        navigator.sendBeacon("/api/rechamados/locks", blob);
        return;
      }
      try {
        await fetch("/api/rechamados/locks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        });
      } catch {
        // fallback: lock expira automaticamente em 2 min
      }
    },
    []
  );

  const forceCloseDrawer = useCallback(() => {
    const held = heldLockRef.current;
    heldLockRef.current = null;
    draftDirtyRef.current = false;
    setDraft(null);
    setDraftError(null);
    if (held) {
      const heldNameKey = normalizeClientMatchKey(held.clientName);
      setLocks((prev) =>
        prev.filter((l) => {
          if (l.snapshotDate !== held.snapshotDate) return true;
          if (l.lockedByUserId !== currentUser.id) return true;
          const sameKey =
            baseClientKey(l.clientKey) === baseClientKey(held.clientKey);
          const sameName =
            Boolean(heldNameKey) &&
            normalizeClientMatchKey(l.clientName) === heldNameKey;
          return !sameKey && !sameName;
        })
      );
      void releaseLock(held);
    }
  }, [currentUser.id, releaseLock]);

  const closeDrawer = useCallback(() => {
    if (draftDirtyRef.current) {
      const ok = window.confirm(
        "Existem alterações não salvas. Deseja realmente fechar e descartar o texto digitado?"
      );
      if (!ok) return;
    }
    forceCloseDrawer();
  }, [forceCloseDrawer]);

  // Foco automático APENAS 1x ao abrir o drawer (nunca enquanto o usuário digita!)
  useEffect(() => {
    if (!openDrawerSessionKey || openDrawerSessionKey === "manual") return;
    const t = window.setTimeout(() => {
      const el = actionTextareaRef.current;
      if (el && document.activeElement !== el) {
        // Só foca se nenhum outro campo dentro do drawer já recebeu foco do usuário
        const activeTag = document.activeElement?.tagName;
        if (!activeTag || !["INPUT", "TEXTAREA", "SELECT"].includes(activeTag)) {
          el.focus();
        }
      }
    }, 100);
    return () => window.clearTimeout(t);
  }, [openDrawerSessionKey]);

  // Fechar drawer com ESC
  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDrawerOpen, closeDrawer]);

  // Libera lock ao sair da página ou fechar a aba
  useEffect(() => {
    const onBeforeUnload = () => {
      if (heldLockRef.current) {
        void releaseLock(heldLockRef.current, true);
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (heldLockRef.current) {
        void releaseLock(heldLockRef.current, true);
        heldLockRef.current = null;
      }
    };
  }, [releaseLock]);

  // Heartbeat estável a cada 30s (não reinicia ao digitar!)
  useEffect(() => {
    if (!draftLockKey) return;
    const snapshotDate = selectedDate;
    const clientKey = draftLockKey;

    const id = window.setInterval(async () => {
      const clientName = draftClientNameRef.current;
      try {
        const res = await fetch("/api/rechamados/locks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "heartbeat",
            snapshotDate,
            clientKey,
            clientName,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          renewed?: boolean;
          conflict?: boolean;
          lock?: RechamadoEditLock;
        };
        if (json.conflict && json.lock) {
          notify(
            `⚠️ ${json.lock.lockedByName} assumiu a edição de ${clientName || clientKey}.`
          );
        }
      } catch {
        // tenta no próximo ciclo
      }
    }, 30_000);

    return () => window.clearInterval(id);
  }, [draftLockKey, selectedDate, notify]);

  const responsibleOptions = useMemo(() => {
    const names = [
      ...controlDeskMembers.filter((m) => m.active).map((m) => m.name),
      "Yuri",
      "Diniz",
      currentUser.displayName,
    ];
    return Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  }, [controlDeskMembers, currentUser.displayName]);

  const loadTratativas = useCallback(
    async (dateIso: string, silent = false) => {
      if (!silent) setTratativasLoading(true);
      try {
        const res = await fetch(
          `/api/rechamados/tratativas?date=${encodeURIComponent(dateIso)}&v=2&t=${Date.now()}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as RechamadoTratativasResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        setTratativas(json.tratativas || []);
        setLocks(json.locks || []);
        lastTratSyncRef.current = Date.now();
        if (!silent) {
          const rec =
            json.discordRecipients && json.discordRecipients.length > 0
              ? json.discordRecipients
              : [
                  { name: "Yuri", role: "Gestor", discordUserId: "" },
                  { name: "Diretor", role: "Diretoria", discordUserId: "" },
                ];
          setDiscordRecipients(rec);
        }
      } catch (err) {
        if (!silent) {
          notify(
            err instanceof Error
              ? err.message
              : "Erro ao carregar tratativas do Control Desk."
          );
        }
      } finally {
        if (!silent) setTratativasLoading(false);
      }
    },
    [notify]
  );

  const fetchReport = useCallback(
    async (
      dateIso: string,
      targetScope: RechamadoScope,
      opts: { refresh?: boolean; fast?: boolean } = {}
    ): Promise<RechamadosMonitorResponse | null> => {
      const qs = new URLSearchParams({
        date: dateIso,
        scope: targetScope,
        t: String(Date.now()),
      });
      if (opts.refresh) qs.set("refresh", "1");
      if (opts.fast) qs.set("mode", "fast");

      const res = await fetch(`/api/rechamados?${qs.toString()}`, {
        cache: "no-store",
      });
      const rawText = await res.text();
      let json: (RechamadosMonitorResponse & { error?: string }) | null = null;
      try {
        json = JSON.parse(rawText) as RechamadosMonitorResponse & {
          error?: string;
        };
      } catch {
        throw new Error(
          res.status === 504
            ? "A consulta ao Softhubs demorou mais que o normal. Clique em 'Atualizar'."
            : `Resposta inesperada do servidor (HTTP ${res.status}).`
        );
      }
      if (!res.ok || !json) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      return json;
    },
    []
  );

  const loadProgressive = useCallback(
    async (dateIso: string, targetScope: RechamadoScope, isRefresh = false) => {
      const seq = ++reqSeqRef.current;
      setError(null);

      if (isRefresh) {
        setRefreshing(true);
        setEnrichFailed(false);
        try {
          const full = await fetchReport(dateIso, targetScope, { refresh: true });
          if (seq === reqSeqRef.current && full) {
            setData(full);
            setEnriching(false);
            setEnrichFailed(full.enriched === false);
          }
        } catch (err) {
          if (seq === reqSeqRef.current) {
            setError(
              err instanceof Error
                ? err.message
                : "Erro ao atualizar monitor de rechamados."
            );
          }
        } finally {
          if (seq === reqSeqRef.current) {
            setRefreshing(false);
            setLoading(false);
          }
        }
        return;
      }

      const isTodayTarget = dateIso === todayIso;
      if (isTodayTarget) {
        setLoading(true);
        setEnrichFailed(false);
        try {
          const fast = await fetchReport(dateIso, targetScope, { fast: true });
          if (seq !== reqSeqRef.current) return;
          if (fast) {
            setData(fast);
            setLoading(false);
            if (fast.enriched === false) {
              setEnriching(true);
              let enrichedOk = false;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  if (attempt > 0) {
                    await new Promise((resolve) => window.setTimeout(resolve, 3000));
                    if (seq !== reqSeqRef.current) return;
                  }
                  const full = await fetchReport(dateIso, targetScope);
                  if (seq === reqSeqRef.current && full) {
                    setData(full);
                    enrichedOk = full.enriched !== false;
                    break;
                  }
                } catch (bgErr) {
                  if (attempt === 1 && seq === reqSeqRef.current) {
                    notify(
                      bgErr instanceof Error
                        ? `Agenda (Softhubs): ${bgErr.message}`
                        : "Não foi possível carregar detalhes da Agenda (Softhubs) agora."
                    );
                  }
                }
              }
              if (seq === reqSeqRef.current) {
                setEnriching(false);
                setEnrichFailed(!enrichedOk);
              }
            } else {
              setEnriching(false);
              setEnrichFailed(false);
            }
          }
        } catch (err) {
          if (seq === reqSeqRef.current) {
            setLoading(false);
            setEnriching(false);
            setError(
              err instanceof Error
                ? err.message
                : "Erro ao carregar monitor de rechamados."
            );
          }
        }
        return;
      }

      setLoading(true);
      setEnriching(false);
      try {
        const full = await fetchReport(dateIso, targetScope);
        if (seq === reqSeqRef.current && full) {
          setData(full);
        }
      } catch (err) {
        if (seq === reqSeqRef.current) {
          setError(
            err instanceof Error
              ? err.message
              : "Erro ao carregar rechamados da data."
          );
        }
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [fetchReport, notify, todayIso]
  );

  // Ao trocar a data: fecha drawer (liberando lock anterior) e limpa filtros locais
  useEffect(() => {
    if (heldLockRef.current && heldLockRef.current.snapshotDate !== selectedDate) {
      forceCloseDrawer();
    }
    setExpandedKey(null);
    setTreatedOwnerFilter("all");
    setSearch("");
  }, [selectedDate, forceCloseDrawer]);

  // Carrega ao abrir ou trocar data/escopo
  useEffect(() => {
    void loadTratativas(selectedDate, false);
    void loadProgressive(selectedDate, scope, false);
  }, [selectedDate, scope, loadProgressive, loadTratativas]);

  const silentRefreshRadar = useCallback(
    async (dateIso: string, targetScope: RechamadoScope) => {
      if (silentRadarBusyRef.current) return;
      const seq = reqSeqRef.current;
      silentRadarBusyRef.current = true;
      lastRadarSyncRef.current = Date.now();
      try {
        const full = await fetchReport(dateIso, targetScope);
        if (seq === reqSeqRef.current && full) {
          setData(full);
          setEnriching(false);
          setEnrichFailed(full.enriched === false);
        }
      } catch {
        // atualização silenciosa — mantém dados atuais na tela e tenta no próximo ciclo
      } finally {
        silentRadarBusyRef.current = false;
      }
    },
    [fetchReport]
  );

  // Sincronização em tempo real entre as 3 Control Desk (tratativas + locks a cada 4s!)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (
        typeof document === "undefined" ||
        document.visibilityState === "visible"
      ) {
        void loadTratativas(selectedDate, true);
      }
    }, 4_000);
    return () => window.clearInterval(id);
  }, [selectedDate, loadTratativas]);

  // Auto-atualização silenciosa do radar (TV Voz + TV Chat + Agenda) a cada 20s
  // Continua rodando mesmo com o Drawer aberto, sem tocar no texto digitado.
  useEffect(() => {
    if (selectedDate !== todayIso) return;
    const id = window.setInterval(() => {
      if (
        typeof document === "undefined" ||
        document.visibilityState === "visible"
      ) {
        void silentRefreshRadar(selectedDate, scope);
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [selectedDate, scope, todayIso, silentRefreshRadar]);

  // Sincronização imediata ao voltar para a aba / janela
  useEffect(() => {
    const syncNow = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastTratSyncRef.current >= 3_000) {
        void loadTratativas(selectedDate, true);
      }
      if (
        selectedDate === todayIso &&
        now - lastRadarSyncRef.current >= 10_000
      ) {
        void silentRefreshRadar(selectedDate, scope);
      }
    };
    document.addEventListener("visibilitychange", syncNow);
    window.addEventListener("focus", syncNow);
    return () => {
      document.removeEventListener("visibilitychange", syncNow);
      window.removeEventListener("focus", syncNow);
    };
  }, [selectedDate, scope, todayIso, loadTratativas, silentRefreshRadar]);

  const { latestTratativaByKey, latestTratativaByName } = useMemo(() => {
    const byKey = new Map<string, RechamadoTratativa>();
    const byName = new Map<string, RechamadoTratativa>();
    const isNewer = (cand: RechamadoTratativa, curr: RechamadoTratativa): boolean => {
      const cc = cand.cycleNumber || 1;
      const curC = curr.cycleNumber || 1;
      if (cc !== curC) return cc > curC;
      return (cand.updatedAt || "") > (curr.updatedAt || "");
    };
    for (const t of tratativas) {
      const bk = baseClientKey(t.clientKey);
      const prevK = byKey.get(bk);
      if (!prevK || isNewer(t, prevK)) byKey.set(bk, t);
      const nk = normalizeClientMatchKey(t.clientName);
      if (nk) {
        const prevN = byName.get(nk);
        if (!prevN || isNewer(t, prevN)) byName.set(nk, t);
      }
    }
    return { latestTratativaByKey: byKey, latestTratativaByName: byName };
  }, [tratativas]);

  const { lockByKey, lockByName } = useMemo(() => {
    const nowMs = Date.now();
    const byKey = new Map<string, RechamadoEditLock>();
    const byName = new Map<string, RechamadoEditLock>();
    for (const l of locks) {
      if (l.snapshotDate !== selectedDate) continue;
      if (Date.parse(l.expiresAt) <= nowMs) continue;
      byKey.set(baseClientKey(l.clientKey), l);
      const nk = normalizeClientMatchKey(l.clientName);
      if (nk && !byName.has(nk)) byName.set(nk, l);
    }
    return { lockByKey: byKey, lockByName: byName };
  }, [locks, selectedDate]);

  const findLockForRow = useCallback(
    (clientKey: string, clientName: string): RechamadoEditLock | null => {
      const exact = lockByKey.get(baseClientKey(clientKey));
      if (exact) return exact;
      const nk = normalizeClientMatchKey(clientName);
      return nk ? lockByName.get(nk) || null : null;
    },
    [lockByKey, lockByName]
  );

  const activeLocksByOthers = useMemo(
    () =>
      Array.from(lockByKey.values()).filter(
        (l) => l.lockedByUserId !== currentUser.id
      ),
    [lockByKey, currentUser.id]
  );

  const { radarByKey, radarByName } = useMemo(() => {
    const byKey = new Map<string, SameDayRechamadoClient>();
    const byName = new Map<string, SameDayRechamadoClient>();
    for (const c of data?.clients ?? []) {
      byKey.set(baseClientKey(c.clientKey), c);
      const nk = normalizeClientMatchKey(c.clientName);
      if (nk && !byName.has(nk)) byName.set(nk, c);
    }
    return { radarByKey: byKey, radarByName: byName };
  }, [data]);

  const handleEntriesFilterChange = useCallback((next: EntriesFilter) => {
    setEntriesFilter(next);
    setPendingFilter((prev) => (prev === "three_plus" ? "all" : prev));
  }, []);

  const entriesFilterLabel =
    entriesFilter === "three_plus"
      ? "3+ rechamados"
      : entriesFilter === "only_2"
        ? "Apenas 2×"
        : "Todos (2+)";

  const rawClientBucketCounts = useMemo(() => {
    const countsByClient = new Map<string, number>();
    for (const c of data?.clients ?? []) {
      const bk = baseClientKey(c.clientKey);
      const nk = normalizeClientMatchKey(c.clientName);
      const id = nk || bk;
      const latestTr =
        latestTratativaByKey.get(bk) ||
        (nk ? latestTratativaByName.get(nk) || null : null);
      const eff = Math.max(
        c.entriesCount,
        latestTr?.returnedEntriesCount ?? 0,
        latestTr?.entriesCount ?? 0
      );
      countsByClient.set(id, Math.max(countsByClient.get(id) ?? 0, eff));
    }
    for (const t of tratativas) {
      const bk = baseClientKey(t.clientKey);
      const nk = normalizeClientMatchKey(t.clientName);
      const id = nk || bk;
      const radar =
        radarByKey.get(bk) || (nk ? radarByName.get(nk) || null : null);
      const eff = Math.max(
        radar?.entriesCount ?? 0,
        t.returnedEntriesCount ?? 0,
        t.entriesCount
      );
      countsByClient.set(id, Math.max(countsByClient.get(id) ?? 0, eff));
    }
    let threePlus = 0;
    let onlyTwo = 0;
    for (const cnt of Array.from(countsByClient.values())) {
      if (cnt >= 3) threePlus += 1;
      else onlyTwo += 1;
    }
    return { threePlus, onlyTwo, allTwoPlus: threePlus + onlyTwo };
  }, [
    data,
    tratativas,
    latestTratativaByKey,
    latestTratativaByName,
    radarByKey,
    radarByName,
  ]);

  const pendingRows = useMemo<MergedSheetRow[]>(() => {
    const rows: MergedSheetRow[] = [];
    const seenBaseKeys = new Set<string>();
    const seenNames = new Set<string>();

    // 1) Retornos pendentes (nova rodada criada automaticamente no topo de "Faltam Tratar")
    const uniqueLatest = Array.from(
      new Map(
        Array.from(latestTratativaByKey.values()).map((t) => [
          normalizeClientMatchKey(t.clientName) || baseClientKey(t.clientKey),
          t,
        ])
      ).values()
    );

    const returnCandidates: MergedSheetRow[] = [];
    for (const latest of uniqueLatest) {
      if (
        !latest.returnedAfterResolved ||
        latest.returnHandledAt ||
        latest.status === "em_acompanhamento"
      ) {
        continue;
      }
      const bk = baseClientKey(latest.clientKey);
      const nk = normalizeClientMatchKey(latest.clientName);
      if (seenBaseKeys.has(bk) || (nk && seenNames.has(nk))) continue;

      const radar =
        radarByKey.get(bk) || (nk ? radarByName.get(nk) || null : null);
      const nextCycle = (latest.cycleNumber || 1) + 1;
      const effectiveEntries = Math.max(
        radar?.entriesCount ?? 0,
        latest.returnedEntriesCount ?? 0,
        latest.entriesCount
      );
      if (!matchesEntriesFilter(effectiveEntries, entriesFilter)) continue;

      seenBaseKeys.add(bk);
      if (nk) seenNames.add(nk);

      returnCandidates.push({
        rowId: `return:${bk}:c${nextCycle}`,
        clientKey: bk,
        clientId: radar?.clientId ?? latest.clientId,
        clientName: radar?.clientName || latest.clientName,
        cityUf: radar?.cityUf ?? latest.cityUf ?? "",
        entriesCount: effectiveEntries,
        tvCallsToday: radar?.tvCallsToday ?? latest.tvCallsToday,
        tvTicketsToday: radar?.tvTicketsToday ?? latest.tvTicketsToday,
        openOcsCount: radar?.openOcsCount ?? 0,
        inLiveCallNow: radar?.inLiveCallNow ?? false,
        inLiveChatNow: radar?.inLiveChatNow ?? false,
        liveTalkSeconds: radar?.liveOperators[0]?.liveTalkSeconds ?? null,
        crossedChatAndPhone:
          radar?.crossedChatAndPhone ??
          (latest.channels.includes("CHAT") &&
            (latest.channels.includes("PITSTOP") ||
              latest.channels.includes("TV_LIVE"))),
        hasUrgent: true,
        channels: radar?.channels ?? latest.channels,
        currentHandler: radar?.currentHandler || latest.currentHandler || "—",
        allHandlers:
          radar?.allHandlers ??
          (latest.currentHandler ? [latest.currentHandler] : []),
        primaryReason:
          radar?.primaryReason ||
          latest.primaryReason ||
          "Cliente retornou após tratativa anterior",
        problemSummary:
          radar?.problemSummary ||
          latest.problemSummary ||
          `Retorno detectado após tratativa de ${latest.responsibleName}.`,
        firstTime: radar?.firstTime || fmtShortTimeBrt(latest.createdAt) || "--:--",
        lastTime:
          radar?.lastTime ||
          fmtShortTimeBrt(latest.returnedDetectedAt || latest.updatedAt) ||
          "--:--",
        radarClient: radar,
        tratativa: null,
        isManualOnly: !radar,
        isReturnRound: true,
        nextCycleNumber: nextCycle,
        previousTratativa: latest,
      });
    }

    returnCandidates.sort((a, b) => {
      const aLive = a.inLiveCallNow || a.inLiveChatNow ? 1 : 0;
      const bLive = b.inLiveCallNow || b.inLiveChatNow ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      if (b.entriesCount !== a.entriesCount) return b.entriesCount - a.entriesCount;
      return a.clientName.localeCompare(b.clientName, "pt-BR");
    });
    rows.push(...returnCandidates);

    // 2) Clientes reincidentes sem nenhuma tratativa ainda
    for (const c of data?.clients ?? []) {
      if (!matchesEntriesFilter(c.entriesCount, entriesFilter)) continue;
      const bk = baseClientKey(c.clientKey);
      const nk = normalizeClientMatchKey(c.clientName);
      if (
        latestTratativaByKey.has(bk) ||
        (nk && latestTratativaByName.has(nk)) ||
        seenBaseKeys.has(bk) ||
        (nk && seenNames.has(nk))
      ) {
        continue;
      }
      seenBaseKeys.add(bk);
      if (nk) seenNames.add(nk);
      rows.push({
        rowId: `pending:${bk}`,
        clientKey: bk,
        clientId: c.clientId,
        clientName: c.clientName,
        cityUf: c.cityUf,
        entriesCount: c.entriesCount,
        tvCallsToday: c.tvCallsToday,
        tvTicketsToday: c.tvTicketsToday ?? 0,
        openOcsCount: c.openOcsCount,
        inLiveCallNow: c.inLiveCallNow,
        inLiveChatNow: c.inLiveChatNow,
        liveTalkSeconds: c.liveOperators[0]?.liveTalkSeconds ?? null,
        crossedChatAndPhone: c.crossedChatAndPhone,
        hasUrgent: c.hasUrgent,
        channels: c.channels,
        currentHandler: c.currentHandler,
        allHandlers: c.allHandlers,
        primaryReason: c.primaryReason,
        problemSummary: c.problemSummary,
        firstTime: c.firstTime,
        lastTime: c.lastTime,
        radarClient: c,
        tratativa: null,
        isManualOnly: false,
        isReturnRound: false,
        nextCycleNumber: 1,
        previousTratativa: null,
      });
    }

    return rows;
  }, [
    data,
    entriesFilter,
    latestTratativaByKey,
    latestTratativaByName,
    radarByKey,
    radarByName,
  ]);

  const mapTratativaToRow = useCallback(
    (t: RechamadoTratativa): MergedSheetRow => {
      const bk = baseClientKey(t.clientKey);
      const nk = normalizeClientMatchKey(t.clientName);
      const radar =
        radarByKey.get(bk) || (nk ? radarByName.get(nk) || null : null);
      const effectiveEntries = Math.max(
        radar?.entriesCount ?? 0,
        t.returnedEntriesCount ?? 0,
        t.entriesCount
      );
      return {
        rowId: `t:${t.id}`,
        clientKey: bk,
        clientId: radar?.clientId ?? t.clientId,
        clientName: t.clientName,
        cityUf: radar?.cityUf ?? t.cityUf ?? "",
        entriesCount: effectiveEntries,
        tvCallsToday: radar?.tvCallsToday ?? t.tvCallsToday,
        tvTicketsToday: radar?.tvTicketsToday ?? t.tvTicketsToday,
        openOcsCount: radar?.openOcsCount ?? 0,
        inLiveCallNow: radar?.inLiveCallNow ?? false,
        inLiveChatNow: radar?.inLiveChatNow ?? false,
        liveTalkSeconds: radar?.liveOperators[0]?.liveTalkSeconds ?? null,
        crossedChatAndPhone:
          radar?.crossedChatAndPhone ??
          (t.channels.includes("CHAT") &&
            (t.channels.includes("PITSTOP") || t.channels.includes("TV_LIVE"))),
        hasUrgent: radar?.hasUrgent ?? false,
        channels: radar?.channels ?? t.channels,
        currentHandler: radar?.currentHandler || t.currentHandler || "—",
        allHandlers:
          radar?.allHandlers ?? (t.currentHandler ? [t.currentHandler] : []),
        primaryReason:
          t.primaryReason ||
          radar?.primaryReason ||
          "Lançamento manual Control Desk",
        problemSummary: t.problemSummary || radar?.problemSummary || t.actionTaken,
        firstTime: radar?.firstTime || fmtShortTimeBrt(t.createdAt) || "--:--",
        lastTime: radar?.lastTime || fmtShortTimeBrt(t.updatedAt) || "--:--",
        radarClient: radar,
        tratativa: t,
        isManualOnly: !radar,
        isReturnRound: false,
        nextCycleNumber: t.cycleNumber || 1,
        previousTratativa: null,
      };
    },
    [radarByKey, radarByName]
  );

  const watchingRows = useMemo(
    () =>
      tratativas
        .filter((t) => t.status === "em_acompanhamento")
        .map(mapTratativaToRow)
        .filter((r) => matchesEntriesFilter(r.entriesCount, entriesFilter)),
    [tratativas, mapTratativaToRow, entriesFilter]
  );

  const treatedRows = useMemo(() => {
    const list = tratativas
      .filter((t) => t.status !== "em_acompanhamento")
      .map(mapTratativaToRow)
      .filter((r) => matchesEntriesFilter(r.entriesCount, entriesFilter));
    // Retornos ainda pendentes de nova rodada sobem primeiro; depois mais recentes
    return [...list].sort((a, b) => {
      const ar =
        a.tratativa?.returnedAfterResolved && !a.tratativa?.returnHandledAt
          ? 1
          : 0;
      const br =
        b.tratativa?.returnedAfterResolved && !b.tratativa?.returnHandledAt
          ? 1
          : 0;
      if (ar !== br) return br - ar;
      return (b.tratativa?.updatedAt || "").localeCompare(
        a.tratativa?.updatedAt || ""
      );
    });
  }, [tratativas, mapTratativaToRow, entriesFilter]);

  const returnedPendingRows = useMemo(
    () => pendingRows.filter((r) => r.isReturnRound),
    [pendingRows]
  );

  const exportableRows = useMemo<MergedSheetRow[]>(() => {
    const out: MergedSheetRow[] = [];
    const seen = new Set<string>();
    for (const c of data?.clients ?? []) {
      const bk = baseClientKey(c.clientKey);
      const nk = normalizeClientMatchKey(c.clientName);
      const id = nk || bk;
      if (seen.has(id)) continue;
      const latestTr =
        latestTratativaByKey.get(bk) ||
        (nk ? latestTratativaByName.get(nk) || null : null);
      const eff = Math.max(
        c.entriesCount,
        latestTr?.returnedEntriesCount ?? 0,
        latestTr?.entriesCount ?? 0
      );
      if (!matchesEntriesFilter(eff, entriesFilter)) continue;
      seen.add(id);
      out.push({
        rowId: `exp:${bk}`,
        clientKey: bk,
        clientId: c.clientId,
        clientName: c.clientName,
        cityUf: c.cityUf,
        entriesCount: eff,
        tvCallsToday: c.tvCallsToday,
        tvTicketsToday: c.tvTicketsToday ?? 0,
        openOcsCount: c.openOcsCount,
        inLiveCallNow: c.inLiveCallNow,
        inLiveChatNow: c.inLiveChatNow,
        liveTalkSeconds: c.liveOperators[0]?.liveTalkSeconds ?? null,
        crossedChatAndPhone: c.crossedChatAndPhone,
        hasUrgent: c.hasUrgent,
        channels: c.channels,
        currentHandler: c.currentHandler,
        allHandlers: c.allHandlers,
        primaryReason: c.primaryReason,
        problemSummary: c.problemSummary,
        firstTime: c.firstTime,
        lastTime: c.lastTime,
        radarClient: c,
        tratativa: null,
        isManualOnly: false,
        isReturnRound: false,
        nextCycleNumber: 1,
        previousTratativa: null,
      });
    }
    for (const t of tratativas) {
      const bk = baseClientKey(t.clientKey);
      const nk = normalizeClientMatchKey(t.clientName);
      const id = nk || bk;
      if (seen.has(id)) continue;
      const row = mapTratativaToRow(t);
      if (!matchesEntriesFilter(row.entriesCount, entriesFilter)) continue;
      seen.add(id);
      out.push(row);
    }
    return out;
  }, [
    data,
    tratativas,
    entriesFilter,
    latestTratativaByKey,
    latestTratativaByName,
    mapTratativaToRow,
  ]);

  const counts = useMemo(() => {
    const uniqueClientIds = new Set<string>();
    const treatedUniqueIds = new Set<string>();
    let totalEntries = 0;

    for (const r of exportableRows) {
      const id = normalizeClientMatchKey(r.clientName) || baseClientKey(r.clientKey);
      if (!uniqueClientIds.has(id)) {
        uniqueClientIds.add(id);
        totalEntries += r.entriesCount;
      }
    }
    for (const r of treatedRows) {
      treatedUniqueIds.add(
        normalizeClientMatchKey(r.clientName) || baseClientKey(r.clientKey)
      );
    }

    const resolved = treatedRows.filter(
      (r) => r.tratativa?.status === "resolvido"
    ).length;
    const livePending = pendingRows.filter(
      (r) => r.inLiveCallNow || r.inLiveChatNow
    ).length;
    const liveTotal = exportableRows.filter(
      (r) => r.inLiveCallNow || r.inLiveChatNow
    ).length;
    const crossedPending = pendingRows.filter((r) => r.crossedChatAndPhone).length;
    const threePlusPending = pendingRows.filter((r) => r.entriesCount >= 3).length;
    return {
      total: uniqueClientIds.size,
      pending: pendingRows.length,
      returnedPending: returnedPendingRows.length,
      watching: watchingRows.length,
      treated: treatedRows.length,
      treatedUnique: treatedUniqueIds.size,
      returned: returnedPendingRows.length,
      returnedAnyHistory: treatedRows.filter((r) =>
        Boolean(r.tratativa?.returnedAfterResolved)
      ).length,
      resolved,
      livePending,
      liveTotal,
      crossedPending,
      threePlusPending,
      totalEntries,
    };
  }, [exportableRows, pendingRows, watchingRows, treatedRows, returnedPendingRows]);

  const watchingOwnerChips = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of watchingRows) {
      const owner = r.tratativa?.responsibleName.trim() || "Não informado";
      map.set(owner, (map.get(owner) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) =>
      b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0], "pt-BR")
    );
  }, [watchingRows]);

  // Contagem por responsável na aba Tratados
  const ownerChips = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of treatedRows) {
      const owner = r.tratativa?.responsibleName.trim() || "Não informado";
      map.set(owner, (map.get(owner) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) =>
      b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0], "pt-BR")
    );
  }, [treatedRows]);

  const displayedRows = useMemo(() => {
    const base =
      queueTab === "pending"
        ? pendingRows
        : queueTab === "watching"
          ? watchingRows
          : treatedRows;
    const q = search.trim().toLowerCase();

    return base.filter((r) => {
      if (queueTab === "pending") {
        if (pendingFilter === "returned" && !r.isReturnRound) {
          return false;
        }
        if (pendingFilter === "live" && !r.inLiveCallNow && !r.inLiveChatNow) {
          return false;
        }
        if (pendingFilter === "crossed" && !r.crossedChatAndPhone) return false;
        if (pendingFilter === "three_plus" && r.entriesCount < 3) return false;
      } else if (queueTab === "watching") {
        if (
          watchingOwnerFilter !== "all" &&
          (r.tratativa?.responsibleName || "") !== watchingOwnerFilter
        ) {
          return false;
        }
      } else {
        if (treatedStatusFilter === "returned") {
          if (!r.tratativa?.returnedAfterResolved) return false;
        } else if (
          treatedStatusFilter !== "all" &&
          r.tratativa?.status !== treatedStatusFilter
        ) {
          return false;
        }
        if (
          treatedOwnerFilter !== "all" &&
          (r.tratativa?.responsibleName || "") !== treatedOwnerFilter
        ) {
          return false;
        }
      }

      if (!q) return true;
      return (
        r.clientName.toLowerCase().includes(q) ||
        r.primaryReason.toLowerCase().includes(q) ||
        r.problemSummary.toLowerCase().includes(q) ||
        r.currentHandler.toLowerCase().includes(q) ||
        r.allHandlers.some((h) => h.toLowerCase().includes(q)) ||
        (r.clientId ? r.clientId.includes(q) : false) ||
        (r.tratativa?.responsibleName.toLowerCase().includes(q) ?? false) ||
        (r.tratativa?.actionTaken.toLowerCase().includes(q) ?? false) ||
        (r.radarClient?.entries.some((e) =>
          e.ocId ? String(e.ocId).includes(q) : false
        ) ??
          false)
      );
    });
  }, [
    queueTab,
    pendingRows,
    watchingRows,
    treatedRows,
    pendingFilter,
    watchingOwnerFilter,
    treatedStatusFilter,
    treatedOwnerFilter,
    search,
  ]);

  const missingDirectorId = useMemo(() => {
    const director = discordRecipients.find(
      (r) =>
        r.name.toLowerCase().includes("diret") ||
        r.role.toLowerCase().includes("diret")
    );
    if (director && !isValidSnowflake(director.discordUserId)) return true;
    const anyValid = discordRecipients.some((r) =>
      isValidSnowflake(r.discordUserId)
    );
    return !anyValid;
  }, [discordRecipients]);

  const validRecipientSummary = useMemo(() => {
    if (discordRecipients.length === 0) return "Yuri (fallback)";
    return discordRecipients
      .map((r) =>
        isValidSnowflake(r.discordUserId)
          ? `${r.name} ✅`
          : `${r.name} (ID pendente)`
      )
      .join(" · ");
  }, [discordRecipients]);

  const openDrawerForRow = async (
    row: MergedSheetRow,
    presetStatus?: RechamadoTratativaStatus,
    presetNotify?: boolean,
    opts?: { forceNewCycle?: boolean }
  ) => {
    if (acquiringKey) return;
    const existingLock = findLockForRow(row.clientKey, row.clientName);
    const lockedByOther =
      existingLock && existingLock.lockedByUserId !== currentUser.id
        ? existingLock
        : null;

    let force = false;
    if (lockedByOther) {
      const ok = window.confirm(
        `🔒 "${row.clientName}" está sendo editado agora por ${lockedByOther.lockedByName} (desde ${fmtShortTimeBrt(lockedByOther.lockedAt)}).\n\nDeseja assumir a edição mesmo assim? (Faça isso somente se ${lockedByOther.lockedByName} já tiver saído.)`
      );
      if (!ok) return;
      force = true;
    }

    setAcquiringKey(row.clientKey);
    try {
      const res = await fetch("/api/rechamados/locks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "acquire",
          snapshotDate: selectedDate,
          clientKey: row.clientKey,
          clientName: row.clientName,
          force,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        acquired?: boolean;
        conflict?: boolean;
        lock?: RechamadoEditLock;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (json.conflict && json.lock) {
        setLocks((prev) => {
          const next = prev.filter(
            (l) =>
              !(
                l.snapshotDate === json.lock!.snapshotDate &&
                baseClientKey(l.clientKey) === baseClientKey(json.lock!.clientKey)
              )
          );
          return [...next, json.lock!];
        });
        notify(
          `🔒 ${json.lock.lockedByName} acabou de abrir "${row.clientName}" para tratar!`
        );
        return;
      }

      if (json.lock) {
        heldLockRef.current = {
          snapshotDate: selectedDate,
          clientKey: row.clientKey,
          clientName: row.clientName,
        };
        setLocks((prev) => {
          const next = prev.filter(
            (l) =>
              !(
                l.snapshotDate === json.lock!.snapshotDate &&
                baseClientKey(l.clientKey) === baseClientKey(json.lock!.clientKey)
              )
          );
          return [...next, json.lock!];
        });
      }

      const isNewCycle = Boolean(row.isReturnRound || opts?.forceNewCycle);
      const prevTr = row.isReturnRound
        ? row.previousTratativa
        : opts?.forceNewCycle
          ? row.tratativa
          : null;
      const editingTr = isNewCycle ? null : row.tratativa;
      const nextStatus =
        presetStatus || editingTr?.status || "em_andamento";

      initialDraftTextRef.current = {
        actionTaken: editingTr?.actionTaken || "",
        resolutionNote: editingTr?.resolutionNote || "",
      };
      draftDirtyRef.current = false;
      setDraftError(null);
      setDraft({
        isManual: false,
        tratativaId: editingTr?.id ?? null,
        createNewCycle: isNewCycle,
        cycleNumber: isNewCycle
          ? prevTr
            ? (prevTr.cycleNumber || 1) + 1
            : Math.max(2, row.nextCycleNumber || 2)
          : editingTr?.cycleNumber || 1,
        previousTratativa: prevTr,
        clientKey: row.clientKey,
        clientId: row.clientId,
        clientName: row.clientName,
        cityUf: row.cityUf,
        entriesCount: row.entriesCount,
        tvCallsToday: row.tvCallsToday,
        tvTicketsToday: row.tvTicketsToday,
        channels: row.channels,
        currentHandler: row.currentHandler,
        primaryReason: row.primaryReason,
        problemSummary: row.problemSummary,
        status: nextStatus,
        responsibleName: editingTr?.responsibleName || currentUser.displayName,
        actionTags: editingTr?.actionTags || [],
        actionTaken: editingTr?.actionTaken || "",
        resolutionNote: editingTr?.resolutionNote || "",
        notifyDiscord:
          presetNotify !== undefined
            ? presetNotify
            : nextStatus !== "em_acompanhamento",
      });
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : "Não foi possível reservar este cliente para edição."
      );
    } finally {
      setAcquiringKey(null);
    }
  };

  const openManualDrawer = () => {
    initialDraftTextRef.current = {
      actionTaken: "",
      resolutionNote: "",
    };
    draftDirtyRef.current = false;
    setDraftError(null);
    setDraft({
      isManual: true,
      tratativaId: null,
      createNewCycle: false,
      cycleNumber: 1,
      previousTratativa: null,
      clientKey: "",
      clientId: null,
      clientName: "",
      cityUf: "",
      entriesCount: entriesFilter === "only_2" ? 2 : 3,
      tvCallsToday: 0,
      tvTicketsToday: 0,
      channels: ["TV_LIVE"],
      currentHandler: "",
      primaryReason: "",
      problemSummary: "",
      status: "em_andamento",
      responsibleName: currentUser.displayName,
      actionTags: [],
      actionTaken: "",
      resolutionNote: "",
      notifyDiscord: true,
    });
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    if (!draft.clientName.trim()) {
      setDraftError("Informe o nome do cliente.");
      return;
    }
    if (!draft.actionTaken.trim()) {
      setDraftError("Descreva qual ação foi tomada pelo Control Desk.");
      return;
    }
    setSavingDraft(true);
    setDraftError(null);
    try {
      const matchedRadar = data?.clients.find(
        (c) =>
          c.clientKey === draft.clientKey ||
          normalizeClientMatchKey(c.clientName) ===
            normalizeClientMatchKey(draft.clientName)
      );
      const maxOcId = matchedRadar
        ? matchedRadar.entries.reduce<number>(
            (mx, e) => (e.ocId && e.ocId > mx ? e.ocId : mx),
            0
          )
        : 0;

      const res = await fetch("/api/rechamados/tratativas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          tratativaId: draft.tratativaId,
          createNewCycle: draft.createNewCycle,
          snapshotDate: selectedDate,
          clientKey: draft.isManual ? undefined : draft.clientKey,
          clientId: draft.clientId,
          clientName: draft.clientName.trim(),
          cityUf: draft.cityUf.trim() || null,
          entriesCount: Math.max(1, Number(draft.entriesCount) || 2),
          tvCallsToday: Math.max(0, Number(draft.tvCallsToday) || 0),
          tvTicketsToday: Math.max(0, Number(draft.tvTicketsToday) || 0),
          channels: draft.channels,
          currentHandler: draft.currentHandler.trim() || null,
          primaryReason: draft.primaryReason.trim() || null,
          problemSummary: draft.problemSummary.trim() || null,
          status: draft.status,
          responsibleName: draft.responsibleName || currentUser.displayName,
          actionTags: draft.actionTags,
          actionTaken: draft.actionTaken.trim(),
          resolutionNote: draft.resolutionNote.trim() || null,
          lastOcId: maxOcId > 0 ? maxOcId : null,
          notifyDiscord: draft.notifyDiscord,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        tratativa?: RechamadoTratativa;
        discord?: { sent: boolean; targets: string[]; error: string | null } | null;
      };
      if (!res.ok || !json.ok || !json.tratativa) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      const saved = json.tratativa;
      heldLockRef.current = null;
      draftDirtyRef.current = false;
      const savedBaseKey = baseClientKey(saved.clientKey);
      const draftBaseKey = baseClientKey(draft.clientKey);
      const savedNameKey = normalizeClientMatchKey(saved.clientName);
      setLocks((prev) =>
        prev.filter((l) => {
          if (l.snapshotDate !== selectedDate) return true;
          const lkBase = baseClientKey(l.clientKey);
          const sameKey = lkBase === savedBaseKey || lkBase === draftBaseKey;
          const sameName =
            Boolean(savedNameKey) &&
            normalizeClientMatchKey(l.clientName) === savedNameKey;
          return !sameKey && !sameName;
        })
      );
      setTratativas((prev) => {
        const markPriorHandled = Boolean(
          draft.createNewCycle || saved.parentTratativaId
        );
        const updated = prev
          .filter((item) => item.id !== saved.id)
          .map((item) => {
            if (!markPriorHandled) return item;
            const sameClient =
              baseClientKey(item.clientKey) === savedBaseKey ||
              (Boolean(savedNameKey) &&
                normalizeClientMatchKey(item.clientName) === savedNameKey);
            if (
              sameClient &&
              item.returnedAfterResolved &&
              !item.returnHandledAt
            ) {
              return { ...item, returnHandledAt: saved.createdAt };
            }
            return item;
          });
        return [saved, ...updated];
      });
      setDraft(null);

      const destLabel =
        saved.status === "em_acompanhamento" ? "Em Acompanhamento" : "Tratados";
      if (draft.notifyDiscord) {
        if (json.discord?.sent) {
          notify(
            `✅ "${saved.clientName}" movido para ${destLabel} e enviado no Discord para: ${json.discord.targets.join(", ")}!`
          );
        } else {
          notify(
            `⚠️ "${saved.clientName}" movido para ${destLabel}, mas o Discord não enviou: ${json.discord?.error || "verifique os IDs."}`
          );
        }
      } else {
        notify(`✅ "${saved.clientName}" salvo em ${destLabel}!`);
      }
    } catch (err) {
      setDraftError(
        err instanceof Error ? err.message : "Erro ao salvar tratativa."
      );
    } finally {
      setSavingDraft(false);
    }
  };

  const handleResendDiscord = async (tratativa: RechamadoTratativa) => {
    setResendingId(tratativa.id);
    try {
      const res = await fetch("/api/rechamados/tratativas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_discord", id: tratativa.id }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        tratativa?: RechamadoTratativa;
        discord?: { sent: boolean; targets: string[]; error: string | null };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (json.tratativa) {
        setTratativas((prev) =>
          prev.map((item) =>
            item.id === json.tratativa!.id ? json.tratativa! : item
          )
        );
      }
      if (json.discord?.sent) {
        notify(
          `🐍 Reenviado pelo Lord Voldemort para: ${json.discord.targets.join(", ")}!`
        );
      } else {
        notify(
          `⚠️ Falha ao reenviar no Discord: ${json.discord?.error || "verifique os IDs."}`
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao reenviar no Discord.");
    } finally {
      setResendingId(null);
    }
  };

  const handleDeleteTratativa = async (tratativa: RechamadoTratativa) => {
    if (
      !window.confirm(
        `Remover a tratativa de "${tratativa.clientName}"? O cliente voltará para a aba "Faltam Tratar".`
      )
    ) {
      return;
    }
    setDeletingId(tratativa.id);
    try {
      const res = await fetch(
        `/api/rechamados/tratativas?id=${encodeURIComponent(tratativa.id)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setTratativas((prev) => prev.filter((item) => item.id !== tratativa.id));
      notify("Tratativa removida — cliente retornou para 'Faltam Tratar'.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao remover tratativa.");
    } finally {
      setDeletingId(null);
    }
  };

  const recentDiscordErrorSummary = useMemo(() => {
    let latestCleanSuccessMs = 0;
    for (const t of tratativas) {
      if (t.discordNotifiedAt && !(t.discordLastError || "").trim()) {
        const ms = Date.parse(t.discordNotifiedAt);
        if (Number.isFinite(ms) && ms > latestCleanSuccessMs) {
          latestCleanSuccessMs = ms;
        }
      }
    }

    const byMsg = new Map<string, number>();
    for (const t of tratativas) {
      const err = (t.discordLastError || "").trim();
      if (!err) continue;
      if (latestCleanSuccessMs > 0) {
        const errTs = Date.parse(t.discordNotifiedAt || t.updatedAt || "");
        if (!Number.isFinite(errTs) || errTs <= latestCleanSuccessMs) {
          continue;
        }
      }
      byMsg.set(err, (byMsg.get(err) || 0) + 1);
    }

    const first = Array.from(byMsg.entries())[0];
    return first ? { error: first[0], count: first[1] } : null;
  }, [tratativas]);

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const res = await fetch("/api/rechamados/export-excel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateIso: selectedDate,
          entriesFilter,
          scopeLabel: `${
            scope === "pitstop_involved" ? "Minha Operação" : "Todos os Setores"
          } · ${entriesFilterLabel}`,
          controlDeskNames: controlDeskMembers
            .filter((m) => m.active)
            .map((m) => m.name),
          rows: exportableRows.map((r) => ({
            clientKey: r.clientKey,
            clientId: r.clientId,
            clientName: r.clientName,
            cityUf: r.cityUf,
            entriesCount: r.entriesCount,
            tvCallsToday: r.tvCallsToday,
            tvTicketsToday: r.tvTicketsToday,
            openOcsCount: r.openOcsCount,
            inLiveCallNow: r.inLiveCallNow,
            inLiveChatNow: r.inLiveChatNow,
            crossedChatAndPhone: r.crossedChatAndPhone,
            channels: r.channels,
            currentHandler: r.currentHandler,
            primaryReason: r.primaryReason,
            problemSummary: r.problemSummary,
            firstTime: r.firstTime,
            lastTime: r.lastTime,
          })),
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(errJson?.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `rechamados_controldesk_${selectedDate}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify("📊 Excel organizado (.xlsx) baixado com 3 abas!");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao exportar Excel.");
    } finally {
      setExportingExcel(false);
    }
  };

  const isToday = selectedDate === todayIso;
  const treatedPct =
    counts.total > 0
      ? Math.min(100, Math.round((counts.treatedUnique / counts.total) * 100))
      : 0;

  return (
    <div className="w-full min-w-0 space-y-3.5">
      {/* Cabeçalho Slim (1 linha: título + ações) */}
      <section className="rounded-2xl border border-slate-800/60 bg-gradient-to-r from-[#240d18] via-[#1c132b] to-[#121f38] px-4 py-3 text-white shadow-sm">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/20 text-rose-200">
              <Repeat className="h-4 w-4" />
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold tracking-tight sm:text-base">
                Rechamados &amp; Control Desk
              </h2>
              {enriching ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/25 px-2.5 py-0.5 text-[10px] font-bold text-sky-100 ring-1 ring-sky-400/40">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  Buscando Agenda...
                </span>
              ) : isToday ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200 ring-1 ring-emerald-400/35">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  Ao vivo · radar 20s · equipe 4s
                  {data?.syncedAt ? ` · ${fmtShortTimeSecBrt(data.syncedAt)}` : ""}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-rose-200" />
              <input
                type="date"
                value={selectedDate}
                max={todayIso}
                onChange={(e) => setSelectedDate(e.target.value || todayIso)}
                className="bg-transparent font-mono text-[11px] font-bold text-white focus:outline-none [color-scheme:dark]"
              />
            </div>

            <button
              type="button"
              onClick={openManualDrawer}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Manual
            </button>

            <button
              type="button"
              disabled={exportingExcel}
              onClick={() => void handleExportExcel()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-white/20 disabled:opacity-60"
              title="Baixar Excel (.xlsx) organizado com Resumo, Tratados e Faltam Tratar"
            >
              {exportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              Excel
            </button>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => {
                void loadProgressive(selectedDate, scope, true);
                void loadTratativas(selectedDate, false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-400 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Atualizar
            </button>

            {currentUser.isAdmin && onOpenDispatchHub && (
              <button
                type="button"
                onClick={onOpenDispatchHub}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  missingDirectorId || recentDiscordErrorSummary
                    ? "border-amber-300 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30"
                    : "border-white/20 bg-white/10 text-white hover:bg-white/20"
                }`}
                title="Abrir Central de Disparos (Discord)"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Disparos
                {(missingDirectorId || recentDiscordErrorSummary) && (
                  <span className="rounded bg-amber-400 px-1 text-[9px] font-extrabold text-amber-950">
                    !
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Barra de Filtros Principal (limpa e fácil de encontrar) */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Exibir rechamados:
          </span>
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => handleEntriesFilterChange("three_plus")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                entriesFilter === "three_plus"
                  ? "bg-rose-600 text-white shadow-sm"
                  : "text-slate-700 hover:bg-white/70"
              }`}
            >
              <span>🔥 3+ rechamados</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  entriesFilter === "three_plus"
                    ? "bg-white/25 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {rawClientBucketCounts.threePlus}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleEntriesFilterChange("only_2")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                entriesFilter === "only_2"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-700 hover:bg-white/70"
              }`}
            >
              <span>Apenas 2×</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  entriesFilter === "only_2"
                    ? "bg-white/20 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {rawClientBucketCounts.onlyTwo}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleEntriesFilterChange("all_2plus")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                entriesFilter === "all_2plus"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-700 hover:bg-white/70"
              }`}
            >
              <span>Todos (2+)</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  entriesFilter === "all_2plus"
                    ? "bg-white/20 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {rawClientBucketCounts.allTwoPlus}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Escopo:
          </span>
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setScope("pitstop_involved")}
              title="Telefonia PITSTOP + Chat Suporte + cruzamentos"
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                scope === "pitstop_involved"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Minha Operação
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                scope === "all"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Todos os Setores
            </button>
          </div>
        </div>
      </section>

      {/* Banner de colaboração ativa (mostra se colegas estão editando algum cliente agora) */}
      {activeLocksByOthers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-950">
          <PenLine className="h-4 w-4 shrink-0 text-indigo-600" />
          <span>Em edição agora pela equipe:</span>
          {activeLocksByOthers.map((lk) => (
            <span
              key={lk.clientKey}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white"
            >
              {lk.lockedByName} → {lk.clientName || lk.clientKey}
            </span>
          ))}
        </div>
      )}

      {/* Aviso sutil caso alguma tratativa recente (após último envio ok) tenha falhado ao entregar DM */}
      {recentDiscordErrorSummary &&
        dismissedDiscordErr !== recentDiscordErrorSummary.error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="break-words">
                <strong>Falha parcial no Discord</strong> ({recentDiscordErrorSummary.count}{" "}
                tratativa(s) recente(s)):{" "}
                {recentDiscordErrorSummary.error.includes("50278")
                  ? `${recentDiscordErrorSummary.error.split(":")[0]} — sem servidor em comum com o bot Lord Voldemort (convide a pessoa para o servidor do bot).`
                  : recentDiscordErrorSummary.error}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {currentUser.isAdmin && onOpenDispatchHub && (
                <button
                  type="button"
                  onClick={onOpenDispatchHub}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-500"
                >
                  <Settings2 className="h-3 w-3" />
                  Abrir Central de Disparos
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setDismissedDiscordErr(recentDiscordErrorSummary.error)
                }
                title="Fechar aviso"
                aria-label="Fechar aviso"
                className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/70"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}
      {data?.warning && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
          ⚠️ {data.warning}
        </div>
      )}
      {isToday && !enriching && !loading && (enrichFailed || data?.enriched === false) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950">
          <span>
            ⚠️ Exibindo apenas os clientes da TV Workdesk — a Agenda (Softhubs) oscilou neste momento.
          </span>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadProgressive(selectedDate, scope, true)}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-500 disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            Tentar carregar Agenda agora
          </button>
        </div>
      )}

      {returnedPendingRows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-rose-700">
              🚨 {returnedPendingRows.length} cliente(s) retornaram após tratativa — novo card aberto em &quot;Faltam Tratar&quot;:
            </span>
            {returnedPendingRows.slice(0, 5).map((r) => (
              <button
                key={r.rowId}
                type="button"
                onClick={() => {
                  setQueueTab("pending");
                  setPendingFilter("returned");
                  void openDrawerForRow(r);
                }}
                className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-rose-500"
              >
                {r.clientName} ({r.nextCycleNumber}ª)
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setQueueTab("pending");
              setPendingFilter("returned");
            }}
            className="text-[11px] font-bold text-rose-800 underline hover:text-rose-950"
          >
            Ver todos
          </button>
        </div>
      )}

      {/* Faixa Slim de 4 Métricas */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Rechamados Hoje
            </p>
            <p className="mt-0.5 text-xl font-black text-slate-900">
              {counts.total}
              <span className="ml-1.5 text-[11px] font-semibold text-slate-400">
                ({counts.totalEntries} contatos)
              </span>
            </p>
          </div>
          <Repeat className="h-5 w-5 text-slate-400" />
        </div>

        <div
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 shadow-sm ${
            counts.liveTotal > 0
              ? "border-rose-300 bg-rose-50"
              : "border-slate-200 bg-white"
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
              Em Atendimento Agora
            </p>
            <p className="mt-0.5 text-xl font-black text-rose-700">
              {counts.liveTotal}
              <span className="ml-1.5 text-[11px] font-semibold text-rose-500">
                ao vivo
              </span>
            </p>
          </div>
          <PhoneCall
            className={`h-5 w-5 ${
              counts.liveTotal > 0
                ? "animate-pulse text-rose-600"
                : "text-slate-300"
            }`}
          />
        </div>

        <button
          type="button"
          onClick={() => setQueueTab("pending")}
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left shadow-sm transition ${
            counts.pending > 0
              ? "border-amber-300 bg-amber-50/70 hover:bg-amber-50"
              : "border-emerald-200 bg-emerald-50/60"
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
              Faltam Tratar
            </p>
            <p className="mt-0.5 text-xl font-black text-amber-900">
              {counts.pending}
              <span className="ml-1.5 text-[11px] font-semibold text-amber-700">
                pendente(s)
              </span>
            </p>
          </div>
          <AlertTriangle className="h-5 w-5 text-amber-600" />
        </button>

        <button
          type="button"
          onClick={() => setQueueTab("treated")}
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 text-left shadow-sm transition hover:bg-emerald-50/40"
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Tratados / Resolvidos
            </p>
            <p className="mt-0.5 text-xl font-black text-emerald-700">
              {counts.treatedUnique}/{counts.total}
              <span className="ml-1.5 text-[11px] font-semibold text-emerald-600">
                ({treatedPct}% · {counts.resolved} res.)
              </span>
            </p>
          </div>
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        </button>
      </section>

      {/* ==================== 3 ABAS PRINCIPAIS: FALTAM TRATAR | ACOMPANHAMENTO | TRATADOS ==================== */}
      <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="inline-flex w-full flex-wrap rounded-xl bg-slate-100 p-1 sm:w-auto">
            <button
              type="button"
              onClick={() => setQueueTab("pending")}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition sm:flex-none ${
                queueTab === "pending"
                  ? "bg-amber-500 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Faltam Tratar
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  queueTab === "pending"
                    ? "bg-white/25 text-white"
                    : "bg-amber-100 text-amber-900"
                }`}
              >
                {counts.pending}
              </span>
              {counts.returnedPending > 0 && (
                <span className="rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] text-white">
                  {counts.returnedPending}!
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setQueueTab("watching")}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition sm:flex-none ${
                queueTab === "watching"
                  ? "bg-cyan-600 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>👀</span>
              Em Acompanhamento
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  queueTab === "watching"
                    ? "bg-white/25 text-white"
                    : "bg-cyan-100 text-cyan-900"
                }`}
              >
                {counts.watching}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setQueueTab("treated")}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition sm:flex-none ${
                queueTab === "treated"
                  ? "bg-emerald-700 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Tratados
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  queueTab === "treated"
                    ? "bg-white/25 text-white"
                    : "bg-emerald-100 text-emerald-900"
                }`}
              >
                {counts.treated}
              </span>
            </button>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, atendente, ação ou OC..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-rose-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Sub-filtros contextuais por aba */}
        {queueTab === "pending" ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
            {(
              [
                ["all", `Todos (${counts.pending})`],
                ...(counts.returnedPending > 0
                  ? ([["returned", `🚨 Retornos (${counts.returnedPending})`]] as Array<
                      [PendingFilter, string]
                    >)
                  : []),
                ["live", `🔴 Ao vivo (${counts.livePending})`],
                ["crossed", `🔀 Chat+Tel (${counts.crossedPending})`],
                ...(entriesFilter === "all_2plus"
                  ? ([["three_plus", `🔥 3+ vezes (${counts.threePlusPending})`]] as Array<
                      [PendingFilter, string]
                    >)
                  : []),
              ] as Array<[PendingFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPendingFilter(id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  pendingFilter === id
                    ? id === "returned"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "bg-navy-900 text-white shadow-sm"
                    : id === "returned"
                      ? "border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : queueTab === "watching" ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
            <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">
              Quem está acompanhando:
            </span>
            <button
              type="button"
              onClick={() => setWatchingOwnerFilter("all")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                watchingOwnerFilter === "all"
                  ? "bg-cyan-700 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Todos ({watchingRows.length})
            </button>
            {watchingOwnerChips.map(([owner, qty]) => (
              <button
                key={owner}
                type="button"
                onClick={() => setWatchingOwnerFilter(owner)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  watchingOwnerFilter === owner
                    ? "bg-cyan-700 text-white"
                    : "bg-cyan-50 text-cyan-900 hover:bg-cyan-100"
                }`}
              >
                👀 {owner} ({qty})
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2 border-t border-slate-100 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {counts.returnedAnyHistory > 0 && (
                <button
                  type="button"
                  onClick={() => setTreatedStatusFilter("returned")}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                    treatedStatusFilter === "returned"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                  }`}
                >
                  🚨 Retornaram ({counts.returnedAnyHistory})
                </button>
              )}
              {(
                [
                  ["all", "Todos status"],
                  ["resolvido", "✅ Resolvido"],
                  ["em_andamento", "🛠️ Em andamento"],
                  ["escalonado", "🚀 Escalonado"],
                  ["aguardando_cliente", "⏳ Aguardando"],
                  ["pendente", "📌 Pendente"],
                ] as Array<[TreatedStatusFilter, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTreatedStatusFilter(id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                    treatedStatusFilter === id
                      ? "bg-emerald-700 text-white shadow-sm"
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {ownerChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">
                  Quem tratou:
                </span>
                <button
                  type="button"
                  onClick={() => setTreatedOwnerFilter("all")}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    treatedOwnerFilter === "all"
                      ? "bg-slate-800 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  Todos ({treatedRows.length})
                </button>
                {ownerChips.map(([owner, qty]) => (
                  <button
                    key={owner}
                    type="button"
                    onClick={() => setTreatedOwnerFilter(owner)}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      treatedOwnerFilter === owner
                        ? "bg-indigo-700 text-white"
                        : "bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
                    }`}
                  >
                    {owner} ({qty})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lista Fluida Sem Scroll Horizontal (Botão Ação SEMPRE VISÍVEL!) */}
      {loading && tratativasLoading && exportableRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-rose-600" />
          <p className="mt-2.5 text-xs font-semibold">
            Carregando rechamados ao vivo da TV Workdesk...
          </p>
        </div>
      ) : displayedRows.length === 0 ? (
        queueTab === "pending" && pendingRows.length === 0 ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-8 text-center">
            <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
            <p className="text-sm font-extrabold text-emerald-900">
              {entriesFilter === "three_plus"
                ? "Todos os rechamados 3+ do dia já foram tratados!"
                : entriesFilter === "only_2"
                  ? "Todos os clientes com 2× contatos já foram tratados!"
                  : "Todos os rechamados do dia já foram tratados!"}
            </p>
            <p className="mt-1 text-xs text-emerald-800/80">
              Clique na aba <strong>Tratados ({counts.treated})</strong> para
              conferir ou baixe o relatório em <strong>Exportar Excel</strong>.
            </p>
            {entriesFilter === "three_plus" && rawClientBucketCounts.onlyTwo > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEntriesFilterChange("only_2")}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-50"
                >
                  Ver apenas 2× ({rawClientBucketCounts.onlyTwo})
                </button>
                <button
                  type="button"
                  onClick={() => handleEntriesFilterChange("all_2plus")}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                >
                  Ver todos 2+ ({rawClientBucketCounts.allTwoPlus})
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-xs font-semibold text-slate-600">
            {loading
              ? "Carregando clientes reincidentes..."
              : queueTab === "pending"
                ? "Nenhum cliente pendente neste filtro."
                : "Nenhuma tratativa encontrada neste filtro."}
          </div>
        )
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* Cabeçalho Desktop */}
          <div className="hidden border-b border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.45fr)_minmax(0,1.35fr)_164px] lg:gap-4">
            <span>Cliente &amp; Contatos</span>
            <span>Motivo &amp; Histórico</span>
            <span>
              {queueTab === "pending" ? "Status de Edição" : "Tratativa Control Desk"}
            </span>
            <span className="text-right">Ação</span>
          </div>

          <div className="divide-y divide-slate-100">
            {displayedRows.map((row) => {
              const t = row.tratativa;
              const sMeta = t ? STATUS_META[t.status] : null;
              const isLive = row.inLiveCallNow || row.inLiveChatNow;
              const isExp = expandedKey === row.rowId;
              const hasEntries = (row.radarClient?.entries.length ?? 0) > 0;
              const lock = findLockForRow(row.clientKey, row.clientName);
              const lockedByOther =
                lock && lock.lockedByUserId !== currentUser.id ? lock : null;
              const lockedByMe =
                lock && lock.lockedByUserId === currentUser.id ? lock : null;
              const isAcquiring = acquiringKey === row.clientKey;
              const isReturnUnhandledOnTreated = Boolean(
                t?.returnedAfterResolved && !t?.returnHandledAt
              );
              const prevTr = row.previousTratativa;

              const canDelete =
                t &&
                (currentUser.isAdmin ||
                  t.createdBy.toLowerCase() ===
                    currentUser.displayName.toLowerCase() ||
                  t.responsibleName.toLowerCase() ===
                    currentUser.displayName.toLowerCase());

              return (
                <div
                  key={row.rowId}
                  className={`transition ${
                    row.isReturnRound || isReturnUnhandledOnTreated
                      ? "bg-rose-50/80 ring-1 ring-inset ring-rose-300"
                      : lockedByOther
                        ? "bg-indigo-50/75 ring-1 ring-inset ring-indigo-300"
                        : t?.status === "em_acompanhamento"
                          ? "bg-cyan-50/40"
                          : isLive && !t
                            ? "bg-rose-50/40"
                            : !t
                              ? "bg-amber-50/10 hover:bg-amber-50/30"
                              : "hover:bg-slate-50/80"
                  }`}
                >
                  <div className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.45fr)_minmax(0,1.35fr)_164px] lg:items-start lg:gap-4">
                    {/* Coluna 1: Cliente & Contatos */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {row.isReturnRound && prevTr && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[9px] font-extrabold text-white">
                            🚨 RETORNO · {row.nextCycleNumber}ª tratativa (
                            {Math.max(
                              prevTr.baselineEntriesCount || 0,
                              prevTr.entriesCount
                            )}
                            × → {row.entriesCount}×)
                          </span>
                        )}
                        {t && (t.cycleNumber || 1) > 1 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[9px] font-extrabold text-indigo-900">
                            🔁 {t.cycleNumber}ª tratativa
                          </span>
                        )}
                        {isReturnUnhandledOnTreated && t && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[9px] font-extrabold text-white">
                            🚨 RETORNOU! (novo card em Faltam Tratar)
                          </span>
                        )}
                        {t?.returnedAfterResolved && t.returnHandledAt && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-700">
                            ✓ Retorno re-tratado
                          </span>
                        )}
                        {t?.status === "em_acompanhamento" && !isLive && row.openOcsCount === 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold text-white">
                            ✓ Pronto p/ finalizar
                          </span>
                        )}
                        {lockedByOther && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[9px] font-extrabold text-white">
                            <PenLine className="h-2.5 w-2.5 animate-pulse" />
                            Editando: {lockedByOther.lockedByName}
                          </span>
                        )}
                        {lockedByMe && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold text-white">
                            Você está editando
                          </span>
                        )}
                        {row.inLiveCallNow && (
                          <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            <PhoneCall className="h-2.5 w-2.5 animate-pulse" />
                            EM LINHA
                          </span>
                        )}
                        {row.inLiveChatNow && !row.inLiveCallNow && (
                          <span className="inline-flex items-center gap-1 rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            <MessageSquare className="h-2.5 w-2.5" />
                            EM CHAT
                          </span>
                        )}
                        <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-extrabold text-white">
                          {row.entriesCount}×
                        </span>
                        {(row.tvCallsToday > 0 || row.tvTicketsToday > 0) && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {row.tvCallsToday > 0 ? `${row.tvCallsToday} lig.` : ""}
                            {row.tvCallsToday > 0 && row.tvTicketsToday > 0
                              ? " · "
                              : ""}
                            {row.tvTicketsToday > 0
                              ? `${row.tvTicketsToday} chat/ch.`
                              : ""}
                          </span>
                        )}
                        {row.crossedChatAndPhone && (
                          <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[9px] font-bold text-purple-900">
                            Chat+Tel
                          </span>
                        )}
                        {row.isManualOnly && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                            Manual
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void openDrawerForRow(row)}
                        className="block max-w-full break-words text-left text-[13px] font-extrabold leading-snug text-slate-900 hover:text-emerald-700"
                      >
                        {row.clientName}
                      </button>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                          <UserCheck className="h-3 w-3 text-emerald-600" />
                          {row.currentHandler}
                          {row.liveTalkSeconds
                            ? ` (${fmtTalkSec(row.liveTalkSeconds)})`
                            : ""}
                        </span>
                        {row.cityUf && <span>· {row.cityUf}</span>}
                        {row.clientId && (
                          <span className="font-mono text-[10px] text-slate-400">
                            #{row.clientId}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {row.channels.map((ch) => {
                          const b = channelBadge(ch);
                          return (
                            <span
                              key={ch}
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${b.cls}`}
                            >
                              {b.label}
                            </span>
                          );
                        })}
                        {row.openOcsCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-800 ring-1 ring-sky-200">
                            <FolderOpen className="h-2.5 w-2.5" />
                            {row.openOcsCount} aberta(s)
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Coluna 2: Motivo & Histórico */}
                    <div className="min-w-0 space-y-1 text-xs">
                      <p
                        title={row.primaryReason}
                        className="line-clamp-2 break-words font-bold leading-snug text-slate-800"
                      >
                        {row.primaryReason}
                      </p>
                      <p
                        title={row.problemSummary}
                        className="line-clamp-2 break-words text-[11px] leading-snug text-slate-500"
                      >
                        {row.problemSummary}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3" />
                          {row.firstTime} → {row.lastTime}
                        </span>
                        {hasEntries && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedKey(isExp ? null : row.rowId)
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-200"
                          >
                            <History className="h-3 w-3" />
                            Histórico ({row.radarClient!.entries.length})
                            {isExp ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Coluna 3: Status de Edição (Pendentes) OU Tratativa (Tratados) */}
                    <div className="min-w-0 space-y-1 text-xs">
                      {lockedByOther ? (
                        <div className="rounded-xl border border-indigo-200 bg-white/90 px-2.5 py-2 text-[11px] text-indigo-950">
                          <p className="flex items-center gap-1 font-extrabold text-indigo-700">
                            <Lock className="h-3 w-3" />
                            Em edição por {lockedByOther.lockedByName}
                          </p>
                          <p className="mt-0.5 text-[10px] text-indigo-600">
                            Desde {fmtShortTimeBrt(lockedByOther.lockedAt)} ·
                            aguarde finalizar para evitar duplicidade.
                          </p>
                        </div>
                      ) : t && sMeta ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${sMeta.badgeCls}`}
                            >
                              {sMeta.emoji} {sMeta.shortLabel}
                            </span>
                            <span className="text-[11px] font-bold text-slate-800">
                              {t.responsibleName}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {fmtShortTimeBrt(t.updatedAt)}
                            </span>
                          </div>
                          <p
                            title={t.actionTaken}
                            className="line-clamp-2 break-words text-[11px] leading-snug text-slate-800"
                          >
                            {t.actionTaken}
                          </p>
                          {t.returnAlertNotifiedAt && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                              🚨 Aviso enviado p/ {t.responsibleName} ({fmtShortTimeBrt(t.returnAlertNotifiedAt)})
                            </span>
                          )}
                          {t.discordNotifiedAt ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              🐍 Discord {fmtShortTimeBrt(t.discordNotifiedAt)}
                              {t.discordNotifiedTargets.length > 0
                                ? ` · ${t.discordNotifiedTargets.join(", ")}`
                                : ""}
                            </span>
                          ) : t.discordLastError ? (
                            <span
                              title={t.discordLastError}
                              className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800"
                            >
                              Erro Discord
                            </span>
                          ) : null}
                        </>
                      ) : row.isReturnRound && prevTr ? (
                        <div className="space-y-1 rounded-xl border border-rose-200 bg-white/90 px-2.5 py-2 text-[11px]">
                          <p className="font-extrabold text-rose-800">
                            Tratativa anterior ({prevTr.cycleNumber || 1}ª) ·{" "}
                            {prevTr.responsibleName}{" "}
                            <span className="font-mono font-semibold text-rose-600">
                              ({fmtShortTimeBrt(prevTr.updatedAt)})
                            </span>
                          </p>
                          <p
                            title={prevTr.actionTaken}
                            className="line-clamp-2 break-words text-[10px] leading-snug text-slate-700"
                          >
                            {prevTr.actionTaken}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <span className="inline-flex rounded-full border border-dashed border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            ⏳ Livre para tratar
                          </span>
                          <p className="text-[11px] text-slate-400">
                            Ao abrir, fica sinalizado para a equipe.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Coluna 4: Ação (SEMPRE VISÍVEL!) */}
                    <div className="flex shrink-0 flex-row items-center gap-1.5 lg:w-[164px] lg:flex-col lg:items-stretch">
                      <button
                        type="button"
                        disabled={isAcquiring}
                        onClick={() =>
                          void openDrawerForRow(
                            row,
                            t?.status === "em_acompanhamento"
                              ? "resolvido"
                              : undefined,
                            t?.status === "em_acompanhamento" ? true : undefined,
                            isReturnUnhandledOnTreated
                              ? { forceNewCycle: true }
                              : undefined
                          )
                        }
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition disabled:opacity-60 lg:w-full ${
                          lockedByOther
                            ? "border border-indigo-300 bg-indigo-100 text-indigo-900 hover:bg-indigo-200"
                            : t?.status === "em_acompanhamento"
                              ? "bg-emerald-700 text-white shadow-sm hover:bg-emerald-600"
                              : row.isReturnRound || isReturnUnhandledOnTreated
                                ? "bg-rose-600 text-white shadow-sm hover:bg-rose-500"
                                : t
                                  ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                                  : "bg-emerald-700 text-white shadow-sm hover:bg-emerald-600"
                        }`}
                      >
                        {isAcquiring ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : lockedByOther ? (
                          <Lock className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {lockedByOther
                            ? `Com ${lockedByOther.lockedByName.split(" ")[0]}`
                            : row.isReturnRound
                              ? `Tratar Retorno (${row.nextCycleNumber}ª)`
                              : t?.status === "em_acompanhamento"
                                ? "Finalizar / Resolver"
                                : isReturnUnhandledOnTreated && t
                                  ? `Nova Tratativa (${(t.cycleNumber || 1) + 1}ª)`
                                  : t
                                    ? "Editar Ação"
                                    : "Registrar Ação"}
                        </span>
                      </button>

                      {isReturnUnhandledOnTreated && t && !lockedByOther && (
                        <button
                          type="button"
                          disabled={isAcquiring}
                          onClick={() => void openDrawerForRow(row)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 lg:w-full"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Editar ({t.cycleNumber || 1}ª)</span>
                        </button>
                      )}

                      {!t && !lockedByOther && (
                        <button
                          type="button"
                          disabled={isAcquiring}
                          onClick={() =>
                            void openDrawerForRow(row, "em_acompanhamento", false)
                          }
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-cyan-300 bg-cyan-50 px-2.5 py-1 text-[10px] font-bold text-cyan-900 hover:bg-cyan-100 disabled:opacity-50 lg:w-full"
                          title="Colocar em acompanhamento enquanto outro setor atende"
                        >
                          <span>👀</span>
                          <span>Acompanhar</span>
                        </button>
                      )}

                      {t && t.status === "em_acompanhamento" && !lockedByOther && (
                        <button
                          type="button"
                          disabled={isAcquiring}
                          onClick={() =>
                            void openDrawerForRow(row, "em_acompanhamento", false)
                          }
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-cyan-300 bg-cyan-50 px-2 py-1 text-[10px] font-bold text-cyan-900 hover:bg-cyan-100 disabled:opacity-50 lg:w-full"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Editar Nota</span>
                        </button>
                      )}

                      {t && (
                        <div className="flex items-center justify-end gap-1 lg:w-full">
                          <button
                            type="button"
                            disabled={resendingId === t.id}
                            onClick={() => void handleResendDiscord(t)}
                            title="Reenviar resumo pelo Lord Voldemort no Discord"
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {resendingId === t.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Send className="h-3 w-3" />
                            )}
                            <span>Discord</span>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              disabled={deletingId === t.id}
                              onClick={() => void handleDeleteTratativa(t)}
                              title="Excluir e voltar para Faltam Tratar"
                              className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Histórico Expansível Inline */}
                  {isExp && row.radarClient && (
                    <div className="space-y-2 border-t border-slate-200 bg-slate-50/80 px-4 py-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Linha do Tempo ({row.radarClient.entries.length} registros)
                      </p>
                      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                        {row.radarClient.entries.map((e, idx) => {
                          const cb = channelBadge(e.channel);
                          return (
                            <div
                              key={`${e.ocId || "tv"}-${idx}`}
                              className="rounded-xl border border-slate-200 bg-white p-2.5 text-[11px]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                    {e.timeHHMM}
                                  </span>
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${cb.cls}`}
                                  >
                                    {e.channel === "OUTRO_SETOR" && e.sectorName
                                      ? e.sectorName
                                      : cb.label}
                                  </span>
                                  {e.ocId && (
                                    <span className="font-mono font-bold text-slate-800">
                                      OC #{e.ocId}
                                    </span>
                                  )}
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                      e.isOpen
                                        ? "bg-sky-100 text-sky-900"
                                        : "bg-emerald-100 text-emerald-800"
                                    }`}
                                  >
                                    {e.isOpen ? "Aberta" : "Fechada"}
                                  </span>
                                </div>
                                <span className="font-bold text-slate-700">
                                  {e.owner}
                                </span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap text-slate-700">
                                <strong>Motivo:</strong>{" "}
                                {e.reasonFull || e.reasonTitle}
                              </p>
                              {e.solutionFull && (
                                <p className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-1.5 text-slate-600">
                                  <strong>Solução:</strong> {e.solutionFull}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== SLIDE-OVER DRAWER (LATERAL DIREITA) ==================== */}
      {draft && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
          onClick={closeDrawer}
        >
          <aside
            className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Topo Fixo */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-[#0b231b] to-[#112038] px-5 py-4 text-white">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      draft.createNewCycle
                        ? "bg-rose-500/35 text-rose-100"
                        : "bg-emerald-500/25 text-emerald-200"
                    }`}
                  >
                    {draft.isManual
                      ? "Lançamento Manual"
                      : draft.createNewCycle
                        ? `🚨 Retorno · ${draft.cycleNumber}ª Tratativa`
                        : draft.cycleNumber > 1
                          ? `Tratativa Control Desk · ${draft.cycleNumber}ª`
                          : "Tratativa Control Desk"}
                  </span>
                  {!draft.isManual && (
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-500/30 px-2 py-0.5 text-[10px] font-bold text-indigo-100">
                      <Lock className="h-2.5 w-2.5" />
                      Reservado para {currentUser.displayName}
                    </span>
                  )}
                </div>
                <h3 className="mt-1 break-words text-sm font-extrabold">
                  {draft.isManual
                    ? "Registrar Novo Cliente Reincidente"
                    : draft.clientName}
                </h3>
                {!draft.isManual && (
                  <p className="mt-0.5 text-[11px] text-emerald-100/80">
                    {draft.entriesCount}× contatos hoje
                    {draft.tvCallsToday > 0 ? ` · ${draft.tvCallsToday} lig.` : ""}
                    {draft.tvTicketsToday > 0
                      ? ` · ${draft.tvTicketsToday} chat/ch.`
                      : ""}
                    {draft.currentHandler
                      ? ` · Atendente: ${draft.currentHandler}`
                      : ""}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Corpo Rolável */}
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {draftError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-800">
                  {draftError}
                </div>
              )}

              {draft.isManual ? (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      Nome do Cliente *
                    </label>
                    <input
                      type="text"
                      value={draft.clientName}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, clientName: e.target.value } : prev
                        )
                      }
                      placeholder="Ex: Mercado Bom Preço"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      Contatos hoje
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={draft.entriesCount}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                entriesCount: Number(e.target.value) || 2,
                              }
                            : prev
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      Motivo do Rechamado
                    </label>
                    <input
                      type="text"
                      value={draft.primaryReason}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, primaryReason: e.target.value } : prev
                        )
                      }
                      placeholder="Ex: Erro de NFC-e voltou após atendimento da manhã"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      Motivo identificado
                    </span>
                    <p className="mt-0.5 font-bold leading-snug text-slate-900">
                      {draft.primaryReason || "Motivo não informado"}
                    </p>
                  </div>

                  {draft.previousTratativa && (
                    <div className="space-y-1 rounded-xl border border-rose-200 bg-rose-50/80 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-800">
                          Tratativa anterior ({draft.previousTratativa.cycleNumber || 1}ª) —{" "}
                          {draft.previousTratativa.responsibleName} às{" "}
                          {fmtShortTimeBrt(draft.previousTratativa.updatedAt)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold ${STATUS_META[draft.previousTratativa.status].badgeCls}`}
                        >
                          {STATUS_META[draft.previousTratativa.status].emoji}{" "}
                          {STATUS_META[draft.previousTratativa.status].shortLabel}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-[11px] leading-snug text-rose-950">
                        {draft.previousTratativa.actionTaken}
                      </p>
                      {draft.previousTratativa.resolutionNote && (
                        <p className="text-[10px] text-rose-800/90">
                          <strong>Resultado/Próx. passo:</strong>{" "}
                          {draft.previousTratativa.resolutionNote}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-slate-700">
                  Status
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      "em_acompanhamento",
                      "em_andamento",
                      "escalonado",
                      "aguardando_cliente",
                      "resolvido",
                      "pendente",
                    ] as RechamadoTratativaStatus[]
                  ).map((st) => {
                    const meta = STATUS_META[st];
                    const active = draft.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setDraft((prev) =>
                            prev ? { ...prev, status: st } : prev
                          )
                        }
                        className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                          active
                            ? meta.btnCls
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {meta.emoji} {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  Responsável (Control Desk)
                </label>
                <select
                  value={draft.responsibleName}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, responsibleName: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                >
                  {responsibleOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-slate-700">
                  Ações Rápidas
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ACTION_QUICK_TAGS.map((tag) => {
                    const selected = draft.actionTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => {
                            if (!prev) return prev;
                            const exists = prev.actionTags.includes(tag);
                            return {
                              ...prev,
                              actionTags: exists
                                ? prev.actionTags.filter((x) => x !== tag)
                                : [...prev.actionTags, tag],
                            };
                          })
                        }
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                          selected
                            ? "border-emerald-500 bg-emerald-100 text-emerald-900"
                            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {selected ? "✓ " : "+ "}
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  Qual ação foi tomada para resolver? *
                </label>
                <textarea
                  ref={actionTextareaRef}
                  rows={5}
                  value={draft.actionTaken}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, actionTaken: e.target.value } : prev
                    )
                  }
                  placeholder="Descreva objetivamente o que o Control Desk fez para resolver o problema do cliente..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  Resultado / Próximo Passo (opcional)
                </label>
                <input
                  type="text"
                  value={draft.resolutionNote}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, resolutionNote: e.target.value } : prev
                    )
                  }
                  placeholder="Ex: Cliente confirmou que normalizou; acompanhar amanhã."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <input
                  type="checkbox"
                  checked={draft.notifyDiscord}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, notifyDiscord: e.target.checked } : prev
                    )
                  }
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <span className="text-[11px] leading-snug text-emerald-950">
                  <strong>
                    🐍 Disparar resumo pelo Lord Voldemort no Discord
                  </strong>
                  <br />
                  <span className="text-emerald-800/90">
                    Para: {validRecipientSummary}
                  </span>
                </span>
              </label>

              {missingDirectorId && draft.notifyDiscord && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>
                    O <strong>Discord User ID do Diretor</strong> ainda não foi
                    cadastrado — por enquanto o envio vai apenas para os demais
                    IDs válidos.
                  </span>
                </div>
              )}
            </div>

            {/* Rodapé Fixo */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <span className="text-[10px] font-medium text-slate-500">
                Ao salvar, vai para <strong>Tratados</strong>.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeDrawer}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-60"
                >
                  {savingDraft ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : draft.notifyDiscord ? (
                    <Send className="h-3.5 w-3.5" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {draft.notifyDiscord
                    ? "Salvar & Enviar no Discord"
                    : "Salvar Tratativa"}
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
