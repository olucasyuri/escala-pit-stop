"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarOff,
  CheckCircle2,
  Circle,
  Clock,
  Coffee,
  GraduationCap,
  Loader2,
  MessageSquarePlus,
  Palmtree,
  PhoneCall,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  UserCircle2,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  daysBetweenInclusive,
  findAbsenceForPersonOnDate,
  formatBrDate,
  getTodayIso,
  minutesToTime,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import type { AgentCoachingInsight } from "@/lib/scheduleOptimizer";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";
import type {
  CallCenterAgent,
  ControlDeskMember,
  EmployeeNote,
  EmployeeNoteType,
  EmployeeTraining,
  SectorType,
  TeamAbsence,
  TrainingCategory,
  TrainingPriority,
  TrainingStatus,
} from "@/types/schedule";

interface PeopleNotesTabProps {
  agents: CallCenterAgent[];
  controlDeskMembers: ControlDeskMember[];
  absences: TeamAbsence[];
  notes: EmployeeNote[];
  trainings: EmployeeTraining[];
  coachingInsights?: Map<string, AgentCoachingInsight>;
  onSaveNote: (note: EmployeeNote) => Promise<{ error: string | null }>;
  onDeleteNote: (id: string) => Promise<{ error: string | null }>;
  onSaveTraining: (training: EmployeeTraining) => Promise<{ error: string | null }>;
  onDeleteTraining: (id: string) => Promise<{ error: string | null }>;
  onQuickRegisterAbsence: (personId: string) => void;
  onQuickRegisterVacation: (personId: string) => void;
}

const NOTE_TYPE_META: Record<
  EmployeeNoteType,
  { label: string; badge: string; border: string }
> = {
  feedback: {
    label: "Feedback",
    badge: "bg-blue-100 text-blue-800",
    border: "border-l-blue-500",
  },
  elogio: {
    label: "Elogio",
    badge: "bg-emerald-100 text-emerald-800",
    border: "border-l-emerald-500",
  },
  alerta: {
    label: "Ponto de Atenção",
    badge: "bg-rose-100 text-rose-800",
    border: "border-l-rose-500",
  },
  "1on1": {
    label: "Reunião 1:1",
    badge: "bg-indigo-100 text-indigo-800",
    border: "border-l-indigo-500",
  },
  atestado_doc: {
    label: "Documento / RH",
    badge: "bg-amber-100 text-amber-800",
    border: "border-l-amber-500",
  },
  observacao: {
    label: "Observação",
    badge: "bg-slate-100 text-slate-700",
    border: "border-l-slate-400",
  },
};

const TRAINING_CATEGORY_META: Record<
  TrainingCategory,
  { label: string; badge: string }
> = {
  tma_qualidade: { label: "TMA & Qualidade", badge: "bg-sky-100 text-sky-800" },
  tecnico: { label: "Técnico", badge: "bg-indigo-100 text-indigo-800" },
  comportamental: { label: "Comportamental", badge: "bg-purple-100 text-purple-800" },
  sistema: { label: "Sistema / Ferramenta", badge: "bg-teal-100 text-teal-800" },
  processo: { label: "Processo / Script", badge: "bg-amber-100 text-amber-800" },
};

const TRAINING_STATUS_META: Record<
  TrainingStatus,
  { label: string; pill: string; next: TrainingStatus }
> = {
  pendente: {
    label: "Pendente",
    pill: "bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-200/80",
    next: "em_andamento",
  },
  em_andamento: {
    label: "Em andamento",
    pill: "bg-sky-100 text-sky-800 border-sky-200 hover:bg-sky-200/80",
    next: "concluido",
  },
  concluido: {
    label: "Concluído",
    pill: "bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-200/80",
    next: "pendente",
  },
};

const TRAINING_SUGGESTIONS = [
  "Redução de TMA / Sondagem rápida",
  "Contorno de objeções e postura",
  "Domínio do sistema / telas",
  "Gestão de pausas 10-20-10",
  "Atendimento multicanal (Tele + Chat)",
  "Fluxo de escalonamento Control Desk",
];

