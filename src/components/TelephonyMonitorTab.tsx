"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  PhoneCall,
  PhoneMissed,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Utensils,
  Wand2,
} from "lucide-react";
import { formatBrDate } from "@/lib/scheduleEngine";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";
import {
  formatPauseBlocksSummary,
  type ScheduleOptimizationPlan,
} from "@/lib/scheduleOptimizer";
import type { AnalyticsSettings } from "@/types/schedule";
import type { TelephonyAnalyticsResponse } from "@/types/telephony";

export type TelephonySubView =
  | "overview"
  | "optimizer"
  | "agents"
  | "forecast"
  | "imports";

interface TelephonyMonitorTabProps {
  isManager: boolean;
  settings: AnalyticsSettings;
  initialSubView?: TelephonySubView;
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
  onDataMutated?: () => void;
  onToast: (message: string) => void;
}

export function TelephonyMonitorTab({
  isManager,
  settings,
  initialSubView = "overview",
  optimizationPlan,
  applyingOptimization = false,
  onApplyRealDemandToSchedule,
  onApplyOptimizationAll,
  onApplyOptimizationSingle,
  onDataMutated,
  onToast,
}: TelephonyMonitorTabProps) {
  const [data, setData] = useState<TelephonyAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [subView, setSubView] = useState<TelephonySubView>(initialSubView);
  const [applyingSingleId, setApplyingSingleId] = useState<string | null>(null);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  // Filtros
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [queueFilter, setQueueFilter] = useState<string>("ALL");
  const [ignoreShortLt10, setIgnoreShortLt10] = useState<boolean>(true);
  const [hourlyMode, setHourlyMode] = useState<"weekdays" | "saturdays">("weekdays");
  const [showOtherAgents, setShowOtherAgents] = useState<boolean>(false);

  // Upload
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadCallType, setUploadCallType] = useState<"auto" | "answered" | "abandoned">("auto");
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [deletingImportId, setDeletingImportId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set("from", dateFrom);
      if (dateTo) qs.set("to", dateTo);
      if (queueFilter && queueFilter !== "ALL") qs.set("queue", queueFilter);
      qs.set("minSec", ignoreShortLt10 ? "10" : "0");

      const res = await fetch(`/api/telephony?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || "Falha ao carregar dados de telefonia.");
      } else {
        setData(json as TelephonyAnalyticsResponse);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro de rede ao consultar telefonia."
      );
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, queueFilter, ignoreShortLt10]);

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.size > 0);
    if (files.length === 0) return;

    setUploading(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.set("callType", uploadCallType);
      for (const f of files) {
        fd.append("files", f);
      }
      const res = await fetch("/api/telephony/import", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || "Erro ao importar relatório.");
        onToast(json?.error || "Erro ao importar relatório.");
      } else {
        onToast(
          `Importado! ${json.validRowsGe10.toLocaleString("pt-BR")} chamadas válidas (≥10s) · ${json.shortRowsLt10} curtas (<10s) filtradas.`
        );
        await fetchAnalytics();
        onDataMutated?.();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha no upload.";
      setErrorMsg(msg);
      onToast(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDeleteImport = async (importId: string, fileName: string) => {
    if (
      !window.confirm(
        `Remover o lote "${fileName}" e todas as chamadas vinculadas a essa importação?`
      )
    ) {
      return;
    }
    setDeletingImportId(importId);
    try {
      const res = await fetch(`/api/telephony?importId=${encodeURIComponent(importId)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        onToast(json?.error || "Erro ao remover importação.");
      } else {
        onToast(`Importação "${fileName}" removida.`);
        await fetchAnalytics();
        onDataMutated?.();
      }
    } finally {
      setDeletingImportId(null);
    }
  };

  const applyPreset = (preset: "all" | "nov" | "dec" | "last7") => {
    if (preset === "all") {
      setDateFrom("");
      setDateTo("");
      return;
    }
    if (preset === "nov") {
      setDateFrom("2026-11-01");
      setDateTo("2026-11-30");
      return;
    }
    if (preset === "dec") {
      setDateFrom("2026-12-01");
      setDateTo(data?.availableTo || "2026-12-31");
      return;
    }
    if (preset === "last7") {
      const end = data?.availableTo || "2026-12-16";
      const [y, m, d] = end.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d - 6));
      const start = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
      setDateFrom(start);
      setDateTo(end);
    }
  };

  const hourlySlots = useMemo(() => {
    if (!data) return [];
    return hourlyMode === "weekdays" ? data.hourlyWeekdays : data.hourlySaturdays;
  }, [data, hourlyMode]);

  const hourlyMax = useMemo(() => {
    let m = 10;
    for (const h of hourlySlots) {
      m = Math.max(m, h.totalAvg, h.p85Total);
    }
    return Math.ceil(m / 5) * 5;
  }, [hourlySlots]);

  const dailyMax = useMemo(() => {
    if (!data) return 100;
    let m = 50;
    for (const d of data.daily) m = Math.max(m, d.total);
    return Math.ceil(m / 20) * 20;
  }, [data]);

  const filteredAgents = useMemo(() => {
    if (!data) return [];
    if (showOtherAgents) return data.agents;
    return data.agents.filter((a) => a.category === "cc_team");
  }, [data, showOtherAgents]);

  const totalExcludedShort =
    (data?.excludedShortAnswered ?? 0) + (data?.excludedShortAbandoned ?? 0);

  return (
    <div className="space-y-5">
      {/* Barra de Upload Rápido (PDF Sistema Call Center / Excel / CSV) */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) {
            void handleFilesUpload(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-4 transition ${
          dragActive
            ? "border-navy-700 bg-navy-50/70"
            : "border-slate-300 bg-white hover:border-slate-400"
        }`}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-amber-300 shadow-sm">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Alimentar Monitoramento com Relatórios (PDF, Excel ou CSV)
              </h3>
              <p className="text-xs text-slate-500">
                Arraste os PDFs diretos do <strong>Sistema Call Center</strong>{" "}
                (Atendidas e/ou Desistentes) ou planilhas <strong>.xlsx / .csv</strong>.
                Deduplicação automática por protocolo — sem duplicar datas repetidas.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={uploadCallType}
              onChange={(e) =>
                setUploadCallType(e.target.value as "auto" | "answered" | "abandoned")
              }
              title="Tipo de relatório ao importar"
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 focus:border-navy-700 focus:outline-none"
            >
              <option value="auto">Detectar automático</option>
              <option value="answered">Forçar: Atendidas</option>
              <option value="abandoned">Forçar: Desistentes</option>
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.xlsx,.xlsm,.csv,.txt"
              multiple
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesUpload(e.target.files);
                }
              }}
              className="hidden"
            />

            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800 disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {uploading ? "Processando relatório..." : "Importar PDF / Excel"}
            </button>
          </div>
        </div>
      </section>

      {/* Barra de Filtros + Regra <10s + Sub-abas */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Sub-abas */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1">
            {(
              [
                { id: "overview", label: "Visão Geral & Hora a Hora", icon: BarChart3 },
                { id: "optimizer", label: "Otimizador (Entradas & Pausas)", icon: Wand2 },
                { id: "agents", label: "Produtividade & Rejeições", icon: Users },
                { id: "forecast", label: "Previsão Futura", icon: TrendingUp },
                {
                  id: "imports",
                  label: `Importações (${data?.imports.length ?? 0})`,
                  icon: FileSpreadsheet,
                },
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

          {/* Filtro <10s + Atalhos de Período */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIgnoreShortLt10((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                ignoreShortLt10
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-amber-300 bg-amber-50 text-amber-800"
              }`}
              title="Clique para alternar entre ignorar ou incluir chamadas menores que 10 segundos"
            >
              <Filter className="h-3.5 w-3.5" />
              {ignoreShortLt10
                ? `Desconsiderando < 10s (${totalExcludedShort} filtradas)`
                : "Incluindo chamadas < 10s"}
            </button>

            <button
              type="button"
              onClick={() => void fetchAnalytics()}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Atualizar
            </button>
          </div>
        </div>

        {/* Linha de filtros de data e fila */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-500">Período:</span>
            <button
              type="button"
              onClick={() => applyPreset("all")}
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
              onClick={() => applyPreset("nov")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                dateFrom === "2026-11-01" && dateTo === "2026-11-30"
                  ? "bg-navy-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Novembro
            </button>
            <button
              type="button"
              onClick={() => applyPreset("dec")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                dateFrom === "2026-12-01"
                  ? "bg-navy-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Dezembro
            </button>
            <button
              type="button"
              onClick={() => applyPreset("last7")}
              className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-200"
            >
              Últimos 7 dias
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

          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-500">Fila:</span>
            <select
              value={queueFilter}
              onChange={(e) => setQueueFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Todas as filas</option>
              {(data?.queues ?? []).map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white py-16 text-sm font-semibold text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-navy-800" />
          Carregando indicadores da central telefônica...
        </div>
      ) : !data || data.kpis.totalCalls === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
          <PhoneCall className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-bold text-slate-800">
            Nenhuma chamada encontrada neste filtro
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Importe um PDF do Sistema Call Center ou ajuste o filtro de período acima.
          </p>
        </div>
      ) : (
        <>
          {/* ================= SUB-ABA 1: VISÃO GERAL & HORA A HORA ================= */}
          {subView === "overview" && (
            <div className="space-y-5">
              {/* 5 KPIs Executivos */}
              <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
                {/* 1. Atendidas */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Atendidas (≥{data.minDurationSec}s)
                    </span>
                    <div className="rounded-lg bg-navy-50 p-1.5 text-navy-900">
                      <PhoneCall className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-extrabold text-slate-900">
                    {data.kpis.totalAnswered.toLocaleString("pt-BR")}
                  </div>
                  <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
                    Seg–Sex:{" "}
                    <strong className="font-mono text-navy-900">
                      {data.kpis.avgWeekdayAnswered.toFixed(1)}/dia
                    </strong>{" "}
                    · Sáb:{" "}
                    <strong className="font-mono">
                      {data.kpis.avgSaturdayAnswered.toFixed(0)}
                    </strong>
                  </p>
                </div>

                {/* 2. Desistentes & Abandono */}
                <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                      Desistentes &amp; Abandono
                    </span>
                    <div className="rounded-lg bg-rose-50 p-1.5 text-rose-600">
                      <PhoneMissed className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-extrabold text-rose-700">
                      {data.kpis.abandonRate.toFixed(1)}%
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-500">
                      ({data.kpis.totalAbandoned.toLocaleString("pt-BR")} lig.)
                    </span>
                  </div>
                  <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
                    Perdidos s/ retorno:{" "}
                    <strong className="font-mono text-rose-700">
                      {data.kpis.trulyLostClientsPerDay.toFixed(1)} clientes/dia
                    </strong>
                  </p>
                </div>

                {/* 3. TMA Real vs Meta 10 min */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      TMA Real (Meta {settings.tmaMinutes}m)
                    </span>
                    <div className="rounded-lg bg-amber-50 p-1.5 text-amber-700">
                      <Clock className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      className={`font-mono text-2xl font-extrabold ${
                        data.kpis.avgTmaSec <= settings.tmaMinutes * 60 + 30
                          ? "text-emerald-700"
                          : "text-amber-700"
                      }`}
                    >
                      {formatSecAsMmSs(data.kpis.avgTmaSec)}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      med {formatSecAsMmSs(data.kpis.medianTmaSec)}
                    </span>
                  </div>
                  <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
                    Total falado:{" "}
                    <strong className="font-mono text-slate-900">
                      {data.kpis.totalTalkHours.toFixed(0)}h
                    </strong>{" "}
                    · Espera:{" "}
                    <strong className="font-mono">
                      {formatSecAsMmSs(data.kpis.avgWaitSec)}
                    </strong>
                  </p>
                </div>

                {/* 4. Ocupação Real em Voz */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Ocupação Real (Voz)
                    </span>
                    <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-700">
                      <Activity className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-extrabold text-emerald-700">
                      {data.kpis.avgVoiceOccupancyPct.toFixed(1)}%
                    </span>
                    <span className="text-[11px] text-slate-500">de 06h32</span>
                  </div>
                  <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-[11px] text-slate-600">
                    Média por operador:{" "}
                    <strong className="font-mono text-slate-900">
                      {data.kpis.avgCallsPerAgentDay.toFixed(1)} lig./dia
                    </strong>
                  </p>
                </div>

                {/* 5. Recontato & Ramais sem Atendimento */}
                <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                      Recontato &amp; Ramal
                    </span>
                    <div className="rounded-lg bg-amber-100 p-1.5 text-amber-800">
                      <ShieldAlert className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-extrabold text-amber-900">
                      {data.kpis.recontactRatePct.toFixed(1)}%
                    </span>
                    <span className="text-[11px] text-amber-800">recontato</span>
                  </div>
                  <p className="mt-1.5 border-t border-amber-200/70 pt-1.5 text-[11px] text-amber-900">
                    Tocou no ramal s/ atend.:{" "}
                    <strong className="font-mono">
                      {data.kpis.totalMissedOnRamalGe10}
                    </strong>{" "}
                    (≥10s)
                  </p>
                </div>
              </section>

              {/* Gráfico Principal: Demanda Real Hora a Hora (Atendidas + Desistentes + Erlang-C) */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                      <BarChart3 className="h-4 w-4 text-navy-900" />
                      Demanda Real Hora a Hora (Atendidas + Desistentes ≥
                      {data.minDurationSec}s)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Média real por hora com taxa de abandono e dimensionamento{" "}
                      <strong>Erlang-C</strong> (TMA 10 min · meta 80% em 60s).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => setHourlyMode("weekdays")}
                        className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                          hourlyMode === "weekdays"
                            ? "bg-navy-900 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Seg–Sex ({data.kpis.normalWeekdaysCount}d)
                      </button>
                      <button
                        type="button"
                        onClick={() => setHourlyMode("saturdays")}
                        className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                          hourlyMode === "saturdays"
                            ? "bg-navy-900 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Sábados ({data.kpis.normalSaturdaysCount} sáb)
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onApplyRealDemandToSchedule(
                          data.suggestedWeekdayDemand,
                          data.suggestedSaturdayDemand
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Aplicar Curva Real na Escala
                    </button>

                    <button
                      type="button"
                      onClick={() => setSubView("optimizer")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-navy-800"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Sugerir Entradas &amp; Pausas
                    </button>
                  </div>
                </div>

                {/* Barras Empilhadas */}
                <div className="mt-5 overflow-x-auto pb-2">
                  <div className="min-w-[760px]">
                    <div className="flex h-56 items-end gap-2 border-b border-slate-200 px-2 pb-1">
                      {hourlySlots.map((slot) => {
                        const attPct = Math.min(100, (slot.answeredAvg / hourlyMax) * 100);
                        const abdPct = Math.min(
                          100 - attPct,
                          (slot.abandonedAvg / hourlyMax) * 100
                        );
                        const p85Pct = Math.min(100, (slot.p85Total / hourlyMax) * 100);
                        const highAband = slot.abandonRate >= 18;
                        const deficitAgents =
                          slot.erlangNeededAvg > Math.round(slot.activeAgentsAvg);

                        return (
                          <div
                            key={slot.hour}
                            className="group relative flex h-full flex-1 flex-col items-center justify-end"
                            title={`${slot.label} · Atendidas: ${slot.answeredAvg.toFixed(1)} | Desistentes: ${slot.abandonedAvg.toFixed(1)} | Total: ${slot.totalAvg.toFixed(1)} (P85: ${slot.p85Total}) | Abandono: ${slot.abandonRate.toFixed(1)}% | Ativos: ${slot.activeAgentsAvg.toFixed(1)} | Erlang-C: ${slot.erlangNeededAvg} (P85: ${slot.erlangNeededP85})`}
                          >
                            {/* Badge abandono no topo */}
                            {slot.totalAvg >= 1 && (
                              <span
                                className={`mb-1 rounded px-1 py-0.5 font-mono text-[10px] font-bold ${
                                  highAband
                                    ? "bg-rose-100 text-rose-700"
                                    : slot.abandonRate >= 10
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {slot.abandonRate.toFixed(0)}%
                              </span>
                            )}

                            {/* Marcador P85 (dia forte) */}
                            {slot.p85Total > 0 && (
                              <div
                                style={{ bottom: `${p85Pct}%` }}
                                className="pointer-events-none absolute left-1 right-1 z-10 border-t-2 border-dashed border-amber-500"
                              />
                            )}

                            {/* Barra empilhada */}
                            <div className="flex w-full max-w-[44px] flex-col justify-end overflow-hidden rounded-t-lg bg-slate-100/70" style={{ height: "82%" }}>
                              <div
                                style={{ height: `${abdPct}%` }}
                                className="w-full bg-rose-500 transition-all"
                              />
                              <div
                                style={{ height: `${attPct}%` }}
                                className="w-full bg-navy-900 transition-all"
                              />
                            </div>

                            {/* Rótulos abaixo */}
                            <div className="mt-1.5 text-center">
                              <div className="font-mono text-xs font-bold text-slate-800">
                                {slot.label}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500">
                                {slot.totalAvg.toFixed(0)} lig
                              </div>
                              <div
                                className={`mt-0.5 rounded px-1 font-mono text-[10px] font-bold ${
                                  deficitAgents
                                    ? "bg-rose-50 text-rose-700"
                                    : "text-slate-500"
                                }`}
                                title="Operadores ativos na hora / Necessário Erlang-C"
                              >
                                {slot.activeAgentsAvg.toFixed(1)}/{slot.erlangNeededAvg}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <div className="flex flex-wrap items-center gap-4">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-3 w-3 rounded bg-navy-900" /> Atendidas (média/h)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-3 w-3 rounded bg-rose-500" /> Desistentes (≥{data.minDurationSec}s)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-4 border-t-2 border-dashed border-amber-500" /> Dia Forte (P85)
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-slate-500">
                          Base: Ativos / Erlang-C necessário
                        </span>
                      </div>
                      <span className="font-mono font-bold text-navy-900">
                        Total médio:{" "}
                        {hourlySlots
                          .reduce((s, h) => s + h.totalAvg, 0)
                          .toFixed(0)}{" "}
                        lig./dia
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Linha 2: Evolução Diária + Filas & Dias da Semana */}
              <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                {/* Evolução Diária */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Evolução Diária — Atendidas vs. Desistentes ({data.daily.length}{" "}
                        dias)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Passe o mouse sobre qualquer barra para ver o detalhe do dia
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto pb-2">
                    <div className="flex h-44 min-w-[620px] items-end gap-1 border-b border-slate-200 pb-1">
                      {data.daily.map((d) => {
                        const attH = (d.answered / dailyMax) * 100;
                        const abdH = (d.abandoned / dailyMax) * 100;
                        return (
                          <div
                            key={d.date}
                            className="flex h-full flex-1 flex-col items-center justify-end"
                            title={`${d.dayMonth} (${d.weekdayLabel}) · Atendidas: ${d.answered} | Desistentes: ${d.abandoned} | Total: ${d.total} | Abandono: ${d.abandonRate.toFixed(1)}% | TMA: ${formatSecAsMmSs(d.avgTmaSec)} | ${d.talkHours.toFixed(1)}h faladas`}
                          >
                            <div className="flex h-[85%] w-full max-w-[18px] flex-col justify-end overflow-hidden rounded-t bg-slate-100">
                              <div
                                style={{ height: `${abdH}%` }}
                                className="w-full bg-rose-500"
                              />
                              <div
                                style={{ height: `${attH}%` }}
                                className={`w-full ${
                                  d.isWeekendOrHoliday ? "bg-slate-400" : "bg-navy-900"
                                }`}
                              />
                            </div>
                            <span className="mt-1 origin-top-left -rotate-45 font-mono text-[9px] text-slate-500">
                              {d.dayMonth}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Por Fila + Dia da Semana */}
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Distribuição por Fila
                    </h4>
                    <div className="mt-3 space-y-2.5">
                      {data.byQueue.map((q) => (
                        <div key={q.queueName} className="text-xs">
                          <div className="flex items-center justify-between font-semibold text-slate-800">
                            <span className="truncate pr-2">{q.queueName}</span>
                            <span className="font-mono text-[11px] text-slate-600">
                              {q.total.toLocaleString("pt-BR")} ({q.sharePct.toFixed(0)}%)
                            </span>
                          </div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-navy-900"
                              style={{ width: `${Math.min(100, q.sharePct)}%` }}
                            />
                          </div>
                          <div className="mt-0.5 flex justify-between text-[10px] text-slate-500">
                            <span>
                              Atend: {q.answered} · TMA {formatSecAsMmSs(q.avgTmaSec)}
                            </span>
                            <span
                              className={
                                q.abandonRate >= 20 ? "font-bold text-rose-600" : ""
                              }
                            >
                              Aband: {q.abandoned} ({q.abandonRate.toFixed(1)}%)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Média por Dia da Semana
                    </h4>
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                      {data.byWeekday.map((w) => (
                        <div
                          key={w.weekday}
                          className="rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-2 text-center"
                        >
                          <div className="text-[11px] font-bold text-slate-700">
                            {w.label}
                          </div>
                          <div className="font-mono text-sm font-extrabold text-navy-900">
                            {w.totalAvg.toFixed(0)}
                          </div>
                          <div
                            className={`font-mono text-[10px] font-semibold ${
                              w.abandonRate >= 18 ? "text-rose-600" : "text-slate-500"
                            }`}
                          >
                            {w.abandonRate.toFixed(0)}% aband.
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ================= SUB-ABA 2: OTIMIZADOR (ENTRADAS, SAÍDAS & PAUSAS) ================= */}
          {subView === "optimizer" && optimizationPlan && (
            <div className="space-y-5">
              {/* Banner de Aplicação em 1 Clique */}
              <section className="rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#171127] via-[#1f1635] to-[#171127] p-5 text-amber-50 shadow-sm">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-extrabold text-amber-100">
                      <Wand2 className="h-4 w-4 text-amber-300" />
                      Otimizador Automático de Entradas, Saídas &amp; Pausas 10-20-10
                    </h3>
                    <p className="mt-1 text-xs text-amber-200/80">
                      Calculado diretamente sobre a curva real da Central (≥
                      {data.minDurationSec}s). Respeita <strong>NR-17</strong> (pausas 10-20-10 fora
                      da 1ª e da última hora), <strong>zero choque de pausas</strong> no dia,{" "}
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
                              "Aplicar somente as pausas 10-20-10 anti-pico para toda a equipe (mantendo os horários atuais de entrada/saída)?"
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
                              `Aplicar os novos horários de entrada/saída + pausas otimizadas Seg–Sex para os ${optimizationPlan.items.length} operadores de voz? (Isso atualizará a escala e o Excel automaticamente.)`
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

                {/* 4 KPIs ANTES -> DEPOIS */}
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

              {/* Tabela Comparativa Hora a Hora (ANTES vs DEPOIS) */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <BarChart3 className="h-4 w-4 text-navy-900" />
                  Simulação Hora a Hora — Cobertura &amp; Pausas (Antes vs. Sugestão da Central)
                </h4>
                <p className="mt-0.5 text-xs text-slate-500">
                  Operadores estimados em linha na escala 5×2 comparados à demanda real (≥
                  {data.minDurationSec}s) e à meta Erlang-C.
                </p>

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
                        <th className="px-3 py-2.5 text-center">Pausas na Hora (Antes → Depois)</th>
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

              {/* Tabela Individual: Sugestão de Entrada, Saída & Pausas por Operador */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Users className="h-4 w-4 text-navy-900" />
                  Sugestão Individual — Entrada, Saída &amp; Pausas 10-20-10 ({optimizationPlan.items.length} operadores de voz)
                </h4>
                <p className="mt-0.5 text-xs text-slate-500">
                  Você pode aplicar todos de uma vez no topo ou escolher operador por operador abaixo.
                </p>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[960px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="px-3 py-2.5">Operador</th>
                        <th className="px-2 py-2.5">Seg–Sex (Atual → Sugerido)</th>
                        <th className="px-2 py-2.5">Sábado</th>
                        <th className="px-2 py-2.5">Pausas 10-20-10 Sugeridas</th>
                        <th className="px-2 py-2.5">Motivo da Central</th>
                        <th className="px-3 py-2.5 text-right">Aplicar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {optimizationPlan.items.map((item) => {
                        const isBusy = applyingSingleId === item.agentId || applyingOptimization;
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
                                    title="Aplica apenas as pausas otimizadas mantendo o horário atual"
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
                                      title="Aplica o novo horário de entrada/saída + pausas"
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

          {/* ================= SUB-ABA 3: PRODUTIVIDADE & REJEIÇÕES ================= */}
          {subView === "agents" && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Produtividade Individual &amp; Chamadas Rejeitadas / Não Atendidas no
                    Ramal
                  </h3>
                  <p className="text-xs text-slate-500">
                    Métricas calculadas em dias úteis ativos (≥{data.minDurationSec}s).
                    Ramais duplicados (Jonas e Marlisson) já consolidados automaticamente.
                  </p>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={showOtherAgents}
                    onChange={(e) => setShowOtherAgents(e.target.checked)}
                    className="rounded accent-navy-900"
                  />
                  Mostrar Plantão (PL) e Apoio
                </label>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[920px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-3 py-2.5">Colaborador</th>
                      <th className="px-2 py-2.5 text-center">Dias Úteis</th>
                      <th className="px-2 py-2.5 text-right">Atendidas</th>
                      <th className="px-2 py-2.5 text-right">Lig./Dia</th>
                      <th className="px-2 py-2.5 text-right">Voz/Dia</th>
                      <th className="px-2 py-2.5 text-right">Ocup. Voz</th>
                      <th className="px-2 py-2.5 text-right">TMA</th>
                      <th className="px-2 py-2.5 text-right">≥30 min</th>
                      <th className="px-2 py-2.5 text-right">10–29s (Ramal)</th>
                      <th className="px-3 py-2.5 text-right text-rose-700">
                        Tocou Ramal s/ Atend. (≥10s / ≥20s)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAgents.map((ag) => {
                      const highMissed = ag.missedOnRamalGe20 >= 5;
                      const medMissed =
                        ag.missedOnRamalGe10 >= 4 && ag.missedOnRamalGe20 < 5;
                      const highDrops = ag.shortRamalDrops10to29 >= 5;
                      const lowOcc = ag.category === "cc_team" && ag.occupancyPct > 0 && ag.occupancyPct < 24;

                      return (
                        <tr
                          key={`${ag.category}-${ag.agentName}`}
                          className={`hover:bg-slate-50/80 ${
                            highMissed ? "bg-rose-50/40" : ""
                          }`}
                        >
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            <div className="flex items-center gap-2">
                              <span>{ag.agentName}</span>
                              {ag.category !== "cc_team" && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                                  {ag.category === "plantao" ? "PL" : "Apoio"}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono text-slate-600">
                            {ag.activeWeekdays}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono font-semibold text-slate-800">
                            {ag.totalAnswered}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono font-bold text-navy-900">
                            {ag.callsPerWeekday.toFixed(1)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-slate-700">
                            {ag.talkHoursPerWeekday.toFixed(2)}h
                          </td>
                          <td className="px-2 py-2.5 text-right">
                            <span
                              className={`inline-block rounded-md px-1.5 py-0.5 font-mono font-bold ${
                                lowOcc
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {ag.occupancyPct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono font-bold">
                            <span
                              className={
                                ag.tmaSec > 720
                                  ? "text-rose-700"
                                  : ag.tmaSec > 630
                                    ? "text-amber-700"
                                    : "text-emerald-700"
                              }
                            >
                              {formatSecAsMmSs(ag.tmaSec)}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-slate-600">
                            {ag.longCalls30m}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono">
                            <span
                              className={
                                highDrops
                                  ? "rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800"
                                  : "text-slate-500"
                              }
                            >
                              {ag.shortRamalDrops10to29}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {ag.missedOnRamalGe10 === 0 ? (
                              <span className="text-emerald-600">0</span>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-bold ${
                                  highMissed
                                    ? "bg-rose-100 text-rose-800"
                                    : medMissed
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-slate-100 text-slate-700"
                                }`}
                                title={`Tempo médio tocando: ${formatSecAsMmSs(ag.avgMissedRingSec)} | Máx: ${formatSecAsMmSs(ag.maxMissedRingSec)}`}
                              >
                                {ag.missedOnRamalGe10} ({ag.missedOnRamalGe20} ≥20s · máx{" "}
                                {formatSecAsMmSs(ag.maxMissedRingSec)})
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ================= SUB-ABA 3: PREVISÃO DE DEMANDA ================= */}
          {subView === "forecast" && (
            <div className="space-y-4">
              <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Média Histórica (Seg–Sex)
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900">
                    {data.forecast.historicalAvgWeekdayTotal.toFixed(0)} lig./dia
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Base de {data.kpis.normalWeekdaysCount} dias úteis normais (≥
                    {data.minDurationSec}s)
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Ritmo Recente (Últimos 5 Dias Úteis)
                  </span>
                  <div className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
                    {data.forecast.recentAvgWeekdayTotal.toFixed(0)} lig./dia
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Captura aceleração sazonal (ex: dezembro / Natal)
                  </p>
                </div>

                <div
                  className={`rounded-2xl border p-4 shadow-sm ${
                    data.forecast.trendMultiplier >= 1.1
                      ? "border-rose-200 bg-rose-50/50"
                      : "border-emerald-200 bg-emerald-50/50"
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Tendência Projetada
                  </span>
                  <div
                    className={`mt-1.5 font-mono text-2xl font-extrabold ${
                      data.forecast.trendMultiplier >= 1.1
                        ? "text-rose-700"
                        : "text-emerald-700"
                    }`}
                  >
                    {data.forecast.trendMultiplier >= 1 ? "+" : ""}
                    {((data.forecast.trendMultiplier - 1) * 100).toFixed(1)}%
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Peso 55% histórico por dia da semana + 45% tendência recente
                  </p>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <Calendar className="h-4 w-4 text-navy-900" />
                  Previsão para os Próximos 7 Dias Operacionais
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Recomendação de operadores em voz calculada para manter ocupação
                  saudável (45%) e TMA de 10 min sem fila estourar.
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                  {data.forecast.days.map((f) => (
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

          {/* ================= SUB-ABA 4: HISTÓRICO DE IMPORTAÇÕES ================= */}
          {subView === "imports" && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-bold text-slate-900">
                Relatórios Importados no Banco ({data.imports.length})
              </h3>
              <p className="text-xs text-slate-500">
                Cada arquivo fica salvo no Supabase com deduplicação por protocolo. Você
                pode subir relatórios diários ou semanais sem medo de duplicar dados.
              </p>

              <div className="mt-4 space-y-2.5">
                {data.imports.map((imp) => (
                  <div
                    key={imp.id}
                    className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 rounded-lg bg-white p-2 text-navy-900 shadow-sm">
                        {imp.fileType === "pdf" ? (
                          <FileText className="h-4 w-4 text-rose-600" />
                        ) : (
                          <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                        )}
                      </div>
                      <div className="text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">{imp.fileName}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              imp.callType === "abandoned"
                                ? "bg-rose-100 text-rose-700"
                                : imp.callType === "mixed"
                                  ? "bg-indigo-100 text-indigo-700"
                                  : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {imp.callType === "abandoned"
                              ? "Desistentes"
                              : imp.callType === "mixed"
                                ? "Misto"
                                : "Atendidas"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Período:{" "}
                          <strong>
                            {imp.periodStart ? formatBrDate(imp.periodStart) : "—"} até{" "}
                            {imp.periodEnd ? formatBrDate(imp.periodEnd) : "—"}
                          </strong>{" "}
                          · Enviado por <strong>{imp.uploadedBy}</strong>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <div className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700 shadow-sm">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {imp.validRowsGe10.toLocaleString("pt-BR")} válidas (≥10s)
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {imp.shortRowsLt10} curtas (&lt;10s)
                      </span>
                      {isManager && (
                        <button
                          type="button"
                          disabled={deletingImportId === imp.id}
                          onClick={() => void handleDeleteImport(imp.id, imp.fileName)}
                          title="Excluir importação e suas chamadas"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                        >
                          {deletingImportId === imp.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
