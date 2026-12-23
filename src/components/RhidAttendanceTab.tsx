"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Clock,
  Fingerprint,
  Loader2,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import {
  formatSignedMinutes,
  formatUnsignedMinutes,
  type RhidDetailResponse,
  type RhidEmployeeSummary,
  type RhidOverviewResponse,
} from "@/types/rhid";
import type { CallCenterAgent, ControlDeskMember } from "@/types/schedule";
import { ExecutiveSummaryBanner, KpiCard } from "@/components/KpiCard";

interface RhidAttendanceTabProps {
  agents: CallCenterAgent[];
  controlDeskMembers: ControlDeskMember[];
}

type FilterKey =
  | "all"
  | "my_team"
  | "punched"
  | "bh_positive"
  | "bh_negative"
  | "attention";

type SortKey = "name" | "bh_desc" | "bh_asc" | "first_punch";

function normalizeName(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function formatBrDateShort(iso: string): string {
  if (!iso || iso.length < 10) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function formatDayMonthBr(iso: string): string {
  if (!iso || iso.length < 10) return "—";
  const [, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}`;
}

function getWeekdayShortBr(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  return names[dt.getUTCDay()] || "";
}

function shiftIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

const STATUS_BADGE: Record<
  RhidEmployeeSummary["statusTag"],
  { label: string; cls: string }
> = {
  trabalhando: {
    label: "Em expediente",
    cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  concluido: {
    label: "Ponto OK",
    cls: "bg-sky-100 text-sky-800 border-sky-200",
  },
  atraso: {
    label: "Atraso",
    cls: "bg-amber-100 text-amber-900 border-amber-300",
  },
  pendencia: {
    label: "Pendência",
    cls: "bg-rose-100 text-rose-800 border-rose-300",
  },
  folga: {
    label: "Folga",
    cls: "bg-stone-100 text-stone-600 border-stone-200",
  },
  falta: {
    label: "Falta",
    cls: "bg-rose-100 text-rose-800 border-rose-300",
  },
  sem_batida: {
    label: "Sem batida",
    cls: "bg-stone-100 text-stone-500 border-stone-200",
  },
};

export function RhidAttendanceTab({
  agents,
  controlDeskMembers,
}: RhidAttendanceTabProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getLocalTodayIso()
  );
  const [overview, setOverview] = useState<RhidOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sortBy, setSortBy] = useState<SortKey>("name");

  // Drawer de Espelho Individual
  const [selectedEmp, setSelectedEmp] = useState<RhidEmployeeSummary | null>(
    null
  );
  const [detailRangeDays, setDetailRangeDays] = useState<number>(15);
  const [detail, setDetail] = useState<RhidDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Tokens de nomes cadastrados na escala do site para destaque "Minha Escala"
  const scheduleRosterMap = useMemo(() => {
    const items: { label: string; tokens: string[]; sector: string }[] = [];
    for (const a of agents) {
      if (!a.active) continue;
      const toks = normalizeName(a.name)
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      items.push({ label: a.name, tokens: toks, sector: "Call Center" });
    }
    for (const m of controlDeskMembers) {
      if (!m.active) continue;
      const toks = normalizeName(m.name)
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      items.push({ label: m.name, tokens: toks, sector: "Control Desk" });
    }
    return items;
  }, [agents, controlDeskMembers]);

  const matchRoster = useCallback(
    (rhidName: string): { label: string; sector: string } | null => {
      const norm = normalizeName(rhidName);
      for (const item of scheduleRosterMap) {
        if (item.tokens.length === 0) continue;
        if (item.tokens.every((t) => norm.includes(t))) {
          return { label: item.label, sector: item.sector };
        }
      }
      return null;
    },
    [scheduleRosterMap]
  );

  const loadOverview = useCallback(async (dateIso: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/rhid?mode=overview&date=${encodeURIComponent(
          dateIso
        )}&t=${Date.now()}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as RhidOverviewResponse & {
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(json.error || "Não foi possível sincronizar com o RHiD.");
        return;
      }
      setOverview(json);
    } catch {
      setErrorMsg("Erro de conexão ao consultar o RHiD.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(selectedDate);
  }, [selectedDate, loadOverview]);

  const loadDetail = useCallback(
    async (emp: RhidEmployeeSummary, daysBack: number) => {
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const endDate = overview?.todayIso || selectedDate;
        const startDate = shiftIso(endDate, -(daysBack - 1));
        const res = await fetch(
          `/api/rhid?mode=detail&personId=${emp.id}&personName=${encodeURIComponent(
            emp.name
          )}&startDate=${startDate}&endDate=${endDate}&t=${Date.now()}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as RhidDetailResponse & {
          error?: string;
        };
        if (!res.ok) {
          setDetailError(
            json.error || "Erro ao carregar espelho de ponto do colaborador."
          );
          return;
        }
        setDetail(json);
      } catch {
        setDetailError("Erro de conexão ao buscar espelho do RHiD.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [overview?.todayIso, selectedDate]
  );

  const openEmployeeDetail = (emp: RhidEmployeeSummary) => {
    setSelectedEmp(emp);
    setDetail(null);
    void loadDetail(emp, detailRangeDays);
  };

  useEffect(() => {
    if (selectedEmp) {
      void loadDetail(selectedEmp, detailRangeDays);
    }
  }, [detailRangeDays, selectedEmp, loadDetail]);

  const filteredEmployees = useMemo(() => {
    const list = overview?.employees || [];
    const q = normalizeName(search);

    const out = list.filter((e) => {
      if (q) {
        const hay = `${normalizeName(e.name)} ${e.registration}`;
        if (!hay.includes(q)) return false;
      }
      if (filter === "my_team") return Boolean(matchRoster(e.name));
      if (filter === "punched") return e.punchesCount > 0;
      if (filter === "bh_positive") return e.bhConsolidatedMinutes > 0;
      if (filter === "bh_negative") return e.bhConsolidatedMinutes < 0;
      if (filter === "attention") {
        return (
          e.hasPending ||
          e.statusTag === "atraso" ||
          e.statusTag === "falta" ||
          e.oddPunchesAlert
        );
      }
      return true;
    });

    return [...out].sort((a, b) => {
      if (sortBy === "bh_desc") {
        return b.bhConsolidatedMinutes - a.bhConsolidatedMinutes;
      }
      if (sortBy === "bh_asc") {
        return a.bhConsolidatedMinutes - b.bhConsolidatedMinutes;
      }
      if (sortBy === "first_punch") {
        const fa = a.firstPunch || "99:99";
        const fb = b.firstPunch || "99:99";
        if (fa !== fb) return fa.localeCompare(fb);
      }
      return a.name.localeCompare(b.name, "pt-BR");
    });
  }, [overview?.employees, search, filter, sortBy, matchRoster]);

  const myTeamCount = useMemo(() => {
    return (overview?.employees || []).filter((e) =>
      Boolean(matchRoster(e.name))
    ).length;
  }, [overview?.employees, matchRoster]);

  const totalPositiveMinutes = useMemo(() => {
    return (overview?.employees || [])
      .filter((e) => e.bhConsolidatedMinutes > 0)
      .reduce((acc, e) => acc + e.bhConsolidatedMinutes, 0);
  }, [overview?.employees]);

  const totalNegativeMinutes = useMemo(() => {
    return (overview?.employees || [])
      .filter((e) => e.bhConsolidatedMinutes < 0)
      .reduce((acc, e) => acc + e.bhConsolidatedMinutes, 0);
  }, [overview?.employees]);

  const todayRef = overview?.todayIso || getLocalTodayIso();

  return (
    <div className="space-y-5">
      {/* Banner superior com controle de data e sync */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#1a132b] via-[#241638] to-[#3a1624] p-5 text-amber-50 shadow-sm lg:flex-row lg:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/45 bg-amber-400/15 text-amber-300">
            <Fingerprint className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300/85">
              Integração Oficial RHiD (Control iD) · Tempo Real
            </p>
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-50">
              Ponto Eletrônico &amp; Banco de Horas da Equipe
            </h2>
            <p className="mt-0.5 text-xs text-amber-200/75">
              Acompanhe os horários reais de registro de ponto, pausas batidas e
              o saldo consolidado de Banco de Horas. Clique em qualquer
              colaborador para abrir o espelho completo.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(todayRef)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              selectedDate === todayRef
                ? "border-amber-300 bg-amber-400/20 text-amber-100"
                : "border-amber-400/30 bg-white/10 text-amber-200 hover:bg-white/20"
            }`}
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(shiftIso(todayRef, -1))}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              selectedDate === shiftIso(todayRef, -1)
                ? "border-amber-300 bg-amber-400/20 text-amber-100"
                : "border-amber-400/30 bg-white/10 text-amber-200 hover:bg-white/20"
            }`}
          >
            Ontem
          </button>
          <div className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-amber-300" />
            <input
              type="date"
              value={selectedDate}
              max={todayRef}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="rounded-xl border border-amber-400/40 bg-[#120d1f] py-2 pl-8 pr-3 font-mono text-xs font-semibold text-amber-100 focus:border-amber-300 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview(selectedDate)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b8860b] to-[#d4af37] px-3.5 py-2 text-xs font-bold text-[#1a132b] shadow-sm transition hover:brightness-110 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            {loading ? "Sincronizando..." : "Atualizar RHiD"}
          </button>
        </div>
      </div>

      {/* Resumo Executivo do Ponto & Banco */}
      {overview && (
        <ExecutiveSummaryBanner
          status={
            overview.pendingCount >= 5
              ? "warning"
              : overview.punchedCount > 0
                ? "good"
                : "info"
          }
          eyebrow={`Leitura Rápida · Ponto & Banco RHiD (${formatBrDateShort(selectedDate)})`}
          headline={`${overview.punchedCount} de ${overview.totalActive} colaboradores ativos bateram ponto em ${formatBrDateShort(selectedDate)}${overview.pendingCount > 0 ? ` — ${overview.pendingCount} com atenção/pendência` : ""}.`}
          description={`O banco de horas soma ${formatSignedMinutes(totalPositiveMinutes)} positivos (${overview.positiveBhCount} pessoas com crédito) e ${formatSignedMinutes(totalNegativeMinutes)} negativos (${overview.negativeBhCount} devendo horas). Clique em qualquer colaborador na tabela para abrir o espelho completo e no ? de cada cartão para entender o indicador.`}
          highlights={[
            { label: "Com batida", value: `${overview.punchedCount}/${overview.totalActive}`, tone: "neutral" },
            { label: "Crédito (+)", value: formatSignedMinutes(totalPositiveMinutes), tone: "good" },
            { label: "Débito (−)", value: formatSignedMinutes(totalNegativeMinutes), tone: overview.negativeBhCount > 0 ? "warning" : "good" },
            { label: "Atenção", value: `${overview.pendingCount}`, tone: overview.pendingCount > 0 ? "warning" : "good" },
          ]}
        />
      )}

      {/* KPIs Explicáveis */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Bateram Ponto Hoje"
          value={overview ? `${overview.punchedCount}/${overview.totalActive}` : "—"}
          status="info"
          statusLabel={`Dia ${formatBrDateShort(selectedDate)}`}
          icon={<Clock className="h-4 w-4" />}
          progressPct={
            overview && overview.totalActive > 0
              ? (overview.punchedCount / overview.totalActive) * 100
              : 0
          }
          summary="Colaboradores ativos no RHiD com pelo menos 1 batida real registrada no dia."
          helpWhat="Quantidade de pessoas da empresa (ativas no dept 4 do RHiD) que registraram entrada ou pausa nesta data."
          helpFormula="Contagem de colaboradores com 1 ou mais batidas reais (exclui marcações projetadas de falta)."
          helpTarget="Quem está de folga ou férias não entra na cobrança de batida do dia."
        />

        <KpiCard
          title="Banco Positivo (Crédito)"
          value={overview ? `${overview.positiveBhCount}` : "—"}
          unit="pessoas"
          status="good"
          statusLabel="Horas a compensar"
          icon={<TrendingUp className="h-4 w-4" />}
          summary={`Soma acumulada: ${formatSignedMinutes(totalPositiveMinutes)} a favor dos colaboradores.`}
          helpWhat="Total de colaboradores com saldo positivo no Banco de Horas — ou seja, fizeram mais horas do que a jornada."
          helpFormula="Último saldo consolidado fechado no RHiD antes de hoje (evita distorcer o turno em andamento)."
          helpTarget="Pode ser usado para planejar folgas compensatórias."
        />

        <KpiCard
          title="Banco Negativo (Débito)"
          value={overview ? `${overview.negativeBhCount}` : "—"}
          unit="pessoas"
          status={overview && overview.negativeBhCount > 0 ? "warning" : "good"}
          statusLabel="Horas devidas"
          icon={<TrendingDown className="h-4 w-4" />}
          summary={`Soma acumulada: ${formatSignedMinutes(totalNegativeMinutes)} abaixo da jornada contratual.`}
          helpWhat="Colaboradores com saldo devedor no Banco de Horas (atrasos, saídas antecipadas ou faltas)."
          helpFormula="Último saldo consolidado fechado no RHiD antes de hoje."
          helpTarget="Acompanhar semanalmente para evitar acúmulo grande."
        />

        <KpiCard
          title="Atenção / Pendências"
          value={overview ? overview.pendingCount : "—"}
          unit="pessoas"
          status={
            overview && overview.pendingCount >= 5
              ? "warning"
              : overview && overview.pendingCount > 0
                ? "info"
                : "good"
          }
          statusLabel={overview && overview.pendingCount === 0 ? "Tudo certo" : "Revisar"}
          icon={<AlertTriangle className="h-4 w-4" />}
          summary={
            overview?.syncedAt
              ? `Atraso, falta ou batida ímpar. Atualizado às ${new Date(overview.syncedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.`
              : "Aguardando sincronização com o RHiD..."
          }
          helpWhat="Colaboradores que exigem conferência do gestor nesta data."
          helpFormula="Soma de casos com atraso (>5m), falta no dia fechado ou número ímpar de batidas."
          helpTarget="Conferir se o colaborador esqueceu de bater saída/volta ou precisa de ajuste no RH."
        />
      </div>

      {/* Barra de Busca, Filtros e Ordenação */}
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-[#fffdf8] p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {
                id: "all",
                label: `Todos (${overview?.totalActive ?? 0})`,
              },
              {
                id: "my_team",
                label: `Minha Escala (${myTeamCount})`,
              },
              {
                id: "punched",
                label: `Com Batida (${overview?.punchedCount ?? 0})`,
              },
              {
                id: "bh_positive",
                label: `Banco + (${overview?.positiveBhCount ?? 0})`,
              },
              {
                id: "bh_negative",
                label: `Banco − (${overview?.negativeBhCount ?? 0})`,
              },
              {
                id: "attention",
                label: `Atenção (${overview?.pendingCount ?? 0})`,
              },
            ] as { id: FilterKey; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                filter === item.id
                  ? "bg-[#1a132b] text-amber-100 shadow-sm"
                  : "border border-amber-200 bg-white text-stone-600 hover:bg-amber-50"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar colaborador..."
              className="w-full rounded-xl border border-stone-300 bg-white py-1.5 pl-8 pr-3 text-xs text-stone-900 focus:border-amber-600 focus:outline-none"
            />
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2 py-1 text-xs text-stone-600">
            <ArrowUpDown className="h-3.5 w-3.5 text-stone-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="bg-transparent text-xs font-semibold text-stone-700 focus:outline-none"
            >
              <option value="name">Ordem A–Z</option>
              <option value="bh_desc">Maior Banco (+)</option>
              <option value="bh_asc">Menor Banco (−)</option>
              <option value="first_punch">1ª Batida do dia</option>
            </select>
          </div>
        </div>
      </div>

      {/* Erro se houver */}
      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Tabela Principal */}
      <div className="overflow-hidden rounded-2xl border border-amber-200/80 bg-[#fffdf8] shadow-sm">
        {loading && !overview ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-xs text-stone-500">
            <Loader2 className="h-6 w-6 animate-spin text-amber-600" />
            <span>
              Consultando registros de ponto e Banco de Horas no RHiD...
            </span>
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500">
            Nenhum colaborador encontrado com os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-amber-200/80 bg-[#fbf6ea] text-[11px] font-bold uppercase tracking-wider text-stone-600">
                  <th className="px-4 py-3">Colaborador</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">
                    Batidas Reais ({formatDayMonthBr(selectedDate)})
                  </th>
                  <th className="px-3 py-3 text-center">Trabalhado</th>
                  <th className="px-3 py-3 text-right">
                    Banco de Horas (Saldo)
                  </th>
                  <th className="px-3 py-3 text-right">Espelho</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100">
                {filteredEmployees.map((emp) => {
                  const roster = matchRoster(emp.name);
                  const st = STATUS_BADGE[emp.statusTag];
                  const bhPos = emp.bhConsolidatedMinutes > 0;
                  const bhNeg = emp.bhConsolidatedMinutes < 0;

                  return (
                    <tr
                      key={emp.id}
                      onClick={() => openEmployeeDetail(emp)}
                      className="cursor-pointer transition hover:bg-amber-50/60"
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-col">
                          <span className="font-bold text-stone-900">
                            {emp.name}
                          </span>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-stone-500">
                            {emp.registration && (
                              <span className="font-mono">
                                Mat. {emp.registration}
                              </span>
                            )}
                            {roster && (
                              <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-900">
                                {roster.sector} · {roster.label}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${st.cls}`}
                          title={emp.alertTooltip || undefined}
                        >
                          {st.label}
                        </span>
                        {emp.lateEntryMinutes > 0 && (
                          <span className="mt-1 block font-mono text-[10px] font-semibold text-amber-800">
                            +{emp.lateEntryMinutes}m atraso
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {emp.realPunches.length === 0 ? (
                          <span className="text-[11px] italic text-stone-400">
                            Nenhum registro até o momento
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {emp.realPunches.map((p, idx) => (
                              <span
                                key={`${emp.id}-${idx}-${p.time}`}
                                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                                  idx === 0
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                    : idx % 2 === 1
                                      ? "border-amber-200 bg-amber-50/70 text-amber-900"
                                      : "border-sky-200 bg-sky-50 text-sky-900"
                                }`}
                                title={
                                  idx === 0
                                    ? "Entrada"
                                    : idx % 2 === 1
                                      ? "Saída / Início de pausa"
                                      : "Retorno"
                                }
                              >
                                {p.time}
                              </span>
                            ))}
                          </div>
                        )}
                        {emp.scheduleLabel !== "—" && (
                          <span className="mt-1 block text-[10px] text-stone-400">
                            Previsto RHiD: {emp.scheduleLabel}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-center font-mono text-xs font-bold text-stone-800">
                        {emp.workedMinutes > 0
                          ? formatUnsignedMinutes(emp.workedMinutes)
                          : "—"}
                      </td>

                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end">
                          <span
                            className={`rounded-lg px-2 py-0.5 font-mono text-xs font-extrabold ${
                              bhPos
                                ? "bg-emerald-100 text-emerald-800"
                                : bhNeg
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-stone-100 text-stone-700"
                            }`}
                          >
                            {formatSignedMinutes(emp.bhConsolidatedMinutes)}
                          </span>
                          <span className="mt-0.5 text-[10px] text-stone-400">
                            Consolidado até{" "}
                            {formatDayMonthBr(emp.bhConsolidatedDate)}
                            {emp.bhDailyCredDebMinutes !== 0 && (
                              <span
                                className={`ml-1 font-mono font-semibold ${
                                  emp.bhDailyCredDebMinutes > 0
                                    ? "text-emerald-600"
                                    : "text-rose-600"
                                }`}
                              >
                                ({formatSignedMinutes(emp.bhDailyCredDebMinutes)})
                              </span>
                            )}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEmployeeDetail(emp);
                          }}
                          className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-[#740001] transition hover:bg-amber-50"
                        >
                          Espelho →
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Nota explicativa sobre saldo consolidado */}
      <p className="text-[11px] text-stone-500">
        <strong>Nota:</strong> Na consulta de <strong>Hoje</strong>, o saldo de
        Banco de Horas exibido é o <strong>consolidado até o último dia fechado</strong>{" "}
        para evitar distorção enquanto o expediente de hoje ainda está em
        andamento. Batidas futuras previstas do RHiD são filtradas para mostrar
        apenas os registros reais.
      </p>

      {/* Slide-over Drawer: Espelho de Ponto & Extrato de Banco de Horas */}
      {selectedEmp && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0c0916]/65 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-2xl flex-col bg-[#fffdf8] shadow-2xl">
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-amber-400/30 bg-gradient-to-r from-[#1a132b] to-[#3a1624] px-5 py-4 text-amber-50">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300/80">
                  Espelho de Ponto &amp; Banco de Horas (RHiD)
                </p>
                <h3 className="font-display text-base font-bold text-amber-50">
                  {selectedEmp.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmp(null)}
                className="rounded-lg p-1.5 text-amber-200/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Period selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 bg-[#fbf6ea] px-5 py-3">
              <div className="flex items-center gap-1.5">
                {[7, 15, 30, 60].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDetailRangeDays(d)}
                    className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                      detailRangeDays === d
                        ? "bg-[#1a132b] text-amber-100"
                        : "border border-amber-200 bg-white text-stone-700 hover:bg-amber-50"
                    }`}
                  >
                    Últimos {d} dias
                  </button>
                ))}
              </div>
              {detail && (
                <span className="font-mono text-[11px] text-stone-500">
                  {formatBrDateShort(detail.startDate)} →{" "}
                  {formatBrDateShort(detail.endDate)}
                </span>
              )}
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {loadingDetail ? (
                <div className="flex flex-col items-center justify-center gap-2 py-16 text-xs text-stone-500">
                  <Loader2 className="h-5 w-5 animate-spin text-amber-600" />
                  <span>Carregando espelho do RHiD...</span>
                </div>
              ) : detailError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                  {detailError}
                </div>
              ) : detail ? (
                <div className="space-y-4">
                  {/* Resumo do período */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-amber-200 bg-white p-3">
                      <span className="block text-[10px] font-semibold text-stone-500">
                        Saldo Banco Atual
                      </span>
                      <strong
                        className={`mt-1 block font-mono text-base font-extrabold ${
                          detail.latestConsolidatedBhMinutes > 0
                            ? "text-emerald-700"
                            : detail.latestConsolidatedBhMinutes < 0
                              ? "text-rose-700"
                              : "text-stone-800"
                        }`}
                      >
                        {formatSignedMinutes(
                          detail.latestConsolidatedBhMinutes
                        )}
                      </strong>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-white p-3">
                      <span className="block text-[10px] font-semibold text-stone-500">
                        Trabalhado ({detailRangeDays}d)
                      </span>
                      <strong className="mt-1 block font-mono text-base font-extrabold text-stone-900">
                        {formatUnsignedMinutes(detail.totalWorkedMinutes)}
                      </strong>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-white p-3">
                      <span className="block text-[10px] font-semibold text-emerald-700">
                        Extras ({detailRangeDays}d)
                      </span>
                      <strong className="mt-1 block font-mono text-base font-extrabold text-emerald-700">
                        {formatUnsignedMinutes(detail.totalExtraMinutes)}
                      </strong>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-white p-3">
                      <span className="block text-[10px] font-semibold text-rose-700">
                        Atraso/Falta ({detailRangeDays}d)
                      </span>
                      <strong className="mt-1 block font-mono text-base font-extrabold text-rose-700">
                        {formatUnsignedMinutes(detail.totalDelayMinutes)}
                      </strong>
                    </div>
                  </div>

                  {/* Tabela dia a dia */}
                  <div className="overflow-hidden rounded-xl border border-amber-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-amber-200 bg-[#fbf6ea] text-[10px] font-bold uppercase tracking-wider text-stone-600">
                          <th className="px-3 py-2.5">Data</th>
                          <th className="px-3 py-2.5">Batidas Reais</th>
                          <th className="px-2.5 py-2.5 text-center">Trab.</th>
                          <th className="px-2.5 py-2.5 text-right">
                            Dia (+/-)
                          </th>
                          <th className="px-3 py-2.5 text-right">Saldo BH</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {detail.days.map((day) => {
                          const isToday = day.date === todayRef;
                          return (
                            <tr
                              key={day.date}
                              className={
                                day.isDayOff
                                  ? "bg-stone-50/70"
                                  : isToday
                                    ? "bg-amber-50/50"
                                    : ""
                              }
                            >
                              <td className="whitespace-nowrap px-3 py-2.5">
                                <span className="font-mono font-bold text-stone-900">
                                  {formatDayMonthBr(day.date)}
                                </span>
                                <span className="ml-1.5 text-[10px] text-stone-500">
                                  {getWeekdayShortBr(day.date)}
                                </span>
                                {isToday && (
                                  <span className="ml-1.5 rounded bg-amber-200 px-1 py-0.5 text-[9px] font-bold text-amber-900">
                                    Hoje
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                {day.isDayOff && day.realPunches.length === 0 ? (
                                  <span className="text-[11px] font-semibold text-stone-400">
                                    Folga
                                  </span>
                                ) : day.realPunches.length === 0 ? (
                                  <span className="text-[11px] text-rose-500">
                                    {day.isFullAbsence && !isToday
                                      ? "Falta / Sem registro"
                                      : "Sem batida"}
                                  </span>
                                ) : (
                                  <div className="flex flex-wrap gap-1">
                                    {day.realPunches.map((p, i) => (
                                      <span
                                        key={`${day.date}-${i}-${p.time}`}
                                        className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-stone-800"
                                      >
                                        {p.time}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-stone-700">
                                {day.workedMinutes > 0
                                  ? formatUnsignedMinutes(day.workedMinutes)
                                  : "—"}
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-mono text-[11px] font-bold">
                                {isToday ? (
                                  <span className="text-[10px] font-normal text-stone-400">
                                    em curso
                                  </span>
                                ) : day.bhDailyMinutes !== 0 ? (
                                  <span
                                    className={
                                      day.bhDailyMinutes > 0
                                        ? "text-emerald-700"
                                        : "text-rose-700"
                                    }
                                  >
                                    {formatSignedMinutes(day.bhDailyMinutes)}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center text-emerald-600">
                                    <CheckCircle2 className="h-3 w-3" />
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-[11px] font-extrabold">
                                {isToday ? (
                                  <span className="text-[10px] font-normal text-stone-400">
                                    parcial
                                  </span>
                                ) : (
                                  <span
                                    className={
                                      day.bhBalanceMinutes > 0
                                        ? "text-emerald-700"
                                        : day.bhBalanceMinutes < 0
                                          ? "text-rose-700"
                                          : "text-stone-700"
                                    }
                                  >
                                    {formatSignedMinutes(day.bhBalanceMinutes)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
