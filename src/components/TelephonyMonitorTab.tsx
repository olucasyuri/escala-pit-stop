"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Headphones,
  Loader2,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  Radio,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
  Utensils,
  Wand2,
} from "lucide-react";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";
import {
  formatPauseBlocksSummary,
  type ScheduleOptimizationPlan,
} from "@/lib/scheduleOptimizer";
import type { AnalyticsSettings } from "@/types/schedule";
import type { TelephonyAnalyticsResponse } from "@/types/telephony";
import {
  WORKDESK_TV_PUBLIC_URL,
  type WorkdeskHistoryResponse,
  type WorkdeskTvLiveResponse,
} from "@/types/workdesk";
import { ExecutiveSummaryBanner, KpiCard } from "@/components/KpiCard";

export type TelephonySubView = "live" | "history" | "optimizer" | "forecast";

interface TelephonyMonitorTabProps {
  isManager: boolean;
  settings: AnalyticsSettings;
  initialSubView?: TelephonySubView;
  telephonyBaseData?: TelephonyAnalyticsResponse | null;
  optimizationPlan?: ScheduleOptimizationPlan | null;
  applyingOptimization?: boolean;
  onApplyRealDemandToSchedule: (
    weekdayDemand: Record<number, number>,
    saturdayDemand: Record<number, number>
  ) => void;
  onApplyOptimizationAll?: (
    scope: "pauses_only" | "shifts_and_pauses" | "saturday_only"
  ) => Promise<void>;
  onApplyOptimizationSingle?: (
    agentId: string,
    scope: "pauses_only" | "shift_and_pauses" | "saturday_only"
  ) => Promise<void>;
  onLiveUpdated?: (payload: WorkdeskTvLiveResponse) => void;
  onToast: (message: string) => void;
}

const STATUS_META: Record<
  string,
  { label: string; badge: string; dot: string; order: number }
> = {
  talking: {
    label: "Em Ligação",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
    order: 0,
  },
  busy: {
    label: "Ocupado",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
    order: 1,
  },
  online: {
    label: "Disponível",
    badge: "bg-sky-100 text-sky-800 border-sky-200",
    dot: "bg-sky-500",
    order: 2,
  },
  free: {
    label: "Livre",
    badge: "bg-sky-100 text-sky-800 border-sky-200",
    dot: "bg-sky-500",
    order: 2,
  },
  paused: {
    label: "Em Pausa",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
    order: 3,
  },
  offline: {
    label: "Offline",
    badge: "bg-slate-100 text-slate-500 border-slate-200",
    dot: "bg-slate-400",
    order: 4,
  },
};

function getStatusMeta(status: string) {
  const key = status.toLowerCase();
  return (
    STATUS_META[key] || {
      label: status || "Offline",
      badge: "bg-slate-100 text-slate-600 border-slate-200",
      dot: "bg-slate-400",
      order: 5,
    }
  );
}

