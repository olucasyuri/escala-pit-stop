"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  buildShiftMap,
  findAbsenceForPersonOnDate,
  formatBrDate,
  formatDayMonth,
  getWeekday,
  resolveAgentShiftForDate,
} from "@/lib/scheduleEngine";
import type {
  CallCenterAgent,
  CallCenterShift,
  SpecialDateItem,
  SpecialDateKind,
  TeamAbsence,
} from "@/types/schedule";

interface HolidaysPanelTabProps {
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  absences: TeamAbsence[];
  specialDates: SpecialDateItem[];
  onToggleShiftOff: (
    agent: CallCenterAgent,
    dateIso: string,
    weekday: number
  ) => void;
  onSaveSpecialDate: (
    item: SpecialDateItem,
    markAllOff: boolean
  ) => Promise<void>;
  onDeleteSpecialDate: (id: string) => Promise<void>;
  onSwapDayOff: (
    agent: CallCenterAgent,
    workDateIso: string,
    offDateIso: string
  ) => Promise<void>;
  onOpenWeekForDate: (dateIso: string) => void;
}

const WEEKDAY_SHORT_UPPER = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];

const KIND_META: Record<
  SpecialDateKind,
  { label: string; badgeClass: string; headerBg: string }
> = {
  feriado: {
    label: "Feriado",
    badgeClass: "border-amber-300 bg-amber-100 text-amber-900",
    headerBg: "bg-gradient-to-r from-amber-50 to-orange-50/60",
  },
  vespera: {
    label: "Véspera",
    badgeClass: "border-violet-200 bg-violet-100 text-violet-900",
    headerBg: "bg-gradient-to-r from-violet-50/70 to-slate-50",
  },
  operacao: {
    label: "Operação Especial",
    badgeClass: "border-emerald-200 bg-emerald-100 text-emerald-900",
    headerBg: "bg-gradient-to-r from-slate-50 to-emerald-50/40",
  },
  compensacao: {
    label: "Compensação",
    badgeClass: "border-sky-200 bg-sky-100 text-sky-900",
    headerBg: "bg-gradient-to-r from-sky-50/70 to-slate-50",
  },
};

