"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarClock,
  CalendarOff,
  CheckCircle2,
  Clock,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserMinus,
  X,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  addDays,
  daysBetweenInclusive,
  daysDiff,
  formatBrDate,
  getAbsencePhase,
  getTodayIso,
  type AbsencePhase,
} from "@/lib/scheduleEngine";
import type {
  AbsenceReasonType,
  CallCenterAgent,
  ControlDeskMember,
  SectorType,
  TeamAbsence,
} from "@/types/schedule";

interface AbsencesTabProps {
  absences: TeamAbsence[];
  agents: CallCenterAgent[];
  controlDeskMembers: ControlDeskMember[];
  initialPersonId?: string | null;
  onSaveAbsence: (absence: TeamAbsence) => Promise<{ error: string | null }>;
  onDeleteAbsence: (id: string) => Promise<{ error: string | null }>;
}

const REASON_OPTIONS: AbsenceReasonType[] = [
  "ferias",
  "atestado",
  "folga_extra",
  "licenca",
  "falta",
  "treinamento",
  "outro",
];

const QUICK_DURATIONS = [1, 2, 3, 5, 10, 15, 30];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AbsencesTab({
  absences,
  agents,
  controlDeskMembers,
  initialPersonId = null,
  onSaveAbsence,
  onDeleteAbsence,
}: AbsencesTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [phaseFilter, setPhaseFilter] = useState<"todos" | AbsencePhase>("todos");
  const [reasonFilter, setReasonFilter] = useState<"todos" | AbsenceReasonType>("todos");
  const [search, setSearch] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(Boolean(initialPersonId));
  const [editingAbsence, setEditingAbsence] = useState<TeamAbsence | null>(null);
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

  const enriched = useMemo(() => {
    return absences
      .map((ab) => {
        const phase = getAbsencePhase(ab, todayIso);
        const totalDays = daysBetweenInclusive(ab.startDate, ab.endDate);
        const returnDate = addDays(ab.endDate, 1);
        const daysRemaining = phase === "ativo" ? daysDiff(todayIso, ab.endDate) + 1 : 0;
        const daysUntilStart = phase === "programado" ? daysDiff(todayIso, ab.startDate) : 0;
        const progressPct =
          phase === "ativo"
            ? Math.min(
                100,
                Math.max(
                  10,
                  Math.round(((daysDiff(ab.startDate, todayIso) + 1) / totalDays) * 100)
                )
              )
            : phase === "encerrado"
              ? 100
              : 0;
        return {
          ...ab,
          phase,
          totalDays,
          returnDate,
          daysRemaining,
          daysUntilStart,
          progressPct,
        };
      })
      .sort((a, b) => {
        const order: Record<AbsencePhase, number> = { ativo: 0, programado: 1, encerrado: 2 };
        if (order[a.phase] !== order[b.phase]) return order[a.phase] - order[b.phase];
        return b.startDate.localeCompare(a.startDate);
      });
  }, [absences, todayIso]);

  const stats = useMemo(() => {
    const activeList = enriched.filter((e) => e.phase === "ativo");
    const scheduledList = enriched.filter((e) => e.phase === "programado");
    const totalDaysOff = enriched.reduce((acc, e) => acc + e.totalDays, 0);
    const activeCallCenterOff = activeList.filter(
      (e) => e.sector === "call_center" && e.impactSchedule
    ).length;
    return {
      activeCount: activeList.length,
      scheduledCount: scheduledList.length,
      totalDaysOff,
      activeCallCenterOff,
    };
  }, [enriched]);

  const filtered = useMemo(() => {
    return enriched.filter((item) => {
      if (phaseFilter !== "todos" && item.phase !== phaseFilter) return false;
      if (reasonFilter !== "todos" && item.reasonType !== reasonFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${item.personName} ${item.reasonDetail} ${ABSENCE_REASON_META[item.reasonType].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enriched, phaseFilter, reasonFilter, search]);

  const openNewDrawer = (personId?: string) => {
    setEditingAbsence(null);
    setPreselectedPersonId(personId ?? null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (absence: TeamAbsence) => {
    setEditingAbsence(absence);
    setPreselectedPersonId(null);
    setDrawerOpen(true);
  };

  const handleEndToday = async (ab: TeamAbsence) => {
    const yesterday = addDays(todayIso, -1);
    const nextEnd = yesterday >= ab.startDate ? yesterday : ab.startDate;
    await onSaveAbsence({ ...ab, endDate: nextEnd });
  };

  return (
    <div className="space-y-6">
      {/* KPIs Executivos de Ausências */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-rose-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              OFF Hoje
            </span>
            <div className="rounded-lg bg-rose-50 p-2 text-rose-600">
              <UserMinus className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {stats.activeCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {stats.activeCallCenterOff > 0
              ? `${stats.activeCallCenterOff} do Call Center impactando TMA`
              : "Sem impacto ativo no TMA hoje"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Programados
            </span>
            <div className="rounded-lg bg-sky-50 p-2 text-sky-700">
              <CalendarClock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {stats.scheduledCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Férias, folgas ou afastamentos futuros
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Dias OFF
            </span>
            <div className="rounded-lg bg-amber-50 p-2 text-amber-700">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {stats.totalDaysOff}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Somatório de todos os registros ativos/históricos
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Registros Totais
            </span>
            <div className="rounded-lg bg-navy-50 p-2 text-navy-800">
              <CalendarOff className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900">
            {absences.length}
          </p>
          <button
            type="button"
            onClick={() => openNewDrawer()}
            className="mt-1 text-[11px] font-semibold text-navy-800 hover:underline"
          >
            + Lançar nova ausência →
          </button>
        </div>
      </section>

      {/* Barra de Filtros + Ação */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
            {(
              [
                { id: "todos", label: "Todos" },
                { id: "ativo", label: `OFF Hoje (${stats.activeCount})` },
                { id: "programado", label: `Programados (${stats.scheduledCount})` },
                { id: "encerrado", label: "Encerrados" },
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
            value={reasonFilter}
            onChange={(e) =>
              setReasonFilter(e.target.value as "todos" | AbsenceReasonType)
            }
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-navy-700 focus:bg-white focus:outline-none"
          >
            <option value="todos">Todos os motivos</option>
            {REASON_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {ABSENCE_REASON_META[r].label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar colaborador ou motivo..."
              className="w-56 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-navy-700 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => openNewDrawer()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Registrar Ausência / OFF
          </button>
        </div>
      </section>

      {/* Lista de Cards de Ausências */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <CalendarOff className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-slate-800">
            Nenhuma ausência encontrada neste filtro
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Registre férias, atestados, licenças, folgas extras ou faltas para controlar
            automaticamente quantos dias cada colaborador está OFF e descontar da
            capacidade de ligações/hora.
          </p>
          <button
            type="button"
            onClick={() => openNewDrawer()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Registrar primeira ausência
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((item) => {
            const meta = ABSENCE_REASON_META[item.reasonType];
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between rounded-2xl border border-slate-200 border-l-4 bg-white p-4 shadow-sm transition hover:shadow-md ${meta.borderClass}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 font-mono text-xs font-bold text-white">
                        {initials(item.personName)}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-bold text-slate-900">
                            {item.personName}
                          </h4>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {item.sector === "call_center"
                              ? "Call Center"
                              : "Control Desk"}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          {item.phase === "ativo" && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-rose-600" />
                              OFF HOJE
                            </span>
                          )}
                          {item.phase === "programado" && (
                            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                              Em {item.daysUntilStart} dia(s)
                            </span>
                          )}
                          {item.phase === "encerrado" && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                              Encerrado
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Destaque Quantos Dias OFF */}
                    <div className="shrink-0 rounded-xl bg-slate-50 px-3 py-1.5 text-center ring-1 ring-slate-200/80">
                      <p className="font-mono text-lg font-extrabold leading-none text-navy-900">
                        {item.totalDays}
                      </p>
                      <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                        {item.totalDays === 1 ? "dia OFF" : "dias OFF"}
                      </p>
                    </div>
                  </div>

                  {/* Datas e progresso */}
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-semibold text-slate-700">
                      <span>
                        {formatBrDate(item.startDate)} → {formatBrDate(item.endDate)}
                      </span>
                      <span className="text-slate-500">
                        Retorno: <strong className="text-navy-900">{formatBrDate(item.returnDate)}</strong>
                      </span>
                    </div>

                    {item.phase === "ativo" && (
                      <div className="mt-2">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            style={{ width: `${item.progressPct}%` }}
                            className="h-full rounded-full bg-navy-800 transition-all"
                          />
                        </div>
                        <p className="mt-1 text-[10px] text-slate-500">
                          Restam <strong>{item.daysRemaining} dia(s)</strong> (incluindo
                          hoje)
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Motivo detalhado */}
                  {item.reasonDetail && (
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                      {item.reasonDetail}
                    </p>
                  )}
                </div>

                {/* Rodapé de ações */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px]">
                  <span className="text-slate-400">
                    {item.impactSchedule
                      ? "Desconta da Escala & TMA"
                      : "Apenas registro informativo"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.phase === "ativo" && (
                      <button
                        type="button"
                        onClick={() => void handleEndToday(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Encerrar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditDrawer(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      <Pencil className="h-3 w-3" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteAbsence(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Drawer Lateral para Registrar / Editar Ausência */}
      {drawerOpen && (
        <AbsenceDrawer
          absence={editingAbsence}
          preselectedPersonId={preselectedPersonId}
          people={allPeople}
          todayIso={todayIso}
          onSave={async (ab) => {
            const res = await onSaveAbsence(ab);
            if (!res.error) setDrawerOpen(false);
            return res;
          }}
          onClose={() => setDrawerOpen(false)}
        />
      )}
    </div>
  );
}

interface AbsenceDrawerProps {
  absence: TeamAbsence | null;
  preselectedPersonId: string | null;
  people: { id: string; name: string; sector: SectorType; subtitle: string }[];
  todayIso: string;
  onSave: (absence: TeamAbsence) => Promise<{ error: string | null }>;
  onClose: () => void;
}

function AbsenceDrawer({
  absence,
  preselectedPersonId,
  people,
  todayIso,
  onSave,
  onClose,
}: AbsenceDrawerProps) {
  const defaultPerson =
    people.find((p) => p.id === (absence?.personId || preselectedPersonId)) ||
    people[0];

  const [personId, setPersonId] = useState(defaultPerson?.id ?? "");
  const [reasonType, setReasonType] = useState<AbsenceReasonType>(
    absence?.reasonType ?? "atestado"
  );
  const [reasonDetail, setReasonDetail] = useState(absence?.reasonDetail ?? "");
  const [startDate, setStartDate] = useState(absence?.startDate ?? todayIso);
  const [endDate, setEndDate] = useState(absence?.endDate ?? todayIso);
  const [impactSchedule, setImpactSchedule] = useState(
    absence?.impactSchedule ?? true
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedPerson = people.find((p) => p.id === personId);
  const totalDays =
    startDate && endDate && endDate >= startDate
      ? daysBetweenInclusive(startDate, endDate)
      : 0;
  const returnDate = endDate ? addDays(endDate, 1) : "";

  const handleQuickDuration = (days: number) => {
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
      setErrorMsg("A data final deve ser igual ou posterior à data inicial.");
      return;
    }

    setSaving(true);
    const res = await onSave({
      id: absence?.id ?? `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      personId: selectedPerson.id,
      personName: selectedPerson.name,
      sector: selectedPerson.sector,
      reasonType,
      reasonDetail: reasonDetail.trim(),
      startDate,
      endDate,
      impactSchedule,
      createdAt: absence?.createdAt ?? new Date().toISOString(),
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
              {absence ? "Editar Ausência / OFF" : "Registrar Quem Está OFF"}
            </h3>
            <p className="text-xs text-slate-300">
              Controle férias, atestados, licenças e impacto automático na escala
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

            {/* Colaborador */}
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

            {/* Motivo em chips */}
            <div>
              <label className="mb-1.5 block font-bold text-slate-700">Motivo</label>
              <div className="flex flex-wrap gap-1.5">
                {REASON_OPTIONS.map((r) => {
                  const meta = ABSENCE_REASON_META[r];
                  const active = reasonType === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setReasonType(r)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "border-navy-900 bg-navy-900 text-white shadow-sm"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Período + Botões rápidos de duração */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">Período OFF</span>
                <div className="flex flex-wrap gap-1">
                  {QUICK_DURATIONS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleQuickDuration(d)}
                      className={`rounded-lg px-2 py-1 font-mono text-[11px] font-bold transition ${
                        totalDays === d
                          ? "bg-navy-900 text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Data Início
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
                    Data Fim (último dia OFF)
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
                <div className="flex items-center justify-between rounded-lg bg-navy-900 px-3 py-2 text-white">
                  <span className="font-mono text-xs font-bold">
                    Total: {totalDays} {totalDays === 1 ? "dia OFF" : "dias OFF"}
                  </span>
                  <span className="text-[11px] text-slate-200">
                    Retorno previsto: <strong>{formatBrDate(returnDate)}</strong>
                  </span>
                </div>
              )}
            </div>

            {/* Observação / Motivo detalhado */}
            <div>
              <label className="mb-1.5 block font-bold text-slate-700">
                Detalhes / Observação (opcional)
              </label>
              <textarea
                rows={3}
                value={reasonDetail}
                onChange={(e) => setReasonDetail(e.target.value)}
                placeholder="Ex: Atestado médico entregue no RH; Férias acordadas; Compensação de banco de horas..."
                className="w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-navy-700 focus:outline-none"
              />
            </div>

            {/* Impactar escala e TMA */}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <input
                type="checkbox"
                checked={impactSchedule}
                onChange={(e) => setImpactSchedule(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-navy-900"
              />
              <div>
                <span className="block font-bold text-emerald-950">
                  Descontar automaticamente da Escala &amp; Capacidade TMA
                </span>
                <span className="text-[11px] text-emerald-800">
                  Marca o colaborador como OFF na grade semanal e recalcula a capacidade
                  de ligações/hora nos dias do afastamento.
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
              {saving ? "Salvando..." : "Salvar Ausência"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