const WEEKDAY_NAMES: Record<number, string> = {
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatDatePt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PeopleNotesTab({
  agents,
  controlDeskMembers,
  absences,
  notes,
  trainings,
  coachingInsights,
  onSaveNote,
  onDeleteNote,
  onSaveTraining,
  onDeleteTraining,
  onQuickRegisterAbsence,
  onQuickRegisterVacation,
}: PeopleNotesTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [sectorFilter, setSectorFilter] = useState<"todos" | SectorType>("todos");
  const [search, setSearch] = useState("");
  const [subTab, setSubTab] = useState<"trainings" | "feedbacks" | "history">("trainings");

  const directory = useMemo(() => {
    const cc = agents
      .filter((a) => a.active)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((a) => ({
        id: a.id,
        name: a.name,
        sector: "call_center" as SectorType,
        roleLabel: `Call Center · ${a.period}`,
        scheduleLabel: `${a.defaultStart}–${a.defaultEnd}`,
        offLabel: WEEKDAY_NAMES[a.defaultOffWeekday] || "Sábado",
        pausesLabel: a.pauses
          .map((p) => minutesToTime(timeToMinutes(a.defaultStart) + p.startMinuteOffset))
          .join(" · "),
      }));

    const cd = controlDeskMembers
      .filter((m) => m.active)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((m) => ({
        id: m.id,
        name: m.name,
        sector: "control_desk" as SectorType,
        roleLabel: "Control Desk",
        scheduleLabel: m.defaultSchedule,
        offLabel: "Folga compensatória",
        pausesLabel: "Intervalo padrão CLT",
      }));

    return [...cc, ...cd];
  }, [agents, controlDeskMembers]);

  const [selectedId, setSelectedId] = useState<string>(directory[0]?.id ?? "");

  // State: Novo Treinamento
  const [trTitle, setTrTitle] = useState("");
  const [trCategory, setTrCategory] = useState<TrainingCategory>("tma_qualidade");
  const [trPriority, setTrPriority] = useState<TrainingPriority>("alta");
  const [trDueDate, setTrDueDate] = useState("");
  const [trNotes, setTrNotes] = useState("");
  const [savingTr, setSavingTr] = useState(false);
  const [trError, setTrError] = useState<string | null>(null);

  // State: Novo Feedback/Nota
  const [noteType, setNoteType] = useState<EmployeeNoteType>("feedback");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [authorName, setAuthorName] = useState("Gestão");
  const [noteFilter, setNoteFilter] = useState<"todos" | EmployeeNoteType>("todos");
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const filteredDirectory = useMemo(() => {
    return directory.filter((p) => {
      if (sectorFilter !== "todos" && p.sector !== sectorFilter) return false;
      if (search.trim()) {
        return p.name.toLowerCase().includes(search.trim().toLowerCase());
      }
      return true;
    });
  }, [directory, sectorFilter, search]);

  const selectedPerson =
    directory.find((p) => p.id === selectedId) || filteredDirectory[0] || null;

  const personTrainings = useMemo(() => {
    if (!selectedPerson) return [];
    const order: Record<TrainingStatus, number> = {
      em_andamento: 0,
      pendente: 1,
      concluido: 2,
    };
    return trainings
      .filter((t) => t.personId === selectedPerson.id)
      .sort((a, b) => {
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [trainings, selectedPerson]);

  const personAllNotes = useMemo(
    () => (selectedPerson ? notes.filter((n) => n.personId === selectedPerson.id) : []),
    [notes, selectedPerson]
  );

  const personNotes = useMemo(() => {
    return personAllNotes
      .filter((n) => (noteFilter === "todos" ? true : n.noteType === noteFilter))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [personAllNotes, noteFilter]);

  const personAbsences = useMemo(() => {
    if (!selectedPerson) return [];
    return absences
      .filter((a) => a.personId === selectedPerson.id)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [absences, selectedPerson]);

  const completedTrainings = personTrainings.filter((t) => t.status === "concluido").length;
  const trainingPct =
    personTrainings.length > 0
      ? Math.round((completedTrainings / personTrainings.length) * 100)
      : 0;

  const avgRating = useMemo(() => {
    const rated = personAllNotes.filter((n) => n.rating !== null);
    if (rated.length === 0) return null;
    return rated.reduce((acc, n) => acc + (n.rating || 0), 0) / rated.length;
  }, [personAllNotes]);

  const totalPersonOffDays = useMemo(
    () =>
      personAbsences.reduce(
        (acc, a) => acc + daysBetweenInclusive(a.startDate, a.endDate),
        0
      ),
    [personAbsences]
  );

  const activeOffToday = selectedPerson
    ? findAbsenceForPersonOnDate(selectedPerson.id, todayIso, absences, false)
    : null;

  const selectedInsight =
    selectedPerson && coachingInsights
      ? coachingInsights.get(selectedPerson.id) ?? null
      : null;

  const handlePrefillSuggestedFeedback = () => {
    if (!selectedInsight) return;
    setNoteType(selectedInsight.suggestedNoteType);
    setTitle(selectedInsight.suggestedNoteTitle);
    setContent(selectedInsight.suggestedNoteContent);
    setSubTab("feedbacks");
  };

  const handlePrefillSuggestedTraining = () => {
    if (!selectedInsight?.suggestedTrainingTitle) return;
    setTrTitle(selectedInsight.suggestedTrainingTitle);
    setTrCategory(selectedInsight.suggestedTrainingCategory ?? "processo");
    setTrPriority(selectedInsight.severity === "critico" ? "alta" : "media");
    setTrNotes(`${selectedInsight.headline}. ${selectedInsight.detail}`);
    setSubTab("trainings");
  };

  const handleAddTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrError(null);
    if (!selectedPerson) return;
    if (!trTitle.trim()) {
      setTrError("Informe qual treinamento o colaborador precisa fazer.");
      return;
    }

    setSavingTr(true);
    const res = await onSaveTraining({
      id: `tr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      personId: selectedPerson.id,
      personName: selectedPerson.name,
      sector: selectedPerson.sector,
      title: trTitle.trim(),
      category: trCategory,
      priority: trPriority,
      status: "pendente",
      dueDate: trDueDate || null,
      notes: trNotes.trim(),
      completedAt: null,
      createdAt: new Date().toISOString(),
    });
    setSavingTr(false);

    if (res.error) {
      setTrError(`Erro ao salvar no Supabase: ${res.error}`);
      return;
    }

    setTrTitle("");
    setTrDueDate("");
    setTrNotes("");
  };

  const handleCycleTrainingStatus = async (tr: EmployeeTraining) => {
    const nextStatus = TRAINING_STATUS_META[tr.status].next;
    await onSaveTraining({
      ...tr,
      status: nextStatus,
      completedAt: nextStatus === "concluido" ? new Date().toISOString() : null,
    });
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setNoteError(null);
    if (!selectedPerson) return;
    if (!title.trim() || !content.trim()) {
      setNoteError("Preencha o título e o conteúdo do feedback.");
      return;
    }

    setSavingNote(true);
    const res = await onSaveNote({
      id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      personId: selectedPerson.id,
      personName: selectedPerson.name,
      sector: selectedPerson.sector,
      noteType,
      title: title.trim(),
      content: content.trim(),
      rating,
      authorName: authorName.trim() || "Gestão",
      createdAt: new Date().toISOString(),
    });
    setSavingNote(false);

    if (res.error) {
      setNoteError(`Erro ao salvar no Supabase: ${res.error}`);
      return;
    }

    setTitle("");
    setContent("");
    setRating(null);
  };

  const totalPendingTrainings = trainings.filter((t) => t.status !== "concluido").length;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Coluna Esquerda: Equipe Completa (18 colaboradores) */}
      <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-4">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Equipe Completa ({directory.length})
            </h2>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-800">
              {totalPendingTrainings} trein. pend.
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar colaborador..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-800 focus:border-navy-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-[11px]">
            {(
              [
                { id: "todos", label: "Todos" },
                { id: "call_center", label: "Call Center" },
                { id: "control_desk", label: "Control Desk" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSectorFilter(opt.id)}
                className={`rounded-lg py-1 font-semibold transition ${
                  sectorFilter === opt.id
                    ? "bg-white text-navy-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[660px] divide-y divide-slate-100 overflow-y-auto">
          {filteredDirectory.map((person) => {
            const isSelected = selectedPerson?.id === person.id;
            const pNotesCount = notes.filter((n) => n.personId === person.id).length;
            const pPendingTr = trainings.filter(
              (t) => t.personId === person.id && t.status !== "concluido"
            ).length;
            const pOff = findAbsenceForPersonOnDate(person.id, todayIso, absences, false);
            const pInsight = coachingInsights?.get(person.id);

            return (
              <button
                key={person.id}
                type="button"
                onClick={() => setSelectedId(person.id)}
                className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition ${
                  isSelected
                    ? "bg-navy-50/90 ring-1 ring-inset ring-navy-200"
                    : "hover:bg-slate-50"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold ${
                      isSelected
                        ? "bg-navy-900 text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {initials(person.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {person.name}
                      </p>
                      {pOff && (
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            pOff.reasonType === "ferias"
                              ? "bg-sky-100 text-sky-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {pOff.reasonType === "ferias" ? "Férias" : "OFF"}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {person.roleLabel} · {person.scheduleLabel}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {pInsight && (
                    <span
                      title={pInsight.headline}
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                        pInsight.severity === "critico"
                          ? "bg-rose-100 text-rose-700"
                          : pInsight.severity === "atencao"
                            ? "bg-amber-100 text-amber-800"
                            : pInsight.severity === "destaque"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {pInsight.stat.callsPerWeekday.toFixed(0)}/d
                    </span>
                  )}
                  {pPendingTr > 0 && (
                    <span
                      title={`${pPendingTr} treinamento(s) pendente(s)`}
                      className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800"
                    >
                      <GraduationCap className="h-2.5 w-2.5" />
                      {pPendingTr}
                    </span>
                  )}
                  {pNotesCount > 0 && (
                    <span
                      title={`${pNotesCount} feedback(s)/nota(s)`}
                      className="rounded-full bg-navy-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-navy-900"
                    >
                      {pNotesCount}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Coluna Direita: Desenvolvimento (Treinamentos + Feedbacks + Férias/OFF) */}
      <section className="space-y-5 lg:col-span-8">
        {!selectedPerson ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
            Selecione um colaborador na lista ao lado.
          </div>
        ) : (
          <>
            {/* Ficha do Colaborador */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 font-mono text-base font-bold text-white">
                    {initials(selectedPerson.name)}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-extrabold text-slate-900">
                        {selectedPerson.name}
                      </h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {selectedPerson.roleLabel}
                      </span>
                      {activeOffToday ? (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            activeOffToday.reasonType === "ferias"
                              ? "bg-sky-100 text-sky-800"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {activeOffToday.reasonType === "ferias"
                            ? "Em Férias"
                            : `OFF · ${ABSENCE_REASON_META[activeOffToday.reasonType].shortLabel}`}
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          Ativo
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        {selectedPerson.scheduleLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Coffee className="h-3.5 w-3.5 text-sky-600" />
                        {selectedPerson.pausesLabel || "—"}
                      </span>
                      <span>Folga: {selectedPerson.offLabel}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onQuickRegisterVacation(selectedPerson.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
                  >
                    <Palmtree className="h-3.5 w-3.5" />
                    + Férias
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickRegisterAbsence(selectedPerson.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    <CalendarOff className="h-3.5 w-3.5" />
                    + OFF
                  </button>
                </div>
              </div>

              {/* 4 mini indicadores */}
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <span className="text-[10px] text-slate-500">Treinamentos</span>
                  <p className="font-mono text-base font-bold text-navy-900">
                    {completedTrainings}/{personTrainings.length}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <span className="text-[10px] text-slate-500">Feedbacks</span>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {personAllNotes.length}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <span className="text-[10px] text-slate-500">Avaliação Média</span>
                  <p className="flex items-center gap-1 font-mono text-base font-bold text-amber-600">
                    {avgRating ? avgRating.toFixed(1) : "—"}
                    {avgRating && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <span className="text-[10px] text-slate-500">Dias Férias / OFF</span>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {totalPersonOffDays}d
                  </p>
                </div>
              </div>

              {/* Indicadores da Central Telefônica + Coaching Automático */}
              {selectedInsight && (
                <div
                  className={`mt-4 rounded-xl border p-3.5 ${
                    selectedInsight.severity === "critico"
                      ? "border-rose-200 bg-rose-50/70"
                      : selectedInsight.severity === "atencao"
                        ? "border-amber-200 bg-amber-50/70"
                        : selectedInsight.severity === "destaque"
                          ? "border-emerald-200 bg-emerald-50/70"
                          : "border-slate-200 bg-slate-50/80"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <PhoneCall className="h-3.5 w-3.5 text-navy-900" />
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                          Indicadores da Central Telefônica (≥10s)
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            selectedInsight.severity === "critico"
                              ? "bg-rose-200 text-rose-900"
                              : selectedInsight.severity === "atencao"
                                ? "bg-amber-200 text-amber-900"
                                : selectedInsight.severity === "destaque"
                                  ? "bg-emerald-200 text-emerald-900"
                                  : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {selectedInsight.severity === "critico"
                            ? "Prioridade"
                            : selectedInsight.severity === "atencao"
                              ? "Atenção"
                              : selectedInsight.severity === "destaque"
                                ? "Destaque"
                                : "Estável"}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-900">
                        {selectedInsight.headline}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {selectedInsight.detail}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={handlePrefillSuggestedFeedback}
                        className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy-900 shadow-sm hover:bg-navy-50"
                      >
                        <Sparkles className="h-3 w-3 text-amber-600" />
                        Preencher Feedback
                      </button>
                      {selectedInsight.suggestedTrainingTitle && (
                        <button
                          type="button"
                          onClick={handlePrefillSuggestedTraining}
                          className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-navy-800"
                        >
                          <GraduationCap className="h-3 w-3 text-amber-300" />
                          Preencher Treinamento
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-black/5 pt-2.5 sm:grid-cols-4">
                    <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                      <span className="block text-[10px] text-slate-500">Lig./Dia Útil</span>
                      <strong className="font-mono text-xs font-extrabold text-navy-900">
                        {selectedInsight.stat.callsPerWeekday.toFixed(1)}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                      <span className="block text-[10px] text-slate-500">Ocupação Voz</span>
                      <strong className="font-mono text-xs font-extrabold text-slate-900">
                        {selectedInsight.stat.occupancyPct.toFixed(1)}%
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                      <span className="block text-[10px] text-slate-500">TMA Real</span>
                      <strong className="font-mono text-xs font-extrabold text-slate-900">
                        {formatSecAsMmSs(selectedInsight.stat.tmaSec)}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                      <span className="block text-[10px] text-slate-500">Perdidas Ramal</span>
                      <strong
                        className={`font-mono text-xs font-extrabold ${
                          selectedInsight.stat.missedOnRamalGe20 >= 5
                            ? "text-rose-700"
                            : "text-slate-900"
                        }`}
                      >
                        {selectedInsight.stat.missedOnRamalGe10} ({selectedInsight.stat.missedOnRamalGe20} ≥20s)
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Sub-abas do Colaborador */}
              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setSubTab("trainings")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    subTab === "trainings"
                      ? "bg-navy-900 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <GraduationCap className="h-4 w-4" />
                  Treinamentos ({personTrainings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab("feedbacks")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    subTab === "feedbacks"
                      ? "bg-navy-900 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <StickyNote className="h-4 w-4" />
                  Feedbacks &amp; Notas ({personAllNotes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab("history")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    subTab === "history"
                      ? "bg-navy-900 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <Palmtree className="h-4 w-4" />
                  Férias &amp; OFF ({personAbsences.length})
                </button>
              </div>
            </div>

            {/* SUB-ABA 1: TREINAMENTOS ESPECÍFICOS */}
            {subTab === "trainings" && (
              <div className="space-y-4">
                <form
                  onSubmit={handleAddTraining}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm text-xs"
                >
                  <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <GraduationCap className="h-4 w-4 text-navy-800" />
                    Lançar Treinamento Específico para {selectedPerson.name}
                  </h4>

                  {trError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                      {trError}
                    </div>
                  )}

                  {/* Sugestões rápidas */}
                  <div className="flex flex-wrap gap-1.5">
                    {TRAINING_SUGGESTIONS.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => setTrTitle(sug)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-navy-50 hover:text-navy-900"
                      >
                        + {sug}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    required
                    value={trTitle}
                    onChange={(e) => setTrTitle(e.target.value)}
                    placeholder="Qual treinamento específico ele(a) precisa fazer?"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold focus:border-navy-700 focus:outline-none"
                  />

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-600">
                        Categoria
                      </label>
                      <select
                        value={trCategory}
                        onChange={(e) => setTrCategory(e.target.value as TrainingCategory)}
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold"
                      >
                        {(Object.keys(TRAINING_CATEGORY_META) as TrainingCategory[]).map(
                          (c) => (
                            <option key={c} value={c}>
                              {TRAINING_CATEGORY_META[c].label}
                            </option>
                          )
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block font-semibold text-slate-600">
                        Prioridade
                      </label>
                      <select
                        value={trPriority}
                        onChange={(e) => setTrPriority(e.target.value as TrainingPriority)}
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold"
                      >
                        <option value="alta">Alta</option>
                        <option value="media">Média</option>
                        <option value="normal">Normal</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block font-semibold text-slate-600">
                        Prazo (opcional)
                      </label>
                      <input
                        type="date"
                        value={trDueDate}
                        onChange={(e) => setTrDueDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-2 font-mono text-xs"
                      />
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={trNotes}
                    onChange={(e) => setTrNotes(e.target.value)}
                    placeholder="Observações, pontos específicos a desenvolver ou link de material (opcional)..."
                    className="w-full rounded-xl border border-slate-200 p-3 text-xs focus:border-navy-700 focus:outline-none"
                  />

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingTr}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-navy-800 disabled:opacity-60"
                    >
                      {savingTr ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      {savingTr ? "Salvando..." : "Adicionar Treinamento"}
                    </button>
                  </div>
                </form>

                {/* Lista de Treinamentos do Colaborador */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      Plano de Treinamentos — {selectedPerson.name}
                    </h4>
                    {personTrainings.length > 0 && (
                      <span className="font-mono text-xs font-bold text-navy-900">
                        {trainingPct}% concluído ({completedTrainings}/{personTrainings.length})
                      </span>
                    )}
                  </div>

                  {personTrainings.length > 0 && (
                    <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${trainingPct}%` }}
                        className="h-full rounded-full bg-emerald-500 transition-all"
                      />
                    </div>
                  )}

                  {personTrainings.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      Nenhum treinamento específico cadastrado para {selectedPerson.name}.
                      Use o formulário acima para adicionar.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      {personTrainings.map((tr) => {
                        const cat = TRAINING_CATEGORY_META[tr.category];
                        const st = TRAINING_STATUS_META[tr.status];
                        return (
                          <div
                            key={tr.id}
                            className={`rounded-xl border p-3.5 transition ${
                              tr.status === "concluido"
                                ? "border-emerald-200/80 bg-emerald-50/30"
                                : "border-slate-200 bg-slate-50/60"
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cat.badge}`}
                                  >
                                    {cat.label}
                                  </span>
                                  {tr.priority === "alta" && tr.status !== "concluido" && (
                                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                      Prioridade Alta
                                    </span>
                                  )}
                                  {tr.dueDate && (
                                    <span className="font-mono text-[10px] font-semibold text-slate-500">
                                      Prazo: {formatBrDate(tr.dueDate)}
                                    </span>
                                  )}
                                </div>
                                <p
                                  className={`text-sm font-bold ${
                                    tr.status === "concluido"
                                      ? "text-slate-500 line-through"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {tr.title}
                                </p>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleCycleTrainingStatus(tr)}
                                  title="Clique para avançar o status"
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${st.pill}`}
                                >
                                  {tr.status === "concluido" ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : tr.status === "em_andamento" ? (
                                    <PlayCircle className="h-3.5 w-3.5" />
                                  ) : (
                                    <Circle className="h-3.5 w-3.5" />
                                  )}
                                  {st.label}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onDeleteTraining(tr.id)}
                                  title="Excluir treinamento"
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {tr.notes && (
                              <p className="mt-2 text-xs text-slate-600">{tr.notes}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUB-ABA 2: FEEDBACKS & NOTAS */}
            {subTab === "feedbacks" && (
              <div className="space-y-4">
                <form
                  onSubmit={handleAddNote}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm text-xs"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <MessageSquarePlus className="h-4 w-4 text-navy-800" />
                      Lançar Feedback / Nota para {selectedPerson.name}
                    </h4>

                    <div className="flex items-center gap-1">
                      <span className="mr-1 text-[11px] text-slate-400">Nota:</span>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(rating === star ? null : star)}
                          className="p-0.5 transition hover:scale-110"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              rating !== null && star <= rating
                                ? "fill-amber-400 text-amber-400"
                                : "text-slate-300"
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  {noteError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                      {noteError}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(NOTE_TYPE_META) as EmployeeNoteType[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNoteType(t)}
                        className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                          noteType === t
                            ? "border-navy-900 bg-navy-900 text-white"
                            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {NOTE_TYPE_META[t].label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Título do feedback (ex: Alinhamento de TMA / Elogio de cliente)"
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold focus:border-navy-700 focus:outline-none sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="Autor (ex: Yuri)"
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-navy-700 focus:outline-none"
                    />
                  </div>

                  <textarea
                    rows={2}
                    required
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Escreva o feedback, combinados de 1:1 ou observações..."
                    className="w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-800 focus:border-navy-700 focus:outline-none"
                  />

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingNote}
                      className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-navy-800 disabled:opacity-60"
                    >
                      {savingNote && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {savingNote ? "Salvando..." : "Salvar Feedback"}
                    </button>
                  </div>
                </form>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <h4 className="text-sm font-bold text-slate-900">
                      Histórico de Feedbacks ({personNotes.length})
                    </h4>
                    <select
                      value={noteFilter}
                      onChange={(e) =>
                        setNoteFilter(e.target.value as "todos" | EmployeeNoteType)
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      <option value="todos">Todos os tipos</option>
                      {(Object.keys(NOTE_TYPE_META) as EmployeeNoteType[]).map((t) => (
                        <option key={t} value={t}>
                          {NOTE_TYPE_META[t].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {personNotes.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      Nenhum feedback registrado para {selectedPerson.name} ainda.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {personNotes.map((n) => {
                        const meta = NOTE_TYPE_META[n.noteType];
                        return (
                          <div
                            key={n.id}
                            className={`rounded-xl border border-slate-200 border-l-4 bg-slate-50/50 p-3.5 ${meta.border}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}
                                >
                                  {meta.label}
                                </span>
                                <h5 className="text-xs font-bold text-slate-900">
                                  {n.title}
                                </h5>
                                {n.rating !== null && (
                                  <span className="inline-flex items-center gap-0.5">
                                    {Array.from({ length: n.rating }).map((_, i) => (
                                      <Star
                                        key={i}
                                        className="h-3 w-3 fill-amber-400 text-amber-400"
                                      />
                                    ))}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => void onDeleteNote(n.id)}
                                className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                              {n.content}
                            </p>

                            <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <UserCircle2 className="h-3 w-3" />
                                {n.authorName}
                              </span>
                              <span>{formatDatePt(n.createdAt)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUB-ABA 3: HISTÓRICO DE FÉRIAS & AUSÊNCIAS */}
            {subTab === "history" && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h4 className="text-sm font-bold text-slate-900">
                  Férias e Ausências (OFF) — {selectedPerson.name}
                </h4>
                {personAbsences.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    Nenhum período de férias ou ausência registrado para{" "}
                    {selectedPerson.name}.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {personAbsences.map((ab) => {
                      const meta = ABSENCE_REASON_META[ab.reasonType];
                      const days = daysBetweenInclusive(ab.startDate, ab.endDate);
                      return (
                        <div
                          key={ab.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="font-mono font-semibold text-slate-800">
                              {formatBrDate(ab.startDate)} → {formatBrDate(ab.endDate)}
                            </span>
                            {ab.reasonDetail && (
                              <span className="text-slate-500">· {ab.reasonDetail}</span>
                            )}
                          </div>
                          <span className="font-mono text-xs font-bold text-navy-900">
                            {days} {days === 1 ? "dia" : "dias"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