export function HolidaysPanelTab({
  agents,
  shifts,
  absences,
  specialDates,
  onToggleShiftOff,
  onSaveSpecialDate,
  onDeleteSpecialDate,
  onSwapDayOff,
  onOpenWeekForDate,
}: HolidaysPanelTabProps) {
  const [filterKind, setFilterKind] = useState<"todos" | "operacao" | "feriado">(
    "todos"
  );
  const [showDateForm, setShowDateForm] = useState(false);
  const [showSwapForm, setShowSwapForm] = useState(false);
  const [saving, setSaving] = useState(false);

  // Estado do formulário de Nova/Editar Data Especial
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formDateIso, setFormDateIso] = useState("2026-12-24");
  const [formTitle, setFormTitle] = useState("");
  const [formKind, setFormKind] = useState<SpecialDateKind>("operacao");
  const [formTarget, setFormTarget] = useState<string>("");
  const [formNotes, setFormNotes] = useState("");
  const [formMarkAllOff, setFormMarkAllOff] = useState(false);

  // Estado do formulário de Troca de Folga
  const activeAgents = useMemo(
    () =>
      agents
        .filter((a) => a.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [agents]
  );

  const [swapAgentId, setSwapAgentId] = useState<string>(
    activeAgents[0]?.id || ""
  );
  const [swapWorkDate, setSwapWorkDate] = useState("2026-12-17");
  const [swapOffDate, setSwapOffDate] = useState("2026-12-26");

  const shiftMap = useMemo(() => buildShiftMap(shifts), [shifts]);

  const sortedDates = useMemo(() => {
    return [...specialDates]
      .filter((d) => {
        if (filterKind === "feriado") return d.kind === "feriado";
        if (filterKind === "operacao") return d.kind !== "feriado";
        return true;
      })
      .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  }, [specialDates, filterKind]);

  // Calcula dados detalhados de cada data especial
  const cardsData = useMemo(() => {
    return sortedDates.map((item) => {
      const wd = getWeekday(item.dateIso);
      const working: CallCenterAgent[] = [];
      const offRegular: CallCenterAgent[] = [];
      const offAbsence: { agent: CallCenterAgent; absence: TeamAbsence }[] = [];

      let morningCount = 0;
      let internCount = 0;
      let afternoonCount = 0;

      for (const agent of activeAgents) {
        const ab = findAbsenceForPersonOnDate(
          agent.id,
          item.dateIso,
          absences,
          true
        );
        if (ab) {
          offAbsence.push({ agent, absence: ab });
          continue;
        }
        const sh = resolveAgentShiftForDate(agent, item.dateIso, wd, shiftMap);
        if (sh.isOff) {
          offRegular.push(agent);
        } else {
          working.push(agent);
          if (agent.period === "manhã") morningCount += 1;
          else if (agent.period === "estagiário") internCount += 1;
          else afternoonCount += 1;
        }
      }

      return {
        item,
        weekday: wd,
        working,
        offRegular,
        offAbsence,
        morningCount,
        internCount,
        afternoonCount,
      };
    });
  }, [sortedDates, activeAgents, absences, shiftMap]);

  const openNewDateForm = () => {
    setEditingId(null);
    setFormDateIso("2027-01-05");
    setFormTitle("");
    setFormKind("operacao");
    setFormTarget("");
    setFormNotes("");
    setFormMarkAllOff(false);
    setShowSwapForm(false);
    setShowDateForm(true);
  };

  const openEditDateForm = (item: SpecialDateItem) => {
    setEditingId(item.id);
    setFormDateIso(item.dateIso);
    setFormTitle(item.title);
    setFormKind(item.kind);
    setFormTarget(
      item.targetHeadcount !== null ? String(item.targetHeadcount) : ""
    );
    setFormNotes(item.notes || "");
    setFormMarkAllOff(false);
    setShowSwapForm(false);
    setShowDateForm(true);
  };

  const handleSubmitDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formDateIso || !formTitle.trim()) return;
    setSaving(true);
    try {
      const parsedTarget =
        formTarget.trim() === ""
          ? formKind === "feriado"
            ? 0
            : null
          : Math.max(0, Number(formTarget));
      const nextItem: SpecialDateItem = {
        id: editingId || `sd-${formDateIso}`,
        dateIso: formDateIso,
        title: formTitle.trim(),
        kind: formKind,
        targetHeadcount: Number.isFinite(parsedTarget) ? parsedTarget : null,
        notes: formNotes.trim(),
      };
      await onSaveSpecialDate(nextItem, formMarkAllOff);
      setShowDateForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    const agent = activeAgents.find((a) => a.id === swapAgentId);
    if (!agent || !swapWorkDate || !swapOffDate || swapWorkDate === swapOffDate) {
      return;
    }
    setSaving(true);
    try {
      await onSwapDayOff(agent, swapWorkDate, swapOffDate);
      setShowSwapForm(false);
    } finally {
      setSaving(false);
    }
  };

  const periodTag = (period: CallCenterAgent["period"]) =>
    period === "manhã" ? "M" : period === "estagiário" ? "E" : "T";

  return (
    <div className="space-y-5">
      {/* Barra superior limpa */}
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
            {(
              [
                { id: "todos", label: `Todas (${specialDates.length})` },
                {
                  id: "operacao",
                  label: `Com Operação (${
                    specialDates.filter((d) => d.kind !== "feriado").length
                  })`,
                },
                {
                  id: "feriado",
                  label: `Feriados (${
                    specialDates.filter((d) => d.kind === "feriado").length
                  })`,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterKind(opt.id)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  filterKind === opt.id
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="hidden text-xs text-slate-500 xl:inline">
            Clique em qualquer nome para alternar entre{" "}
            <strong className="text-slate-700">Trabalhando</strong> e{" "}
            <strong className="text-slate-700">Folga</strong>.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowDateForm(false);
              setShowSwapForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 py-2 text-xs font-semibold text-amber-950 transition hover:bg-amber-100"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-[#740001]" />
            Registrar Troca de Folga
          </button>

          <button
            type="button"
            onClick={openNewDateForm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#740001] to-[#9b1b1e] px-3.5 py-2 text-xs font-semibold text-amber-50 shadow-sm transition hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova Data / Feriado
          </button>
        </div>
      </div>

      {/* Formulário rápido: Troca de Folga (1 clique nos dois dias) */}
      {showSwapForm && (
        <form
          onSubmit={(e) => void handleSubmitSwap(e)}
          className="rounded-2xl border border-amber-300 bg-[#fffdf7] p-4 shadow-sm"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-[#740001]" />
              <h3 className="text-sm font-bold text-slate-900">
                Troca de Folga / Compensação (atualiza os dois dias)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowSwapForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Colaborador
              </label>
              <select
                value={swapAgentId}
                onChange={(e) => setSwapAgentId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-navy-700 focus:outline-none"
              >
                {activeAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.period})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-emerald-700">
                Dia que VAI TRABALHAR
              </label>
              <input
                type="date"
                value={swapWorkDate}
                onChange={(e) => setSwapWorkDate(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-navy-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-amber-800">
                Dia que VAI FOLGAR
              </label>
              <input
                type="date"
                value={swapOffDate}
                onChange={(e) => setSwapOffDate(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-navy-700 focus:outline-none"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={saving || swapWorkDate === swapOffDate}
                className="w-full rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800 disabled:opacity-50"
              >
                {saving ? "Salvando..." : "Aplicar Troca"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Formulário rápido: Nova / Editar Data Especial */}
      {showDateForm && (
        <form
          onSubmit={(e) => void handleSubmitDate(e)}
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-[#740001]" />
              <h3 className="text-sm font-bold text-slate-900">
                {editingId ? "Editar Data no Painel" : "Adicionar Nova Data / Feriado"}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowDateForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Data
              </label>
              <input
                type="date"
                value={formDateIso}
                onChange={(e) => setFormDateIso(e.target.value)}
                required
                disabled={Boolean(editingId)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Nome / Descrição
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Ex.: Carnaval, Pós-Feriado..."
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Tipo
              </label>
              <select
                value={formKind}
                onChange={(e) => {
                  const nextKind = e.target.value as SpecialDateKind;
                  setFormKind(nextKind);
                  if (nextKind === "feriado" && !editingId) {
                    setFormMarkAllOff(true);
                    setFormTarget("0");
                  }
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="operacao">Operação Especial</option>
                <option value="vespera">Véspera</option>
                <option value="feriado">Feriado (sem operação)</option>
                <option value="compensacao">Compensação</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Meta de escalados (opcional)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={formTarget}
                onChange={(e) => setFormTarget(e.target.value)}
                placeholder="Ex.: 7"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="text"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Observação curta (opcional)..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
            />

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={formMarkAllOff}
                onChange={(e) => setFormMarkAllOff(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-navy-900"
              />
              Marcar toda a equipe como OFF neste dia
            </label>

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-900 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? "Salvando..." : editingId ? "Salvar Alterações" : "Adicionar Data"}
            </button>
          </div>
        </form>
      )}

      {/* Grid limpo de Cards de Datas */}
      {cardsData.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Sparkles className="mx-auto mb-2 h-6 w-6 text-amber-500" />
          <p className="text-sm font-semibold text-slate-700">
            Nenhuma data cadastrada neste filtro.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Clique em <strong>+ Nova Data / Feriado</strong> para adicionar datas especiais ou feriados.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {cardsData.map(
            ({
              item,
              weekday,
              working,
              offRegular,
              offAbsence,
              morningCount,
              internCount,
              afternoonCount,
            }) => {
              const kindMeta = KIND_META[item.kind];
              const isFullHoliday =
                item.kind === "feriado" && working.length === 0;
              const hasTarget =
                item.targetHeadcount !== null && item.targetHeadcount > 0;
              const hitsTarget =
                hasTarget && working.length >= (item.targetHeadcount ?? 0);

              return (
                <div
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-amber-300/80"
                >
                  {/* Cabeçalho do Card */}
                  <div
                    className={`flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 ${kindMeta.headerBg}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col items-center justify-center rounded-xl bg-navy-900 px-2.5 py-1.5 text-center text-white shadow-sm">
                        <span className="text-[9px] font-bold tracking-wider text-amber-300">
                          {WEEKDAY_SHORT_UPPER[weekday]}
                        </span>
                        <span className="font-mono text-sm font-extrabold leading-tight">
                          {formatDayMonth(item.dateIso)}
                        </span>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-bold text-slate-900">
                            {item.title}
                          </h3>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${kindMeta.badgeClass}`}
                          >
                            {kindMeta.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatBrDate(item.dateIso)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isFullHoliday ? (
                        <span className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
                          Sem operação
                        </span>
                      ) : hasTarget ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-mono text-xs font-extrabold ${
                            hitsTarget
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                              : "border-rose-300 bg-rose-50 text-rose-700"
                          }`}
                        >
                          {hitsTarget ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          )}
                          {working.length}/{item.targetHeadcount}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-extrabold text-slate-800">
                          <Users className="h-3.5 w-3.5 text-slate-500" />
                          {working.length}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => openEditDateForm(item)}
                        title="Editar título, meta ou observação"
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Remover "${item.title}" (${formatBrDate(
                                item.dateIso
                              )}) deste painel? (As folgas na grade não são apagadas.)`
                            )
                          ) {
                            void onDeleteSpecialDate(item.id);
                          }
                        }}
                        title="Remover data deste painel"
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Corpo do Card */}
                  <div className="flex-1 space-y-3 p-4">
                    {/* Resumo por turno */}
                    {!isFullHoliday && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                          Manhã: <strong className="font-mono">{morningCount}</strong>
                        </span>
                        {internCount > 0 && (
                          <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                            Estag.: <strong className="font-mono">{internCount}</strong>
                          </span>
                        )}
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                          Tarde: <strong className="font-mono">{afternoonCount}</strong>
                        </span>
                        <span className="ml-auto text-[11px] font-medium text-slate-400">
                          OFF/Folga: {offRegular.length + offAbsence.length}
                        </span>
                      </div>
                    )}

                    {/* Trabalhando */}
                    {!isFullHoliday && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                          Trabalhando ({working.length})
                        </p>
                        {working.length === 0 ? (
                          <p className="text-xs italic text-slate-400">
                            Ninguém escalado neste dia.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {working.map((agent) => (
                              <button
                                key={agent.id}
                                type="button"
                                onClick={() =>
                                  onToggleShiftOff(agent, item.dateIso, weekday)
                                }
                                title="Clique para mover para Folga"
                                className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700"
                              >
                                <span>{agent.name}</span>
                                <span className="rounded bg-white/15 px-1 font-mono text-[10px] text-amber-200">
                                  {periodTag(agent.period)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Folga / Férias / Atestado */}
                    <div>
                      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        {isFullHoliday
                          ? `Toda a equipe em Feriado (${
                              offRegular.length + offAbsence.length
                            })`
                          : `Folga / Férias / Atestado (${
                              offRegular.length + offAbsence.length
                            })`}
                      </p>

                      <div className="flex flex-wrap gap-1.5">
                        {/* Afastamentos / Férias (vêm da aba Férias / OFF) */}
                        {offAbsence.map(({ agent, absence }) => {
                          const meta = ABSENCE_REASON_META[absence.reasonType];
                          return (
                            <span
                              key={agent.id}
                              title={`${agent.name} — ${meta.label} (${formatBrDate(
                                absence.startDate
                              )} a ${formatBrDate(absence.endDate)})`}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${meta.badgeClass}`}
                            >
                              <span>{agent.name}</span>
                              <span className="text-[10px] font-bold opacity-80">
                                · {meta.shortLabel}
                              </span>
                            </span>
                          );
                        })}

                        {/* Folgas normais / compensatórias (clicáveis para escalar) */}
                        {offRegular.map((agent) => (
                          <button
                            key={agent.id}
                            type="button"
                            onClick={() =>
                              onToggleShiftOff(agent, item.dateIso, weekday)
                            }
                            title="Clique para escalar este colaborador neste dia"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900"
                          >
                            <span>{agent.name}</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {periodTag(agent.period)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Rodapé do Card */}
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-[11px]">
                    <span className="truncate text-slate-500">
                      {item.notes || "Clique nos nomes acima para ajustar a escala."}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenWeekForDate(item.dateIso)}
                      className="inline-flex shrink-0 items-center gap-1 font-bold text-navy-900 transition hover:text-[#740001]"
                    >
                      Ver semana
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            }
          )}
        </div>
      )}
    </div>
  );
}
