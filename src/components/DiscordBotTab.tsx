"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  Map as MapIcon,
  Plus,
  Radio,
  Save,
  Send,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_MANAGER_ALERTS,
  VOLDEMORT_BOT_DESCRIPTION,
  type DiscordAlertType,
  type DiscordDashboardResponse,
  type DiscordDeliveryMode,
  type DiscordManagerLink,
  type DiscordOperatorLink,
  type DiscordRechamadoActionRecipient,
  type DiscordRoutableAlertType,
  type WatchlistOperatorDossier,
} from "@/types/discord";

function fmtDurShort(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  if (m === 0) return `${s}s`;
  return s > 0 ? `${m}m${String(s).padStart(2, "0")}s` : `${m}m`;
}

const PRIMARY_MANAGER_ALERT_CHIPS: Array<[DiscordRoutableAlertType, string]> = [
  ["talk_7m", "🔴 Tel. Vermelho"],
  ["pause_overrun", "⏰ Estouro Pausa"],
  ["pause_audit", "🔙 Volta >5m"],
  ["shift_late", "🕐 Atraso"],
  ["weekly_late_report", "📊 Semanal"],
];

const EXTRA_MANAGER_ALERT_CHIPS: Array<[DiscordRoutableAlertType, string]> = [
  ["talk_9m", "🚨 >9m"],
  ["rechamado", "🟣 Rechamado"],
  ["queue", "⏳ Fila"],
  ["daily_map", "🗺️ Mapa"],
];
import type { CallCenterAgent } from "@/types/schedule";

interface DiscordBotTabProps {
  isAdmin: boolean;
  agents: CallCenterAgent[];
  onToast: (message: string) => void;
}

function normalizeOpKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bsoftcom\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function extractDmChannelId(raw: string): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/discord\.com\/channels\/@me\/(\d{15,22})/i);
  if (urlMatch) return urlMatch[1];
  if (/^\d{15,22}$/.test(s)) return s;
  return s;
}

function formatBrtDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

const ALERT_TYPE_META: Record<
  DiscordAlertType,
  { label: string; cls: string }
