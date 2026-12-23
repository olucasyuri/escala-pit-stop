"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  FolderOpen,
  Layers,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { CallCenterAgent } from "@/types/schedule";
import type {
  SofthubsDashboardResponse,
  SofthubsOcItem,
  SofthubsPeriod,
} from "@/types/softhubs";
import { ExecutiveSummaryBanner, KpiCard } from "@/components/KpiCard";

interface SofthubsAgendaTabProps {
  isAdmin: boolean;
  agents: CallCenterAgent[];
  onToast: (message: string) => void;
}

type AgendaSubTab = "overview" | "p360" | "rechamados" | "explore";
type OcFilter = "all" | "open" | "closed" | "urgent" | "falta_contato";
type Sort360Key =
  | "totalDeliveries"
  | "ocsClosed"
  | "ocsOpen"
  | "callsAnswered"
  | "pausesCount"
  | "lateDaysCount";

function fmtDurShort(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

function fmtBrDateShort(iso: string): string {
  if (!iso || iso.length < 10) return "—";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export function SofthubsAgendaTab({
  isAdmin,
  agents,
  onToast,
}: SofthubsAgendaTabProps) {
  const [period, setPeriod] = useState<SofthubsPeriod>("today");
  const [subTab, setSubTab] = useState<AgendaSubTab>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sendingEod, setSendingEod] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SofthubsDashboardResponse | null>(null);

  // Filtros da aba Explorar OCs
  const [searchQuery, setSearchQuery] = useState("");
  const [ocFilter, setOcFilter] = useState<OcFilter>("open");
  const [queueFilter, setQueueFilter] = useState<string>("");
  const [expandedOcId, setExpandedOcId] = useState<number | null>(null);
  const [expandedClientId, setExpandedClientId] = useState<string | null>(null);

  // Ordenação da Produtividade 360
  const [sortKey, setSortKey] = useState<Sort360Key>("totalDeliveries");
  const [sortDesc, setSortDesc] = useState(true);

  // Configurações admin
  const [showConfig, setShowConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [cfgEnabled, setCfgEnabled] = useState(true);
  const [cfgSector, setCfgSector] = useState("PITSTOP");
  const [cfgGoal, setCfgGoal] = useState(12);
  const [cfgEodEnabled, setCfgEodEnabled] = useState(true);
  const [cfgEodTime, setCfgEodTime] = useState("19:05");
  const [cfgUser, setCfgUser] = useState("");
  const [cfgPass, setCfgPass] = useState("");

  const activeAgentsCount = useMemo(
    () => agents.filter((a) => a.active).length,
    [agents]
  );

  const loadData = useCallback(
    async (targetPeriod: SofthubsPeriod, isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/softhubs?period=${encodeURIComponent(targetPeriod)}${
            isManualRefresh ? "&refresh=1" : ""
          }&t=${Date.now()}`,
          { cache: "no-store" }
        );
        const rawText = await res.text();
        let json: (SofthubsDashboardResponse & { error?: string }) | null = null;
        try {
          json = JSON.parse(rawText) as SofthubsDashboardResponse & {
            error?: string;
          };
        } catch {
          throw new Error(
            res.status === 504
              ? "A consulta ao Softhubs demorou mais que o normal (timeout). Clique em 'Atualizar'."
              : `Resposta inesperada do servidor (HTTP ${res.status}). Tente novamente.`
          );
        }
        if (!res.ok || !json) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        setData(json);
        setCfgEnabled(Boolean(json.config.enabled));
        setCfgSector(json.config.sectorName || "PITSTOP");
        setCfgGoal(json.config.dailyOcGoalPerAgent || 12);
        setCfgEodEnabled(Boolean(json.config.eodReportEnabled));
        setCfgEodTime(json.config.eodReportTime || "19:05");
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Erro ao consultar Agenda & OCs (Softhubs)."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadData(period);
  }, [period, loadData]);

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const res = await fetch("/api/softhubs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: cfgEnabled,
          sectorName: cfgSector.trim().toUpperCase() || "PITSTOP",
          dailyOcGoalPerAgent: Number(cfgGoal) || 12,
          eodReportEnabled: cfgEodEnabled,
          eodReportTime: cfgEodTime.trim() || "19:05",
          username: cfgUser.trim() || undefined,
          password: cfgPass.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setCfgUser("");
      setCfgPass("");
      setShowConfig(false);
      onToast("Configuração Softhubs salva com sucesso.");
      void loadData(period, true);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Erro ao salvar configuração Softhubs."
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSendEodReport = async () => {
    setSendingEod(true);
    try {
      const res = await fetch("/api/softhubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_eod_report" }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      onToast("Fechamento da Agenda enviado no Discord pelo Lord Voldemort.");
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : "Erro ao enviar fechamento no Discord."
      );
    } finally {
      setSendingEod(false);
    }
  };

  const sorted360 = useMemo(() => {
    if (!data) return [];
    const copy = [...data.productivity360];
    copy.sort((a, b) => {
      const va = a[sortKey];
      const vb = b[sortKey];
      return sortDesc ? vb - va : va - vb;
    });
    return copy;
  }, [data, sortKey, sortDesc]);

  const toggleSort = (key: Sort360Key) => {
    if (sortKey === key) setSortDesc((v) => !v);
    else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const filteredOcs = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.recentOcs.filter((oc: SofthubsOcItem) => {
      if (ocFilter === "open" && !oc.isOpen) return false;
      if (ocFilter === "closed" && oc.isOpen) return false;
      if (ocFilter === "urgent" && !oc.comoUrgente) return false;
      if (ocFilter === "falta_contato" && !oc.isFaltaContato) return false;
      if (queueFilter && oc.fechou.toLowerCase() !== queueFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        String(oc.ocId).includes(q) ||
        oc.clientName.toLowerCase().includes(q) ||
        oc.fechou.toLowerCase().includes(q) ||
        oc.motivo.toLowerCase().includes(q) ||
        oc.solucao.toLowerCase().includes(q) ||
        oc.cidade.toLowerCase().includes(q)
      );
    });
  }, [data, ocFilter, queueFilter, searchQuery]);

  const criticalOpenOcs = useMemo(() => {
    if (!data) return [];
    return data.recentOcs
      .filter((oc) => oc.isOpen && (oc.comoUrgente || oc.isFaltaContato))
      .slice(0, 30);
  }, [data]);

  const maxTrendVal = useMemo(() => {
    if (!data || data.trend.length === 0) return 1;
    return Math.max(
      1,
      ...data.trend.map((t) => Math.max(t.closed + t.open, t.closed, t.open))
    );
  }, [data]);

  const periodLabel =
    period === "today"
      ? "Hoje"
      : period === "week"
        ? "Esta Semana"
        : "Este Mês";

  return (
    <div className="space-y-5">
      {/* Cabeçalho Principal */}
      <section className="rounded-2xl border border-sky-200/80 bg-gradient-to-r from-[#0c1d36] via-[#13294b] to-[#0c3148] p-5 text-white shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-400/40 bg-sky-500/15 text-sky-200">
              <ClipboardList className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  Agenda &amp; OCs — {data?.config.sectorName || "PITSTOP"}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                  <ShieldCheck className="h-3 w-3" />
                  Somente leitura · Softhubs
                </span>
                {data && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-sky-100">
                    {data.startDate === data.endDate
                      ? fmtBrDateShort(data.startDate)
                      : `${fmtBrDateShort(data.startDate)} → ${fmtBrDateShort(data.endDate)}`}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-sky-100/80">
                Acompanhamento de OCs abertas e fechadas, filas, produtividade 360° (OCs × TV × RHiD) e detector de rechamados de 15 dias ({activeAgentsCount} operadores ativos).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Seletor de Período */}
            <div className="inline-flex rounded-xl border border-white/15 bg-white/10 p-1 text-xs font-bold">
              {(
                [
                  ["today", "Hoje"],
                  ["week", "Semana"],
                  ["month", "Mês"],
                ] as Array<[SofthubsPeriod, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPeriod(id)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    period === id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-sky-100 hover:bg-white/10"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void loadData(period, true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Atualizar
            </button>

            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={sendingEod}
                  onClick={() => void handleSendEodReport()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {sendingEod ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BellRing className="h-3.5 w-3.5" />
                  )}
                  Enviar Fechamento no Discord
                </button>
                <button
                  type="button"
                  onClick={() => setShowConfig((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
                >
                  <Settings className="h-3.5 w-3.5" />
                  Config
                </button>
              </>
            )}
          </div>
        </div>

        {/* Painel recolhível de configuração */}
        {isAdmin && showConfig && (
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-white/15 bg-slate-950/35 p-4 text-xs sm:grid-cols-2 lg:grid-cols-6">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-sky-200/80">
                Setor
              </span>
              <input
                type="text"
                value={cfgSector}
                onChange={(e) => setCfgSector(e.target.value)}
                className="rounded-lg border border-white/20 bg-slate-900/80 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-sky-200/80">
                Meta OCs/dia/op
              </span>
              <input
                type="number"
                min={1}
                max={100}
                value={cfgGoal}
                onChange={(e) => setCfgGoal(Number(e.target.value))}
                className="rounded-lg border border-white/20 bg-slate-900/80 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-sky-200/80">
                Horário Discord (Seg–Sex)
              </span>
              <input
                type="time"
                value={cfgEodTime}
                onChange={(e) => setCfgEodTime(e.target.value)}
                className="rounded-lg border border-white/20 bg-slate-900/80 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-sky-200/80">
                Novo Usuário (opcional)
              </span>
              <input
                type="text"
                value={cfgUser}
                placeholder={data?.config.usernameHint || "manter atual"}
                onChange={(e) => setCfgUser(e.target.value)}
                className="rounded-lg border border-white/20 bg-slate-900/80 px-2.5 py-1.5 text-white placeholder:text-slate-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-sky-200/80">
                Nova Senha (opcional)
              </span>
              <input
                type="password"
                value={cfgPass}
                placeholder="manter atual"
                onChange={(e) => setCfgPass(e.target.value)}
                className="rounded-lg border border-white/20 bg-slate-900/80 px-2.5 py-1.5 text-white placeholder:text-slate-400"
              />
            </label>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="flex items-center gap-2 text-[11px] text-sky-100">
                <input
                  type="checkbox"
                  checked={cfgEodEnabled}
                  onChange={(e) => setCfgEodEnabled(e.target.checked)}
                />
                Envio automático Discord
              </label>
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleSaveConfig()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {savingConfig ? "Salvando..." : "Salvar"}
              </button>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-sky-100 sm:col-span-2">
              <input
                type="checkbox"
                checked={cfgEnabled}
                onChange={(e) => setCfgEnabled(e.target.checked)}
              />
              Integração Softhubs ativa
            </label>
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}
      {data?.warning && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          ⚠️ {data.warning}
        </div>
      )}

      {/* Navegação de Sub-Abas */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ["overview", "Visão Geral & Filas", <BarChart3 key="i" className="h-3.5 w-3.5" />],
            ["p360", "Produtividade 360°", <Users key="i" className="h-3.5 w-3.5" />],
            [
              "rechamados",
              `Rechamados 15d & Críticas${data ? ` (${data.kpis.rechamadoClientsCount})` : ""}`,
              <AlertTriangle key="i" className="h-3.5 w-3.5" />,
            ],
            [
              "explore",
              `Explorar OCs${data ? ` (${data.recentOcs.length})` : ""}`,
              <Search key="i" className="h-3.5 w-3.5" />,
            ],
          ] as Array<[AgendaSubTab, string, React.ReactNode]>
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              subTab === id
                ? "bg-navy-900 text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500">
          <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
          <p className="mt-3 text-xs font-semibold">
            Consultando Agenda {cfgSector} no Softhubs...
          </p>
        </div>
      ) : !data ? null : (
        <>
          {/* Resumo Executivo da Agenda */}
          <ExecutiveSummaryBanner
            status={
              data.kpis.urgentOpenNow >= 5 || data.kpis.goalPct < 50
                ? "critical"
                : data.kpis.urgentOpenNow > 0 || data.kpis.goalPct < 85
                  ? "warning"
                  : "good"
            }
            eyebrow={`Leitura Rápida · Agenda ${data.config.sectorName} (${periodLabel})`}
            headline={`${data.kpis.closedInPeriod} ocorrências fechadas e ${data.kpis.openTotalNow} ainda em aberto${data.queues.length > 0 ? ` — maior fila: ${data.queues[0].queueName} (${data.queues[0].openCount})` : ""}.`}
            description={
              data.queues.length >= 2
                ? `Os maiores gargalos agora são "${data.queues[0].queueName}" (${data.queues[0].openCount}) e "${data.queues[1].queueName}" (${data.queues[1].openCount}). Há ${data.kpis.urgentOpenNow} urgentes e ${data.kpis.rechamadoClientsCount} clientes com rechamado nos últimos 15 dias. Clique no ? de cada cartão para ver como o número é calculado.`
                : `A equipe fechou ${data.kpis.teamOcsClosed} OCs (${data.kpis.goalPct}% da meta do período). Clique no ? de qualquer cartão para ver a explicação detalhada.`
            }
            highlights={[
              {
                label: "Meta da equipe",
                value: `${data.kpis.goalPct}%`,
                tone:
                  data.kpis.goalPct >= 100
                    ? "good"
                    : data.kpis.goalPct >= 70
                      ? "warning"
                      : "critical",
              },
              {
                label: "Em filas",
                value: `${data.kpis.openQueuesNow}`,
                tone: data.kpis.openQueuesNow > 100 ? "warning" : "neutral",
              },
              {
                label: "Com operadores",
                value: `${data.kpis.openAgentsNow}`,
                tone: "neutral",
              },
              {
                label: "Urgentes",
                value: `${data.kpis.urgentOpenNow}`,
                tone: data.kpis.urgentOpenNow > 0 ? "critical" : "good",
              },
            ]}
          />

          {/* KPIs Globais Explicáveis */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <KpiCard
              title={`OCs Fechadas (${periodLabel})`}
              value={data.kpis.closedInPeriod}
              unit="OCs"
              status={
                data.kpis.goalPct >= 100
                  ? "good"
                  : data.kpis.goalPct >= 70
                    ? "info"
                    : "warning"
              }
              statusLabel={
                data.kpis.goalPct >= 100 ? "Meta batida" : `${data.kpis.goalPct}% da meta`
              }
              icon={<CheckCircle2 className="h-4 w-4" />}
              progressPct={data.kpis.goalPct}
              progressLabel={`Equipe: ${data.kpis.teamOcsClosed} / meta ${data.kpis.goalTotal}`}
              summary="Total de ocorrências já finalizadas no período selecionado."
              helpWhat="Quantidade de chamados (OCs) que já têm horário de término registrado dentro do período."
              helpFormula="Soma de OCs do setor com encerramento no período e campo 'termino' preenchido."
              helpTarget={`${data.config.dailyOcGoalPerAgent} OCs por dia por operador ativo (ajustável em Config).`}
            />

            <KpiCard
              title="OCs em Aberto Agora"
              value={data.kpis.openTotalNow}
              unit="OCs"
              status={
                data.kpis.openTotalNow > 180
                  ? "warning"
                  : data.kpis.openTotalNow > 0
                    ? "info"
                    : "good"
              }
              statusLabel={data.kpis.openTotalNow === 0 ? "Fila zerada" : "Em andamento"}
              icon={<FolderOpen className="h-4 w-4" />}
              summary={`${data.kpis.openQueuesNow} esperando em filas e ${data.kpis.openAgentsNow} com operadores.`}
              helpWhat="Todos os chamados do setor que ainda não foram encerrados neste momento (de hoje ou dias anteriores)."
              helpFormula="OCs do setor com campo 'termino' vazio."
              helpTarget="Manter baixo o volume parado em filas como Triagem e Apoio N1."
            />

            <KpiCard
              title="Chamados Urgentes"
              value={data.kpis.urgentOpenNow}
              unit="abertas"
              status={
                data.kpis.urgentOpenNow >= 5
                  ? "critical"
                  : data.kpis.urgentOpenNow > 0
                    ? "warning"
                    : "good"
              }
              statusLabel={data.kpis.urgentOpenNow === 0 ? "Sem urgentes" : "Prioridade"}
              icon={<AlertTriangle className="h-4 w-4" />}
              summary={
                data.kpis.urgentOpenNow === 0
                  ? "Nenhuma ocorrência urgente pendente."
                  : "Clientes marcados como urgência aguardando solução."
              }
              helpWhat="Ocorrências em aberto que receberam sinalização de urgência no atendimento."
              helpFormula="OCs abertas com indicador de urgência = 'SIM'."
              helpTarget="Ideal: 0 urgentes paradas em fila."
            />

            <KpiCard
              title="Sem Retorno do Cliente"
              value={data.kpis.faltaContatoOpenNow}
              unit="abertas"
              status={data.kpis.faltaContatoOpenNow > 20 ? "warning" : "neutral"}
              statusLabel="Falta Contato"
              icon={<Layers className="h-4 w-4" />}
              summary="Clientes que não responderam à tentativa de contato."
              helpWhat="Ocorrências na fila 'Falta Contato' ou com registro de tentativa sem sucesso na solução."
              helpFormula="OCs abertas na fila Falta Contato ou citando 'falta de contato'."
              helpTarget="Revisar diariamente para retentar contato ou encerrar corretamente."
            />

            <KpiCard
              title="Tempo Médio por OC"
              value={data.kpis.avgDurationMin > 0 ? `${data.kpis.avgDurationMin}` : "—"}
              unit={data.kpis.avgDurationMin > 0 ? "min" : ""}
              status="neutral"
              statusLabel="Resolução"
              icon={<Clock className="h-4 w-4" />}
              summary="Tempo médio entre o início e o término do atendimento."
              helpWhat="Mostra quanto tempo, em média, um operador leva para resolver uma ocorrência depois que inicia o atendimento."
              helpFormula="Média de (hora de término − hora de início) das OCs fechadas no período."
              helpTarget="Quanto menor sem gerar rechamado, maior a produtividade do setor."
            />

            <KpiCard
              title="Clientes Rechamado"
              value={data.kpis.rechamadoClientsCount}
              unit="clientes"
              status={
                data.kpis.rechamadoClientsCount >= 10
                  ? "warning"
                  : data.kpis.rechamadoClientsCount > 0
                    ? "info"
                    : "good"
              }
              statusLabel="Últimos 15 dias"
              icon={<RefreshCw className="h-4 w-4" />}
              summary="Clientes com 2 ou mais OCs técnicas em 15 dias."
              helpWhat="Detecta clientes que voltaram a abrir chamado técnico recentemente, sinal de problema não resolvido de vez."
              helpFormula="Agrupa OCs técnicas do cliente nos últimos 15 dias (ignora bot Pollyana, Comercial, Administrativo, Upgrade e Pós-Venda)."
              helpTarget="Atuar na causa raiz desses clientes na aba 'Rechamados 15d'."
            />
          </div>

          {/* SUB-ABA 1: VISÃO GERAL & FILAS */}
          {subTab === "overview" && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Filas em Aberto */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Filas do {data.config.sectorName}
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Clique p/ filtrar OCs
                  </span>
                </div>
                {data.queues.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma fila ativa encontrada.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-2">
                    {data.queues.slice(0, 12).map((q) => (
                      <button
                        key={q.queueName}
                        type="button"
                        onClick={() => {
                          setQueueFilter(q.queueName);
                          setOcFilter("open");
                          setSubTab("explore");
                        }}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-sky-300 hover:bg-sky-50"
                      >
                        <div className="truncate text-[11px] font-bold text-slate-700">
                          {q.queueName}
                        </div>
                        <div className="mt-1 flex items-baseline justify-between gap-2">
                          <span className="text-lg font-black text-slate-900">
                            {q.openCount}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500">
                            {q.closedInPeriod} fech.
                          </span>
                        </div>
                        {q.urgentOpen > 0 && (
                          <span className="mt-1 inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-800">
                            {q.urgentOpen} urgente(s)
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Ranking da Equipe */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-7">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Ranking da Equipe — OCs ({periodLabel})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Meta: {data.config.dailyOcGoalPerAgent} OCs/dia/operador
                  </span>
                </div>
                <div className="space-y-2.5">
                  {data.agentRanking.slice(0, 16).map((a, idx) => {
                    const barPct = Math.min(100, a.goalPct);
                    const tone =
                      a.goalPct >= 100
                        ? "bg-emerald-500"
                        : a.goalPct >= 70
                          ? "bg-sky-500"
                          : "bg-amber-500";
                    return (
                      <div
                        key={a.operatorKey}
                        className="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="w-5 text-[11px] font-bold text-slate-400">
                              #{idx + 1}
                            </span>
                            <span className="font-bold text-slate-900">{a.name}</span>
                            <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-600">
                              {a.subsetor}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px]">
                            <span className="font-bold text-emerald-700">
                              {a.closedCount} fech.
                            </span>
                            <span className="text-sky-700">{a.openCount} ab.</span>
                            <span className="text-slate-500">
                              {a.avgDurationMin > 0 ? `${a.avgDurationMin}m` : "—"}
                            </span>
                          </div>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${tone}`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono text-[10px] font-bold text-slate-500">
                            {a.goalPct}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Gráfico de Evolução */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-12">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Evolução {data.trendMode === "hourly" ? "por Hora (Hoje)" : `Diária (${periodLabel})`}
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] font-semibold">
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                      Fechadas
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-sky-700">
                      <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
                      Abertas
                    </span>
                  </div>
                </div>
                <div className="flex h-44 items-end gap-1.5 overflow-x-auto pb-1">
                  {data.trend.map((pt) => {
                    const total = pt.closed + pt.open;
                    const closedH = Math.round((pt.closed / maxTrendVal) * 140);
                    const openH = Math.round((pt.open / maxTrendVal) * 140);
                    return (
                      <div
                        key={pt.key}
                        className="flex min-w-[30px] flex-1 flex-col items-center justify-end gap-1"
                        title={`${pt.label}: ${pt.closed} fechadas, ${pt.open} abertas`}
                      >
                        <span className="text-[10px] font-bold text-slate-500">
                          {total > 0 ? total : ""}
                        </span>
                        <div className="flex w-full max-w-[36px] flex-col-reverse overflow-hidden rounded-t-md bg-slate-100">
                          {pt.closed > 0 && (
                            <div
                              className="w-full bg-emerald-500"
                              style={{ height: `${Math.max(4, closedH)}px` }}
                            />
                          )}
                          {pt.open > 0 && (
                            <div
                              className="w-full bg-sky-400"
                              style={{ height: `${Math.max(4, openH)}px` }}
                            />
                          )}
                        </div>
                        <span className="font-mono text-[10px] font-semibold text-slate-500">
                          {pt.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* SUB-ABA 2: PRODUTIVIDADE 360° */}
          {subTab === "p360" && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Produtividade 360° — Entregas Reais de Cada Colaborador
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Aqui você vê quem realmente está entregando em <strong>{periodLabel}</strong>: somamos{" "}
                  <strong>Entregas Totais = OCs Fechadas (Agenda) + Ligações Atendidas (TV)</strong>, para não penalizar quem atendeu menos telefone porque resolveu mais chamados. Clique nos cabeçalhos para ordenar.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">Colaborador</th>
                      <th className="cursor-pointer px-3 py-3 text-right hover:text-slate-900" onClick={() => toggleSort("ocsClosed")}>
                        OCs Fechadas {sortKey === "ocsClosed" ? (sortDesc ? "↓" : "↑") : ""}
                      </th>
                      <th className="cursor-pointer px-3 py-3 text-right hover:text-slate-900" onClick={() => toggleSort("ocsOpen")}>
                        OCs em Aberto {sortKey === "ocsOpen" ? (sortDesc ? "↓" : "↑") : ""}
                      </th>
                      <th className="px-3 py-3 text-right">Tempo Médio OC</th>
                      <th className="cursor-pointer px-3 py-3 text-right hover:text-slate-900" onClick={() => toggleSort("callsAnswered")}>
                        Ligações Atend. {sortKey === "callsAnswered" ? (sortDesc ? "↓" : "↑") : ""}
                      </th>
                      <th className="px-3 py-3 text-right">Longas (&gt;9m)</th>
                      <th className="cursor-pointer px-3 py-3 text-right hover:text-slate-900" onClick={() => toggleSort("totalDeliveries")}>
                        Entregas Totais {sortKey === "totalDeliveries" ? (sortDesc ? "↓" : "↑") : ""}
                      </th>
                      <th className="cursor-pointer px-3 py-3 text-right hover:text-slate-900" onClick={() => toggleSort("pausesCount")}>
                        Pausas na TV {sortKey === "pausesCount" ? (sortDesc ? "↓" : "↑") : ""}
                      </th>
                      <th className="cursor-pointer px-4 py-3 text-right hover:text-slate-900" onClick={() => toggleSort("lateDaysCount")}>
                        Ponto RHiD {sortKey === "lateDaysCount" ? (sortDesc ? "↓" : "↑") : ""}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sorted360.map((r) => (
                      <tr key={r.agentId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-slate-900">{r.agentName}</div>
                          <div className="text-[10px] text-slate-400">{r.roleLabel}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">
                          {r.ocsClosed}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-700">
                          {r.ocsOpen}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                          {r.ocsAvgMin > 0 ? `${r.ocsAvgMin}m` : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-indigo-700">
                          {r.callsAnswered}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-rose-600">
                          {r.callsOverdue9m}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-mono font-extrabold text-white">
                            {r.totalDeliveries}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                          {r.pausesCount > 0
                            ? `${r.pausesCount} (${fmtDurShort(r.pausesTotalSec)})`
                            : "0"}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          {period === "today" ? (
                            r.todayEntryPunch ? (
                              <span
                                className={
                                  r.todayDelayMinutes !== null && r.todayDelayMinutes > 5
                                    ? "font-bold text-rose-600"
                                    : "text-emerald-700"
                                }
                              >
                                {r.todayEntryPunch}
                                {r.todayDelayMinutes !== null && r.todayDelayMinutes > 5
                                  ? ` (+${r.todayDelayMinutes}m)`
                                  : ""}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )
                          ) : r.lateDaysCount > 0 ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                              {r.lateDaysCount} atraso(s)
                            </span>
                          ) : (
                            <span className="text-emerald-700">0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* SUB-ABA 3: RECHAMADOS (15d) & CRÍTICAS */}
          {subTab === "rechamados" && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-7">
                <h3 className="text-sm font-bold text-slate-900">
                  Clientes com Rechamado Técnico (últimos 15 dias)
                </h3>
                <p className="mb-3 text-xs text-slate-500">
                  Exclui bot Pollyana, setores Administrativos/Comercial/Upgrade/Desativado e pós-venda remota.
                </p>
                {data.rechamados.length === 0 ? (
                  <p className="rounded-xl bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">
                    Nenhum cliente com rechamado recorrente detectado nos últimos 15 dias.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.rechamados.map((c) => {
                      const isExp = expandedClientId === c.clientId;
                      return (
                        <div
                          key={c.clientId}
                          className="rounded-xl border border-purple-200/80 bg-purple-50/30"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedClientId(isExp ? null : c.clientId)
                            }
                            className="flex w-full items-start justify-between gap-3 p-3.5 text-left"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-slate-900">
                                  {c.clientName}
                                </span>
                                <span className="rounded-full bg-purple-200 px-2 py-0.5 text-[10px] font-extrabold text-purple-950">
                                  {c.ocCount} OCs
                                </span>
                                {c.openCount > 0 && (
                                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                                    {c.openCount} aberta(s)
                                  </span>
                                )}
                                {c.urgentCount > 0 && (
                                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-900">
                                    {c.urgentCount} urgente
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-slate-600">
                                <span>ID #{c.clientId}</span>
                                {c.cityUf && <span>· {c.cityUf}</span>}
                                <span>· Setores: {c.sectors.join(", ")}</span>
                              </div>
                              {c.signals.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {c.signals.map((sg) => (
                                    <span
                                      key={sg}
                                      className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900"
                                    >
                                      {sg}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            {isExp ? (
                              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                          </button>

                          {isExp && (
                            <div className="space-y-2 border-t border-purple-200/60 px-3.5 py-3 text-[11px]">
                              {c.ocs.map((o) => (
                                <div
                                  key={o.ocId}
                                  className="rounded-lg border border-slate-200 bg-white p-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                                    <span className="font-mono text-sky-900">
                                      OC #{o.ocId} · {fmtBrDateShort(o.aberturaData)}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                      {o.fechou} ({o.fechouSetor}) ·{" "}
                                      {o.isOpen ? "Aberta" : "Fechada"}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-slate-700">{o.motivoShort}</p>
                                  {o.solucaoShort && (
                                    <p className="mt-1 text-slate-500">
                                      Solução: {o.solucaoShort}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
                <h3 className="text-sm font-bold text-slate-900">
                  Urgentes &amp; Falta Contato em Aberto ({criticalOpenOcs.length})
                </h3>
                <p className="mb-3 text-xs text-slate-500">
                  Prioridades imediatas para destravar a fila do {data.config.sectorName}.
                </p>
                {criticalOpenOcs.length === 0 ? (
                  <p className="rounded-xl bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">
                    Nenhuma OC urgente ou em Falta Contato em aberto agora!
                  </p>
                ) : (
                  <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
                    {criticalOpenOcs.map((oc) => (
                      <div
                        key={oc.ocId}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            #{oc.ocId}
                          </span>
                          <div className="flex gap-1">
                            {oc.comoUrgente && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-800">
                                Urgente
                              </span>
                            )}
                            {oc.isFaltaContato && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                                Falta Contato
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="mt-1 font-bold text-slate-800">
                          {oc.clientName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {oc.fechou} · aberta {fmtBrDateShort(oc.aberturaData)}{" "}
                          {oc.aberturaHora}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SUB-ABA 4: EXPLORAR OCs */}
          {subTab === "explore" && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por nº OC, cliente, responsável, cidade ou motivo..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", "Todas"],
                      ["open", "Abertas"],
                      ["closed", "Fechadas"],
                      ["urgent", "Urgentes"],
                      ["falta_contato", "Falta Contato"],
                    ] as Array<[OcFilter, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOcFilter(id)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                        ocFilter === id
                          ? "bg-sky-600 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {queueFilter && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter("")}
                      className="rounded-lg bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-900"
                    >
                      Fila: {queueFilter} ×
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto">
                {filteredOcs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    Nenhuma OC encontrada com esses filtros.
                  </p>
                ) : (
                  filteredOcs.map((oc) => {
                    const isExp = expandedOcId === oc.ocId;
                    return (
                      <div key={oc.ocId} className="hover:bg-slate-50/70">
                        <button
                          type="button"
                          onClick={() => setExpandedOcId(isExp ? null : oc.ocId)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900">
                                #{oc.ocId}
                              </span>
                              <span className="truncate font-bold text-slate-800">
                                {oc.clientName}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  oc.isOpen
                                    ? "bg-sky-100 text-sky-900"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {oc.isOpen ? "Aberta" : "Fechada"}
                              </span>
                              {oc.comoUrgente && (
                                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-800">
                                  Urgente
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
                              <span className="font-semibold text-slate-700">
                                {oc.fechou}
                              </span>
                              <span>·</span>
                              <span>
                                {fmtBrDateShort(oc.aberturaData)} {oc.aberturaHora}
                              </span>
                              {oc.cidade && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {oc.cidade}/{oc.uf}
                                  </span>
                                </>
                              )}
                              {oc.durationMin !== null && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono">
                                    {oc.durationMin}m
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          {isExp ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                        </button>

                        {isExp && (
                          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-[11px] lg:grid-cols-2">
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                                Motivo
                              </div>
                              <p className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2.5 text-slate-700">
                                {oc.motivo || "—"}
                              </p>
                            </div>
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                                Solução / Andamento
                              </div>
                              <p className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2.5 text-slate-700">
                                {oc.solucao || "Sem solução registrada ainda."}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