export function TelephonyMonitorTab({
  isManager,
  settings,
  initialSubView = "live",
  telephonyBaseData,
  optimizationPlan,
  applyingOptimization = false,
  onApplyRealDemandToSchedule,
  onApplyOptimizationAll,
  onApplyOptimizationSingle,
  onLiveUpdated,
  onToast,
}: TelephonyMonitorTabProps) {
  const [subView, setSubView] = useState<TelephonySubView>(initialSubView);
  const [applyingSingleId, setApplyingSingleId] = useState<string | null>(null);

  // Estado Ao Vivo (Workdesk TV)
  const [livePayload, setLivePayload] = useState<WorkdeskTvLiveResponse | null>(null);
  const [liveLoading, setLiveLoading] = useState<boolean>(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [syncingNow, setSyncingNow] = useState<boolean>(false);

  // Estado Histórico Workdesk (Supabase)
  const [historyData, setHistoryData] = useState<WorkdeskHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [selectedSampleDate, setSelectedSampleDate] = useState<string>("");
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const fetchLive = useCallback(
    async (silent = false) => {
      if (!silent) setLiveLoading(true);
      setLiveError(null);
      try {
        const res = await fetch(`/api/telephony/live?t=${Date.now()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          setLiveError(json?.error || "Falha ao ler dados ao vivo da TV Workdesk.");
        } else {
          const typed = json as WorkdeskTvLiveResponse;
          setLivePayload(typed);
          onLiveUpdated?.(typed);
        }
      } catch (err) {
        setLiveError(
          err instanceof Error
            ? err.message
            : "Erro de conexão com a TV Workdesk."
        );
      } finally {
        if (!silent) setLiveLoading(false);
      }
    },
    [onLiveUpdated]
  );

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set("from", dateFrom);
      if (dateTo) qs.set("to", dateTo);
      if (selectedSampleDate) qs.set("sampleDate", selectedSampleDate);

      const res = await fetch(`/api/telephony/workdesk-history?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setHistoryError(json?.error || "Erro ao carregar histórico gravado.");
      } else {
        setHistoryData(json as WorkdeskHistoryResponse);
      }
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : "Erro ao consultar histórico."
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [dateFrom, dateTo, selectedSampleDate]);

  // Carrega ao vivo + polling automático a cada 30s
  useEffect(() => {
    void fetchLive(false);
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchLive(true);
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [fetchLive]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const handleManualSync = async () => {
    setSyncingNow(true);
    try {
      const res = await fetch("/api/telephony/sync", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        onToast(json?.error || "Erro ao sincronizar captura.");
      } else if (json?.skipped) {
        onToast(
          json.reason ||
            "Fora da janela de gravação (Seg–Sex 07:00–23:59 BRT)."
        );
      } else {
        onToast("Snapshot gravado no histórico do Supabase com sucesso!");
        await Promise.all([fetchLive(true), fetchHistory()]);
      }
    } finally {
      setSyncingNow(false);
    }
  };

  const handleDownloadWorkdeskExcel = async () => {
    setExportingExcel(true);
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set("from", dateFrom);
      if (dateTo) qs.set("to", dateTo);
      const res = await fetch(`/api/telephony/workdesk-export?${qs.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Relatorio_Central_Workdesk_${dateFrom || "inicio"}_${dateTo || "hoje"}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      onToast("Relatório Excel da Nova Central baixado!");
    } catch {
      onToast("Erro ao gerar relatório Excel.");
    } finally {
      setExportingExcel(false);
    }
  };

  const applyDatePreset = (preset: "all" | "7d" | "30d" | "month") => {
    if (preset === "all") {
      setDateFrom("");
      setDateTo("");
      return;
    }
    const now = new Date();
    const toIso = (dt: Date) =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
        dt.getDate()
      ).padStart(2, "0")}`;

    if (preset === "month") {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      setDateFrom(toIso(first));
      setDateTo(toIso(now));
      return;
    }
    const delta = preset === "7d" ? 7 : 30;
    const start = new Date(now.getTime() - delta * 86400_000);
    setDateFrom(toIso(start));
    setDateTo(toIso(now));
  };

  const live = livePayload?.live ?? null;
  const capture = livePayload?.capture ?? null;

  const sortedLiveOperators = useMemo(() => {
    if (!live) return [];
    return [...live.telephony.operators].sort((a, b) => {
      const oa = getStatusMeta(a.status).order;
      const ob = getStatusMeta(b.status).order;
      if (oa !== ob) return oa - ob;
      if (b.answered !== a.answered) return b.answered - a.answered;
      return a.name.localeCompare(b.name, "pt-BR");
    });
  }, [live]);

  const liveHourlyWindow = useMemo(() => {
    if (!live) return [];
    return live.hourly.filter((h) => h.hour >= 7 && h.hour <= 23);
  }, [live]);

  const liveHourlyMax = useMemo(() => {
    let m = 5;
    for (const h of liveHourlyWindow) m = Math.max(m, h.count);
    return Math.ceil(m / 5) * 5;
  }, [liveHourlyWindow]);

  const historyHourlyMax = useMemo(() => {
    if (!historyData) return 10;
    let m = 5;
    for (const h of historyData.hourlyAvg) m = Math.max(m, h.avgCount, h.maxCount);
    return Math.ceil(m / 5) * 5;
  }, [historyData]);

  const tvPublicUrl = WORKDESK_TV_PUBLIC_URL;

  return (
    <div className="space-y-5">
      {/* Cabeçalho Integrado da Nova Central (Softcom Workdesk TV) */}
      <section className="rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#171127] via-[#1f1635] to-[#171127] p-4 text-amber-50 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/15 text-emerald-300">
              <Radio className="h-5 w-5 animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-amber-100">
                  {live?.panelName || "TV Pitstop"} — Central Softcom Workdesk (Ao Vivo)
                </h3>
                {capture ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      capture.isWithinWindow
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40"
                        : "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                    }`}
                  >
                    {capture.isWithinWindow
                      ? `Gravando histórico · ${capture.weekdayLabel} ${capture.brtTime}`
                      : `Visualização ao vivo · Gravação pausada (${capture.weekdayLabel} ${capture.brtTime})`}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-amber-200/80">
                Captura automática na nuvem via Supabase{" "}
                <strong className="text-amber-100">
                  Seg–Sex das 07:00 às 23:59 (a cada 15 min + fechamento 23:59)
                </strong>
                . Painel ao vivo atualiza a cada 30s.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchLive(false)}
              disabled={liveLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/35 bg-white/10 px-3 py-1.5 text-xs font-bold text-amber-100 transition hover:bg-white/20 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${liveLoading ? "animate-spin" : ""}`}
              />
              Atualizar Agora
            </button>

            {isManager && (
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={syncingNow}
                title="Forçar captura imediata se estiver na janela Seg–Sex 07:00–23:59"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-600 disabled:opacity-60"
              >
                {syncingNow ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Database className="h-3.5 w-3.5" />
                )}
                Capturar Snapshot
              </button>
            )}

            <a
              href={tvPublicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-white/15"
              title="Abrir painel original da TV Workdesk em nova aba"
            >
              TV Original
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </section>

      {/* Navegação de Sub-abas */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1">
          {(
            [
              { id: "live", label: "Ao Vivo (TV Workdesk)", icon: Radio },
              {
                id: "history",
                label: `Histórico & Relatórios (${historyData?.daysCount ?? 0}d)`,
                icon: BarChart3,
              },
              { id: "optimizer", label: "Otimizador (Entradas & Pausas)", icon: Wand2 },
              { id: "forecast", label: "Previsão & Base", icon: TrendingUp },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-medium text-slate-500">
          {live?.unitName ? `${live.unitName} · Fila ${live.queueName}` : "Softcom Workdesk"}
        </span>
      </section>

      {liveError && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{liveError}</span>
        </div>
      )}

      {/* ================= SUB-ABA 1: AO VIVO (TV WORKDESK) ================= */}
      {subView === "live" && (
        <div className="space-y-5">
          {liveLoading && !live ? (
            <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white py-16 text-sm font-semibold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-navy-800" />
              Conectando ao painel ao vivo da TV Workdesk...
            </div>
          ) : live ? (
            <>
              {/* Leitura Rápida da Central Agora */}
              <ExecutiveSummaryBanner
                status={
                  live.telephony.waiting >= 3 || live.telephony.abandonRate >= 15
                    ? "critical"
                    : live.telephony.waiting > 0 || live.telephony.abandonRate >= 10
                      ? "warning"
                      : "good"
                }
                eyebrow="Leitura Rápida · Central ao Vivo (TV Workdesk)"
                headline={
                  live.telephony.waiting === 0
                    ? `Fila livre agora — ${live.metrics.freeCount} operador(es) disponível(is) e ${live.telephony.talking} em atendimento.`
                    : `Atenção: ${live.telephony.waiting} cliente(s) esperando na fila agora (maior espera: ${formatSecAsMmSs(live.metrics.maxCurrentQueueSeconds)}).`
                }
                description={`Hoje chegaram ${live.telephony.received} ligações: ${live.telephony.answered} foram atendidas e ${live.telephony.abandoned} desistiram (${live.telephony.abandonRate.toFixed(1)}% · meta: até 10%). O tempo médio de conversa está em ${formatSecAsMmSs(live.telephony.averageTalkSeconds)}. Clique no ? de qualquer cartão abaixo para ver a explicação.`}
                highlights={[
                  {
                    label: "Livres agora",
                    value: `${live.metrics.freeCount}`,
                    tone: live.metrics.freeCount > 0 ? "good" : "warning",
                  },
                  {
                    label: "Em ligação",
                    value: `${live.telephony.talking}`,
                    tone: "neutral",
                  },
                  {
                    label: "Em pausa",
                    value: `${live.metrics.pausedCount}`,
                    tone: live.metrics.pausedCount >= 3 ? "warning" : "neutral",
                  },
                  {
                    label: "Desistências hoje",
                    value: `${live.telephony.abandonRate.toFixed(1)}%`,
                    tone:
                      live.telephony.abandonRate >= 15
                        ? "critical"
                        : live.telephony.abandonRate >= 10
                          ? "warning"
                          : "good",
                  },
                ]}
              />

              {/* 6 KPIs em Tempo Real Explicáveis */}
              <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <KpiCard
                  title="Clientes na Fila"
                  value={live.telephony.waiting}
                  unit="esperando"
                  status={
                    live.telephony.waiting >= 3
                      ? "critical"
                      : live.telephony.waiting > 0
                        ? "warning"
                        : "good"
                  }
                  statusLabel={
                    live.telephony.waiting === 0
                      ? "Fila livre"
                      : live.telephony.waiting >= 3
                        ? "Fila cheia"
                        : "Em espera"
                  }
                  icon={<PhoneIncoming className="h-4 w-4" />}
                  summary={`Maior espera atual: ${formatSecAsMmSs(live.metrics.maxCurrentQueueSeconds)}. Pico de hoje: ${live.metrics.peakQueueToday}.`}
                  helpWhat="Quantos clientes estão tocando/aguardando atendimento na fila neste exato instante."
                  helpFormula="Leitura ao vivo do painel da TV Workdesk (atualizada a cada 30s)."
                  helpTarget="Ideal manter em 0 ou 1 cliente por menos de 1 minuto."
                />

                <KpiCard
                  title="Em Ligação Agora"
                  value={live.telephony.talking}
                  unit="chamadas"
                  status="info"
                  statusLabel="Atendendo"
                  icon={<Headphones className="h-4 w-4" />}
                  summary={`${live.telephony.active} linha(s) ativa(s) no momento (incluindo URA/chamando).`}
                  helpWhat="Quantidade de operadores falando com clientes ao vivo neste momento."
                  helpFormula="Total de ramais com status 'em atendimento' na TV Workdesk."
                  helpTarget="Se a fila subir e poucos estiverem falando, verifique quem está em pausa ou offline."
                />

                <KpiCard
                  title="Ligações Atendidas Hoje"
                  value={live.telephony.answered}
                  unit={`/ ${live.telephony.received}`}
                  status={
                    live.telephony.received > 0 &&
                    live.telephony.answered / live.telephony.received >= 0.9
                      ? "good"
                      : "info"
                  }
                  statusLabel={
                    live.telephony.received > 0
                      ? `${Math.round((live.telephony.answered / live.telephony.received) * 100)}% atend.`
                      : "Sem chamadas"
                  }
                  icon={<PhoneCall className="h-4 w-4" />}
                  progressPct={
                    live.telephony.received > 0
                      ? (live.telephony.answered / live.telephony.received) * 100
                      : 0
                  }
                  summary={`De ${live.telephony.received} recebidas hoje, ${live.telephony.answered} falaram com um operador.`}
                  helpWhat="Taxa de ligações recebidas que foram efetivamente atendidas pela equipe hoje."
                  helpFormula="(Atendidas hoje ÷ Recebidas hoje) × 100."
                  helpTarget="Meta saudável: atender 90% ou mais das ligações."
                />

                <KpiCard
                  title="Desistências Hoje"
                  value={`${live.telephony.abandonRate.toFixed(1)}%`}
                  status={
                    live.telephony.abandonRate >= 15
                      ? "critical"
                      : live.telephony.abandonRate >= 10
                        ? "warning"
                        : "good"
                  }
                  statusLabel={
                    live.telephony.abandonRate >= 15
                      ? "Crítico"
                      : live.telephony.abandonRate >= 10
                        ? "Atenção"
                        : "Dentro da meta"
                  }
                  icon={<PhoneMissed className="h-4 w-4" />}
                  summary={`${live.telephony.abandoned} cliente(s) desligaram antes de ser atendidos hoje.`}
                  helpWhat="Percentual de chamadas que caíram ou foram desligadas pelo cliente enquanto esperava."
                  helpFormula="(Abandonadas hoje ÷ Recebidas hoje) × 100."
                  helpTarget="Meta: até 10%. Acima de 15% indica falta de gente no horário."
                />

                <KpiCard
                  title="Tempo Médio (TMA)"
                  value={formatSecAsMmSs(live.telephony.averageTalkSeconds)}
                  status={
                    live.telephony.averageTalkSeconds >
                    live.telephony.overdueAfterMinutes * 60
                      ? "warning"
                      : "neutral"
                  }
                  statusLabel={`Alerta ${live.telephony.overdueAfterMinutes}m`}
                  icon={<Clock className="h-4 w-4" />}
                  summary={`Espera média na fila (TME): ${formatSecAsMmSs(live.telephony.averageQueueSeconds)}.`}
                  helpWhat="TMA é quanto tempo dura uma ligação em média; TME é quanto tempo o cliente espera até ser atendido."
                  helpFormula="Média acumulada de hoje enviada pela TV Workdesk."
                  helpTarget="TMA até 10:00 (setor) e TME ideal abaixo de 01:00."
                />

                <KpiCard
                  title="Equipe Online"
                  value={live.metrics.onlineCount}
                  unit="operadores"
                  status={live.metrics.freeCount === 0 && live.telephony.waiting > 0 ? "warning" : "good"}
                  statusLabel={`${live.metrics.freeCount} livre(s)`}
                  icon={<Activity className="h-4 w-4" />}
                  summary={`${live.metrics.pausedCount} em pausa agora · ${live.metrics.offlineCount} offline/fora.`}
                  helpWhat="Quantos operadores estão logados no telefone neste momento, divididos entre livres, falando e em pausa."
                  helpFormula="Contagem ao vivo dos ramais online na TV Workdesk."
                  helpTarget="Evitar vários operadores em pausa ao mesmo tempo nos horários de pico."
                />
              </section>

              {/* Grade Ao Vivo dos Operadores + Curva Hora a Hora de Hoje */}
              <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                {/* Operadores Ao Vivo */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Users className="h-4 w-4 text-navy-900" />
                        Operadores na Central Agora ({sortedLiveOperators.length})
                      </h4>
                      <p className="text-xs text-slate-500">
                        Status instantâneo, ligações atendidas hoje, TMA, pausas tiradas e
                        alertas acima de {live.telephony.overdueAfterMinutes} min.
                      </p>
                    </div>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-600">
                      Atualizado:{" "}
                      {new Date(live.generatedAt).toLocaleTimeString("pt-BR", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[560px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-3 py-2.5">Operador</th>
                          <th className="px-2 py-2.5">Status</th>
                          <th className="px-2 py-2.5 text-right">Atendidas</th>
                          <th className="px-2 py-2.5 text-right">TMA Hoje</th>
                          <th className="px-2 py-2.5 text-center">Pausas Hoje</th>
                          <th className="px-3 py-2.5 text-right">
                            Estouradas (&gt;{live.telephony.overdueAfterMinutes}m)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sortedLiveOperators.map((op) => {
                          const st = getStatusMeta(op.status);
                          const overTma =
                            op.averageTalkSeconds !== null &&
                            op.averageTalkSeconds > settings.tmaMinutes * 60 + 60;
                          return (
                            <tr
                              key={op.normalizedKey + op.name}
                              className={`hover:bg-slate-50/80 ${
                                op.overdue > 0 ? "bg-rose-50/40" : ""
                              }`}
                            >
                              <td className="px-3 py-2.5 font-bold text-slate-900">
                                {op.name}
                              </td>
                              <td className="px-2 py-2.5">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.badge}`}
                                >
                                  <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                                  {st.label}
                                </span>
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono font-bold text-navy-900">
                                {op.answered}
                              </td>
                              <td
                                className={`px-2 py-2.5 text-right font-mono font-semibold ${
                                  overTma ? "text-rose-700" : "text-slate-700"
                                }`}
                              >
                                {op.averageTalkSeconds !== null
                                  ? formatSecAsMmSs(op.averageTalkSeconds)
                                  : "—"}
                              </td>
                              <td className="px-2 py-2.5 text-center font-mono">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                                    op.pausesToday > 3
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {op.pausesToday}/3
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {op.overdue > 0 ? (
                                  <span className="rounded-md bg-rose-100 px-2 py-0.5 font-bold text-rose-700">
                                    {op.overdue}
                                  </span>
                                ) : (
                                  <span className="text-emerald-600">0</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Volume Hora a Hora de Hoje (07h–23h) */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <BarChart3 className="h-4 w-4 text-navy-900" />
                        Movimento Hora a Hora Hoje (07h–23h)
                      </h4>
                      <p className="text-xs text-slate-500">
                        Volume captado ao vivo diretamente do painel TV Workdesk.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex h-52 items-end gap-1 border-b border-slate-200 pb-1">
                    {liveHourlyWindow.map((slot) => {
                      const pct = Math.min(100, (slot.count / liveHourlyMax) * 100);
                      return (
                        <div
                          key={slot.hour}
                          className="flex h-full flex-1 flex-col items-center justify-end"
                          title={`${String(slot.hour).padStart(2, "0")}h: ${slot.count} atendimentos`}
                        >
                          <span className="mb-1 font-mono text-[10px] font-bold text-navy-900">
                            {slot.count > 0 ? slot.count : ""}
                          </span>
                          <div className="flex h-[82%] w-full max-w-[22px] flex-col justify-end overflow-hidden rounded-t bg-slate-100">
                            <div
                              style={{ height: `${pct}%` }}
                              className="w-full rounded-t bg-navy-900 transition-all"
                            />
                          </div>
                          <span className="mt-1 font-mono text-[9px] font-semibold text-slate-500">
                            {String(slot.hour).padStart(2, "0")}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>
                      Tickets hoje:{" "}
                      <strong className="font-mono text-slate-900">
                        {live.metrics.ticketsToday}
                      </strong>{" "}
                      · Fechados:{" "}
                      <strong className="font-mono text-emerald-700">
                        {live.metrics.closedToday}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSubView("optimizer")}
                      className="font-bold text-navy-900 hover:underline"
                    >
                      Otimizar Entradas &amp; Pausas →
                    </button>
                  </div>
                </div>
              </section>
            </>
          ) : null}
        </div>
      )}

      {/* ================= SUB-ABA 2: HISTÓRICO & RELATÓRIOS (WORKDESK) ================= */}
      {subView === "history" && (
        <div className="space-y-5">
          {/* Filtros de Período + Exportação Excel */}
          <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-500">Período:</span>
              <button
                type="button"
                onClick={() => applyDatePreset("all")}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  !dateFrom && !dateTo
                    ? "bg-navy-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Todo Histórico
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("7d")}
                className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-200"
              >
                Últimos 7 dias
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("30d")}
                className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-200"
              >
                Últimos 30 dias
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("month")}
                className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-200"
              >
                Este Mês
              </button>

              <div className="ml-1 flex items-center gap-1">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-700"
                />
                <span className="text-slate-400">até</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchHistory()}
                disabled={historyLoading}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${historyLoading ? "animate-spin" : ""}`}
                />
                Atualizar
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadWorkdeskExcel()}
                disabled={exportingExcel || !historyData || historyData.daysCount === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1a472a] to-[#236139] px-3.5 py-1.5 text-xs font-bold text-amber-50 shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {exportingExcel ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5 text-amber-200" />
                )}
                Exportar Relatório Excel (.xlsx)
              </button>
            </div>
          </section>

          {historyError && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {historyError}
            </div>
          )}

          {historyLoading && !historyData ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-14 text-sm font-semibold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-navy-800" />
              Carregando histórico gravado no Supabase...
            </div>
          ) : !historyData || historyData.daysCount === 0 ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-6 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
              <h4 className="mt-3 text-sm font-extrabold text-slate-900">
                Captura Automática Configurada e Ativa no Supabase!
              </h4>
              <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600">
                Os dados da TV Workdesk são gravados automaticamente{" "}
                <strong>somente de Segunda a Sexta-feira, das 07:00 às 23:59 (Brasília)</strong>,
                a cada 15 minutos + fechamento final às 23:59. Assim que iniciar o próximo
                dia útil, cada dia ficará registrado aqui para você consultar e exportar em
                Excel quando quiser.
              </p>
              <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2 font-mono text-xs font-bold text-emerald-800">
                <Database className="h-4 w-4" />
                Regra ativa: {historyData?.captureRule || "Seg–Sex · 07:00 às 23:59 (Brasília)"}
              </div>
            </div>
          ) : (
            <>
              {/* 5 KPIs Consolidados do Período */}
              <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Atendidas ({historyData.daysCount}d)
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
                    {historyData.kpis.totalAnswered.toLocaleString("pt-BR")}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Média:{" "}
                    <strong className="font-mono text-slate-800">
                      {historyData.kpis.avgDailyAnswered.toFixed(1)}/dia
                    </strong>
                  </p>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                    Abandonadas
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-rose-700">
                    {historyData.kpis.abandonRate.toFixed(1)}%
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Total:{" "}
                    <strong className="font-mono text-rose-700">
                      {historyData.kpis.totalAbandoned.toLocaleString("pt-BR")} lig.
                    </strong>
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    TMA Médio
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900">
                    {formatSecAsMmSs(historyData.kpis.avgTalkSec)}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    TME fila:{" "}
                    <strong className="font-mono">
                      {formatSecAsMmSs(historyData.kpis.avgQueueSec)}
                    </strong>
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Pico Máx. Fila
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-amber-700">
                    {historyData.kpis.maxPeakQueue}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Maior espera:{" "}
                    <strong className="font-mono">
                      {formatSecAsMmSs(historyData.kpis.maxQueueSec)}
                    </strong>
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Tickets / Chat
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-700">
                    {historyData.kpis.totalClosed.toLocaleString("pt-BR")}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    de {historyData.kpis.totalTickets.toLocaleString("pt-BR")} recebidos
                  </p>
                </div>
              </section>

              {/* Curva Hora a Hora Consolidada (07h–23h) */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Curva Média Hora a Hora (Seg–Sex · 07h às 23h)
                    </h4>
                    <p className="text-xs text-slate-500">
                      Média real acumulada dos {historyData.daysCount} dia(s) úteis gravados
                      pelo painel Workdesk.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const wdDemand: Record<number, number> = { ...settings.hourlyDemand };
                      for (const hb of historyData.hourlyAvg) {
                        if (hb.hour >= 7 && hb.hour <= 19) {
                          wdDemand[hb.hour] = Math.round(hb.avgCount);
                        }
                      }
                      onApplyRealDemandToSchedule(wdDemand, settings.saturdayHourlyDemand);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Aplicar Curva na Escala
                  </button>
                </div>

                <div className="mt-4 flex h-44 items-end gap-1.5 border-b border-slate-200 pb-1">
                  {historyData.hourlyAvg.map((hb) => {
                    const pct = Math.min(100, (hb.avgCount / historyHourlyMax) * 100);
                    return (
                      <div
                        key={hb.hour}
                        className="flex h-full flex-1 flex-col items-center justify-end"
                        title={`${hb.label} · Média: ${hb.avgCount.toFixed(1)} | Máx: ${hb.maxCount} | Total: ${hb.totalCount}`}
                      >
                        <span className="mb-1 font-mono text-[10px] font-bold text-navy-900">
                          {hb.avgCount > 0 ? hb.avgCount.toFixed(0) : ""}
                        </span>
                        <div className="flex h-[82%] w-full max-w-[28px] flex-col justify-end overflow-hidden rounded-t bg-slate-100">
                          <div
                            style={{ height: `${pct}%` }}
                            className="w-full rounded-t bg-navy-900"
                          />
                        </div>
                        <span className="mt-1 font-mono text-[10px] font-semibold text-slate-600">
                          {hb.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Fechamento Diário + Ranking por Operador */}
              <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                {/* Tabela Diária */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-7">
                  <h4 className="text-sm font-bold text-slate-900">
                    Histórico Diário Gravado (Clique no dia para ver amostras 15 min)
                  </h4>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[540px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-3 py-2">Data</th>
                          <th className="px-2 py-2 text-right">Receb.</th>
                          <th className="px-2 py-2 text-right">Atend.</th>
                          <th className="px-2 py-2 text-right">Aband.</th>
                          <th className="px-2 py-2 text-right">TMA</th>
                          <th className="px-2 py-2 text-center">Pico Fila</th>
                          <th className="px-3 py-2 text-right">Capturas</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {[...historyData.daily].reverse().map((d) => {
                          const isSelected = historyData.intradayDate === d.snapshotDate;
                          return (
                            <tr
                              key={d.snapshotDate}
                              onClick={() => setSelectedSampleDate(d.snapshotDate)}
                              className={`cursor-pointer transition hover:bg-slate-50 ${
                                isSelected ? "bg-navy-50/70" : ""
                              }`}
                            >
                              <td className="px-3 py-2 font-mono font-bold text-slate-900">
                                {d.dayMonth}{" "}
                                <span className="font-sans text-[11px] font-medium text-slate-500">
                                  ({d.weekdayLabel})
                                </span>
                              </td>
                              <td className="px-2 py-2 text-right font-mono text-slate-700">
                                {d.received}
                              </td>
                              <td className="px-2 py-2 text-right font-mono font-bold text-navy-900">
                                {d.answered}
                              </td>
                              <td className="px-2 py-2 text-right font-mono text-rose-700">
                                {d.abandoned} ({d.abandonRate.toFixed(0)}%)
                              </td>
                              <td className="px-2 py-2 text-right font-mono text-slate-700">
                                {formatSecAsMmSs(d.avgTalkSec)}
                              </td>
                              <td className="px-2 py-2 text-center font-mono font-bold text-amber-700">
                                {d.peakQueue}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-slate-500">
                                {d.samplesCount}x
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Ranking Operadores */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
                  <h4 className="text-sm font-bold text-slate-900">
                    Produção Consolidada por Operador
                  </h4>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-2.5 py-2">Operador</th>
                          <th className="px-2 py-2 text-right">Atend.</th>
                          <th className="px-2 py-2 text-right">Lig./Dia</th>
                          <th className="px-2 py-2 text-right">TMA</th>
                          <th className="px-2.5 py-2 text-right">&gt;9m</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {historyData.operators.map((op) => (
                          <tr key={op.operatorKey} className="hover:bg-slate-50">
                            <td className="px-2.5 py-2 font-semibold text-slate-900">
                              {op.operatorName}
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-bold text-navy-900">
                              {op.totalAnswered}
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-slate-700">
                              {op.avgAnsweredPerDay.toFixed(1)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-slate-700">
                              {formatSecAsMmSs(op.avgTalkSec)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono">
                              {op.totalOverdue > 0 ? (
                                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-700">
                                  {op.totalOverdue}
                                </span>
                              ) : (
                                <span className="text-emerald-600">0</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* Linha Intraday (Amostras 15 min do dia selecionado) */}
              {historyData.intradaySamples.length > 0 && (
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h4 className="text-sm font-bold text-slate-900">
                    Linha do Tempo Intraday (Amostras a cada 15 min — {historyData.intradayDate})
                  </h4>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-3 py-2">Hora (BRT)</th>
                          <th className="px-2 py-2 text-center">Fila</th>
                          <th className="px-2 py-2 text-center">Falando</th>
                          <th className="px-2 py-2 text-center">Online / Pausa</th>
                          <th className="px-2 py-2 text-right">Atend. Acum.</th>
                          <th className="px-3 py-2 text-right">Aband. Acum.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {historyData.intradaySamples.map((s) => (
                          <tr key={s.capturedAt} className="hover:bg-slate-50">
                            <td className="px-3 py-1.5 font-mono font-bold text-slate-800">
                              {s.timeLabel}
                            </td>
                            <td className="px-2 py-1.5 text-center font-mono font-bold text-rose-700">
                              {s.waitingCalls}
                            </td>
                            <td className="px-2 py-1.5 text-center font-mono text-emerald-700">
                              {s.talkingCalls}
                            </td>
                            <td className="px-2 py-1.5 text-center font-mono text-slate-600">
                              {s.onlineCount} / {s.pausedCount}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono font-semibold text-navy-900">
                              {s.answeredCum}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono text-rose-600">
                              {s.abandonedCum}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= SUB-ABA 3: OTIMIZADOR (ENTRADAS, SAÍDAS & PAUSAS NR-17) ================= */}
      {subView === "optimizer" && optimizationPlan && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#171127] via-[#1f1635] to-[#171127] p-5 text-amber-50 shadow-sm">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-base font-extrabold text-amber-100">
                  <Wand2 className="h-4 w-4 text-amber-300" />
                  Otimizador Automático de Entradas, Saídas &amp; Pausas 10-20-10
                </h3>
                <p className="mt-1 text-xs text-amber-200/80">
                  Respeita <strong>NR-17</strong> (pausas 10-20-10 fora da 1ª e da última hora),{" "}
                  <strong>zero choque de pausas</strong> no dia,{" "}
                  <strong>Fábio, Nanda e Marlisson</strong> no fechamento às 19:00 e{" "}
                  <strong>Maria Fernanda até no máx. 18:20</strong> (faculdade).
                </p>
              </div>

              {onApplyOptimizationAll && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={applyingOptimization}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Aplicar somente as pausas 10-20-10 NR-17 sem choque para toda a equipe (mantendo os horários atuais de entrada/saída)?"
                        )
                      ) {
                        void onApplyOptimizationAll("pauses_only");
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-600 disabled:opacity-60"
                  >
                    {applyingOptimization ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Coffee className="h-3.5 w-3.5" />
                    )}
                    Aplicar Pausas Anti-Pico (Todos)
                  </button>

                  <button
                    type="button"
                    disabled={applyingOptimization}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Aplicar os novos horários de entrada/saída + pausas NR-17 Seg–Sex para os ${optimizationPlan.items.length} operadores de voz?`
                        )
                      ) {
                        void onApplyOptimizationAll("shifts_and_pauses");
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-[#171127] shadow-sm transition hover:bg-amber-300 disabled:opacity-60"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Aplicar Entradas + Pausas (Seg–Sex)
                  </button>

                  <button
                    type="button"
                    disabled={applyingOptimization}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Aplicar a otimização de Sábado (2 aberturas às 07:00, restante às 08:00 e pausas escalonadas)?"
                        )
                      ) {
                        void onApplyOptimizationAll("saturday_only");
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/40 bg-white/10 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-white/20 disabled:opacity-60"
                  >
                    Otimizar Sábados
                  </button>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.06] p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200/70">
                  Horas com Déficit (Erlang-C)
                </span>
                <div className="mt-1 flex items-center gap-2 font-mono text-xl font-extrabold">
                  <span className="text-rose-300">
                    {optimizationPlan.metrics.currentDeficitHours}h
                  </span>
                  <ArrowRight className="h-4 w-4 text-amber-300" />
                  <span className="text-emerald-300">
                    {optimizationPlan.metrics.suggestedDeficitHours}h
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-amber-200/75">
                  {optimizationPlan.changedShiftsCount} ajuste(s) sugerido(s) de entrada/saída
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.06] p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200/70">
                  Choque de Pausas (Dia Todo)
                </span>
                <div className="mt-1 flex items-center gap-2 font-mono text-xl font-extrabold">
                  <span className="text-rose-300">
                    {optimizationPlan.metrics.currentOverlapMinutesAllDay}m
                  </span>
                  <ArrowRight className="h-4 w-4 text-amber-300" />
                  <span className="text-emerald-300">
                    {optimizationPlan.metrics.suggestedOverlapMinutesAllDay}m
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-amber-200/75">
                  Máx. simultâneo: {optimizationPlan.metrics.currentMaxSimultaneousAllDay} →{" "}
                  <strong>{optimizationPlan.metrics.suggestedMaxSimultaneousAllDay} op.</strong>{" "}
                  {optimizationPlan.metrics.nr17Compliant ? "· NR-17 OK ✓" : ""}
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.06] p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200/70">
                  Pausas Simultâneas no Pico
                </span>
                <div className="mt-1 flex items-center gap-2 font-mono text-xl font-extrabold">
                  <span className="text-rose-300">
                    {optimizationPlan.metrics.currentPeakMaxSimultaneousPauses} op.
                  </span>
                  <ArrowRight className="h-4 w-4 text-amber-300" />
                  <span className="text-emerald-300">
                    {optimizationPlan.metrics.suggestedPeakMaxSimultaneousPauses} op.
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-amber-200/75">
                  NR-17 estrita (fora da 1ª e última hora da jornada)
                </p>
              </div>

              <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 p-3">
                <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                  <Utensils className="h-3 w-3" />
                  Almoço Ideal da Gestão
                </span>
                <div className="mt-1 font-mono text-base font-extrabold text-white">
                  {optimizationPlan.lunchSuggestion.best1hRange} (1h)
                </div>
                <p className="mt-0.5 text-[11px] text-emerald-100/90">
                  Janela 2h: <strong>{optimizationPlan.lunchSuggestion.best2hRange}</strong> ·
                  Abandono {optimizationPlan.lunchSuggestion.avgAbandonInWindow.toFixed(1)}%
                </p>
              </div>
            </div>
          </section>

          {/* Tabela Comparativa Hora a Hora */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <BarChart3 className="h-4 w-4 text-navy-900" />
              Simulação Hora a Hora — Cobertura &amp; Pausas (Antes vs. Sugestão)
            </h4>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">Hora</th>
                    <th className="px-3 py-2.5 text-right">Demanda Real</th>
                    <th className="px-3 py-2.5 text-right">Abandono</th>
                    <th className="px-3 py-2.5 text-center">Meta Erlang-C</th>
                    <th className="px-3 py-2.5 text-center">Ativos Atual</th>
                    <th className="px-3 py-2.5 text-center">Ativos Sugerido</th>
                    <th className="px-3 py-2.5 text-center">Pausas (Antes → Depois)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {optimizationPlan.hourlyComparison
                    .filter((p) => p.hour <= 18)
                    .map((p) => {
                      const improved = p.suggestedAgentsOnline > p.currentAgentsOnline + 0.1;
                      const stillDeficit =
                        p.erlangTarget > 0 && p.suggestedAgentsOnline + 0.45 < p.erlangTarget;
                      return (
                        <tr
                          key={p.hour}
                          className={p.isPeakHour ? "bg-rose-50/35" : "hover:bg-slate-50"}
                        >
                          <td className="px-3 py-2 font-mono font-bold text-slate-900">
                            <span className="inline-flex items-center gap-1.5">
                              {p.label}
                              {p.isPeakHour && (
                                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-700">
                                  Pico
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">
                            {p.realDemand.toFixed(1)} lig/h
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            <span
                              className={`rounded px-1.5 py-0.5 font-bold ${
                                p.realAbandonRate >= 17
                                  ? "bg-rose-100 text-rose-700"
                                  : p.realAbandonRate < 7
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "text-slate-600"
                              }`}
                            >
                              {p.realAbandonRate.toFixed(1)}%
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center font-mono font-bold text-navy-900">
                            {p.erlangTarget} op.
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-slate-600">
                            {p.currentAgentsOnline.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 text-center font-mono font-bold">
                            <span
                              className={`rounded-md px-2 py-0.5 ${
                                stillDeficit
                                  ? "bg-amber-100 text-amber-800"
                                  : improved
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "text-slate-800"
                              }`}
                            >
                              {p.suggestedAgentsOnline.toFixed(1)}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center font-mono">
                            <span className="text-slate-500">{p.currentPausesInHour}</span>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span
                              className={`font-bold ${
                                p.suggestedPausesInHour < p.currentPausesInHour
                                  ? "text-emerald-700"
                                  : "text-slate-700"
                              }`}
                            >
                              {p.suggestedPausesInHour}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Tabela Individual por Operador */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Users className="h-4 w-4 text-navy-900" />
              Sugestão Individual — Entrada, Saída &amp; Pausas 10-20-10 ({optimizationPlan.items.length} operadores)
            </h4>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">Operador</th>
                    <th className="px-2 py-2.5">Seg–Sex (Atual → Sugerido)</th>
                    <th className="px-2 py-2.5">Sábado</th>
                    <th className="px-2 py-2.5">Pausas NR-17 Sugeridas</th>
                    <th className="px-2 py-2.5">Motivo da Central</th>
                    <th className="px-3 py-2.5 text-right">Aplicar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {optimizationPlan.items.map((item) => {
                    const isBusy =
                      applyingSingleId === item.agentId || applyingOptimization;
                    return (
                      <tr
                        key={item.agentId}
                        className={`hover:bg-slate-50/80 ${
                          item.changedWeekday ? "bg-amber-50/30" : ""
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-slate-900">{item.agentName}</p>
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px] font-medium capitalize text-slate-500">
                              {item.period}
                            </span>
                            {item.constraintTag && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                                {item.constraintTag}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 font-mono">
                          {item.changedWeekday ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-400 line-through">
                                {item.currentStart}–{item.currentEnd}
                              </span>
                              <ArrowRight className="h-3 w-3 text-amber-600" />
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                                {item.suggestedStart}–{item.suggestedEnd}
                              </span>
                            </div>
                          ) : (
                            <span className="font-semibold text-emerald-700">
                              {item.currentStart}–{item.currentEnd} (ok)
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[11px]">
                          {item.changedSaturday ? (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-800">
                              {item.currentSatStart} → {item.suggestedSatStart}–{item.suggestedSatEnd}
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              {item.currentSatStart}–{item.currentSatEnd}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[11px] text-sky-800">
                          {formatPauseBlocksSummary(
                            item.changedWeekday ? item.suggestedStart : item.currentStart,
                            item.changedWeekday
                              ? item.suggestedPausesForNewShift
                              : item.suggestedPausesForCurrentShift
                          )}
                        </td>
                        <td className="max-w-[240px] px-2 py-2.5 text-[11px] leading-snug text-slate-600">
                          {item.reason}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {onApplyOptimizationSingle && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  setApplyingSingleId(item.agentId);
                                  try {
                                    await onApplyOptimizationSingle(
                                      item.agentId,
                                      "pauses_only"
                                    );
                                  } finally {
                                    setApplyingSingleId(null);
                                  }
                                }}
                                className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                Pausas
                              </button>
                              {item.changedWeekday && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setApplyingSingleId(item.agentId);
                                    try {
                                      await onApplyOptimizationSingle(
                                        item.agentId,
                                        "shift_and_pauses"
                                      );
                                    } finally {
                                      setApplyingSingleId(null);
                                    }
                                  }}
                                  className="rounded-lg bg-navy-900 px-2 py-1 text-[11px] font-bold text-white hover:bg-navy-800 disabled:opacity-50"
                                >
                                  Turno+Pausas
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ================= SUB-ABA 4: PREVISÃO & BASE HISTÓRICA ================= */}
      {subView === "forecast" && telephonyBaseData && (
        <div className="space-y-4">
          <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Média Histórica Base (Seg–Sex)
              </span>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900">
                {telephonyBaseData.forecast.historicalAvgWeekdayTotal.toFixed(0)} lig./dia
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Referência histórica acumulada para dimensionamento da escala
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Ritmo Recente
              </span>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
                {telephonyBaseData.forecast.recentAvgWeekdayTotal.toFixed(0)} lig./dia
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Atualiza automaticamente conforme o histórico Workdesk acumula
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Tendência Projetada
              </span>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-700">
                {telephonyBaseData.forecast.trendMultiplier >= 1 ? "+" : ""}
                {((telephonyBaseData.forecast.trendMultiplier - 1) * 100).toFixed(1)}%
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Base 55% dia da semana + 45% tendência recente
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Calendar className="h-4 w-4 text-navy-900" />
              Previsão para os Próximos 7 Dias Operacionais
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Headcount em voz recomendado para TMA {settings.tmaMinutes} min e ocupação
              sustentável.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
              {telephonyBaseData.forecast.days.map((f) => (
                <div
                  key={f.date}
                  className={`rounded-2xl border p-3.5 ${
                    f.riskLevel === "alto"
                      ? "border-rose-200 bg-rose-50/40"
                      : f.riskLevel === "medio"
                        ? "border-amber-200 bg-amber-50/40"
                        : "border-emerald-200 bg-emerald-50/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      {f.weekdayLabel} {f.dayMonth}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        f.riskLevel === "alto"
                          ? "bg-rose-100 text-rose-700"
                          : f.riskLevel === "medio"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {f.riskLevel}
                    </span>
                  </div>
                  <div className="mt-2.5 font-mono text-2xl font-extrabold text-navy-900">
                    {f.trendTotal}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    lig. previstas (base {f.baselineTotal})
                  </div>
                  <div className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pico {f.peakHourLabel}:</span>
                      <strong className="font-mono text-slate-800">
                        ~{f.peakHourCalls}/h
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Ideal em voz:</span>
                      <strong className="font-mono text-navy-900">
                        {f.recommendedVoiceAgents} op.
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
