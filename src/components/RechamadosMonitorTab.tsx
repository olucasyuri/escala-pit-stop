"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  FolderOpen,
  Headphones,
  Loader2,
  MessageSquare,
  PhoneCall,
  Radio,
  RefreshCw,
  Repeat,
  Search,
  Shuffle,
  UserCheck,
} from "lucide-react";
import { ExecutiveSummaryBanner, KpiCard } from "@/components/KpiCard";
import type {
  RechamadoChannel,
  RechamadoScope,
  RechamadosMonitorResponse,
  SameDayRechamadoClient,
} from "@/types/rechamados";

type QuickFilter = "all" | "live" | "crossed" | "three_plus" | "open_oc";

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
      label: "Telefone ao Vivo",
      cls: "bg-rose-50 text-rose-800 border-rose-200",
    };
  }
  return {
    label: "PITSTOP",
    cls: "bg-sky-50 text-sky-800 border-sky-200",
  };
}

export function RechamadosMonitorTab() {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [scope, setScope] = useState<RechamadoScope>("pitstop_involved");
  const [filter, setFilter] = useState<QuickFilter>("all");
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const [data, setData] = useState<RechamadosMonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(
    async (dateIso: string, targetScope: RechamadoScope, isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/rechamados?date=${encodeURIComponent(
            dateIso
          )}&scope=${encodeURIComponent(targetScope)}${
            isRefresh ? "&refresh=1" : ""
          }&t=${Date.now()}`,
          { cache: "no-store" }
        );
        const rawText = await res.text();
        let json: (RechamadosMonitorResponse & { error?: string }) | null = null;
        try {
          json = JSON.parse(rawText) as RechamadosMonitorResponse & {
            error?: string;
          };
        } catch {
          throw new Error(
            res.status === 504
              ? "A consulta ao Softhubs demorou mais que o normal (timeout). Clique em 'Atualizar Agora'."
              : `Resposta inesperada do servidor (HTTP ${res.status}). Tente novamente.`
          );
        }
        if (!res.ok || !json) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Erro ao consultar monitor de rechamados."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadReport(selectedDate, scope, false);
  }, [selectedDate, scope, loadReport]);

  // Auto-atualização a cada 60s quando olhando o dia de hoje
  useEffect(() => {
    if (selectedDate !== todayIso) return;
    const id = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void loadReport(selectedDate, scope, true);
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [selectedDate, scope, todayIso, loadReport]);

  const filteredClients = useMemo(() => {
    const list = data?.clients ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((c: SameDayRechamadoClient) => {
      if (filter === "live" && !c.inLiveCallNow && !c.inLiveChatNow) return false;
      if (filter === "crossed" && !c.crossedChatAndPhone) return false;
      if (filter === "three_plus" && c.entriesCount < 3) return false;
      if (filter === "open_oc" && c.openOcsCount === 0) return false;
      if (!q) return true;
      return (
        c.clientName.toLowerCase().includes(q) ||
        c.primaryReason.toLowerCase().includes(q) ||
        c.problemSummary.toLowerCase().includes(q) ||
        c.currentHandler.toLowerCase().includes(q) ||
        c.allHandlers.some((h) => h.toLowerCase().includes(q)) ||
        (c.clientId ? c.clientId.includes(q) : false) ||
        c.entries.some((e) => (e.ocId ? String(e.ocId).includes(q) : false))
      );
    });
  }, [data, filter, search]);

  const liveNowList = useMemo(
    () => (data?.clients ?? []).filter((c) => c.inLiveCallNow || c.inLiveChatNow),
    [data]
  );

  const isToday = selectedDate === todayIso;

  return (
    <div className="space-y-5">
      {/* Cabeçalho Principal */}
      <section className="rounded-2xl border border-rose-300/70 bg-gradient-to-r from-[#240d18] via-[#1c132b] to-[#121f38] p-5 text-white shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-rose-400/40 bg-rose-500/20 text-rose-200">
              <Repeat className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  Rechamados do Dia — Radar em Tempo Real
                </h2>
                {isToday && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/25 px-2.5 py-0.5 text-[10px] font-bold text-rose-200 ring-1 ring-rose-400/40">
                    <Radio className="h-3 w-3 animate-pulse" />
                    Auto-sync 60s
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-rose-100/80">
                Identifica todo cliente que entrou <strong>2 ou mais vezes no mesmo dia</strong> cruzando <strong>Telefone (TV)</strong> + <strong>Chat</strong> + <strong>PITSTOP</strong> + <strong>Especialista</strong>, mostrando quem está atendendo agora, o motivo e um resumo do problema.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-rose-200" />
              <input
                type="date"
                value={selectedDate}
                max={todayIso}
                onChange={(e) => setSelectedDate(e.target.value || todayIso)}
                className="bg-transparent font-mono text-xs font-bold text-white focus:outline-none [color-scheme:dark]"
              />
            </div>

            <div className="inline-flex rounded-xl border border-white/15 bg-white/10 p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setScope("pitstop_involved")}
                className={`rounded-lg px-2.5 py-1 transition ${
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
                className={`rounded-lg px-2.5 py-1 transition ${
                  scope === "all"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-rose-100 hover:bg-white/10"
                }`}
              >
                Todos os Setores
              </button>
            </div>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void loadReport(selectedDate, scope, true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Atualizar Agora
            </button>
          </div>
        </div>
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

      {loading && !data ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500">
          <Loader2 className="h-7 w-7 animate-spin text-rose-600" />
          <p className="mt-3 text-xs font-semibold">
            Cruzando entradas do dia na TV Workdesk e no Softhubs...
          </p>
        </div>
      ) : !data ? null : (
        <>
          {/* Leitura Rápida Executiva */}
          <ExecutiveSummaryBanner
            status={
              data.kpis.liveNowCount > 0
                ? "critical"
                : data.kpis.crossedChatPhoneCount > 0 || data.kpis.critical3PlusCount > 0
                  ? "warning"
                  : "good"
            }
            eyebrow={`Leitura Rápida · Rechamados de ${selectedDate.slice(8, 10)}/${selectedDate.slice(5, 7)}`}
            headline={
              data.kpis.liveNowCount > 0
                ? `${data.kpis.liveNowCount} cliente(s) reincidente(s) em atendimento neste exato momento (${liveNowList.map((c) => c.clientName).slice(0, 2).join(", ")}${liveNowList.length > 2 ? "..." : ""}).`
                : data.kpis.totalRepeatClients > 0
                  ? `${data.kpis.totalRepeatClients} cliente(s) entraram 2+ vezes hoje — ${data.kpis.crossedChatPhoneCount} cruzaram Chat + Telefone.`
                  : "Nenhum cliente entrou mais de uma vez hoje neste filtro!"
            }
            description={`No total foram ${data.kpis.totalRepeatEntries} entradas repetidas (${data.kpis.critical3PlusCount} clientes já ligaram/chamaram 3× ou mais). Clique em qualquer cartão abaixo para abrir a linha do tempo completa com motivo e solução de cada atendimento.`}
            highlights={[
              {
                label: "Reincidentes",
                value: `${data.kpis.totalRepeatClients}`,
                tone: data.kpis.totalRepeatClients > 0 ? "warning" : "good",
              },
              {
                label: "Ao vivo agora",
                value: `${data.kpis.liveNowCount}`,
                tone: data.kpis.liveNowCount > 0 ? "critical" : "good",
              },
              {
                label: "Chat + Telefone",
                value: `${data.kpis.crossedChatPhoneCount}`,
                tone: data.kpis.crossedChatPhoneCount > 0 ? "warning" : "neutral",
              },
              {
                label: "OCs abertas",
                value: `${data.kpis.openOcsTotal}`,
                tone: data.kpis.openOcsTotal > 0 ? "warning" : "good",
              },
            ]}
          />

          {/* 4 KPIs Explicáveis */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              title="Clientes Reincidentes Hoje"
              value={data.kpis.totalRepeatClients}
              unit={`(${data.kpis.totalRepeatEntries} entradas)`}
              status={data.kpis.totalRepeatClients > 15 ? "warning" : "info"}
              statusLabel="2+ vezes no dia"
              icon={<Repeat className="h-4 w-4" />}
              summary="Clientes que abriram 2 ou mais atendimentos/chamadas somente hoje."
              helpWhat="Quantidade de clientes únicos que precisaram voltar a entrar em contato no mesmo dia."
              helpFormula="Agrupa OCs do dia (Softhubs) + ligações detectadas na TV Workdesk por cliente."
              helpTarget="Quanto menor, mais problemas resolvidos já no 1º contato."
            />

            <KpiCard
              title="Em Atendimento Agora"
              value={data.kpis.liveNowCount}
              unit="ao vivo"
              status={data.kpis.liveNowCount > 0 ? "critical" : "good"}
              statusLabel={data.kpis.liveNowCount > 0 ? "Agir agora" : "Livre"}
              icon={<Headphones className="h-4 w-4" />}
              summary="Clientes reincidentes que estão em linha ou chat neste instante."
              helpWhat="Destaca quem já entrou antes hoje e está conversando com um operador agora — chance ideal de resolver definitivo!"
              helpFormula="Cruzamento direto com a lista de solicitantes ativos da TV Workdesk."
              helpTarget="Apoiar o operador em linha para não gerar mais um retorno hoje."
            />

            <KpiCard
              title="Cruzaram Chat + Telefone"
              value={data.kpis.crossedChatPhoneCount}
              unit="clientes"
              status={data.kpis.crossedChatPhoneCount > 0 ? "warning" : "good"}
              statusLabel="Duplo canal"
              icon={<Shuffle className="h-4 w-4" />}
              summary="Clientes que tentaram resolver tanto no Chat quanto no Telefone hoje."
              helpWhat="Mostra casos onde o cliente não teve resolução satisfatória em um canal e pulou para o outro."
              helpFormula="Clientes com entradas simultâneas em CHAT e PITSTOP/TV no mesmo dia."
              helpTarget="Priorizar alinhamento entre Chat e Telefone para evitar retrabalho."
            />

            <KpiCard
              title="Críticos (3× ou mais hoje)"
              value={data.kpis.critical3PlusCount}
              unit="clientes"
              status={data.kpis.critical3PlusCount > 0 ? "critical" : "good"}
              statusLabel={data.kpis.critical3PlusCount > 0 ? "Alto risco" : "Sob controle"}
              icon={<AlertTriangle className="h-4 w-4" />}
              summary="Clientes que já voltaram 3 vezes ou mais no mesmo dia."
              helpWhat="Casos mais sensíveis do dia — alta probabilidade de reclamação ou insatisfação."
              helpFormula="Contagem de clientes com 3 ou mais entradas distintas na data."
              helpTarget="Assumir ou acompanhar de perto até o fechamento definitivo."
            />
          </div>

          {/* Barra de Filtros e Busca */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", `Todos (${data.clients.length})`],
                  ["live", `🔴 Em atendimento (${data.kpis.liveNowCount})`],
                  ["crossed", `🔀 Chat + Tel (${data.kpis.crossedChatPhoneCount})`],
                  ["three_plus", `🔥 3+ vezes (${data.kpis.critical3PlusCount})`],
                  [
                    "open_oc",
                    `📂 OC aberta (${data.clients.filter((c) => c.openOcsCount > 0).length})`,
                  ],
                ] as Array<[QuickFilter, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    filter === id
                      ? "bg-navy-900 text-white shadow-sm"
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 lg:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, operador, OC ou motivo..."
                className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-rose-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Lista de Cards de Clientes Reincidentes */}
          {filteredClients.length === 0 ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-8 text-center text-xs font-semibold text-emerald-900">
              Nenhum cliente reincidente encontrado com esses filtros.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredClients.map((c) => {
                const isExp = expandedKey === c.clientKey;
                const borderCls = c.inLiveCallNow || c.inLiveChatNow
                  ? "border-rose-400 bg-rose-50/35 ring-1 ring-rose-200"
                  : c.severity === "critical"
                    ? "border-amber-300 bg-white"
                    : "border-slate-200 bg-white";

                return (
                  <article
                    key={c.clientKey}
                    className={`overflow-hidden rounded-2xl border shadow-sm transition ${borderCls}`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedKey(isExp ? null : c.clientKey)}
                      className="flex w-full flex-col gap-3 p-4 text-left"
                    >
                      {/* Linha 1: Nome + Badges + Contagem */}
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {c.inLiveCallNow && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                                <PhoneCall className="h-3 w-3 animate-pulse" />
                                EM LINHA AGORA
                              </span>
                            )}
                            {c.inLiveChatNow && !c.inLiveCallNow && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                                <MessageSquare className="h-3 w-3" />
                                EM CHAT AGORA
                              </span>
                            )}
                            <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-extrabold text-white">
                              {c.entriesCount}× hoje
                            </span>
                            {c.crossedChatAndPhone && (
                              <span className="rounded-full border border-purple-300 bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">
                                🔀 Chat + Telefone
                              </span>
                            )}
                            {c.hasUrgent && (
                              <span className="rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                                Urgente
                              </span>
                            )}
                            {c.openOcsCount > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                                <FolderOpen className="h-3 w-3" />
                                {c.openOcsCount} aberta(s)
                              </span>
                            )}
                          </div>

                          <h4 className="mt-1.5 text-sm font-extrabold text-slate-900">
                            {c.clientName}
                            {c.clientId && (
                              <span className="ml-2 font-mono text-[11px] font-semibold text-slate-400">
                                #{c.clientId}
                              </span>
                            )}
                            {c.cityUf && (
                              <span className="ml-2 text-[11px] font-medium text-slate-500">
                                · {c.cityUf}
                              </span>
                            )}
                          </h4>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-right text-[11px]">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">
                              {c.inLiveCallNow || c.inLiveChatNow
                                ? "Atendendo agora"
                                : c.openOcsCount > 0
                                  ? "Com agora"
                                  : "Último atendimento"}
                            </span>
                            <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                              <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                              {c.currentHandler}
                              {c.liveOperators[0]?.liveTalkSeconds
                                ? ` (${fmtTalkSec(c.liveOperators[0].liveTalkSeconds)})`
                                : ""}
                            </span>
                          </div>
                          {isExp ? (
                            <ChevronUp className="h-4 w-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400" />
                          )}
                        </div>
                      </div>

                      {/* Linha 2: Motivo & Resumo do Problema */}
                      <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs lg:grid-cols-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Motivo Principal
                          </span>
                          <p className="mt-0.5 font-bold text-slate-900">
                            {c.primaryReason}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Resumo do Problema
                          </span>
                          <p className="mt-0.5 leading-snug text-slate-700">
                            {c.problemSummary}
                          </p>
                        </div>
                      </div>

                      {/* Linha 3: Canais, Horário, Atendentes e Sinais */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {c.channels.map((ch) => {
                            const b = channelBadge(ch);
                            return (
                              <span
                                key={ch}
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${b.cls}`}
                              >
                                {b.label}
                              </span>
                            );
                          })}
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                            <Clock className="h-3 w-3" />
                            {c.firstTime} → {c.lastTime}
                          </span>
                          {c.signals.map((sg) => (
                            <span
                              key={sg}
                              className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900"
                            >
                              {sg}
                            </span>
                          ))}
                        </div>
                        <span className="text-[10px] font-medium text-slate-500">
                          Atendentes hoje:{" "}
                          <strong className="text-slate-700">
                            {c.allHandlers.join(" → ")}
                          </strong>
                        </span>
                      </div>
                    </button>

                    {/* Linha do Tempo Completa (Expansível) */}
                    {isExp && (
                      <div className="space-y-2 border-t border-slate-200 bg-slate-50/70 px-4 py-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Linha do Tempo das Entradas Hoje ({c.entries.length})
                        </p>
                        {c.entries.map((e, idx) => {
                          const cb = channelBadge(e.channel);
                          return (
                            <div
                              key={`${e.ocId || "tv"}-${idx}`}
                              className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                    {e.timeHHMM}
                                  </span>
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${cb.cls}`}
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
                                    {e.isOpen ? "Em aberto" : "Fechada"}
                                  </span>
                                </div>
                                <span className="font-semibold text-slate-700">
                                  Responsável: <strong>{e.owner}</strong>
                                </span>
                              </div>
                              <p className="mt-1.5 whitespace-pre-wrap text-[11px] text-slate-700">
                                <strong>Motivo:</strong>{" "}
                                {e.reasonFull || e.reasonTitle}
                              </p>
                              {e.solutionFull && (
                                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">
                                  <strong>Solução / Andamento:</strong>{" "}
                                  {e.solutionFull}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