> = {
  talk_7m: {
    label: "7 min (Vermelho)",
    cls: "bg-orange-100 text-orange-800 border-orange-200",
  },
  talk_9m: {
    label: "9 min (Crítico)",
    cls: "bg-rose-100 text-rose-800 border-rose-300",
  },
  queue: {
    label: "Fila",
    cls: "bg-amber-100 text-amber-900 border-amber-300",
  },
  rechamado: {
    label: "Rechamado",
    cls: "bg-purple-100 text-purple-800 border-purple-200",
  },
  rechamado_action: {
    label: "Tratativa Rechamado",
    cls: "bg-emerald-100 text-emerald-900 border-emerald-300",
  },
  rechamado_returned: {
    label: "Retorno Pós-Tratativa",
    cls: "bg-rose-100 text-rose-900 border-rose-300",
  },
  pause_overrun: {
    label: "Estouro Pausa",
    cls: "bg-rose-100 text-rose-900 border-rose-300",
  },
  pause_audit: {
    label: "Pausa × Ponto",
    cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  shift_late: {
    label: "Atraso Entrada",
    cls: "bg-amber-100 text-amber-900 border-amber-300",
  },
  weekly_late_report: {
    label: "Relat. Semanal",
    cls: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  watchlist_report: {
    label: "Vigilância",
    cls: "bg-teal-100 text-teal-900 border-teal-300",
  },
  watchlist_pause: {
    label: "Pausa Vigiado",
    cls: "bg-rose-100 text-rose-900 border-rose-300",
  },
  agenda_eod_report: {
    label: "Agenda Fim Dia",
    cls: "bg-sky-100 text-sky-900 border-sky-300",
  },
  daily_map: {
    label: "Mapa do Dia",
    cls: "bg-teal-100 text-teal-800 border-teal-200",
  },
  pev_vacation_month: {
    label: "Férias PEV (Mês)",
    cls: "bg-sky-100 text-sky-900 border-sky-300",
  },
  pev_dayoff_daily: {
    label: "Folgas/Faltas PEV",
    cls: "bg-amber-100 text-amber-900 border-amber-300",
  },
  pev_point_gap: {
    label: "Gap Ponto PEV",
    cls: "bg-rose-100 text-rose-900 border-rose-300",
  },
  saturday_scale_cd: {
    label: "Escala Sábado CD",
    cls: "bg-emerald-100 text-emerald-900 border-emerald-300",
  },
  test: {
    label: "Teste",
    cls: "bg-sky-100 text-sky-800 border-sky-200",
  },
};

export function DiscordBotTab({ isAdmin, agents, onToast }: DiscordBotTabProps) {
  const [data, setData] = useState<DiscordDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const [showExtraTvAlerts, setShowExtraTvAlerts] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable form state
  const [enabled, setEnabled] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<DiscordDeliveryMode>("dm");
  const [livePanelEnabled, setLivePanelEnabled] = useState(false);
  const [botToken, setBotToken] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [defaultChannelId, setDefaultChannelId] = useState("");
  const [pauseChannelId, setPauseChannelId] = useState("");
  const [queueChannelId, setQueueChannelId] = useState("");
  const [summaryChannelId, setSummaryChannelId] = useState("");
  const [managers, setManagers] = useState<DiscordManagerLink[]>([]);
  const [alert7min, setAlert7min] = useState(true);
  const [alert9min, setAlert9min] = useState(false);
  const [alertQueue, setAlertQueue] = useState(false);
  const [alertRechamado, setAlertRechamado] = useState(false);
  const [alertPauseOverrun, setAlertPauseOverrun] = useState(true);
  const [alertPauseAudit, setAlertPauseAudit] = useState(true);
  const [pauseAuditReturnOnly, setPauseAuditReturnOnly] = useState(true);
  const [alertShiftLate, setAlertShiftLate] = useState(true);
  const [shiftLateToleranceMin, setShiftLateToleranceMin] = useState(5);
  const [alertWeeklyLateReport, setAlertWeeklyLateReport] = useState(true);
  const [weeklyLateReportTime, setWeeklyLateReportTime] = useState("18:30");
  const [alertSaturdayScaleCd, setAlertSaturdayScaleCd] = useState(true);
  const [saturdayScaleCdTime, setSaturdayScaleCdTime] = useState("09:00");
  const [alertDailyMap, setAlertDailyMap] = useState(false);
  const [queueMinWaiting, setQueueMinWaiting] = useState(3);
  const [queueCooldownMin, setQueueCooldownMin] = useState(15);
  const [talkWarnMin, setTalkWarnMin] = useState(7);
  const [talkCritMin, setTalkCritMin] = useState(9);
  const [pauseOverrunGraceMin, setPauseOverrunGraceMin] = useState(1);
  const [rechamadoMinCount, setRechamadoMinCount] = useState(3);
  const [rechamadoCooldownMin, setRechamadoCooldownMin] = useState(60);
  const [watchlistEnabled, setWatchlistEnabled] = useState(false);
  const [watchlistAgents, setWatchlistAgents] = useState<string[]>([]);
  const [watchlistDeliveryMode, setWatchlistDeliveryMode] =
    useState<DiscordDeliveryMode>("dm");
  const [watchlistChannelId, setWatchlistChannelId] = useState("");
  const [watchlistRecipientIds, setWatchlistRecipientIds] = useState<string[]>([]);
  const [watchlistReportTimesText, setWatchlistReportTimesText] =
    useState("15:30, 19:05");
  const [watchlistRealtimePauses, setWatchlistRealtimePauses] = useState(false);
  const [rechamadoActionRecipients, setRechamadoActionRecipients] = useState<
    DiscordRechamadoActionRecipient[]
  >([]);
  const [rechamadoActionChannelId, setRechamadoActionChannelId] = useState("");
  const [watchlistDossiers, setWatchlistDossiers] = useState<WatchlistOperatorDossier[]>([]);
  const [watchlistBusy, setWatchlistBusy] = useState<string | null>(null);
  const [opLinksDraft, setOpLinksDraft] = useState<Record<string, DiscordOperatorLink>>({});
  const [testResults, setTestResults] = useState<
    Array<{ name: string; discordUserId: string; ok: boolean; error: string | null }>
  >([]);
  const [testingSingleKey, setTestingSingleKey] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);

  const activeAgents = useMemo(
    () =>
      agents
        .filter((a) => a.active)
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [agents]
  );

  const hydrateFromDashboard = useCallback(
    (d: DiscordDashboardResponse) => {
      setData(d);
      setEnabled(d.config.enabled);
      setDeliveryMode(d.config.deliveryMode || "dm");
      setLivePanelEnabled(d.config.livePanelEnabled ?? true);
      setDefaultChannelId(d.config.defaultChannelId);
      setPauseChannelId(d.config.pauseChannelId);
      setQueueChannelId(d.config.queueChannelId);
      setSummaryChannelId(d.config.summaryChannelId);
      setManagers(
        d.config.managerDiscordIds.length > 0
          ? d.config.managerDiscordIds
          : [{ name: "Yuri", discordUserId: "" }]
      );
      setAlert7min(d.config.alert7minEnabled);
      setAlert9min(d.config.alert9minEnabled);
      setAlertQueue(d.config.alertQueueEnabled);
      setAlertRechamado(d.config.alertRechamadoEnabled);
      setAlertPauseOverrun(d.config.alertPauseOverrunEnabled);
      setAlertPauseAudit(d.config.alertPauseAuditEnabled);
      setPauseAuditReturnOnly(d.config.pauseAuditReturnOnly ?? true);
      setAlertShiftLate(d.config.alertShiftLateEnabled ?? true);
      setShiftLateToleranceMin(d.config.shiftLateToleranceMin ?? 5);
      setAlertWeeklyLateReport(d.config.alertWeeklyLateReportEnabled ?? true);
      setWeeklyLateReportTime(d.config.weeklyLateReportTime || "18:30");
      setAlertSaturdayScaleCd(d.config.alertSaturdayScaleCdEnabled ?? true);
      setSaturdayScaleCdTime(d.config.saturdayScaleCdTime || "09:00");
      setAlertDailyMap(d.config.alertDailyMapEnabled);
      setQueueMinWaiting(d.config.queueMinWaiting);
      setQueueCooldownMin(d.config.queueCooldownMin);
      setTalkWarnMin(d.config.talkWarnMin);
      setTalkCritMin(d.config.talkCritMin);
      setPauseOverrunGraceMin(d.config.pauseOverrunGraceMin);
      setRechamadoMinCount(d.config.rechamadoMinCount ?? 3);
      setRechamadoCooldownMin(d.config.rechamadoCooldownMin ?? 60);
      setWatchlistEnabled(Boolean(d.config.watchlistEnabled));
      setWatchlistAgents(d.config.watchlistAgents || []);
      setWatchlistDeliveryMode(d.config.watchlistDeliveryMode || "dm");
      setWatchlistChannelId(d.config.watchlistChannelId || "");
      setWatchlistRecipientIds(d.config.watchlistRecipientIds || []);
      setWatchlistReportTimesText(
        (d.config.watchlistReportTimes || ["15:30", "19:05"]).join(", ")
      );
      setWatchlistRealtimePauses(Boolean(d.config.watchlistRealtimePauses));
      setRechamadoActionRecipients(
        d.config.rechamadoActionRecipients && d.config.rechamadoActionRecipients.length > 0
          ? d.config.rechamadoActionRecipients
          : [
              { name: "Yuri", role: "Gestor", discordUserId: "" },
              { name: "Diretor", role: "Diretoria", discordUserId: "" },
            ]
      );
      setRechamadoActionChannelId(d.config.rechamadoActionChannelId || "");

      const map: Record<string, DiscordOperatorLink> = {};
      for (const link of d.operatorLinks) {
        map[link.operatorKey] = {
          ...link,
          dmChannelId: link.dmChannelId || "",
        };
      }
      for (const ag of activeAgents) {
        const key = normalizeOpKey(ag.name);
        if (!map[key]) {
          map[key] = {
            operatorKey: key,
            operatorName: ag.name,
            discordUserId: "",
            dmChannelId: "",
            discordHandle: "",
          };
        }
      }
      setOpLinksDraft(map);

      if (d.config.hasBotToken || d.config.hasWebhookUrl) {
        setShowGuide(false);
      }
    },
    [activeAgents]
  );

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/discord?t=${Date.now()}`, { cache: "no-store" });
      const json = (await res.json()) as DiscordDashboardResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      hydrateFromDashboard(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar Bot Discord.");
    } finally {
      setLoading(false);
    }
  }, [hydrateFromDashboard]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/discord", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          deliveryMode,
          livePanelEnabled,
          botToken: botToken.trim() || undefined,
          webhookUrl: webhookUrl.trim() || undefined,
          defaultChannelId,
          pauseChannelId,
          queueChannelId,
          summaryChannelId,
          managerDiscordIds: managers,
          alert7minEnabled: alert7min,
          alert9minEnabled: alert9min,
          alertQueueEnabled: alertQueue,
          alertRechamadoEnabled: alertRechamado,
          alertPauseOverrunEnabled: alertPauseOverrun,
          alertPauseAuditEnabled: alertPauseAudit,
          pauseAuditReturnOnly,
          alertShiftLateEnabled: alertShiftLate,
          shiftLateToleranceMin,
          alertWeeklyLateReportEnabled: alertWeeklyLateReport,
          weeklyLateReportTime,
          alertSaturdayScaleCdEnabled: alertSaturdayScaleCd,
          saturdayScaleCdTime,
          alertDailyMapEnabled: alertDailyMap,
          queueMinWaiting,
          queueCooldownMin,
          talkWarnMin,
          talkCritMin,
          pauseOverrunGraceMin,
          rechamadoMinCount,
          rechamadoCooldownMin,
          watchlistEnabled,
          watchlistAgents,
          watchlistDeliveryMode,
          watchlistChannelId,
          watchlistRecipientIds,
          watchlistReportTimes: watchlistReportTimesText
            .split(/[,\s;]+/)
            .map((t) => t.trim())
            .filter((t) => /^\d{2}:\d{2}$/.test(t)),
          watchlistRealtimePauses,
          rechamadoActionRecipients,
          rechamadoActionChannelId,
          operatorLinks: Object.values(opLinksDraft),
        }),
      });
      const json = (await res.json()) as DiscordDashboardResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setBotToken("");
      setWebhookUrl("");
      hydrateFromDashboard(json);
      onToast("🐍 Configuração do Bot Lord Voldemort salva!");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao salvar.";
      setError(msg);
      onToast(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleWatchlistAction = async (mode: "preview" | "send") => {
    if (watchlistAgents.length === 0) {
      onToast("Selecione pelo menos 1 colaborador para vigiar.");
      return;
    }
    setWatchlistBusy(mode);
    setError(null);
    try {
      const res = await fetch("/api/discord", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: mode === "preview" ? "preview_watchlist" : "send_watchlist_report",
          agentIds: watchlistAgents,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        dossiers?: WatchlistOperatorDossier[];
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (Array.isArray(json.dossiers)) {
        setWatchlistDossiers(json.dossiers);
      }
      onToast(
        mode === "preview"
          ? `Dossiê atualizado (${json.dossiers?.length ?? 0} pessoa(s))!`
          : "🐍 Dossiê de Vigilância enviado no Discord!"
      );
      if (mode === "send") await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro na vigilância individual.";
      setError(msg);
      onToast(msg);
    } finally {
      setWatchlistBusy(null);
    }
  };

  const runAction = async (
    action:
      | "test"
      | "scan_now"
      | "send_daily_map"
      | "refresh_live_panel"
      | "check_lateness_now"
      | "send_weekly_late_report"
      | "send_saturday_scale_cd",
    successMsg: string
  ) => {
    setBusyAction(action);
    setError(null);
    try {
      const res = await fetch("/api/discord", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        saturdayDate?: string;
        recipients?: string[];
        result?: { sentCount?: number; checkedCount?: number; lateFound?: number; alertsSent?: number };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (action === "scan_now") {
        onToast(`TV varrida! Alertas disparados no Discord: ${json.result?.sentCount ?? 0}`);
      } else if (action === "check_lateness_now") {
        onToast(
          `Atrasos checados (${json.result?.checkedCount ?? 0} avaliados · ${json.result?.lateFound ?? 0} atrasos · ${json.result?.alertsSent ?? 0} enviados)!`
        );
      } else if (action === "send_saturday_scale_cd") {
        const who =
          Array.isArray(json.recipients) && json.recipients.length > 0
            ? json.recipients.join(", ")
            : "Control Desk escalada";
        onToast(`📅 Escala do sábado enviada no Discord para ${who}!`);
      } else {
        onToast(successMsg);
      }
      await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha na ação.";
      setError(msg);
      onToast(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestSingle = async (
    name: string,
    discordUserId: string,
    rowKey: string
  ) => {
    const cleanName = (name || "Destinatário").trim();
    const cleanId = (discordUserId || "").trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      const invalidRes = {
        name: cleanName,
        discordUserId: cleanId,
        ok: false,
        error: "Discord User ID inválido ou vazio (15 a 22 dígitos).",
      };
      setTestResults((prev) => [
        invalidRes,
        ...prev.filter((r) => !(r.name === cleanName && r.discordUserId === cleanId)),
      ]);
      onToast(`⚠️ ${cleanName}: informe um Discord User ID válido antes de testar.`);
      return;
    }
    setTestingSingleKey(rowKey);
    setError(null);
    try {
      const res = await fetch("/api/discord", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test_single",
          name: cleanName,
          discordUserId: cleanId,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string | null;
        result?: { name: string; discordUserId: string; ok: boolean; error: string | null };
      };
      const entry = json.result || {
        name: cleanName,
        discordUserId: cleanId,
        ok: Boolean(json.ok),
        error: json.error || (!json.ok ? `HTTP ${res.status}` : null),
      };
      setTestResults((prev) => [
        entry,
        ...prev.filter((r) => r.discordUserId !== cleanId),
      ]);
      if (entry.ok) {
        onToast(`✅ DM entregue no privado de ${entry.name}!`);
      } else {
        onToast(`❌ Falha ao enviar DM para ${entry.name}: ${entry.error || "Erro"}`);
      }
      await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao testar DM.";
      setTestResults((prev) => [
        { name: cleanName, discordUserId: cleanId, ok: false, error: msg },
        ...prev.filter((r) => r.discordUserId !== cleanId),
      ]);
      onToast(`❌ ${cleanName}: ${msg}`);
    } finally {
      setTestingSingleKey(null);
    }
  };

  const handleTestAllRecipients = async () => {
    setTestingAll(true);
    setError(null);
    try {
      const res = await fetch("/api/discord", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_all_recipients" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        deliveredCount?: number;
        failedCount?: number;
        results?: Array<{
          name: string;
          discordUserId: string;
          ok: boolean;
          error: string | null;
        }>;
        error?: string | null;
      };
      const list = Array.isArray(json.results) ? json.results : [];
      setTestResults(list);
      const okCount = json.deliveredCount ?? list.filter((r) => r.ok).length;
      const failCount = json.failedCount ?? list.filter((r) => !r.ok).length;
      if (list.length === 0 && json.error) {
        setError(json.error);
        onToast(json.error);
      } else if (failCount === 0) {
        onToast(`✅ Teste entregue para todos (${okCount}/${okCount})!`);
      } else {
        onToast(
          `⚠️ Teste concluído: ${okCount} entregue(s), ${failCount} falha(s). Veja o diagnóstico abaixo.`
        );
      }
      await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao testar todos os destinatários.";
      setError(msg);
      onToast(msg);
    } finally {
      setTestingAll(false);
    }
  };

  const handleIncludeControlDeskInTratativas = () => {
    const cdMatches = managers.filter((m) => {
      const nm = normalizeOpKey(m.name);
      return (
        ["zenaide", "fernanda", "jannekeli"].some((k) => nm.includes(k)) &&
        /^\d{15,22}$/.test(m.discordUserId.trim())
      );
    });
    if (cdMatches.length === 0) {
      onToast("Cadastre os Discord IDs de Zenaide, Fernanda ou Jannekeli em Gestão & Control Desk primeiro.");
      return;
    }
    let added = 0;
    setRechamadoActionRecipients((prev) => {
      const existingIds = new Set(prev.map((r) => r.discordUserId.trim()));
      const next = [...prev];
      for (const m of cdMatches) {
        const uid = m.discordUserId.trim();
        if (existingIds.has(uid)) continue;
        existingIds.add(uid);
        next.push({
          name: m.name.trim(),
          role: "Control Desk",
          discordUserId: uid,
        });
        added += 1;
      }
      return next;
    });
    if (added > 0) {
      onToast(`${added} integrante(s) do Control Desk adicionada(s)! Clique em "Salvar Destinatários".`);
    } else {
      onToast("Zenaide, Fernanda e Jannekeli (com ID válido) já estão incluídas nas Tratativas.");
    }
  };

  const findTestResultFor = (discordUserId: string, name: string) => {
    const uid = (discordUserId || "").trim();
    const nm = (name || "").trim();
    return testResults.find(
      (r) =>
        (uid && r.discordUserId === uid) ||
        (!uid && nm && r.name.toLowerCase() === nm.toLowerCase())
    );
  };

  const handleCopyDescription = async () => {
    try {
      await navigator.clipboard.writeText(VOLDEMORT_BOT_DESCRIPTION);
      onToast("Descrição oficial do Lord Voldemort copiada!");
    } catch {
      onToast("Não foi possível copiar automaticamente.");
    }
  };

  const configuredCount = useMemo(
    () =>
      Object.values(opLinksDraft).filter(
        (l) =>
          /^\d{15,22}$/.test(l.discordUserId.trim()) ||
          /^\d{15,22}$/.test(extractDmChannelId(l.dmChannelId || ""))
      ).length,
    [opLinksDraft]
  );

  return (
    <div className="space-y-5">
      {/* Banner Principal Slytherin + Discord */}
      <section className="rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-[#071a14] via-[#131d2f] to-[#071a14] p-5 text-white shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/50 bg-[#0d2b20] text-2xl shadow-inner">
              🐍
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  Central de Disparos — Lord Voldemort (Discord)
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                    data?.config.enabled
                      ? "border-emerald-400/50 bg-emerald-500/25 text-emerald-200"
                      : "border-slate-500/40 bg-slate-700/50 text-slate-200"
                  }`}
                >
                  <Radio className={`h-3 w-3 ${data?.config.enabled ? "animate-pulse" : ""}`} />
                  {data?.config.enabled ? "Ativo no Discord" : "Desativado"}
                </span>
                {(data?.livePanelStatus.activeTargets ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/40 bg-teal-500/20 px-2.5 py-0.5 text-[10px] font-bold text-teal-100">
                    📌 {data?.livePanelStatus.activeTargets} Painel Vivo ativo
                    {data?.livePanelStatus.lastUpdatedAt
                      ? ` · ${formatBrtDateTime(data.livePanelStatus.lastUpdatedAt)}`
                      : ""}
                  </span>
                )}
              </div>
              <p className="mt-1 whitespace-pre-line text-xs text-emerald-100/80">
                <em>&ldquo;Eu estou sempre observando...&rdquo;</em> · <strong>Modo Focado (Zero Poluição):</strong> envia <strong>Telefone Vermelho (7m+)</strong>, <strong>Pausas Estouradas</strong>, <strong>Demora &gt; 5m para voltar após ponto</strong>, <strong>Atrasos na Entrada (&gt; {shiftLateToleranceMin}m)</strong> e o <strong>Relatório Semanal toda sexta</strong> — você escolhe exatamente o que cada gestor recebe.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-slate-100 hover:bg-white/20"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {showGuide ? "Ocultar Passo a Passo" : "Como Configurar"}
            </button>

            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction(
                      "check_lateness_now",
                      "Atrasos de entrada checados!"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/40 bg-amber-500/25 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-500/40 disabled:opacity-60"
                >
                  {busyAction === "check_lateness_now" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Radio className="h-3.5 w-3.5" />
                  )}
                  🕐 Checar Atrasos
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction(
                      "send_weekly_late_report",
                      "📊 Relatório semanal de atrasos enviado no Discord!"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300/40 bg-indigo-500/25 px-3 py-2 text-xs font-bold text-indigo-100 hover:bg-indigo-500/40 disabled:opacity-60"
                >
                  {busyAction === "send_weekly_late_report" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MapIcon className="h-3.5 w-3.5" />
                  )}
                  📊 Relatório Semanal
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction(
                      "send_saturday_scale_cd",
                      "📅 Escala do sábado enviada para a Control Desk escalada!"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/40 bg-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/40 disabled:opacity-60"
                >
                  {busyAction === "send_saturday_scale_cd" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  📅 Escala Sábado (CD)
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction("scan_now", "TV varrida e alertas processados!")
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300/40 bg-teal-500/25 px-3 py-2 text-xs font-bold text-teal-100 hover:bg-teal-500/40 disabled:opacity-60"
                >
                  {busyAction === "scan_now" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Bot className="h-3.5 w-3.5" />
                  )}
                  Varrer TV
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || testingAll}
                  onClick={() => void handleTestAllRecipients()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-[#071a14] hover:bg-emerald-400 disabled:opacity-60"
                >
                  {testingAll ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  🧪 Testar Todos no Privado
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || testingAll}
                  onClick={() =>
                    void runAction("test", "🐍 Teste do Lord Voldemort enviado no Discord!")
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/35 disabled:opacity-60"
                >
                  {busyAction === "test" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BellRing className="h-3.5 w-3.5" />
                  )}
                  Testar Alertas
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* Diagnóstico Visual de Entrega de DMs (por pessoa) */}
      {testResults.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                🧪 Diagnóstico de Entrega no Privado (DM)
              </h3>
              <p className="text-[11px] text-slate-500">
                {testResults.filter((r) => r.ok).length} entregue(s) ·{" "}
                {testResults.filter((r) => !r.ok).length} falha(s)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTestResults([])}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
            >
              Limpar
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {testResults.map((res, idx) => (
              <div
                key={`${res.discordUserId || res.name}-${idx}`}
                className={`rounded-xl border p-3 text-xs ${
                  res.ok
                    ? "border-emerald-200 bg-emerald-50/60 text-emerald-950"
                    : "border-rose-300 bg-rose-50/80 text-rose-950"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-extrabold">
                    {res.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                    )}
                    {res.name}
                    <span className="font-mono text-[10px] font-normal text-slate-500">
                      {res.discordUserId || "sem ID"}
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      res.ok
                        ? "bg-emerald-200/80 text-emerald-900"
                        : "bg-rose-200/80 text-rose-900"
                    }`}
                  >
                    {res.ok ? "✅ Entregue" : "❌ Erro"}
                  </span>
                </div>
                {!res.ok && res.error && (
                  <p className="mt-1.5 text-[11px] leading-snug text-rose-800">
                    {res.error}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Passo a passo para criar o bot Lord Voldemort no Discord Developer Portal */}
      {showGuide && (
        <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-indigo-950">
                Guia Rápido (2 min) — Criar o Bot Lord Voldemort com Botões Clicáveis
              </h3>
              <p className="mt-0.5 text-xs text-indigo-900/75">
                Usar o <strong>Bot Token</strong> (em vez de apenas Webhook) libera as caixas de botão clicáveis <strong>&ldquo;💬 Abrir Discord de Maria Fernanda&rdquo;</strong> em todo alerta!
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyDescription()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar Descrição Oficial
            </button>
          </div>
          <ol className="mt-3 grid grid-cols-1 gap-3 text-xs text-indigo-950 md:grid-cols-3">
            <li className="rounded-xl border border-indigo-200 bg-white p-3">
              <strong className="block text-indigo-900">1. Criar o Bot</strong>
              Acesse{" "}
              <a
                href="https://discord.com/developers/applications"
                target="_blank"
                rel="noreferrer"
                className="font-bold text-indigo-700 underline"
              >
                discord.com/developers/applications
              </a>{" "}
              → <em>New Application</em> → nome <strong>Lord Voldemort</strong> → cole a descrição oficial.
            </li>
            <li className="rounded-xl border border-indigo-200 bg-white p-3">
              <strong className="block text-indigo-900">2. Pegar Token &amp; Autorizar DM</strong>
              Em <em>Bot</em> → <em>Reset Token</em> e copie. Em <em>OAuth2 → URL Generator</em> marque <strong>bot</strong> e convide para qualquer servidor onde você esteja (pode ser um servidor só seu — o Discord exige dividir 1 servidor para enviar DM no privado!).
            </li>
            <li className="rounded-xl border border-indigo-200 bg-white p-3">
              <strong className="block text-indigo-900">3. Seu User ID &amp; Ativar</strong>
              No Discord, ative <em>Modo Desenvolvedor</em> → clique no seu perfil → <strong>Copiar ID do Usuário</strong>. Cole em <strong>Destinatários no Privado (DM)</strong> abaixo, marque <strong>Ativo</strong>, salve e clique em <strong>Testar no Discord</strong>!
            </li>
          </ol>
        </section>
      )}

      {/* KPIs de Hoje */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {[
          ["Enviados Hoje", data?.todayStats.sent ?? 0, "text-emerald-700"],
          ["Tel. Vermelho", data?.todayStats.talk7m ?? 0, "text-orange-700"],
          ["Estouro Pausa", data?.todayStats.pauseOverrun ?? 0, "text-rose-700"],
          ["Volta > 5m", data?.todayStats.pauseAudit ?? 0, "text-emerald-800"],
          ["Atrasos Hoje", data?.todayStats.shiftLate ?? 0, "text-amber-700"],
          ["Atrasos Semana", data?.weeklyLateness.totalEvents ?? 0, "text-indigo-700"],
        ].map(([label, val, cls]) => (
          <div key={String(label)} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {label}
            </span>
            <p className={`mt-1 font-mono text-2xl font-extrabold ${cls}`}>{val}</p>
          </div>
        ))}
      </section>

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-12 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando configurações do Lord Voldemort...
        </div>
      ) : (
        <>
          {/* Destinatários: Tratativas de Rechamado (Control Desk → Gestão/Diretoria) */}
          <section className="rounded-2xl border border-emerald-300 bg-emerald-50/50 p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  📋 Tratativas de Rechamado (Control Desk → Gestão/Diretoria)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Quando o Control Desk registra uma tratativa na aba <strong>Rechamados Hoje</strong>, o Lord Voldemort envia o resumo <strong>apenas</strong> para os destinatários abaixo (sem poluir a Diretoria com outros alertas).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleIncludeControlDeskInTratativas}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-400 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Incluir Control Desk nas Tratativas
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Salvar Destinatários
                  </button>
                )}
              </div>
            </div>

            <div className="mb-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-950">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
              <span>
                <strong>Importante:</strong> Zenaide, Fernanda e Jannekeli recebem automaticamente o alerta{" "}
                <strong>🚨 Retorno de Rechamado</strong> no privado pelos IDs cadastrados abaixo em{" "}
                <strong>Gestão &amp; Control Desk</strong>. Se quiser que elas também recebam <em>todas</em> as tratativas da planilha, clique em{" "}
                <strong>+ Incluir Control Desk nas Tratativas</strong> acima e salve.
              </span>
            </div>

            <div className="space-y-2">
              {rechamadoActionRecipients.map((rec, idx) => {
                const valid = /^\d{15,22}$/.test(rec.discordUserId.trim());
                const rowKey = `tratativa-${idx}`;
                const lastRes = findTestResultFor(rec.discordUserId, rec.name);
                return (
                  <div
                    key={`${idx}-${rec.role}`}
                    className="rounded-xl border border-slate-200 bg-white p-2.5"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_0.9fr_1.5fr_auto_auto]">
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={rec.name}
                        placeholder="Nome (ex: Marcos)"
                        onChange={(e) =>
                          setRechamadoActionRecipients((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                      />
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={rec.role}
                        placeholder="Cargo (ex: Diretoria)"
                        onChange={(e) =>
                          setRechamadoActionRecipients((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, role: e.target.value } : item
                            )
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={rec.discordUserId}
                        placeholder="Discord User ID (17-20 dígitos)"
                        onChange={(e) =>
                          setRechamadoActionRecipients((prev) =>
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
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={testingSingleKey !== null || testingAll}
                          onClick={() =>
                            void handleTestSingle(rec.name, rec.discordUserId, rowKey)
                          }
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                          title={`Enviar teste de DM para ${rec.name || "destinatário"}`}
                        >
                          {testingSingleKey === rowKey ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          Testar DM
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            setRechamadoActionRecipients((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="inline-flex items-center justify-center rounded-lg border border-rose-200 px-2.5 py-1.5 text-rose-600 hover:bg-rose-50"
                          title="Remover destinatário"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {lastRes && (
                      <p
                        className={`mt-1.5 text-[11px] font-semibold ${
                          lastRes.ok ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {lastRes.ok
                          ? "✅ Teste entregue no privado!"
                          : `❌ Falha: ${lastRes.error || "Erro desconhecido."}`}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() =>
                    setRechamadoActionRecipients((prev) => [
                      ...prev,
                      { name: "", role: "Diretoria", discordUserId: "" },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar Destinatário
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-600">
                  Canal opcional:
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={rechamadoActionChannelId}
                  onChange={(e) => setRechamadoActionChannelId(e.target.value)}
                  placeholder="Channel ID (opcional)"
                  className="w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px]"
                />
              </div>
            </div>
          </section>

          {/* Configuração de Conexão & Regras */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Conexão &amp; Regras de Vigilância
                </h3>
                <p className="text-xs text-slate-500">
                  Token salvo com segurança no servidor (nunca exposto no navegador). Reaproveita o monitoramento de 1 min e 30s já ativo no site.
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d2b20] px-4 py-2 text-xs font-extrabold text-emerald-100 hover:bg-[#144030] disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Salvar Configurações
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800">
                  <span>Ativar disparos automáticos no Discord</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={!isAdmin}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Onde o Lord Voldemort envia os avisos?
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
                    {(
                      [
                        ["dm", "Privado (DM)"],
                        ["channel", "Servidor"],
                        ["both", "DM + Servidor"],
                      ] as Array<[DiscordDeliveryMode, string]>
                    ).map(([mKey, mLbl]) => (
                      <button
                        key={mKey}
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => setDeliveryMode(mKey)}
                        className={`rounded-md px-2 py-1.5 text-[11px] font-extrabold transition ${
                          deliveryMode === mKey
                            ? "bg-[#0d2b20] text-emerald-100 shadow-sm"
                            : "text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {mLbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Bot Token{" "}
                    <span className="font-normal text-slate-400">
                      (obrigatório para DM privada + botões clicáveis)
                    </span>{" "}
                    {data?.config.hasBotToken && (
                      <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800">
                        Salvo: {data.config.botTokenHint}
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={botToken}
                    disabled={!isAdmin}
                    onChange={(e) => setBotToken(e.target.value)}
                    placeholder={
                      data?.config.hasBotToken
                        ? "Deixe em branco para manter o token atual"
                        : "Cole aqui o Token do Bot Discord..."
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>

                {(deliveryMode === "channel" || deliveryMode === "both") && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-700">
                        Canal Principal no Servidor (Channel ID)
                      </label>
                      <input
                        type="text"
                        value={defaultChannelId}
                        disabled={!isAdmin}
                        onChange={(e) => setDefaultChannelId(e.target.value)}
                        placeholder="Ex: 1234567890123456789"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-slate-600">
                          Canal Pausa (opc.)
                        </label>
                        <input
                          type="text"
                          value={pauseChannelId}
                          disabled={!isAdmin}
                          onChange={(e) => setPauseChannelId(e.target.value)}
                          placeholder="Mesmo do principal"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-slate-600">
                          Canal Fila/Rech. (opc.)
                        </label>
                        <input
                          type="text"
                          value={queueChannelId}
                          disabled={!isAdmin}
                          onChange={(e) => setQueueChannelId(e.target.value)}
                          placeholder="Mesmo do principal"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-slate-600">
                          Canal Mapa (opc.)
                        </label>
                        <input
                          type="text"
                          value={summaryChannelId}
                          disabled={!isAdmin}
                          onChange={(e) => setSummaryChannelId(e.target.value)}
                          placeholder="Mesmo do principal"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-700">
                        Webhook URL (Opcional / Fallback){" "}
                        {data?.config.hasWebhookUrl && (
                          <span className="ml-1 rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] text-sky-800">
                            Salvo: {data.config.webhookHint}
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={webhookUrl}
                        disabled={!isAdmin}
                        onChange={(e) => setWebhookUrl(e.target.value)}
                        placeholder="https://discord.com/api/webhooks/..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-[11px]"
                      />
                    </div>
                  </>
                )}

                {deliveryMode === "dm" && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
                    🔒 <strong>Modo Privado (DM) ativo:</strong> nenhum alerta vai para canais públicos do servidor — o Lord Voldemort manda direto no privado de quem estiver em <strong>Destinatários no Privado</strong> ao lado.
                  </p>
                )}
              </div>

              {/* Gatilhos + Gestores */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Alertas Principais (Modo Focado — Zero Poluição)
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    [`🔴 Telefone Vermelho (${talkWarnMin}m+)`, alert7min, setAlert7min],
                    ["⏰ Pausas estouradas (10/20/Banh.)", alertPauseOverrun, setAlertPauseOverrun],
                    ["🔙 Demora > 5m p/ voltar após ponto", alertPauseAudit, setAlertPauseAudit],
                    [`🕐 Atraso na entrada (> ${shiftLateToleranceMin}m)`, alertShiftLate, setAlertShiftLate],
                    [`📊 Relatório semanal toda sexta (${weeklyLateReportTime})`, alertWeeklyLateReport, setAlertWeeklyLateReport],
                    [`📅 Escala do sábado → Control Desk (Qui e Sex ${saturdayScaleCdTime})`, alertSaturdayScaleCd, setAlertSaturdayScaleCd],
                  ].map(([lbl, checked, setter]) => (
                    <label
                      key={String(lbl)}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(checked)}
                        disabled={!isAdmin}
                        onChange={(e) =>
                          (setter as React.Dispatch<React.SetStateAction<boolean>>)(
                            e.target.checked
                          )
                        }
                        className="h-3.5 w-3.5 accent-emerald-600"
                      />
                      <span>{String(lbl)}</span>
                    </label>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700">
                  <span>No Discord, avisar Pausa × Ponto apenas quando demorar &gt; 5m para voltar após bater o ponto</span>
                  <input
                    type="checkbox"
                    checked={pauseAuditReturnOnly}
                    disabled={!isAdmin}
                    onChange={(e) => setPauseAuditReturnOnly(e.target.checked)}
                    className="h-3.5 w-3.5 shrink-0 accent-emerald-600"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">
                      Tel. Verm. (m)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={talkWarnMin}
                      disabled={!isAdmin}
                      onChange={(e) => setTalkWarnMin(Number(e.target.value) || 7)}
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">
                      Estouro +(m)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      value={pauseOverrunGraceMin}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setPauseOverrunGraceMin(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">
                      Tol. Atraso (m)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={shiftLateToleranceMin}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setShiftLateToleranceMin(Math.max(1, Number(e.target.value) || 5))
                      }
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">
                      Sexta às (HH:MM)
                    </label>
                    <input
                      type="text"
                      value={weeklyLateReportTime}
                      disabled={!isAdmin}
                      placeholder="18:30"
                      onChange={(e) => setWeeklyLateReportTime(e.target.value)}
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">
                      Qui/Sex Sáb. (HH:MM)
                    </label>
                    <input
                      type="text"
                      value={saturdayScaleCdTime}
                      disabled={!isAdmin}
                      placeholder="09:00"
                      onChange={(e) => setSaturdayScaleCdTime(e.target.value)}
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                </div>

                {/* Alertas extras recolhidos por padrão */}
                <div className="rounded-lg border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => setShowExtraTvAlerts((v) => !v)}
                    className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                  >
                    <span>Alertas Extras da TV (desligados para evitar poluição)</span>
                    <span className="text-[10px] text-slate-400">
                      {showExtraTvAlerts ? "Ocultar ▲" : "Expandir ▼"}
                    </span>
                  </button>
                  {showExtraTvAlerts && (
                    <div className="space-y-2.5 border-t border-slate-100 p-3">
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800">
                        <span>📌 Painel Vivo Único (1 msg que se auto-edita)</span>
                        <input
                          type="checkbox"
                          checked={livePanelEnabled}
                          disabled={!isAdmin}
                          onChange={(e) => setLivePanelEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 accent-emerald-600"
                        />
                      </label>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {[
                          ["Ligações Críticas (>9m)", alert9min, setAlert9min],
                          ["Rechamados em Linha", alertRechamado, setAlertRechamado],
                          ["Clientes em Fila", alertQueue, setAlertQueue],
                          ["Mapa do Dia (12h/15h/18:30)", alertDailyMap, setAlertDailyMap],
                        ].map(([lbl, checked, setter]) => (
                          <label
                            key={String(lbl)}
                            className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(checked)}
                              disabled={!isAdmin}
                              onChange={(e) =>
                                (setter as React.Dispatch<React.SetStateAction<boolean>>)(
                                  e.target.checked
                                )
                              }
                              className="h-3.5 w-3.5 accent-emerald-600"
                            />
                            <span>{String(lbl)}</span>
                          </label>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Aviso Lig. (m)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={talkWarnMin}
                            disabled={!isAdmin}
                            onChange={(e) => setTalkWarnMin(Number(e.target.value) || 7)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Crítico (m)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={60}
                            value={talkCritMin}
                            disabled={!isAdmin}
                            onChange={(e) => setTalkCritMin(Number(e.target.value) || 9)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Fila mín.
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={queueMinWaiting}
                            disabled={!isAdmin}
                            onChange={(e) => setQueueMinWaiting(Number(e.target.value) || 3)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Cooldown Fila (m)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={queueCooldownMin}
                            disabled={!isAdmin}
                            onChange={(e) => setQueueCooldownMin(Number(e.target.value) || 15)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Recham. mín. (x)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={10}
                            value={rechamadoMinCount}
                            disabled={!isAdmin}
                            onChange={(e) =>
                              setRechamadoMinCount(Math.max(2, Number(e.target.value) || 3))
                            }
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Cooldown Rech. (m)
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={180}
                            value={rechamadoCooldownMin}
                            disabled={!isAdmin}
                            onChange={(e) =>
                              setRechamadoCooldownMin(Math.max(5, Number(e.target.value) || 60))
                            }
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </div>
                      </div>
                      {isAdmin && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              void runAction(
                                "refresh_live_panel",
                                "📌 Painel Vivo criado/atualizado no seu Discord!"
                              )
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            📌 Painel Vivo Agora
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              void runAction(
                                "send_daily_map",
                                "Mapa do Dia enviado no Discord!"
                              )
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            Enviar Mapa do Dia
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Destinatários no Privado (DM) / Gestores & Control Desk com roteamento individual */}
                <div className="pt-1">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                      Gestão &amp; Control Desk — Alertas e Retorno de Rechamado
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          setManagers((cur) => [
                            ...cur,
                            {
                              name: "",
                              discordUserId: "",
                              alerts: [...DEFAULT_MANAGER_ALERTS],
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-300 hover:bg-emerald-50"
                      >
                        <Plus className="h-3 w-3" /> Adicionar
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {managers.map((m, idx) => {
                      const activeAlerts: DiscordRoutableAlertType[] =
                        m.alerts !== undefined
                          ? m.alerts
                          : [
                              ...PRIMARY_MANAGER_ALERT_CHIPS.map(([k]) => k),
                              ...EXTRA_MANAGER_ALERT_CHIPS.map(([k]) => k),
                            ];
                      const visibleExtraChips = EXTRA_MANAGER_ALERT_CHIPS.filter(
                        ([k]) =>
                          (k === "talk_9m" && alert9min) ||
                          (k === "rechamado" && alertRechamado) ||
                          (k === "queue" && alertQueue) ||
                          (k === "daily_map" && alertDailyMap) ||
                          activeAlerts.includes(k)
                      );
                      const chips = [...PRIMARY_MANAGER_ALERT_CHIPS, ...visibleExtraChips];

                      const toggleAlertForManager = (alertKey: DiscordRoutableAlertType) => {
                        setManagers((cur) =>
                          cur.map((x, i) => {
                            if (i !== idx) return x;
                            const base =
                              x.alerts !== undefined
                                ? x.alerts
                                : [...DEFAULT_MANAGER_ALERTS];
                            const next = base.includes(alertKey)
                              ? base.filter((a) => a !== alertKey)
                              : [...base, alertKey];
                            return { ...x, alerts: next };
                          })
                        );
                      };

                      return (
                        <div
                          key={idx}
                          className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={m.name}
                              disabled={!isAdmin}
                              placeholder="Nome"
                              onChange={(e) =>
                                setManagers((cur) =>
                                  cur.map((x, i) =>
                                    i === idx ? { ...x, name: e.target.value } : x
                                  )
                                )
                              }
                              className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                            />
                            <input
                              type="text"
                              value={m.discordUserId}
                              disabled={!isAdmin}
                              placeholder="Discord User ID (17-19 dígitos)"
                              onChange={(e) =>
                                setManagers((cur) =>
                                  cur.map((x, i) =>
                                    i === idx
                                      ? { ...x, discordUserId: e.target.value }
                                      : x
                                  )
                                )
                              }
                              className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                            />
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={testingSingleKey !== null || testingAll}
                                onClick={() =>
                                  void handleTestSingle(
                                    m.name,
                                    m.discordUserId,
                                    `manager-${idx}`
                                  )
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                                title={`Testar DM para ${m.name || "gestor"}`}
                              >
                                {testingSingleKey === `manager-${idx}` ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Send className="h-3 w-3" />
                                )}
                                Testar DM
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  setManagers((cur) => cur.filter((_, i) => i !== idx))
                                }
                                className="rounded p-1 text-rose-500 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          {(() => {
                            const lastRes = findTestResultFor(m.discordUserId, m.name);
                            if (!lastRes) return null;
                            return (
                              <p
                                className={`text-[10px] font-semibold ${
                                  lastRes.ok ? "text-emerald-700" : "text-rose-700"
                                }`}
                              >
                                {lastRes.ok
                                  ? "✅ Teste entregue no privado!"
                                  : `❌ Falha: ${lastRes.error || "Erro desconhecido."}`}
                              </p>
                            );
                          })()}
                          <div className="flex flex-wrap gap-1">
                            {chips.map(([alertKey, label]) => {
                              const selected = activeAlerts.includes(alertKey);
                              return (
                                <button
                                  key={alertKey}
                                  type="button"
                                  disabled={!isAdmin}
                                  onClick={() => toggleAlertForManager(alertKey)}
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                                    selected
                                      ? "border-emerald-400 bg-emerald-100 text-emerald-900"
                                      : "border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300 hover:text-slate-600"
                                  } disabled:cursor-default`}
                                >
                                  {selected ? "✓ " : ""}
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Vigilância Individual — Pessoas Específicas */}
          <section className="overflow-hidden rounded-2xl border border-teal-300 bg-gradient-to-br from-white via-teal-50/30 to-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    🐍 Vigilância Individual — Pessoas Específicas
                  </h3>
                  <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[10px] font-extrabold text-teal-900">
                    {watchlistAgents.length} selecionado(s)
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Acompanha <strong>entrada</strong>, <strong>saída</strong>, <strong>quantidade de pausas</strong> e <strong>motivo + duração de cada pausa</strong> das pessoas escolhidas e envia em um canal específico ou no privado.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-teal-950">
                  <span>Ativar</span>
                  <input
                    type="checkbox"
                    checked={watchlistEnabled}
                    disabled={!isAdmin}
                    onChange={(e) => setWatchlistEnabled(e.target.checked)}
                    className="h-4 w-4 accent-teal-600"
                  />
                </label>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Salvar
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Seleção de pessoas */}
              <div className="rounded-xl border border-teal-200/80 bg-white p-3.5">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  1. Quem o Lord Voldemort deve vigiar?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {activeAgents.map((ag) => {
                    const selected = watchlistAgents.includes(ag.id);
                    return (
                      <button
                        key={ag.id}
                        type="button"
                        disabled={!isAdmin}
                        onClick={() =>
                          setWatchlistAgents((prev) =>
                            prev.includes(ag.id)
                              ? prev.filter((id) => id !== ag.id)
                              : [...prev, ag.id]
                          )
                        }
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                          selected
                            ? "border-teal-600 bg-teal-700 text-white shadow-sm"
                            : "border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-300 hover:text-teal-900"
                        } disabled:cursor-default`}
                      >
                        {selected ? "🐍 " : ""}
                        {ag.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Destino & horários */}
              <div className="space-y-2.5 rounded-xl border border-teal-200/80 bg-white p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  2. Onde e quando reportar?
                </p>
                <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
                  {(
                    [
                      ["dm", "Privado (DM)"],
                      ["channel", "Canal Específico"],
                      ["both", "DM + Canal"],
                    ] as Array<[DiscordDeliveryMode, string]>
                  ).map(([mKey, mLbl]) => (
                    <button
                      key={mKey}
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => setWatchlistDeliveryMode(mKey)}
                      className={`rounded-md px-2 py-1 text-[11px] font-extrabold transition ${
                        watchlistDeliveryMode === mKey
                          ? "bg-teal-800 text-white"
                          : "text-slate-600 hover:bg-slate-200/70"
                      }`}
                    >
                      {mLbl}
                    </button>
                  ))}
                </div>

                {(watchlistDeliveryMode === "channel" ||
                  watchlistDeliveryMode === "both") && (
                  <input
                    type="text"
                    value={watchlistChannelId}
                    disabled={!isAdmin}
                    onChange={(e) => setWatchlistChannelId(e.target.value)}
                    placeholder="Channel ID específico (vazio = canal principal)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />
                )}

                {(watchlistDeliveryMode === "dm" ||
                  watchlistDeliveryMode === "both") && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-slate-500">
                      DMs:
                    </span>
                    {managers
                      .filter((m) => /^\d{15,22}$/.test(m.discordUserId.trim()))
                      .map((m) => {
                        const uid = m.discordUserId.trim();
                        const picked = watchlistRecipientIds.includes(uid);
                        return (
                          <button
                            key={uid}
                            type="button"
                            disabled={!isAdmin}
                            onClick={() =>
                              setWatchlistRecipientIds((prev) =>
                                prev.includes(uid)
                                  ? prev.filter((id) => id !== uid)
                                  : [...prev, uid]
                              )
                            }
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              picked
                                ? "border-teal-500 bg-teal-100 text-teal-900"
                                : "border-slate-200 bg-slate-50 text-slate-500"
                            }`}
                          >
                            {picked ? "✓ " : ""}
                            {m.name || uid.slice(-4)}
                          </button>
                        );
                      })}
                    {watchlistRecipientIds.length === 0 && (
                      <span className="text-[10px] text-slate-400">
                        (nenhum marcado = envia para todos com ID)
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">
                      Horários automáticos (BRT)
                    </label>
                    <input
                      type="text"
                      value={watchlistReportTimesText}
                      disabled={!isAdmin}
                      onChange={(e) => setWatchlistReportTimesText(e.target.value)}
                      placeholder="15:30, 19:05"
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px]"
                    />
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={watchlistRealtimePauses}
                      disabled={!isAdmin}
                      onChange={(e) => setWatchlistRealtimePauses(e.target.checked)}
                      className="h-3.5 w-3.5 accent-teal-600"
                    />
                    <span>Avisar na hora quando entrar em pausa extra (ex.: Pessoal)</span>
                  </label>
                </div>
              </div>
            </div>

            {isAdmin && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={watchlistBusy !== null}
                  onClick={() => void handleWatchlistAction("preview")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-50 disabled:opacity-60"
                >
                  {watchlistBusy === "preview" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Radio className="h-3.5 w-3.5" />
                  )}
                  Ver Dossiê de Hoje Aqui
                </button>
                <button
                  type="button"
                  disabled={watchlistBusy !== null}
                  onClick={() => void handleWatchlistAction("send")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d2b20] px-3.5 py-1.5 text-xs font-extrabold text-emerald-100 hover:bg-[#144030] disabled:opacity-60"
                >
                  {watchlistBusy === "send" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BellRing className="h-3.5 w-3.5" />
                  )}
                  Enviar Dossiê no Discord Agora
                </button>
              </div>
            )}

            {watchlistDossiers.length > 0 && (
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {watchlistDossiers.map((d) => (
                  <div
                    key={d.agentId}
                    className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900">
                        🐍 {d.agentName}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {d.isOffToday
                          ? d.offReason || "Folga"
                          : `${d.scheduledStart || "—"}–${d.scheduledEnd || "—"}`}
                      </span>
                    </div>
                    {d.ocsAvailable && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-2.5 py-1 text-[10px] font-bold text-sky-900">
                        <span>📋 Agenda PITSTOP:</span>
                        <span>{d.ocsClosedToday} fechada(s)</span>
                        <span>·</span>
                        <span>{d.ocsOpenNow} aberta(s)</span>
                        {d.ocsAvgMin > 0 && (
                          <>
                            <span>·</span>
                            <span>TMA {d.ocsAvgMin}m</span>
                          </>
                        )}
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-[11px]">
                      <div>
                        <span className="block text-[9px] font-bold uppercase text-slate-400">
                          Entrada
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          {d.entryPunch || "—"}
                        </span>
                        {d.entryDelayMinutes !== null && d.entryDelayMinutes > 5 && (
                          <span className="ml-1 text-[10px] font-bold text-rose-600">
                            +{d.entryDelayMinutes}m
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="block text-[9px] font-bold uppercase text-slate-400">
                          Saída
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          {d.exitPunch || d.exitStatusLabel}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[9px] font-bold uppercase text-slate-400">
                          Pausas
                        </span>
                        <span className="font-mono font-bold text-teal-800">
                          {d.tvPausesCount} TV ({fmtDurShort(d.totalPauseSec)})
                        </span>
                      </div>
                    </div>
                    {d.byReason.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {d.byReason.map((r) => (
                          <span
                            key={r.reason}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              r.isNr17
                                ? "border-sky-200 bg-sky-50 text-sky-900"
                                : "border-rose-200 bg-rose-50 text-rose-900"
                            }`}
                          >
                            {r.reason}: {r.count}x ({fmtDurShort(r.totalSec)})
                          </span>
                        ))}
                      </div>
                    )}
                    {d.pauses.length > 0 && (
                      <div className="flex flex-wrap gap-1 text-[10px] font-mono text-slate-600">
                        {d.pauses.map((p, idx) => (
                          <span
                            key={`${p.startHHMM}-${idx}`}
                            className="rounded bg-slate-100 px-1.5 py-0.5"
                          >
                            {p.startHHMM}–{p.endHHMM || "agora"} {p.pauseName} ({fmtDurShort(p.durationSec)})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Vínculo Operadores → Botão "Abrir Discord" */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Users className="h-4 w-4 text-indigo-600" />
                  Vínculo dos Operadores → Botão &ldquo;Abrir Chat DM&rdquo; ({configuredCount}/{activeAgents.length})
                </h3>
                <p className="text-xs text-slate-500">
                  O <strong>User ID</strong> ativa a menção clicável <code className="rounded bg-slate-100 px-1">@Nome</code> dentro do card (sem ping). Para o botão abrir <strong>direto no chat privado</strong>, clique com o botão direito no nome da pessoa na sua lista de DMs do Discord → <strong>Copiar ID do canal</strong> (ou cole o link <code className="rounded bg-slate-100 px-1">discord.com/channels/@me/...</code>).
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  Salvar Vínculos
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-2.5">Operador</th>
                    <th className="px-3 py-2.5">Discord User ID (menção @)</th>
                    <th className="px-3 py-2.5">Chat DM (ID do Canal ou Link direto)</th>
                    <th className="px-4 py-2.5 text-right">Status / Teste</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeAgents.map((ag) => {
                    const key = normalizeOpKey(ag.name);
                    const row = opLinksDraft[key] || {
                      operatorKey: key,
                      operatorName: ag.name,
                      discordUserId: "",
                      dmChannelId: "",
                      discordHandle: "",
                    };
                    const validUserId = /^\d{15,22}$/.test(row.discordUserId.trim());
                    const extractedDmId = extractDmChannelId(row.dmChannelId || "");
                    const validDmId = /^\d{15,22}$/.test(extractedDmId);
                    return (
                      <tr key={ag.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2 font-bold text-slate-900">{ag.name}</td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={row.discordUserId}
                            placeholder="Ex: 900053590666780792"
                            onChange={(e) =>
                              setOpLinksDraft((prev) => ({
                                ...prev,
                                [key]: {
                                  ...row,
                                  discordUserId: e.target.value,
                                },
                              }))
                            }
                            className="w-52 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={row.dmChannelId || ""}
                            placeholder="ID do canal DM ou link @me/..."
                            onChange={(e) =>
                              setOpLinksDraft((prev) => ({
                                ...prev,
                                [key]: {
                                  ...row,
                                  dmChannelId: extractDmChannelId(e.target.value),
                                },
                              }))
                            }
                            className="w-60 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-4 py-2 text-right">
                          {validDmId ? (
                            <a
                              href={`https://discord.com/channels/@me/${extractedDmId}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                            >
                              Abrir Chat DM
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : validUserId ? (
                            <div className="inline-flex flex-col items-end">
                              <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                                Menção @ ativa
                              </span>
                              <span className="mt-0.5 text-[9px] text-slate-400">
                                Cole o ID da DM p/ botão
                              </span>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">Sem vínculo</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Ranking Semanal de Atrasos (Seg–Sex) */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  📊 Ranking de Atrasos da Semana ({data?.weeklyLateness.weekStart.slice(8, 10)}/{data?.weeklyLateness.weekStart.slice(5, 7)} a {data?.weeklyLateness.weekEnd.slice(8, 10)}/{data?.weeklyLateness.weekEnd.slice(5, 7)})
                </h3>
                <p className="text-xs text-slate-500">
                  Batidas com mais de <strong>{shiftLateToleranceMin} min</strong> após o início definido na escala. Enviado automaticamente toda sexta às <strong>{weeklyLateReportTime}</strong>.
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-800 ring-1 ring-indigo-200">
                {data?.weeklyLateness.totalEvents ?? 0} atraso(s) · +{data?.weeklyLateness.totalDelayMinutes ?? 0} min · {data?.weeklyLateness.punctualCount ?? 0} pontuais
              </span>
            </div>
            {(data?.weeklyLateness.ranking.length ?? 0) === 0 ? (
              <div className="px-6 py-7 text-center text-xs text-slate-500">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-500" />
                Nenhum atraso acima de {shiftLateToleranceMin} min registrado nesta semana até o momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5">#</th>
                      <th className="px-3 py-2.5">Colaborador</th>
                      <th className="px-3 py-2.5 text-center">Qtd.</th>
                      <th className="px-3 py-2.5 text-center">Total Atraso</th>
                      <th className="px-4 py-2.5">Ocorrências (Escala → Ponto)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.weeklyLateness.ranking.map((item, idx) => (
                      <tr key={item.agentId} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono font-bold text-slate-600">
                          {idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`}
                        </td>
                        <td className="px-3 py-2 font-bold text-slate-900">
                          {item.agentName}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-extrabold text-amber-900">
                            {item.lateCount}x
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center font-mono font-bold text-rose-700">
                          +{item.totalDelayMinutes}m
                        </td>
                        <td className="px-4 py-2 text-[11px] text-slate-600">
                          {item.occurrences
                            .map(
                              (o) =>
                                `${o.weekdayShort} ${o.scheduledStart}→${o.firstPunch} (+${o.delayMinutes}m)`
                            )
                            .join(" · ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Log de Alertas Disparados */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900">
                Histórico de Alertas no Discord (Últimos 50)
              </h3>
            </div>
            {(data?.recentLogs.length ?? 0) === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-500" />
                Nenhum alerta disparado no Discord ainda.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5">Data/Hora</th>
                      <th className="px-2.5 py-2.5">Tipo</th>
                      <th className="px-2.5 py-2.5">Título / Resumo</th>
                      <th className="px-4 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.recentLogs.map((log) => {
                      const meta = ALERT_TYPE_META[log.alertType] || ALERT_TYPE_META.test;
                      return (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-slate-600">
                            {formatBrtDateTime(log.createdAt)}
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-2.5 py-2">
                            <p className="font-bold text-slate-900">{log.title}</p>
                            <p className="text-[11px] text-slate-600">{log.summary}</p>
                            {log.errorMessage && (
                              <p className="mt-0.5 font-mono text-[10px] text-rose-600">
                                {log.errorMessage}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                log.status === "sent"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : log.status === "failed"
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {log.status === "sent"
                                ? "Enviado"
                                : log.status === "failed"
                                  ? "Falhou"
                                  : log.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
