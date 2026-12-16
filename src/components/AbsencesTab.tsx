"use client";

import React, { useMemo, useState } from "react";
import {
  Calendar,
  CalendarClock,
  CalendarOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Palmtree,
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
  getTodayIso,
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
  onOpenVacations?: () => void;
}

// Motivos exclusivos de ausência/OFF (Férias tem aba própria dedicada)
const OFF_REASON_OPTIONS: AbsenceReasonType[] = [
  "falta",
  "atestado",
  "folga_extra",
  "licenca",
  "treinamento",
  "outro",
];

const QUICK_DURATIONS = [1, 2, 3, 5, 7, 15];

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
  onOpenVacations,
}: AbsencesTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [reasonFilter, setReasonFilter] = useState<"todos" | AbsenceReasonType>(
    "todos"
  );
  const [search, setSearch] = useState("");
  const [showScheduledPanel, setShowScheduledPanel] = useState(false);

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

  // Apenas registros NÃO-férias (férias ficam na aba Férias)
  const nonVacationAbsences = useMemo(
    () => absences.filter((a) => a.reasonType !== "ferias"),
    [absences]
  );

  // Colaboradores em férias na data selecionada (apenas aviso compacto com link para aba Férias)
  const vacationsOnSelectedDate = useMemo(
    () =>
      absences.filter(
        (a) =>
          a.reasonType === "ferias" &&
          selectedDate >= a.startDate &&
          selectedDate <= a.endDate
      ),
    [absences, selectedDate]
  );

  // SOMENTE quem está OFF exatamente na data selecionada
  const offOnSelectedDate = useMemo(() => {
    return nonVacationAbsences
      .filter(
        (ab) => selectedDate >= ab.startDate && selectedDate <= ab.endDate
      )
      .filter((ab) => {
        if (reasonFilter !== "todos" && ab.reasonType !== reasonFilter) {
          return false;
        }
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const hay = `${ab.personName} ${ab.reasonDetail} ${ABSENCE_REASON_META[ab.reasonType].label}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((ab) => {
        const totalDays = daysBetweenInclusive(ab.startDate, ab.endDate);
        const returnDate = addDays(ab.endDate, 1);
        const daysRemaining = daysDiff(selectedDate, ab.endDate) + 1;
        return {
          ...ab,
          totalDays,
          returnDate,
          daysRemaining,
        };
      })
      .sort((a, b) => a.personName.localeCompare(b.personName, "pt-BR"));
  }, [nonVacationAbsences, selectedDate, reasonFilter, search]);

  // Lançamentos futuros (startDate > todayIso) — ocultos da lista principal até chegar o dia!
  const futureScheduled = useMemo(() => {
    return nonVacationAbsences
      .filter((ab) => ab.startDate > todayIso)
      .map((ab) => ({
        ...ab,
        totalDays: daysBetweenInclusive(ab.startDate, ab.endDate),
        daysUntilStart: daysDiff(todayIso, ab.startDate),
      }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [nonVacationAbsences, todayIso]);

  const activeCallCenterOff = useMemo(
    () =>
      offOnSelectedDate.filter(
        (e) => e.sector === "call_center" && e.impactSchedule
      ).length,
    [offOnSelectedDate]
  );

  const isTodaySelected = selectedDate === todayIso;
  const tomorrowIso = addDays(todayIso, 1);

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
    <div className="space-y-5">
      {/* Cabeçalho focado no DIA selecionado */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#1a132b] via-[#241638] to-[#3a1624] p-5 text-amber-50 shadow-sm lg:flex-row lg:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/45 bg-rose-500/20 text-rose-200">
            <UserMinus className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300/85">
              Visão Diária · Somente quem está OFF em{" "}
              {formatBrDate(selectedDate)}
            </p>
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-50">
              {isTodaySelected
                ? `OFF Hoje (${offOnSelectedDate.length})`
                : `OFF em ${formatBrDate(selectedDate)} (${offOnSelectedDate.length})`}
            </h2>
            <p className="mt-0.5 text-xs text-amber-200/75">
              {activeCallCenterOff > 0
                ? `${activeCallCenterOff} operador(es) do Call Center descontando da capacidade de ligações/hora.`
                : "Faltas ou ausências lançadas para datas futuras só aparecem aqui quando chegar o dia."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(todayIso)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              selectedDate === todayIso
                ? "border-amber-300 bg-amber-400/20 text-amber-100"
                : "border-amber-400/30 bg-white/10 text-amber-200 hover:bg-white/20"
            }`}
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(tomorrowIso)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              selectedDate === tomorrowIso
                ? "border-amber-300 bg-amber-400/20 text-amber-100"
                : "border-amber-400/30 bg-white/10 text-amber-200 hover:bg-white/20"
            }`}
          >
            Amanhã
          </button>
          <div className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-amber-300" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="rounded-xl border border-amber-400/40 bg-[#120d1f] py-2 pl-8 pr-3 font-mono text-xs font-semibold text-amber-100 focus:border-amber-300 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => openNewDrawer()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#b8860b] to-[#d4af37] px-4 py-2 text-xs font-bold text-[#1a132b] shadow-sm transition hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            Lançar Falta / OFF
          </button>
        </div>
      </section>

      {/* Aviso compacto caso alguém esteja de Férias nessa data (sem duplicar a aba Férias) */}
      {vacationsOnSelectedDate.length > 0 && (
        <div className="flex flex-col items-start justify-between gap-2 rounded-2xl border border-teal-200 bg-teal-50/80 px-4 py-3 text-xs text-teal-900 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Palmtree className="h-4 w-4 shrink-0 text-teal-700" />
            <span>
              <strong>Em férias em {formatBrDate(selectedDate)}:</strong>{" "}
              {vacationsOnSelectedDate.map((v) => v.personName).join(", ")}.
            </span>
          </div>
          {onOpenVacations && (
            <button
              type="button"
              onClick={onOpenVacations}
              className="shrink-0 font-bold text-teal-800 hover:underline"
            >
              Ver detalhes na aba Férias →
            </button>
          )}
        </div>
      )}

      {/* Filtros rápidos do dia */}
      <section className="flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-[#fffdf8] p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={reasonFilter}
            onChange={(e) =>
              setReasonFilter(e.target.value as "todos" | AbsenceReasonType)
            }
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 focus:border-amber-600 focus:outline-none"
          >
            <option value="todos">Todos os motivos OFF</option>
            {OFF_REASON_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {ABSENCE_REASON_META[r].label}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome..."
              className="w-48 rounded-xl border border-stone-200 bg-white py-2 pl-8 pr-3 text-xs text-stone-800 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Botão discreto para consultar/editar agendamentos futuros (fechado por padrão) */}
        <button
          type="button"
          onClick={() => setShowScheduledPanel((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-950 transition hover:bg-amber-100/70"
        >
          <CalendarClock className="h-3.5 w-3.5 text-amber-700" />
          <span>
            Faltas futuras agendadas ({futureScheduled.length})
          </span>
          {showScheduledPanel ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </section>

      {/* Lista PRINCIPAL: SOMENTE quem está OFF na data selecionada */}
      {offOnSelectedDate.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-amber-300/80 bg-[#fffdf8] px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-stone-800">
            Ninguém OFF em {formatBrDate(selectedDate)}!
          </h3>
          <p className="mt-1 max-w-md text-xs text-stone-500">
            {futureScheduled.length > 0
              ? `Você tem ${futureScheduled.length} lançamento(s) futuro(s) agendado(s) — eles aparecerão aqui automaticamente quando chegar o dia.`
              : "Use o botão acima para registrar faltas, atestados, licenças ou folgas extras de hoje ou de datas futuras."}
          </p>
          <button
            type="button"
            onClick={() => openNewDrawer()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Lançar Falta / Ausência
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {offOnSelectedDate.map((item) => {
            const meta = ABSENCE_REASON_META[item.reasonType];
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between rounded-2xl border border-amber-200/80 border-l-4 bg-[#fffdf8] p-4 shadow-sm transition hover:shadow-md ${meta.borderClass}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 font-mono text-xs font-bold text-amber-100">
                        {initials(item.personName)}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-bold text-stone-900">
                            {item.personName}
                          </h4>
                          <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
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
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-rose-600" />
                            {isTodaySelected
                              ? "OFF HOJE"
                              : `OFF em ${formatBrDate(selectedDate)}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 rounded-xl bg-amber-50/80 px-3 py-1.5 text-center ring-1 ring-amber-200/80">
                      <p className="font-mono text-lg font-extrabold leading-none text-navy-900">
                        {item.totalDays}
                      </p>
                      <p className="mt-0.5 text-[10px] font-semibold text-stone-500">
                        {item.totalDays === 1 ? "dia OFF" : "dias OFF"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2 font-mono text-[11px] font-semibold text-stone-700">
                    <span>
                      {formatBrDate(item.startDate)} →{" "}
                      {formatBrDate(item.endDate)}
                    </span>
                    <span className="text-stone-500">
                      Retorno:{" "}
                      <strong className="text-navy-900">
                        {formatBrDate(item.returnDate)}
                      </strong>
                    </span>
                  </div>

                  {item.reasonDetail && (
                    <p className="mt-2.5 text-xs leading-relaxed text-stone-600">
                      {item.reasonDetail}
                    </p>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2.5 text-[11px]">
                  <span className="text-stone-400">
                    {item.impactSchedule
                      ? "Desconta da Escala & TMA"
                      : "Apenas registro informativo"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isTodaySelected && (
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
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 font-semibold text-stone-600 hover:bg-stone-50"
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

      {/* Painel recolhível de agendamentos futuros (fechado por padrão para não misturar com o dia!) */}
      {showScheduledPanel && (
        <section className="rounded-2xl border border-amber-300/70 bg-[#fffdf8] p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between border-b border-amber-200/70 pb-2.5">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-amber-700" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-800">
                Faltas / Ausências Futuras Agendadas ({futureScheduled.length})
              </h3>
            </div>
            <span className="text-[11px] text-stone-500">
              Entram automaticamente na tela principal quando chegar a data
            </span>
          </div>

          {futureScheduled.length === 0 ? (
            <div className="flex items-center gap-2 py-4 text-xs text-stone-500">
              <CalendarOff className="h-4 w-4 text-stone-400" />
              Nenhum lançamento futuro agendado no momento.
            </div>
          ) : (
            <div className="divide-y divide-amber-100">
              {futureScheduled.map((ab) => {
                const meta = ABSENCE_REASON_META[ab.reasonType];
                return (
                  <div
                    key={ab.id}
                    className="flex flex-col justify-between gap-2 py-2.5 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-stone-900">
                        {ab.personName}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="font-mono text-[11px] text-stone-600">
                        {formatBrDate(ab.startDate)}
                        {ab.endDate !== ab.startDate
                          ? ` → ${formatBrDate(ab.endDate)}`
                          : ""}{" "}
                        ({ab.totalDays}d)
                      </span>
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                        Em {ab.daysUntilStart} dia(s)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditDrawer(ab)}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-50"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteAbsence(ab.id)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Drawer Lateral para Registrar / Editar Ausência */}
      {drawerOpen && (
        <AbsenceDrawer
          absence={editingAbsence}
          preselectedPersonId={preselectedPersonId}
          people={allPeople}
          todayIso={todayIso}
          defaultDate={selectedDate}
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
  defaultDate: string;
  onSave: (absence: TeamAbsence) => Promise<{ error: string | null }>;
  onClose: () => void;
}

function AbsenceDrawer({
  absence,
  preselectedPersonId,
  people,
  todayIso,
  defaultDate,
  onSave,
  onClose,
}: AbsenceDrawerProps) {
  const defaultPerson =
    people.find((p) => p.id === (absence?.personId || preselectedPersonId)) ||
    people[0];

  const [personId, setPersonId] = useState(defaultPerson?.id ?? "");
  const [reasonType, setReasonType] = useState<AbsenceReasonType>(
    absence?.reasonType && absence.reasonType !== "ferias"
      ? absence.reasonType
      : "falta"
  );
  const [reasonDetail, setReasonDetail] = useState(absence?.reasonDetail ?? "");
  const [startDate, setStartDate] = useState(
    absence?.startDate ?? defaultDate
  );
  const [endDate, setEndDate] = useState(absence?.endDate ?? defaultDate);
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
  const isFutureLaunch = Boolean(startDate && startDate > todayIso);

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
      id:
        absence?.id ??
        `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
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
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0c0916]/60 backdrop-blur-[2px]">
      <div className="flex-1" onClick={onClose} />
      <div className="flex h-full w-full max-w-lg flex-col border-l border-amber-300/60 bg-[#fffdf8] shadow-2xl">
        <div className="flex items-center justify-between border-b border-amber-400/30 bg-gradient-to-r from-[#1a132b] to-[#3a1624] px-5 py-4 text-amber-50">
          <div>
            <h3 className="font-display text-base font-bold">
              {absence ? "Editar Falta / OFF" : "Lançar Falta ou Ausência"}
            </h3>
            <p className="text-xs text-amber-200/75">
              Pode lançar para hoje ou datas futuras (só aparece na lista quando
              chegar o dia)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-amber-200/75 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-hidden text-xs"
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-bold text-stone-700">
                Colaborador
              </label>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm font-semibold text-stone-900 focus:border-amber-600 focus:outline-none"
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

            <div>
              <label className="mb-1.5 block font-bold text-stone-700">
                Motivo (para Férias, use a aba Férias)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {OFF_REASON_OPTIONS.map((r) => {
                  const meta = ABSENCE_REASON_META[r];
                  const active = reasonType === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setReasonType(r)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "border-navy-900 bg-navy-900 text-amber-100 shadow-sm"
                          : "border-stone-200 bg-white text-stone-700 hover:bg-amber-50"
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-amber-200 bg-[#fbf6ea] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-stone-800">Período OFF</span>
                <div className="flex flex-wrap gap-1">
                  {QUICK_DURATIONS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleQuickDuration(d)}
                      className={`rounded-lg px-2 py-1 font-mono text-[11px] font-bold transition ${
                        totalDays === d
                          ? "bg-navy-900 text-amber-100"
                          : "border border-stone-200 bg-white text-stone-600 hover:bg-amber-50"
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-stone-600">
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
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-navy-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-stone-600">
                    Data Fim (último dia OFF)
                  </label>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-navy-900"
                  />
                </div>
              </div>

              {isFutureLaunch && (
                <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
                  <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
                  <span>
                    <strong>Lançamento futuro:</strong> este registro ficará
                    oculto na tela principal de hoje e aparecerá automaticamente
                    quando chegar o dia{" "}
                    <strong>{formatBrDate(startDate)}</strong> (e no Sino de
                    Lembretes!).
                  </span>
                </div>
              )}

              {totalDays > 0 && (
                <div className="flex items-center justify-between rounded-lg bg-navy-900 px-3 py-2 text-amber-50">
                  <span className="font-mono text-xs font-bold">
                    Total: {totalDays} {totalDays === 1 ? "dia OFF" : "dias OFF"}
                  </span>
                  <span className="text-[11px] text-amber-200/80">
                    Retorno previsto:{" "}
                    <strong className="text-white">
                      {formatBrDate(returnDate)}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block font-bold text-stone-700">
                Detalhes / Observação (opcional)
              </label>
              <textarea
                rows={3}
                value={reasonDetail}
                onChange={(e) => setReasonDetail(e.target.value)}
                placeholder="Ex: Falta avisada previamente; Atestado médico entregue no RH; Folga compensatória..."
                className="w-full rounded-xl border border-stone-300 bg-white p-3 text-xs text-stone-800 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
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
                  Descontar automaticamente da Escala &amp; Capacidade TMA
                </span>
                <span className="text-[11px] text-emerald-800">
                  Marca o colaborador como OFF na grade semanal e recalcula a
                  capacidade de ligações/hora nos dias do afastamento.
                </span>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-between border-t border-amber-200 bg-[#fbf6ea] px-5 py-3.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-xl border border-stone-200 bg-white px-4 py-2 font-semibold text-stone-600 hover:bg-stone-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#740001] to-[#b8860b] px-5 py-2 font-bold text-amber-50 shadow-sm hover:brightness-110 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? "Salvando..." : "Salvar Lançamento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
