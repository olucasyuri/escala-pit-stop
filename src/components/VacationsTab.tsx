"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Palmtree,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  addDays,
  daysBetweenInclusive,
  daysDiff,
  formatBrDate,
  getAbsencePhase,
  getTodayIso,
  type AbsencePhase,
} from "@/lib/scheduleEngine";
import type {
  CallCenterAgent,
  ControlDeskMember,
  SectorType,
  TeamAbsence,
} from "@/types/schedule";

interface VacationsTabProps {
  absences: TeamAbsence[];
  agents: CallCenterAgent[];
  controlDeskMembers: ControlDeskMember[];
  initialPersonId?: string | null;
  onSaveVacation: (vacation: TeamAbsence) => Promise<{ error: string | null }>;
  onDeleteVacation: (id: string) => Promise<{ error: string | null }>;
}

const VACATION_PRESETS = [10, 15, 20, 30];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function VacationsTab({
  absences,
  agents,
  controlDeskMembers,
  initialPersonId = null,
  onSaveVacation,
  onDeleteVacation,
}: VacationsTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [phaseFilter, setPhaseFilter] = useState<"todos" | AbsencePhase>("todos");
  const [sectorFilter, setSectorFilter] = useState<"todos" | SectorType>("todos");
  const [search, setSearch] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(Boolean(initialPersonId));
  const [editing, setEditing] = useState<TeamAbsence | null>(null);
  const [preselectedPersonId, setPreselectedPersonId] = useState<string | null>(
    initialPersonId
  );

  const allPeople = useMemo(() => {
    const cc = agents
      .filter((a) => a.active)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((a) => ({
        id: a.id,
        name: a.name,
        sector: "call_center" as SectorType,
        subtitle: `Call Center · ${a.period}`,
      }));
    const cd = controlDeskMembers
      .filter((m) => m.active)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((m) => ({
        id: m.id,
        name: m.name,
        sector: "control_desk" as SectorType,
        subtitle: `Control Desk · ${m.defaultSchedule}`,
      }));
    return [...cc, ...cd];
  }, [agents, controlDeskMembers]);

  const vacations = useMemo(() => {
    return absences
      .filter((a) => a.reasonType === "ferias")
      .map((v) => {
        const phase = getAbsencePhase(v, todayIso);
        const totalDays = daysBetweenInclusive(v.startDate, v.endDate);
        const returnDate = addDays(v.endDate, 1);
        const daysRemaining = phase === "ativo" ? daysDiff(todayIso, v.endDate) + 1 : 0;
        const daysUntil = phase === "programado" ? daysDiff(todayIso, v.startDate) : 0;
        const progressPct =
          phase === "ativo"
            ? Math.min(
                100,
                Math.max(
                  8,
                  Math.round(((daysDiff(v.startDate, todayIso) + 1) / totalDays) * 100)
                )
              )
            : phase === "encerrado"
              ? 100
              : 0;
        return {
          ...v,
          phase,
          totalDays,
          returnDate,
          daysRemaining,
          daysUntil,
          progressPct,
        };
      })
      .sort((a, b) => {
        const order: Record<AbsencePhase, number> = { ativo: 0, programado: 1, encerrado: 2 };
        if (order[a.phase] !== order[b.phase]) return order[a.phase] - order[b.phase];
        return a.startDate.localeCompare(b.startDate);
      });
  }, [absences, todayIso]);

  // Detecta sobreposições de férias entre pessoas do mesmo setor
  const overlaps = useMemo(() => {
    const activeOrPlanned = vacations.filter((v) => v.phase !== "encerrado");
    const found: {
      key: string;
      sector: SectorType;
      personA: string;
      personB: string;
      overlapStart: string;
      overlapEnd: string;
    }[] = [];

    for (let i = 0; i < activeOrPlanned.length; i++) {
      for (let j = i + 1; j < activeOrPlanned.length; j++) {
        const a = activeOrPlanned[i];
        const b = activeOrPlanned[j];
        if (a.sector !== b.sector || a.personId === b.personId) continue;
        const start = a.startDate > b.startDate ? a.startDate : b.startDate;
        const end = a.endDate < b.endDate ? a.endDate : b.endDate;
        if (start <= end) {
          found.push({
            key: `${a.id}-${b.id}`,
            sector: a.sector,
            personA: a.personName,
            personB: b.personName,
            overlapStart: start,
            overlapEnd: end,
          });
        }
      }
    }
    return found;
  }, [vacations]);

  const stats = useMemo(() => {
    const inVacationNow = vacations.filter((v) => v.phase === "ativo").length;
    const scheduled = vacations.filter((v) => v.phase === "programado").length;
    const totalDays = vacations.reduce((acc, v) => acc + v.totalDays, 0);
    return { inVacationNow, scheduled, totalDays };
  }, [vacations]);

  const filtered = useMemo(() => {
    return vacations.filter((v) => {
      if (phaseFilter !== "todos" && v.phase !== phaseFilter) return false;
      if (sectorFilter !== "todos" && v.sector !== sectorFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!`${v.personName} ${v.reasonDetail}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [vacations, phaseFilter, sectorFilter, search]);

  return (
    <div className="space-y-6">
      {/* KPIs de Férias */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Em Férias Agora
            </span>
            <div className="rounded-lg bg-sky-50 p-2 text-sky-700">
              <Palmtree className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {stats.inVacationNow}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Colaboradores gozando férias hoje
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Programadas
            </span>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-700">
              <CalendarClock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {stats.scheduled}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Períodos futuros agendados
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total de Dias
            </span>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {stats.totalDays}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Dias de férias cadastrados no setor
          </p>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-sm ${
            overlaps.length > 0
              ? "border-amber-300 bg-amber-50/60"
              : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Sobreposições
            </span>
            <div
              className={`rounded-lg p-2 ${
                overlaps.length > 0
                  ? "bg-amber-100 text-amber-700"
                  : "bg-slate-100 text-slate-500"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {overlaps.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            {overlaps.length > 0
              ? "Pessoas do mesmo setor em férias juntas"
              : "Nenhum conflito de datas no setor"}
          </p>
        </div>
      </section>

      {/* Banner de alerta de sobreposição */}
      {overlaps.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Atenção — Sobreposição de Férias no Mesmo Setor
          </div>
          <div className="mt-2 space-y-1">
            {overlaps.map((ov) => (
              <p key={ov.key}>
                <strong>{ov.personA}</strong> e <strong>{ov.personB}</strong> (
                {ov.sector === "call_center" ? "Call Center" : "Control Desk"}) coincidem
                entre{" "}
                <span className="font-mono font-bold">
                  {formatBrDate(ov.overlapStart)} e {formatBrDate(ov.overlapEnd)}
                </span>
                .
              </p>
            ))}
          </div>
        </section>
      )}

      {/* Filtros + Botão Programar Férias */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
            {(
              [
                { id: "todos", label: `Todas (${vacations.length})` },
                { id: "ativo", label: `Em Férias (${stats.inVacationNow})` },
                { id: "programado", label: `Programadas (${stats.scheduled})` },
                { id: "encerrado", label: "Concluídas" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPhaseFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  phaseFilter === opt.id
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value as "todos" | SectorType)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="todos">Todos os setores</option>
            <option value="call_center">Call Center</option>
            <option value="control_desk">Control Desk</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar colaborador..."
              className="w-48 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs focus:border-navy-700 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setPreselectedPersonId(null);
              setDrawerOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Programar Férias
          </button>
        </div>
      </section>

      {/* Lista de Períodos de Férias */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
            <Palmtree className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-slate-800">
            Nenhum período de férias cadastrado ainda
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Cadastre o período de férias de cada colaborador (10, 15, 20 ou 30 dias). O
            sistema calcula a data de retorno, alerta sobreposições no setor e desconta
            automaticamente da escala e da capacidade TMA.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setPreselectedPersonId(null);
              setDrawerOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Programar primeiro período
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((v) => (
            <div
              key={v.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 border-l-4 border-l-sky-500 bg-white p-4 shadow-sm transition hover:shadow-md"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 font-mono text-xs font-bold text-white">
                      {initials(v.personName)}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-sm font-bold text-slate-900">
                          {v.personName}
                        </h4>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {v.sector === "call_center" ? "Call Center" : "Control Desk"}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {v.phase === "ativo" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                            <span className="h-1.5 w-1.5 rounded-full bg-sky-600" />
                            EM FÉRIAS ({v.daysRemaining}d restantes)
                          </span>
                        )}
                        {v.phase === "programado" && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                            Começa em {v.daysUntil} dia(s)
                          </span>
                        )}
                        {v.phase === "encerrado" && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                            Concluída
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 rounded-xl bg-sky-50 px-3 py-1.5 text-center ring-1 ring-sky-200">
                    <p className="font-mono text-lg font-extrabold leading-none text-sky-900">
                      {v.totalDays}
                    </p>
                    <p className="mt-0.5 text-[10px] font-semibold text-sky-700">dias</p>
                  </div>
                </div>

                <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-semibold text-slate-700">
                    <span>
                      {formatBrDate(v.startDate)} → {formatBrDate(v.endDate)}
                    </span>
                    <span className="text-slate-500">
                      Retorno:{" "}
                      <strong className="text-navy-900">
                        {formatBrDate(v.returnDate)}
                      </strong>
                    </span>
                  </div>

                  {v.phase === "ativo" && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        style={{ width: `${v.progressPct}%` }}
                        className="h-full rounded-full bg-sky-600"
                      />
                    </div>
                  )}
                </div>

                {v.reasonDetail && (
                  <p className="mt-2.5 text-xs text-slate-600">{v.reasonDetail}</p>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px]">
                <span className="text-slate-400">
                  {v.impactSchedule
                    ? "Desconta da Escala & TMA"
                    : "Apenas planejamento"}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(v);
                      setPreselectedPersonId(null);
                      setDrawerOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteVacation(v.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {drawerOpen && (
        <VacationDrawer
          vacation={editing}
          preselectedPersonId={preselectedPersonId}
          people={allPeople}
          todayIso={todayIso}
          onSave={async (vac) => {
            const res = await onSaveVacation(vac);
            if (!res.error) setDrawerOpen(false);
            return res;
          }}
          onClose={() => setDrawerOpen(false)}
        />
      )}
    </div>
  );
}

interface VacationDrawerProps {
  vacation: TeamAbsence | null;
  preselectedPersonId: string | null;
  people: { id: string; name: string; sector: SectorType; subtitle: string }[];
  todayIso: string;
  onSave: (vacation: TeamAbsence) => Promise<{ error: string | null }>;
  onClose: () => void;
}

function VacationDrawer({
  vacation,
  preselectedPersonId,
  people,
  todayIso,
  onSave,
  onClose,
}: VacationDrawerProps) {
  const defaultPerson =
    people.find((p) => p.id === (vacation?.personId || preselectedPersonId)) ||
    people[0];

  const [personId, setPersonId] = useState(defaultPerson?.id ?? "");
  const [startDate, setStartDate] = useState(vacation?.startDate ?? todayIso);
  const [endDate, setEndDate] = useState(
    vacation?.endDate ?? addDays(todayIso, 14)
  );
  const [reasonDetail, setReasonDetail] = useState(vacation?.reasonDetail ?? "");
  const [impactSchedule, setImpactSchedule] = useState(
    vacation?.impactSchedule ?? true
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedPerson = people.find((p) => p.id === personId);
  const totalDays =
    startDate && endDate && endDate >= startDate
      ? daysBetweenInclusive(startDate, endDate)
      : 0;
  const returnDate = endDate ? addDays(endDate, 1) : "";

  const handlePreset = (days: number) => {
    const base = startDate || todayIso;
    setStartDate(base);
    setEndDate(addDays(base, days - 1));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedPerson) {
      setErrorMsg("Selecione um colaborador.");
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setErrorMsg("A data final precisa ser igual ou maior que a data inicial.");
      return;
    }

    setSaving(true);
    const res = await onSave({
      id:
        vacation?.id ??
        `fer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      personId: selectedPerson.id,
      personName: selectedPerson.name,
      sector: selectedPerson.sector,
      reasonType: "ferias",
      reasonDetail: reasonDetail.trim(),
      startDate,
      endDate,
      impactSchedule,
      createdAt: vacation?.createdAt ?? new Date().toISOString(),
    });
    setSaving(false);

    if (res.error) {
      setErrorMsg(`Erro ao salvar no Supabase: ${res.error}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[2px]">
      <div className="flex-1" onClick={onClose} />
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-navy-900 px-5 py-4 text-white">
          <div>
            <h3 className="text-base font-bold">
              {vacation ? "Editar Período de Férias" : "Programar Férias"}
            </h3>
            <p className="text-xs text-slate-300">
              Defina início, quantidade de dias e observações do gozo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden text-xs">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-bold text-slate-700">Colaborador</label>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-navy-700 focus:outline-none"
              >
                <optgroup label="Call Center (Tele)">
                  {people
                    .filter((p) => p.sector === "call_center")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.subtitle})
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Control Desk">
                  {people
                    .filter((p) => p.sector === "control_desk")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.subtitle})
                      </option>
                    ))}
                </optgroup>
              </select>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">Período de Férias</span>
                <div className="flex gap-1">
                  {VACATION_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handlePreset(d)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        totalDays === d
                          ? "bg-sky-600 text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {d} dias
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Início das Férias
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      if (e.target.value > endDate) setEndDate(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-navy-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Último Dia de Férias
                  </label>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-navy-900"
                  />
                </div>
              </div>

              {totalDays > 0 && (
                <div className="flex items-center justify-between rounded-lg bg-sky-700 px-3 py-2 text-white">
                  <span className="font-mono text-xs font-bold">
                    {totalDays} dias de férias
                  </span>
                  <span className="text-[11px] text-sky-100">
                    Retorno: <strong>{formatBrDate(returnDate)}</strong>
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block font-bold text-slate-700">
                Observação (opcional)
              </label>
              <textarea
                rows={3}
                value={reasonDetail}
                onChange={(e) => setReasonDetail(e.target.value)}
                placeholder="Ex: 1º período fracionado (15 dias); Venda de 10 dias (abono pecuniário); Período aquisitivo 2025/2026..."
                className="w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-800 focus:border-navy-700 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <input
                type="checkbox"
                checked={impactSchedule}
                onChange={(e) => setImpactSchedule(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-navy-900"
              />
              <div>
                <span className="block font-bold text-emerald-950">
                  Integrar automaticamente com a Escala &amp; TMA
                </span>
                <span className="text-[11px] text-emerald-800">
                  Exibe &ldquo;OFF · Férias&rdquo; na grade semanal e desconta da
                  capacidade de ligações no período.
                </span>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2 font-bold text-white shadow-sm hover:bg-navy-800 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? "Salvando..." : "Salvar Férias"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
