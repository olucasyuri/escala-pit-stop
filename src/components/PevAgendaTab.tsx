"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  FolderOpen,
  Laptop,
  Loader2,
  MapPin,
  Palmtree,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  PEV_REGIONS,
  type PevAgendaPeriod,
  type PevDashboardResponse,
  type PevMember,
  type PevRegion,
  type PevRoleType,
} from "@/types/pev";

interface PevAgendaTabProps {
  isAdmin: boolean;
  onOpenAbsences: () => void;
  onOpenRhid: () => void;
  onToast?: (msg: string) => void;
}

const ROLE_LABELS: Record<PevRoleType, string> = {
  EFETIVO: "Efetivo",
  ESTAGIARIO: "Estagiário",
  EXTERNO: "Externo",
  RETAGUARDA: "Retaguarda",
};

const ABSENCE_SHORT: Record<string, string> = {
  ferias: "Férias",
  folga: "Folga",
  falta: "Falta",
  atestado: "Atestado",
  licenca: "Licença",
};

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

export function PevAgendaTab({
  isAdmin,
  onOpenAbsences,
  onOpenRhid,
  onToast,
}: PevAgendaTabProps) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [period, setPeriod] = useState<PevAgendaPeriod>("today");
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedRegion, setSelectedRegion] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [data, setData] = useState<PevDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal de gerenciamento da equipe PEV
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editingMember, setEditingMember] = useState<PevMember | null>(null);
  const [formName, setFormName] = useState("");
  const [formAgendaName, setFormAgendaName] = useState("");
  const [formRegion, setFormRegion] = useState<PevRegion>("Aracaju");
  const [formRole, setFormRole] = useState<PevRoleType>("EFETIVO");
  const [formStart, setFormStart] = useState("08:00");
  const [formEnd, setFormEnd] = useState("18:00");
  const [formRhidName, setFormRhidName] = useState("");
  const [formActive, setFormActive] = useState(true);
  const [savingMember, setSavingMember] = useState(false);

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          period,
          region: selectedRegion,
          t: String(Date.now()),
        });
        if (period === "date") qs.set("date", selectedDate);
        if (forceRefresh) qs.set("refresh", "1");

        const res = await fetch(`/api/pev/dashboard?${qs.toString()}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as PevDashboardResponse & { error?: string };
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Erro ao carregar produção PEV."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, selectedDate, selectedRegion]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const filteredCollabs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.collaborators || []).filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.region.toLowerCase().includes(q) ||
        c.ocs.some(
          (o) =>
            o.clientName.toLowerCase().includes(q) ||
            o.motivoTitle.toLowerCase().includes(q) ||
            o.cityUf.toLowerCase().includes(q)
        )
      );
    });
  }, [data, search]);

  const openNewMember = () => {
    setEditingMember(null);
    setFormName("");
    setFormAgendaName("");
    setFormRegion(
      selectedRegion !== "all" ? (selectedRegion as PevRegion) : "Aracaju"
    );
    setFormRole("EFETIVO");
    setFormStart("08:00");
    setFormEnd("18:00");
    setFormRhidName("");
    setFormActive(true);
    setShowTeamModal(true);
  };

  const openEditMember = (m: PevMember) => {
    setEditingMember(m);
    setFormName(m.name);
    setFormAgendaName(m.agendaName);
    setFormRegion(m.region);
    setFormRole(m.roleType);
    setFormStart(m.scheduledStart);
    setFormEnd(m.scheduledEnd);
    setFormRhidName(m.rhidPersonName || "");
    setFormActive(m.active);
    setShowTeamModal(true);
  };

  const handleSaveMember = async () => {
    if (!formName.trim()) {
      onToast?.("Informe o nome do colaborador.");
      return;
    }
    setSavingMember(true);
    try {
      const res = await fetch("/api/pev/members", {
        method: editingMember ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingMember ? { id: editingMember.id } : {}),
          name: formName.trim(),
          agendaName: (formAgendaName || formName).trim(),
          region: formRegion,
          roleType: formRole,
          scheduledStart: formStart,
          scheduledEnd: formEnd,
          rhidPersonName: formRhidName.trim() || null,
          active: formActive,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      onToast?.(
        editingMember
          ? "Colaborador PEV atualizado!"
          : "Colaborador PEV adicionado!"
      );
      setEditingMember(null);
      setFormName("");
      setFormAgendaName("");
      await loadData(true);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Erro ao salvar colaborador.");
    } finally {
      setSavingMember(false);
    }
  };

  const handleDeleteMember = async (m: PevMember) => {
    if (!window.confirm(`Remover "${m.name}" do cadastro PEV?`)) return;
    try {
      const res = await fetch(
        `/api/pev/members?id=${encodeURIComponent(m.id)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
      onToast?.("Colaborador PEV removido.");
      await loadData(true);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Erro ao excluir.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <section className="rounded-2xl border border-teal-300/60 bg-gradient-to-r from-[#0b2a2d] via-[#13203b] to-[#1a1530] px-4 py-4 text-white shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-300/40 bg-teal-500/20 text-teal-200">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  Agenda PEV — Remoto × Presencial (7 Regiões)
                </h2>
                <span className="rounded-full bg-teal-500/25 px-2.5 py-0.5 text-[10px] font-bold text-teal-100 ring-1 ring-teal-300/40">
                  Separado da Matriz
                </span>
              </div>
              <p className="mt-0.5 text-xs text-teal-100/80">
                Produção via Softhubs (<code className="rounded bg-white/10 px-1">fechou_setor = PEV</code>). OCs com <strong>PRESENCIAL</strong> ou viagem são externas; demais são internas/remotas.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-[11px] font-bold">
              {(
                [
                  ["today", "Hoje"],
                  ["yesterday", "Ontem"],
                  ["7d", "7 dias"],
                  ["month", "Mês"],
                ] as Array<[PevAgendaPeriod, string]>
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPeriod(k)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    period === k
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-teal-100 hover:bg-white/10"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-xs">
              <Calendar className="h-3.5 w-3.5 text-teal-200" />
              <input
                type="date"
                value={selectedDate}
                max={todayIso}
                onChange={(e) => {
                  const val = e.target.value || todayIso;
                  setSelectedDate(val);
                  setPeriod("date");
                }}
                className="bg-transparent font-mono text-[11px] font-bold text-white focus:outline-none [color-scheme:dark]"
              />
            </div>

            <button
              type="button"
              onClick={openNewMember}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20"
            >
              <Users className="h-3.5 w-3.5" />
              Equipe PEV
            </button>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void loadData(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-500 px-2.5 py-1.5 text-[11px] font-extrabold text-[#062224] hover:bg-teal-400 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Atualizar
            </button>
          </div>
        </div>
      </section>

      {/* Alerta vermelho: OFF hoje COM OCs abertas */}
      {(data?.offWithOpenOcsAlerts.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <strong className="text-rose-800">
              Atenção Control Desk: {data!.offWithOpenOcsAlerts.length} colaborador(es) PEV ausente(s) COM OCs abertas:
            </strong>
            {data!.offWithOpenOcsAlerts.map((a) => (
              <span
                key={`${a.memberName}-${a.region}`}
                className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white"
              >
                {a.memberName} ({a.region}) · {ABSENCE_SHORT[a.absenceType] || a.absenceType}
                {!a.announcedInAdvance ? " ⚠️ sem aviso" : ""} · {a.openOcs} aberta(s)
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={onOpenAbsences}
            className="text-[11px] font-bold text-rose-800 underline"
          >
            Gerenciar Ausências
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}
      {data?.warning && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900">
          ⚠️ {data.warning}
        </div>
      )}

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {[
          ["Total OCs", data?.kpis.totalOcs ?? 0, "text-slate-900", `${data?.kpis.closedOcs ?? 0} fechadas`],
          ["Remoto (Interno)", data?.kpis.remotoCount ?? 0, "text-sky-700", `${100 - (data?.kpis.presencialPct ?? 0)}% do total`],
          ["Presencial (Externa)", data?.kpis.presencialCount ?? 0, "text-amber-700", `${data?.kpis.presencialPct ?? 0}% do total`],
          ["Horário Marcado", data?.kpis.scheduledCount ?? 0, "text-indigo-700", "agendadas / trein."],
          ["Em Aberto (30d)", data?.kpis.openOcs ?? 0, "text-rose-700", `${data?.kpis.activeCollaborators ?? 0} ativos`],
          ["OFF Hoje", data?.kpis.offTodayCount ?? 0, "text-purple-700", `${data?.kpis.offWithOpenOcsCount ?? 0} c/ OC aberta`],
        ].map(([label, val, cls, sub]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {label}
            </p>
            <p className={`mt-1 font-mono text-2xl font-black ${cls}`}>{val}</p>
            <p className="text-[10px] font-semibold text-slate-400">{sub}</p>
          </div>
        ))}
      </section>

      {/* Cards das 7 Regiões */}
      <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {(data?.regions || PEV_REGIONS.map((region) => ({
          region,
          collaboratorsCount: 0,
          activeTodayCount: 0,
          offTodayCount: 0,
          totalOcs: 0,
          closedOcs: 0,
          openOcs: 0,
          remotoCount: 0,
          presencialCount: 0,
          scheduledCount: 0,
          presencialPct: 0,
        }))).map((reg) => {
          const isSelected = selectedRegion === reg.region;
          return (
            <button
              key={reg.region}
              type="button"
              onClick={() =>
                setSelectedRegion(isSelected ? "all" : reg.region)
              }
              className={`rounded-xl border p-3 text-left transition shadow-sm ${
                isSelected
                  ? "border-teal-500 bg-teal-50 ring-2 ring-teal-300"
                  : "border-slate-200 bg-white hover:border-teal-300"
              }`}
            >
              <div className="flex items-start justify-between gap-1">
                <span className="text-[11px] font-extrabold leading-tight text-slate-900">
                  {reg.region}
                </span>
                {reg.offTodayCount > 0 && (
                  <span className="rounded bg-purple-100 px-1 py-0.5 text-[9px] font-bold text-purple-800">
                    {reg.offTodayCount} OFF
                  </span>
                )}
              </div>
              <p className="mt-1.5 font-mono text-xl font-black text-slate-900">
                {reg.totalOcs}{" "}
                <span className="text-[10px] font-semibold text-slate-400">OCs</span>
              </p>
              <div className="mt-1 flex flex-wrap gap-1 text-[9px] font-bold">
                <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-800">
                  💻 {reg.remotoCount}
                </span>
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                  🚗 {reg.presencialCount}
                </span>
                {reg.openOcs > 0 && (
                  <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-800">
                    {reg.openOcs} ab.
                  </span>
                )}
              </div>
              <p className="mt-1 text-[9px] text-slate-400">
                {reg.activeTodayCount}/{reg.collaboratorsCount} com prod.
              </p>
            </button>
          );
        })}
      </section>

      {/* Filtro rápido + Busca */}
      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedRegion("all")}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              selectedRegion === "all"
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
          >
            Todas (7)
          </button>
          <button
            type="button"
            onClick={onOpenRhid}
            className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-900 hover:bg-teal-100"
          >
            Abrir Auditoria Ponto × Agenda →
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar colaborador, cliente ou cidade..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-teal-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Lista de Colaboradores PEV */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-extrabold text-slate-900">
            Produção por Colaborador ({filteredCollabs.length})
          </h3>
          {data?.startDate && (
            <span className="font-mono text-[11px] text-slate-500">
              {data.startDate === data.endDate
                ? data.startDate.split("-").reverse().join("/")
                : `${data.startDate.split("-").reverse().join("/")} → ${data.endDate.split("-").reverse().join("/")}`}
            </span>
          )}
        </div>

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Consultando Agenda PEV no Softhubs...
          </div>
        ) : filteredCollabs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Nenhum colaborador PEV encontrado para o filtro selecionado.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredCollabs.map((c) => {
              const rowKey = `${c.region}:${c.agendaName}`;
              const isExp = expandedKey === rowKey;
              return (
                <div
                  key={rowKey}
                  className={
                    c.liveStatus === "off" && c.openOcs > 0
                      ? "bg-rose-50/70"
                      : c.liveStatus === "off"
                        ? "bg-purple-50/40"
                        : "hover:bg-slate-50/70"
                  }
                >
                  <div className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.2fr)_140px] lg:items-center">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-extrabold text-slate-900">
                          {c.name}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {ROLE_LABELS[c.roleType]}
                        </span>
                        {!c.isRegistered && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                            Novo na agenda
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span className="font-semibold text-teal-800">{c.region}</span>
                        <span>· Escala {c.scheduledStart}–{c.scheduledEnd}</span>
                      </div>
                    </div>

                    <div>
                      {c.liveStatus === "off" && c.activeAbsence ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-purple-300 bg-purple-100 px-2.5 py-1 text-[11px] font-extrabold text-purple-900">
                          <Palmtree className="h-3.5 w-3.5" />
                          {ABSENCE_SHORT[c.activeAbsence.type] || c.activeAbsence.type}
                          {!c.activeAbsence.announcedInAdvance ? " ⚠️ Sem aviso" : ""}
                        </span>
                      ) : c.liveStatus === "presencial" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-900">
                          <Car className="h-3.5 w-3.5" />
                          Externa Presencial
                        </span>
                      ) : c.liveStatus === "remoto" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-100 px-2.5 py-1 text-[11px] font-extrabold text-sky-900">
                          <Laptop className="h-3.5 w-3.5" />
                          Interno / Remoto
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                          Sem produção no período
                        </span>
                      )}
                      <p className="mt-1 flex items-center gap-1 font-mono text-[10px] text-slate-500">
                        <Clock className="h-3 w-3" />
                        {c.firstActivityHHMM || "--:--"} → {c.lastActivityHHMM || "--:--"}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="rounded-lg bg-slate-900 px-2 py-1 font-mono text-white">
                        {c.totalOcs} OCs
                      </span>
                      <span className="rounded-lg bg-sky-50 px-2 py-1 text-sky-900 ring-1 ring-sky-200">
                        💻 {c.remotoCount}
                      </span>
                      <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-900 ring-1 ring-amber-200">
                        🚗 {c.presencialCount}
                      </span>
                      {c.scheduledCount > 0 && (
                        <span className="rounded-lg bg-indigo-50 px-2 py-1 text-indigo-900 ring-1 ring-indigo-200">
                          🕒 {c.scheduledCount}
                        </span>
                      )}
                      {c.openOcs > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-lg bg-rose-50 px-2 py-1 text-rose-800 ring-1 ring-rose-200">
                          <FolderOpen className="h-3 w-3" />
                          {c.openOcs} ab.
                        </span>
                      )}
                    </div>

                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExp ? null : rowKey)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        OCs ({c.ocs.length})
                        {isExp ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExp && (
                    <div className="border-t border-slate-200 bg-slate-50/90 px-4 py-3">
                      {c.ocs.length === 0 ? (
                        <p className="text-xs text-slate-500">Nenhuma OC registrada neste período.</p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                          {c.ocs.map((o, idx) => (
                            <div
                              key={`${o.ocId || idx}-${o.openTimeHHMM}`}
                              className="rounded-xl border border-slate-200 bg-white p-2.5 text-[11px]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <div className="flex flex-wrap items-center gap-1">
                                  {o.ocId && (
                                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                      #{o.ocId}
                                    </span>
                                  )}
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                                      o.isPresencial
                                        ? "bg-amber-100 text-amber-900"
                                        : "bg-sky-100 text-sky-900"
                                    }`}
                                  >
                                    {o.isPresencial ? "PRESENCIAL" : "REMOTO"}
                                  </span>
                                  {o.isScheduled && (
                                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-extrabold text-indigo-900">
                                      HORÁRIO MARCADO
                                    </span>
                                  )}
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                      o.isOpen
                                        ? "bg-rose-100 text-rose-800"
                                        : "bg-emerald-100 text-emerald-800"
                                    }`}
                                  >
                                    {o.isOpen ? "Aberta" : "Fechada"}
                                  </span>
                                </div>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {o.openDate.slice(8, 10)}/{o.openDate.slice(5, 7)} · ab. {o.openTimeHHMM} · {o.startHHMM}{o.endHHMM ? `→${o.endHHMM}` : ""}
                                </span>
                              </div>
                              <p className="mt-1 font-bold text-slate-900">
                                {o.clientName}{" "}
                                {o.cityUf && (
                                  <span className="font-normal text-slate-500">
                                    ({o.cityUf})
                                  </span>
                                )}
                              </p>
                              <p className="mt-0.5 line-clamp-2 text-slate-600">
                                {o.motivoTitle}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Filas / Stand By (ex.: Ipatinga Stand By) */}
      {(data?.standbyQueues.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-sm">
          <h3 className="text-sm font-extrabold text-amber-950">
            📦 Filas / Stand By PEV ({data!.standbyQueues.length})
          </h3>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data!.standbyQueues.map((q) => (
              <div
                key={q.name}
                className="flex items-center justify-between rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-extrabold text-slate-900">{q.name}</p>
                  <p className="text-[11px] text-slate-500">{q.region}</p>
                </div>
                <span className="rounded-full bg-rose-100 px-2.5 py-1 font-mono text-[11px] font-extrabold text-rose-800">
                  {q.openOcs} abertas
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Modal: Gerenciar Equipe PEV */}
      {showTeamModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setShowTeamModal(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0b2a2d] px-5 py-3.5 text-white">
              <h3 className="text-sm font-extrabold">
                Equipe PEV ({data?.members.length ?? 0} cadastrados)
              </h3>
              <button
                type="button"
                onClick={() => setShowTeamModal(false)}
                className="rounded-lg p-1 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3 sm:grid-cols-3">
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Nome exibição *"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  type="text"
                  value={formAgendaName}
                  onChange={(e) => setFormAgendaName(e.target.value)}
                  placeholder="Nome na Agenda (fechou)"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <select
                  value={formRegion}
                  onChange={(e) => setFormRegion(e.target.value as PevRegion)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                >
                  {PEV_REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as PevRoleType)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {(Object.keys(ROLE_LABELS) as PevRoleType[]).map((rt) => (
                    <option key={rt} value={rt}>
                      {ROLE_LABELS[rt]}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <input
                    type="time"
                    value={formStart}
                    onChange={(e) => setFormStart(e.target.value)}
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono"
                  />
                  <input
                    type="time"
                    value={formEnd}
                    onChange={(e) => setFormEnd(e.target.value)}
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono"
                  />
                </div>
                <input
                  type="text"
                  value={formRhidName}
                  onChange={(e) => setFormRhidName(e.target.value)}
                  placeholder="Nome exato no RHiD (opc.)"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex items-center justify-between gap-2 sm:col-span-3">
                  <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={formActive}
                      onChange={(e) => setFormActive(e.target.checked)}
                    />
                    Ativo
                  </label>
                  <div className="flex gap-2">
                    {editingMember && (
                      <button
                        type="button"
                        onClick={openNewMember}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-600"
                      >
                        Cancelar edição
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingMember}
                      onClick={() => void handleSaveMember()}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-600 disabled:opacity-60"
                    >
                      {savingMember ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      {editingMember ? "Salvar Alterações" : "Adicionar"}
                    </button>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {(data?.members || []).map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {m.name}{" "}
                        {!m.active && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] text-slate-600">
                            Inativo
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {m.region} · {ROLE_LABELS[m.roleType]} · {m.scheduledStart}–{m.scheduledEnd}
                        {m.rhidPersonName ? ` · RHiD: ${m.rhidPersonName}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditMember(m)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        Editar
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMember(m)}
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
