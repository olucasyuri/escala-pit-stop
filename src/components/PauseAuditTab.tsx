"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Fingerprint,
  Loader2,
  MessageSquare,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from "lucide-react";
import type {
  PauseAuditEvent,
  PauseAuditResponse,
  PauseAuditStatus,
} from "@/types/pauseAudit";
import { ExecutiveSummaryBanner, KpiCard } from "@/components/KpiCard";

interface PauseAuditTabProps {
  isAdmin: boolean;
  onOpenVoldemortChat: () => void;
  onToast: (message: string) => void;
}

type EventFilter = "all" | "violations" | "nr17" | "extra";

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

function shiftIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function formatBrDate(iso: string): string {
  if (!iso || iso.length < 10) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function formatBrtHhMmSs(iso: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  const abs = Math.max(0, Math.round(Math.abs(sec)));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m}min`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatSignedGap(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  const sign = sec > 0 ? "+" : sec < 0 ? "-" : "";
  return `${sign}${formatDuration(sec)}`;
}

const STATUS_META: Record<
  PauseAuditStatus,
  { label: string; badge: string }
> = {
  ok: {
    label: "OK (≤ 5 min)",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  atencao: {
    label: "Atenção",
    badge: "bg-amber-100 text-amber-900 border-amber-300",
  },
  critico: {
    label: "Crítico (> 5m)",
    badge: "bg-rose-100 text-rose-800 border-rose-300",
  },
  sem_ponto: {
    label: "Sem Batida",
    badge: "bg-rose-100 text-rose-900 border-rose-300",
  },
  pendente: {
    label: "Aguardando RHiD",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
  },
  nao_nr17: {
    label: "Extra (Banheiro/Outro)",
    badge: "bg-slate-50 text-slate-500 border-slate-200",
  },
};

export function PauseAuditTab({
  isAdmin,
  onOpenVoldemortChat,
  onToast,
}: PauseAuditTabProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayIso());
  const [data, setData] = useState<PauseAuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<EventFilter>("all");

  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const loadReport = useCallback(
    async (dateIso: string, withRefresh: boolean) => {
      if (withRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/pause-audit?date=${encodeURIComponent(dateIso)}&refresh=${
            withRefresh ? "1" : "0"
          }&t=${Date.now()}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as PauseAuditResponse & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível carregar a auditoria Pausa × Ponto."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadReport(selectedDate, false);
  }, [selectedDate, loadReport]);

  // Auto-refresh leve a cada 60s quando estiver vendo o dia de hoje
  useEffect(() => {
    if (selectedDate !== todayIso) return;
    const id = window.setInterval(() => {
      void loadReport(selectedDate, false);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [selectedDate, todayIso, loadReport]);

  const handleTestVoldemort = async () => {
    setTestingAlert(true);
    try {
      const res = await fetch("/api/pause-audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_voldemort" }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Falha ao enviar teste.");
      }
      onToast(
        "🐍 Teste enviado por Lord Voldemort no Corujal (Yuri, Zenaide, Fernanda e Jannekeli)!"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao testar Lord Voldemort.");
    } finally {
      setTestingAlert(false);
    }
  };

  const filteredEvents = useMemo(() => {
    const list = data?.events ?? [];
    if (filter === "violations") {
      return list.filter(
        (e) => e.auditStatus === "critico" || e.auditStatus === "sem_ponto"
      );
    }
    if (filter === "nr17") {
      return list.filter((e) => e.isNr17Pause);
    }
    if (filter === "extra") {
      return list.filter((e) => !e.isNr17Pause);
    }
    return list;
  }, [data, filter]);

  const renderGapPill = (gapSec: number | null, alertSent: boolean) => {
    if (gapSec === null) return <span className="text-slate-400">—</span>;
    const abs = Math.abs(gapSec);
    const tone =
      alertSent || abs > 300
        ? "bg-rose-100 text-rose-800 border-rose-300 font-extrabold"
        : abs > 210
          ? "bg-amber-100 text-amber-900 border-amber-300 font-bold"
          : "bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold";
    return (
      <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] ${tone}`}>
        {formatSignedGap(gapSec)}
      </span>
    );
  };

  const getAlertBadges = (ev: PauseAuditEvent) => {
    const badges: string[] = [];
    if (ev.alertExitSentAt) badges.push("Saída");
    if (ev.alertReturnSentAt) badges.push("Volta");
    if (ev.alertNoPunchSentAt) badges.push("Sem ponto");
    return badges;
  };

  return (
    <div className="space-y-5">
      {/* Cabeçalho Slytherin — Lord Voldemort */}
      <section className="rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-[#071a14] via-[#0d2b20] to-[#071a14] p-5 text-emerald-50 shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/50 bg-emerald-950/90 text-2xl shadow-inner">
              🐍
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight text-white">
                  Lord Voldemort — Auditoria Pausa × Ponto
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200">
                  <Radio className="h-3 w-3 animate-pulse" />
                  Monitoramento 1 min
                </span>
              </div>
              <p className="mt-1 text-xs text-emerald-100/80">
                Cruza o início exato e retorno da pausa no ramal (<strong>TV Workdesk</strong>) com as batidas reais no relógio (<strong>RHiD</strong>). Tolerância: <strong>5 min</strong>. Alertas replicados no Corujal para <strong>Yuri, Zenaide, Fernanda e Jannekeli</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Navegador de data */}
            <div className="inline-flex items-center rounded-xl border border-emerald-400/30 bg-black/30 p-1">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftIso(selectedDate, -1))}
                className="rounded-lg p-1.5 text-emerald-200 transition hover:bg-white/10 hover:text-white"
                title="Dia anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-3 font-mono text-xs font-extrabold text-emerald-100">
                {formatBrDate(selectedDate)}
              </span>
              <button
                type="button"
                disabled={selectedDate >= todayIso}
                onClick={() => setSelectedDate(shiftIso(selectedDate, 1))}
                className="rounded-lg p-1.5 text-emerald-200 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                title="Próximo dia"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadReport(selectedDate, true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-[#071a14] transition hover:bg-emerald-400 disabled:opacity-60"
            >
              {refreshing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Auditar Agora
            </button>

            <button
              type="button"
              onClick={onOpenVoldemortChat}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/40 bg-white/10 px-3.5 py-2 text-xs font-bold text-emerald-100 transition hover:bg-white/20"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Abrir Sala no Corujal
            </button>

            {isAdmin && (
              <button
                type="button"
                disabled={testingAlert}
                onClick={() => void handleTestVoldemort()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/50 bg-amber-400/20 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-400/30 disabled:opacity-60"
              >
                {testingAlert ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BellRing className="h-3.5 w-3.5" />
                )}
                Testar Aviso
              </button>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {data?.rhidError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          Aviso RHiD: {data.rhidError}
        </div>
      )}

      {/* Resumo Executivo da Auditoria */}
      {data && (
        <ExecutiveSummaryBanner
          status={
            data.kpis.violationsCount >= 3
              ? "critical"
              : data.kpis.violationsCount > 0
                ? "warning"
                : "good"
          }
          eyebrow={`Leitura Rápida · Pausa × Ponto (${formatBrDate(selectedDate)})`}
          headline={
            data.kpis.violationsCount === 0
              ? `Nenhuma divergência acima de 5 min detectada em ${formatBrDate(selectedDate)}.`
              : `${data.kpis.violationsCount} pausa(s) com diferença maior que 5 min entre a TV e o ponto físico.`
          }
          description={`O Lord Voldemort compara quando o operador clica em pausa/volta na TV versus a hora real registrada no relógio de ponto (RHiD), com tolerância de 5 min. Total de tempo extra fora da fila hoje: ${formatDuration(data.kpis.totalHiddenExtraSec)}.`}
          highlights={[
            { label: "OK", value: `${data.kpis.okCount}`, tone: "good" },
            { label: "Divergências >5m", value: `${data.kpis.violationsCount}`, tone: data.kpis.violationsCount > 0 ? "critical" : "good" },
            { label: "Em pausa agora", value: `${data.kpis.livePausedCount}`, tone: "neutral" },
            { label: "Alertas enviados", value: `${data.kpis.alertsSentCount}`, tone: "neutral" },
          ]}
        />
      )}

      {/* 4 KPIs Explicáveis */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Pausas Regulamentares (10-20-10)"
          value={data?.kpis.nr17Count ?? 0}
          unit={`+ ${data?.kpis.nonNr17Count ?? 0} extras`}
          status="info"
          statusLabel={formatBrDate(selectedDate)}
          icon={<Coffee className="h-4 w-4" />}
          summary={`Conferidas OK: ${data?.kpis.okCount ?? 0} · Aguardando batida: ${data?.kpis.pendingCount ?? 0}.`}
          helpWhat="Separa as 3 pausas obrigatórias da NR-17 (10m, 20m e 10m — que exigem batida no ponto) das pausas extras (banheiro/água)."
          helpFormula="Contagem das pausas capturadas na TV Workdesk nesta data."
          helpTarget="Extras devem ser pontuais e curtas."
        />

        <KpiCard
          title="Divergências Acima de 5 min"
          value={data?.kpis.violationsCount ?? 0}
          unit="ocorrências"
          status={
            (data?.kpis.violationsCount ?? 0) >= 3
              ? "critical"
              : (data?.kpis.violationsCount ?? 0) > 0
                ? "warning"
                : "good"
          }
          statusLabel={(data?.kpis.violationsCount ?? 0) === 0 ? "Tudo certo" : "Investigar"}
          icon={<ShieldAlert className="h-4 w-4" />}
          summary={`Saída: ${data?.kpis.exitViolationsCount ?? 0} · Volta: ${data?.kpis.returnViolationsCount ?? 0} · Sem ponto: ${data?.kpis.noPunchCount ?? 0}.`}
          helpWhat="Casos onde a diferença entre a pausa na TV e a batida no relógio de ponto passou da tolerância de 5 minutos."
          helpFormula="|Horário TV − Horário RHiD| > 5 min (ou pausa NR-17 sem registro correspondente no ponto)."
          helpTarget="Ideal: 0 divergências por dia."
        />

        <KpiCard
          title="Tempo Extra Fora da Fila"
          value={formatDuration(data?.kpis.totalHiddenExtraSec ?? 0)}
          status={(data?.kpis.totalHiddenExtraSec ?? 0) > 600 ? "warning" : "neutral"}
          statusLabel="Diferença TV × RHiD"
          icon={<Timer className="h-4 w-4" />}
          summary="Tempo que ficou pausado na TV além do tempo marcado no relógio de ponto."
          helpWhat="Soma os minutos em que a equipe ficou ausente do telefone além da duração oficial registrada no ponto físico."
          helpFormula="Soma de (duração na TV − duração no ponto RHiD) quando positivo."
          helpTarget="Quanto mais próximo de 00:00, mais fiel está o registro de pausas."
        />

        <KpiCard
          title="Alertas Lord Voldemort"
          value={data?.kpis.alertsSentCount ?? 0}
          unit="disparos"
          status="good"
          statusLabel={`${data?.kpis.livePausedCount ?? 0} em pausa agora`}
          icon={<ShieldCheck className="h-4 w-4" />}
          summary="Total de notificações disparadas hoje sobre desvios acima de 5 min."
          helpWhat="Quantidade de alertas automáticos já enviados no Corujal/Discord pelo bot nesta data."
          helpFormula="Registros com alerta de saída, volta ou ausência de ponto enviados."
          helpTarget="Use a lista abaixo para acompanhar cada caso com horário exato."
        />
      </section>

      {/* Em Pausa Agora (ao vivo) */}
      {(data?.livePaused.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/80 p-4 shadow-sm">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-900">
            <Radio className="h-4 w-4 animate-pulse text-amber-600" />
            Em Pausa Agora na TV ({data?.livePaused.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {data?.livePaused.map((ev) => (
              <div
                key={ev.id}
                className={`rounded-xl border bg-white p-3 text-xs shadow-xs ${
                  ev.auditStatus === "critico"
                    ? "border-rose-300 ring-1 ring-rose-200"
                    : "border-amber-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">{ev.operatorName}</span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                    {formatDuration(ev.liveElapsedSec)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  {ev.pauseName} · Iniciada às{" "}
                  <strong className="font-mono">{formatBrtHhMmSs(ev.pauseStartedAt)}</strong>
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                    <Fingerprint className="h-3 w-3" />
                    Saída: {ev.rhidPunchOut || "aguardando"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                    Volta: {ev.rhidPunchIn || "aguardando"}
                  </span>
                  {ev.rhidPunchIn && ev.auditStatus === "critico" && (
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-800">
                      Voltou no ponto e segue pausado!
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tabela Principal de Auditoria do Dia */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-emerald-700" />
              Cruzamento TV Workdesk × RHiD — {formatBrDate(selectedDate)}
            </h3>
            <p className="text-xs text-slate-500">
              Exibição exata do início no ramal (TV) vs batida de ponto (RHiD). Divergências &gt; 5 min disparam alerta automático de <strong>Lord Voldemort</strong> no Corujal.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px] font-bold">
            {(
              [
                ["all", "Todos"],
                ["violations", "Divergências (>5m)"],
                ["nr17", "NR-17"],
                ["extra", "Extras"],
              ] as Array<[EventFilter, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-lg px-2.5 py-1 transition ${
                  filter === k
                    ? "bg-[#0d2b20] text-emerald-100 shadow-sm"
                    : "text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando auditoria Pausa × Ponto...
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-500" />
            Nenhuma pausa registrada neste filtro para {formatBrDate(selectedDate)}.
            <p className="mt-1 text-[11px] text-slate-400">
              A captura automática roda a cada 1 minuto (Seg–Sex, 07:00 às 19:59 BRT). Clique em{" "}
              <strong>Auditar Agora</strong> para forçar uma leitura imediata.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Operador</th>
                  <th className="px-2.5 py-3">Pausa</th>
                  <th className="px-2.5 py-3 text-center">Saída (TV × Ponto)</th>
                  <th className="px-2.5 py-3 text-center">Volta (Ponto × TV)</th>
                  <th className="px-2.5 py-3 text-center">Duração TV</th>
                  <th className="px-2.5 py-3 text-center">Tempo Oculto</th>
                  <th className="px-2.5 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Alerta Voldemort</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEvents.map((ev) => {
                  const st = STATUS_META[ev.auditStatus] || STATUS_META.pendente;
                  const alertBadges = getAlertBadges(ev);
                  return (
                    <tr
                      key={ev.id}
                      className={`transition hover:bg-slate-50/80 ${
                        ev.auditStatus === "critico" || ev.auditStatus === "sem_ponto"
                          ? "bg-rose-50/40"
                          : ""
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-bold text-slate-900">{ev.operatorName}</p>
                        {ev.rhidPersonName && (
                          <p className="truncate text-[10px] text-slate-400">
                            RHiD: {ev.rhidPersonName}
                          </p>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5">
                        <span className="font-semibold text-slate-700">
                          {ev.pauseName}
                        </span>
                        <p className="text-[10px] text-slate-400">
                          {ev.isNr17Pause ? "Regulamentar NR-17" : "Pausa extra"}
                        </p>
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono">
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="text-[11px] font-bold text-slate-800">
                            {formatBrtHhMmSs(ev.pauseStartedAt)} →{" "}
                            <span className="text-sky-800">
                              {ev.rhidPunchOut || "—"}
                            </span>
                          </span>
                          {ev.isNr17Pause &&
                            renderGapPill(ev.exitGapSec, Boolean(ev.alertExitSentAt))}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono">
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="text-[11px] font-bold text-slate-800">
                            <span className="text-sky-800">
                              {ev.rhidPunchIn || "—"}
                            </span>{" "}
                            →{" "}
                            {ev.isOpen ? (
                              <span className="text-amber-700">Em pausa</span>
                            ) : (
                              formatBrtHhMmSs(ev.pauseEndedAt)
                            )}
                          </span>
                          {ev.isNr17Pause &&
                            renderGapPill(
                              ev.returnGapSec,
                              Boolean(ev.alertReturnSentAt)
                            )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono font-semibold text-slate-700">
                        {ev.isOpen
                          ? `${formatDuration(ev.liveElapsedSec)}...`
                          : formatDuration(ev.durationSec)}
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono">
                        {ev.hiddenExtraSec !== null && ev.hiddenExtraSec > 60 ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                            +{formatDuration(ev.hiddenExtraSec)}
                          </span>
                        ) : ev.hiddenExtraSec !== null ? (
                          <span className="text-slate-500">
                            {formatSignedGap(ev.hiddenExtraSec)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-center">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.badge}`}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {alertBadges.length > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-950 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                            🐍 {alertBadges.join(" · ")}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Ranking de Reincidência (14 dias) */}
      {(data?.ranking14d.length ?? 0) > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-bold text-slate-900">
              Ranking de Reincidência — Últimos 14 dias
            </h3>
            <p className="text-xs text-slate-500">
              Ordenado por quantidade de divergências (&gt; 5 min / sem ponto) e tempo oculto acumulado fora da fila.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Operador</th>
                  <th className="px-2.5 py-2.5 text-center">Pausas NR-17</th>
                  <th className="px-2.5 py-2.5 text-center">Divergências</th>
                  <th className="px-2.5 py-2.5 text-center">Saída / Volta / Sem ponto</th>
                  <th className="px-2.5 py-2.5 text-center">Tempo Oculto Total</th>
                  <th className="px-4 py-2.5 text-right">Pausas Extras</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.ranking14d.map((r) => (
                  <tr key={r.operatorKey} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      {r.operatorName}
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-mono text-slate-700">
                      {r.totalNr17Pauses}
                    </td>
                    <td className="px-2.5 py-2.5 text-center">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold ${
                          r.violationsCount > 0
                            ? "border-rose-300 bg-rose-100 text-rose-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {r.violationsCount}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-mono text-[11px] text-slate-600">
                      {r.exitViolationsCount} / {r.returnViolationsCount} /{" "}
                      {r.noPunchCount}
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-mono font-bold text-amber-800">
                      {r.totalHiddenExtraSec > 0
                        ? `+${formatDuration(r.totalHiddenExtraSec)}`
                        : "0s"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                      {r.nonNr17PausesCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
