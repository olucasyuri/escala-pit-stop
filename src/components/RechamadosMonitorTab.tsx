"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  FolderOpen,
  History,
  Loader2,
  MessageSquare,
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
  RechamadoScope,
  RechamadoTratativa,
  RechamadoTratativasResponse,
  RechamadoTratativaStatus,
  RechamadosMonitorResponse,
  SameDayRechamadoClient,
} from "@/types/rechamados";

type QuickFilter =
  | "all"
  | "untreated"
  | "live"
  | "crossed"
  | "three_plus"
  | "treated";

interface RechamadosMonitorTabProps {
  currentUser: AuthUser;
  controlDeskMembers: ControlDeskMember[];
  onToast?: (message: string) => void;
}

interface MergedSheetRow {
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
}

interface TratativaDraft {
  isManual: boolean;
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
  return {
    label: "PITSTOP",
    cls: "bg-sky-50 text-sky-800 border-sky-200",
  };
}

function csvCell(value: string | number | null | undefined): string {
  const str = String(value ?? "").replace(/\r?\n/g, " ");
  if (/[;"\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isValidSnowflake(id: string): boolean {
  return /^\d{15,22}$/.test((id || "").trim());
}

export function RechamadosMonitorTab({
  currentUser,
  controlDeskMembers,
  onToast,
}: RechamadosMonitorTabProps) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [scope, setScope] = useState<RechamadoScope>("pitstop_involved");
  const [filter, setFilter] = useState<QuickFilter>("all");
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const [data, setData] = useState<RechamadosMonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [enriching, setEnriching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tratativas (Planilha Online — carrega em <200ms independente do Softhubs)
  const [tratativas, setTratativas] = useState<RechamadoTratativa[]>([]);
  const [tratativasLoading, setTratativasLoading] = useState(true);
  const [discordRecipients, setDiscordRecipients] = useState<
    RechamadoActionRecipient[]
  >([]);
  const [discordChannelId, setDiscordChannelId] = useState("");
  const [hasBotToken, setHasBotToken] = useState(false);

  // Painel de destinatários (Yuri & Diretor)
  const [showRecipientsPanel, setShowRecipientsPanel] = useState(false);
  const [recipientsDraft, setRecipientsDraft] = useState<
    RechamadoActionRecipient[]
  >([]);
  const [channelIdDraft, setChannelIdDraft] = useState("");
  const [savingRecipients, setSavingRecipients] = useState(false);
  const [testingRecipients, setTestingRecipients] = useState(false);

  // Slide-over Drawer de registro/edição de tratativa
  const [draft, setDraft] = useState<TratativaDraft | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const actionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const reqSeqRef = useRef(0);

  const notify = useCallback(
    (msg: string) => {
      if (onToast) onToast(msg);
    },
    [onToast]
  );

  // Foco automático no campo "Ação Tomada" ao abrir o drawer
  useEffect(() => {
    if (!draft || draft.isManual) return;
    const t = window.setTimeout(() => {
      actionTextareaRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(t);
  }, [draft]);

  // Fechar drawer com ESC
  useEffect(() => {
    if (!draft) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setDraft(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft]);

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
    async (dateIso: string) => {
      setTratativasLoading(true);
      try {
        const res = await fetch(
          `/api/rechamados/tratativas?date=${encodeURIComponent(dateIso)}&t=${Date.now()}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as RechamadoTratativasResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        setTratativas(json.tratativas || []);
        const rec =
          json.discordRecipients && json.discordRecipients.length > 0
            ? json.discordRecipients
            : [
                { name: "Yuri", role: "Gestor", discordUserId: "" },
                { name: "Diretor", role: "Diretoria", discordUserId: "" },
              ];
        setDiscordRecipients(rec);
        setRecipientsDraft(rec);
        setDiscordChannelId(json.discordChannelId || "");
        setChannelIdDraft(json.discordChannelId || "");
        setHasBotToken(Boolean(json.hasBotToken));
      } catch (err) {
        notify(
          err instanceof Error
            ? err.message
            : "Erro ao carregar tratativas do Control Desk."
        );
      } finally {
        setTratativasLoading(false);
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

  // Carregamento progressivo em 2 fases: TV instantânea (~0.5s) → Softhubs completo em background
  const loadProgressive = useCallback(
    async (dateIso: string, targetScope: RechamadoScope, isRefresh = false) => {
      const seq = ++reqSeqRef.current;
      setError(null);

      if (isRefresh) {
        setRefreshing(true);
        try {
          const full = await fetchReport(dateIso, targetScope, { refresh: true });
          if (seq === reqSeqRef.current && full) {
            setData(full);
            setEnriching(false);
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
        try {
          const fast = await fetchReport(dateIso, targetScope, { fast: true });
          if (seq !== reqSeqRef.current) return;
          if (fast) {
            setData(fast);
            setLoading(false);
            if (fast.enriched === false) {
              setEnriching(true);
              try {
                const full = await fetchReport(dateIso, targetScope);
                if (seq === reqSeqRef.current && full) {
                  setData(full);
                }
              } catch (bgErr) {
                if (seq === reqSeqRef.current) {
                  notify(
                    bgErr instanceof Error
                      ? bgErr.message
                      : "Não foi possível carregar detalhes do Softhubs agora."
                  );
                }
              } finally {
                if (seq === reqSeqRef.current) setEnriching(false);
              }
            } else {
              setEnriching(false);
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

      // Data anterior: busca relatório completo direto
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

  useEffect(() => {
    void loadTratativas(selectedDate);
    void loadProgressive(selectedDate, scope, false);
  }, [selectedDate, scope, loadProgressive, loadTratativas]);

  // Auto-atualização leve a cada 60s quando olhando hoje e sem drawer aberto
  useEffect(() => {
    if (selectedDate !== todayIso || draft !== null) return;
    const id = window.setInterval(() => {
      if (
        typeof document === "undefined" ||
        document.visibilityState === "visible"
      ) {
        void loadProgressive(selectedDate, scope, false);
        void loadTratativas(selectedDate);
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [selectedDate, scope, todayIso, draft, loadProgressive, loadTratativas]);

  const tratativaByKey = useMemo(() => {
    const map = new Map<string, RechamadoTratativa>();
    for (const t of tratativas) {
      map.set(t.clientKey, t);
    }
    return map;
  }, [tratativas]);

  const mergedRows = useMemo<MergedSheetRow[]>(() => {
    const rows: MergedSheetRow[] = [];
    const seenKeys = new Set<string>();

    for (const c of data?.clients ?? []) {
      seenKeys.add(c.clientKey);
      const t = tratativaByKey.get(c.clientKey) || null;
      rows.push({
        clientKey: c.clientKey,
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
        tratativa: t,
        isManualOnly: false,
      });
    }

    for (const t of tratativas) {
      if (seenKeys.has(t.clientKey)) continue;
      rows.push({
        clientKey: t.clientKey,
        clientId: t.clientId,
        clientName: t.clientName,
        cityUf: t.cityUf || "",
        entriesCount: t.entriesCount,
        tvCallsToday: t.tvCallsToday,
        tvTicketsToday: t.tvTicketsToday,
        openOcsCount: 0,
        inLiveCallNow: false,
        inLiveChatNow: false,
        liveTalkSeconds: null,
        crossedChatAndPhone:
          t.channels.includes("CHAT") &&
          (t.channels.includes("PITSTOP") || t.channels.includes("TV_LIVE")),
        hasUrgent: false,
        channels: t.channels,
        currentHandler: t.currentHandler || "—",
        allHandlers: t.currentHandler ? [t.currentHandler] : [],
        primaryReason: t.primaryReason || "Lançamento manual Control Desk",
        problemSummary: t.problemSummary || t.actionTaken,
        firstTime: fmtShortTimeBrt(t.createdAt) || "--:--",
        lastTime: fmtShortTimeBrt(t.updatedAt) || "--:--",
        radarClient: null,
        tratativa: t,
        isManualOnly: true,
      });
    }

    return rows;
  }, [data, tratativas, tratativaByKey]);

  const counts = useMemo(() => {
    const treated = mergedRows.filter((r) => r.tratativa !== null).length;
    const untreated = mergedRows.filter((r) => r.tratativa === null).length;
    const resolved = mergedRows.filter(
      (r) => r.tratativa?.status === "resolvido"
    ).length;
    const live = mergedRows.filter(
      (r) => r.inLiveCallNow || r.inLiveChatNow
    ).length;
    const crossed = mergedRows.filter((r) => r.crossedChatAndPhone).length;
    const threePlus = mergedRows.filter((r) => r.entriesCount >= 3).length;
    const totalEntries = mergedRows.reduce((acc, r) => acc + r.entriesCount, 0);
    return { treated, untreated, resolved, live, crossed, threePlus, totalEntries };
  }, [mergedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedRows.filter((r) => {
      if (filter === "live" && !r.inLiveCallNow && !r.inLiveChatNow) return false;
      if (filter === "crossed" && !r.crossedChatAndPhone) return false;
      if (filter === "three_plus" && r.entriesCount < 3) return false;
      if (filter === "untreated" && r.tratativa !== null) return false;
      if (filter === "treated" && r.tratativa === null) return false;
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
  }, [mergedRows, filter, search]);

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

  const openDrawerForRow = (row: MergedSheetRow) => {
    const t = row.tratativa;
    setDraftError(null);
    setDraft({
      isManual: false,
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
      status: t?.status || "em_andamento",
      responsibleName: t?.responsibleName || currentUser.displayName,
      actionTags: t?.actionTags || [],
      actionTaken: t?.actionTaken || "",
      resolutionNote: t?.resolutionNote || "",
      notifyDiscord: true,
    });
  };

  const openManualDrawer = () => {
    setDraftError(null);
    setDraft({
      isManual: true,
      clientKey: "",
      clientId: null,
      clientName: "",
      cityUf: "",
      entriesCount: 2,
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
      const res = await fetch("/api/rechamados/tratativas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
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

      setTratativas((prev) => {
        const next = prev.filter((item) => item.id !== json.tratativa!.id);
        return [json.tratativa!, ...next];
      });
      setDraft(null);

      if (draft.notifyDiscord) {
        if (json.discord?.sent) {
          notify(
            `✅ Salvo e enviado pelo Lord Voldemort para: ${json.discord.targets.join(", ")}!`
          );
        } else {
          notify(
            `⚠️ Salvo na planilha, mas o Discord não enviou: ${json.discord?.error || "verifique os IDs."}`
          );
        }
      } else {
        notify("✅ Tratativa salva na planilha online!");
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
        `Remover a tratativa de "${tratativa.clientName}" da planilha de ${selectedDate}?`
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
      notify("Tratativa removida da planilha.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao remover tratativa.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveRecipients = async () => {
    setSavingRecipients(true);
    try {
      const res = await fetch("/api/rechamados/tratativas", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discordRecipients: recipientsDraft,
          discordChannelId: channelIdDraft.trim(),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        discordRecipients?: RechamadoActionRecipient[];
        discordChannelId?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setDiscordRecipients(json.discordRecipients || recipientsDraft);
      setDiscordChannelId(json.discordChannelId || "");
      notify("✅ Destinatários de tratativas salvos!");
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Erro ao salvar destinatários."
      );
    } finally {
      setSavingRecipients(false);
    }
  };

  const handleTestRecipients = async () => {
    setTestingRecipients(true);
    try {
      const res = await fetch("/api/rechamados/tratativas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_recipients" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        discord?: { sent: boolean; targets: string[]; error: string | null };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      notify(
        `🐍 Teste enviado no privado de: ${json.discord?.targets.join(", ") || "destinatários"}!`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Falha ao testar envio.");
    } finally {
      setTestingRecipients(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      "Data",
      "Cliente",
      "ID Cliente",
      "Cidade/UF",
      "Contatos Hoje",
      "Ligacoes TV",
      "Chamados/Chat TV",
      "Canais",
      "Atendente Atual",
      "Motivo Principal",
      "Status Tratativa",
      "Responsavel Control Desk",
      "Tags de Acao",
      "Acao Tomada",
      "Resultado / Proximo Passo",
      "Discord Enviado Em",
      "Destinatarios Discord",
    ];
    const lines = [header.map(csvCell).join(";")];
    for (const r of filteredRows) {
      const t = r.tratativa;
      lines.push(
        [
          selectedDate,
          r.clientName,
          r.clientId || "",
          r.cityUf,
          r.entriesCount,
          r.tvCallsToday,
          r.tvTicketsToday,
          r.channels.join(" + "),
          r.currentHandler,
          r.primaryReason,
          t ? STATUS_META[t.status].label : "Sem tratativa",
          t?.responsibleName || "",
          t?.actionTags.join(", ") || "",
          t?.actionTaken || "",
          t?.resolutionNote || "",
          t?.discordNotifiedAt ? fmtShortTimeBrt(t.discordNotifiedAt) : "",
          t?.discordNotifiedTargets.join(", ") || "",
        ]
          .map(csvCell)
          .join(";")
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `planilha_rechamados_controldesk_${selectedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notify("Planilha CSV exportada com sucesso!");
  };

  const isToday = selectedDate === todayIso;
  const treatedPct =
    mergedRows.length > 0
      ? Math.round((counts.treated / mergedRows.length) * 100)
      : 0;

  return (
    <div className="w-full min-w-0 space-y-3.5">
      {/* Cabeçalho Compacto */}
      <section className="rounded-2xl border border-rose-300/60 bg-gradient-to-r from-[#240d18] via-[#1c132b] to-[#121f38] px-4 py-3.5 text-white shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/20 text-rose-200">
              <Repeat className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold tracking-tight sm:text-base">
                  Rechamados Hoje &amp; Control Desk
                </h2>
                {isToday && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/25 px-2 py-0.5 text-[10px] font-bold text-rose-200 ring-1 ring-rose-400/40">
                    <Radio className="h-2.5 w-2.5 animate-pulse" />
                    TV ao vivo
                  </span>
                )}
                {enriching && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/25 px-2 py-0.5 text-[10px] font-bold text-sky-100 ring-1 ring-sky-400/40">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    Buscando motivos no Softhubs...
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-rose-100/75">
                Disparo Discord (Lord Voldemort): <strong>{validRecipientSummary}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-rose-200" />
              <input
                type="date"
                value={selectedDate}
                max={todayIso}
                onChange={(e) => setSelectedDate(e.target.value || todayIso)}
                className="bg-transparent font-mono text-[11px] font-bold text-white focus:outline-none [color-scheme:dark]"
              />
            </div>

            <div className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setScope("pitstop_involved")}
                className={`rounded-md px-2 py-1 transition ${
                  scope === "pitstop_involved"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-rose-100 hover:bg-white/10"
                }`}
              >
                Minha Operação
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`rounded-md px-2 py-1 transition ${
                  scope === "all"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-rose-100 hover:bg-white/10"
                }`}
              >
                Todos
              </button>
            </div>

            {currentUser.isAdmin && (
              <button
                type="button"
                onClick={() => setShowRecipientsPanel((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  missingDirectorId
                    ? "border-amber-300 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30"
                    : "border-white/20 bg-white/10 text-white hover:bg-white/20"
                }`}
                title="Configurar destinatários (Yuri e Diretor)"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Discord
                {missingDirectorId && (
                  <span className="rounded bg-amber-400 px-1 text-[9px] font-extrabold text-amber-950">
                    ID!
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={openManualDrawer}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Manual
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 disabled:opacity-50"
              title="Baixar planilha CSV compatível com Excel"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => {
                void loadProgressive(selectedDate, scope, true);
                void loadTratativas(selectedDate);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-400 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Atualizar
            </button>
          </div>
        </div>
      </section>

      {/* Painel Rápido de Destinatários Discord (Yuri & Diretor) */}
      {showRecipientsPanel && currentUser.isAdmin && (
        <section className="rounded-2xl border border-emerald-300 bg-emerald-50/80 p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                <Bot className="h-4 w-4 text-emerald-700" />
                Quem recebe as tratativas pelo Lord Voldemort
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Cole o <strong>Discord User ID</strong> do Diretor abaixo (Modo Desenvolvedor → perfil → <em>Copiar ID do Usuário</em>). Ele recebe <strong>somente</strong> as tratativas do Control Desk — zero spam.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testingRecipients}
                onClick={() => void handleTestRecipients()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
              >
                {testingRecipients ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Testar Envio
              </button>
              <button
                type="button"
                disabled={savingRecipients}
                onClick={() => void handleSaveRecipients()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 disabled:opacity-60"
              >
                {savingRecipients ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Salvar Destinatários
              </button>
            </div>
          </div>

          {!hasBotToken && (
            <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              ⚠️ O Bot Token do Lord Voldemort não está configurado na aba <strong>Discord Bot</strong>.
            </div>
          )}

          <div className="space-y-2">
            {recipientsDraft.map((rec, idx) => {
              const valid = isValidSnowflake(rec.discordUserId);
              return (
                <div
                  key={`${idx}-${rec.role}`}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-[1fr_1fr_1.5fr_auto]"
                >
                  <input
                    type="text"
                    value={rec.name}
                    placeholder="Nome (ex: Diretor)"
                    onChange={(e) =>
                      setRecipientsDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={rec.role}
                    placeholder="Cargo (ex: Diretoria)"
                    onChange={(e) =>
                      setRecipientsDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, role: e.target.value } : item
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={rec.discordUserId}
                    placeholder="Discord User ID (17-20 dígitos)"
                    onChange={(e) =>
                      setRecipientsDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, discordUserId: e.target.value }
                            : item
                        )
                      )
                    }
                    className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs ${
                      valid
                        ? "border-emerald-300 bg-emerald-50/40"
                        : "border-amber-300 bg-amber-50/40"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRecipientsDraft((prev) =>
                        prev.filter((_, i) => i !== idx)
                      )
                    }
                    className="inline-flex items-center justify-center rounded-lg border border-rose-200 px-2.5 py-1.5 text-rose-600 hover:bg-rose-50"
                    title="Remover destinatário"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setRecipientsDraft((prev) => [
                  ...prev,
                  { name: "", role: "Diretoria", discordUserId: "" },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar Destinatário
            </button>
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-bold text-slate-600">
                Canal backup:
              </label>
              <input
                type="text"
                value={channelIdDraft}
                onChange={(e) => setChannelIdDraft(e.target.value)}
                placeholder="Channel ID (opcional)"
                className="w-44 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
              />
            </div>
          </div>
        </section>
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

      {/* Faixa Slim de 4 Métricas (conteúdo útil já acima da dobra!) */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Rechamados Hoje
            </p>
            <p className="mt-0.5 text-xl font-black text-slate-900">
              {mergedRows.length}
              <span className="ml-1.5 text-[11px] font-semibold text-slate-400">
                ({counts.totalEntries} contatos)
              </span>
            </p>
          </div>
          <Repeat className="h-5 w-5 text-slate-400" />
        </div>

        <div
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 shadow-sm ${
            counts.live > 0
              ? "border-rose-300 bg-rose-50"
              : "border-slate-200 bg-white"
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
              Em Atendimento Agora
            </p>
            <p className="mt-0.5 text-xl font-black text-rose-700">
              {counts.live}
              <span className="ml-1.5 text-[11px] font-semibold text-rose-500">
                ao vivo
              </span>
            </p>
          </div>
          <PhoneCall
            className={`h-5 w-5 ${
              counts.live > 0
                ? "animate-pulse text-rose-600"
                : "text-slate-300"
            }`}
          />
        </div>

        <div
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 shadow-sm ${
            counts.untreated > 0
              ? "border-amber-300 bg-amber-50/70"
              : "border-emerald-200 bg-emerald-50/60"
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
              Pendentes Control Desk
            </p>
            <p className="mt-0.5 text-xl font-black text-amber-900">
              {counts.untreated}
              <span className="ml-1.5 text-[11px] font-semibold text-amber-700">
                sem ação
              </span>
            </p>
          </div>
          <AlertTriangle className="h-5 w-5 text-amber-600" />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 shadow-sm">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Tratados / Resolvidos
            </p>
            <p className="mt-0.5 text-xl font-black text-emerald-700">
              {counts.treated}/{mergedRows.length}
              <span className="ml-1.5 text-[11px] font-semibold text-emerald-600">
                ({treatedPct}% · {counts.resolved} res.)
              </span>
            </p>
          </div>
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        </div>
      </section>

      {/* Barra Única de Filtros + Busca */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", `Todos (${mergedRows.length})`],
              ["untreated", `⏳ Sem tratativa (${counts.untreated})`],
              ["live", `🔴 Ao vivo (${counts.live})`],
              ["crossed", `🔀 Chat+Tel (${counts.crossed})`],
              ["three_plus", `🔥 3+ vezes (${counts.threePlus})`],
              ["treated", `✅ Tratados (${counts.treated})`],
            ] as Array<[QuickFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                filter === id
                  ? "bg-navy-900 text-white shadow-sm"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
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

      {/* Lista Fluida Sem Scroll Horizontal (Botão Ação SEMPRE VISÍVEL!) */}
      {loading && tratativasLoading && mergedRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-rose-600" />
          <p className="mt-2.5 text-xs font-semibold">
            Carregando rechamados ao vivo da TV Workdesk...
          </p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-8 text-center text-xs font-semibold text-emerald-900">
          {loading
            ? "Carregando clientes reincidentes..."
            : "Nenhum cliente encontrado neste filtro. Clique em '+ Manual' para lançar um registro."}
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* Cabeçalho Desktop */}
          <div className="hidden border-b border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.45fr)_minmax(0,1.35fr)_156px] lg:gap-4">
            <span>Cliente &amp; Contatos</span>
            <span>Motivo &amp; Histórico</span>
            <span>Tratativa Control Desk</span>
            <span className="text-right">Ação</span>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredRows.map((row) => {
              const t = row.tratativa;
              const sMeta = t ? STATUS_META[t.status] : null;
              const isLive = row.inLiveCallNow || row.inLiveChatNow;
              const isExp = expandedKey === row.clientKey;
              const hasEntries = (row.radarClient?.entries.length ?? 0) > 0;
              const canDelete =
                t &&
                (currentUser.isAdmin ||
                  t.createdBy.toLowerCase() ===
                    currentUser.displayName.toLowerCase() ||
                  t.responsibleName.toLowerCase() ===
                    currentUser.displayName.toLowerCase());

              return (
                <div
                  key={row.clientKey}
                  className={`transition ${
                    isLive
                      ? "bg-rose-50/40"
                      : !t
                        ? "bg-amber-50/15 hover:bg-amber-50/35"
                        : "hover:bg-slate-50/80"
                  }`}
                >
                  <div className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.45fr)_minmax(0,1.35fr)_156px] lg:items-start lg:gap-4">
                    {/* Coluna 1: Cliente & Contatos */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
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
                        onClick={() => openDrawerForRow(row)}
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
                              setExpandedKey(isExp ? null : row.clientKey)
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

                    {/* Coluna 3: Tratativa Control Desk */}
                    <div className="min-w-0 space-y-1 text-xs">
                      {t && sMeta ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${sMeta.badgeCls}`}
                            >
                              {sMeta.emoji} {sMeta.shortLabel}
                            </span>
                            <span className="text-[11px] font-bold text-slate-700">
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
                      ) : (
                        <button
                          type="button"
                          onClick={() => openDrawerForRow(row)}
                          className="inline-flex flex-col items-start gap-1 text-left"
                        >
                          <span className="inline-flex rounded-full border border-dashed border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            ⏳ Sem tratativa
                          </span>
                          <span className="text-[11px] text-slate-400 hover:text-emerald-700">
                            Clique para registrar a ação tomada
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Coluna 4: Ação (SEMPRE VISÍVEL, NUNCA SAI DA TELA!) */}
                    <div className="flex shrink-0 flex-row items-center gap-1.5 lg:w-[156px] lg:flex-col lg:items-stretch">
                      <button
                        type="button"
                        onClick={() => openDrawerForRow(row)}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition lg:w-full ${
                          t
                            ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                            : "bg-emerald-700 text-white shadow-sm hover:bg-emerald-600"
                        }`}
                      >
                        <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        <span>{t ? "Editar Ação" : "Registrar Ação"}</span>
                      </button>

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
                              title="Excluir tratativa"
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
                                    {cb.label}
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
          onClick={() => setDraft(null)}
        >
          <aside
            className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Topo Fixo */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-[#0b231b] to-[#112038] px-5 py-4 text-white">
              <div className="min-w-0">
                <span className="inline-block rounded bg-emerald-500/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                  {draft.isManual
                    ? "Lançamento Manual"
                    : "Tratativa Control Desk"}
                </span>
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
                onClick={() => setDraft(null)}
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
                        setDraft({ ...draft, clientName: e.target.value })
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
                        setDraft({
                          ...draft,
                          entriesCount: Number(e.target.value) || 2,
                        })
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
                        setDraft({ ...draft, primaryReason: e.target.value })
                      }
                      placeholder="Ex: Erro de NFC-e voltou após atendimento da manhã"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Motivo identificado
                  </span>
                  <p className="mt-0.5 font-bold leading-snug text-slate-900">
                    {draft.primaryReason || "Motivo não informado"}
                  </p>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-slate-700">
                  Status
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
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
                        onClick={() => setDraft({ ...draft, status: st })}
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
                    setDraft({ ...draft, responsibleName: e.target.value })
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
                          setDraft({
                            ...draft,
                            actionTags: selected
                              ? draft.actionTags.filter((x) => x !== tag)
                              : [...draft.actionTags, tag],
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
                    setDraft({ ...draft, actionTaken: e.target.value })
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
                    setDraft({ ...draft, resolutionNote: e.target.value })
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
                    setDraft({ ...draft, notifyDiscord: e.target.checked })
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
                    O <strong>Discord User ID do Diretor</strong> ainda não foi cadastrado — por enquanto o envio vai apenas para os demais IDs válidos.
                  </span>
                </div>
              )}
            </div>

            {/* Rodapé Fixo */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setDraft(null)}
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
          </aside>
        </div>
      )}
    </div>
  );
}
