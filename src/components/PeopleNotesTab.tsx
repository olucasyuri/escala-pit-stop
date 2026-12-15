"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarOff,
  Clock,
  Coffee,
  Loader2,
  MessageSquarePlus,
  Search,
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
import type {
  CallCenterAgent,
  ControlDeskMember,
  EmployeeNote,
  EmployeeNoteType,
  SectorType,
  TeamAbsence,
} from "@/types/schedule";

interface PeopleNotesTabProps {
  agents: CallCenterAgent[];
  controlDeskMembers: ControlDeskMember[];
  absences: TeamAbsence[];
  notes: EmployeeNote[];
  onSaveNote: (note: EmployeeNote) => Promise<{ error: string | null }>;
  onDeleteNote: (id: string) => Promise<{ error: string | null }>;
  onQuickRegisterAbsence: (personId: string) => void;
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
  onSaveNote,
  onDeleteNote,
  onQuickRegisterAbsence,
}: PeopleNotesTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [sectorFilter, setSectorFilter] = useState<"todos" | SectorType>("todos");
  const [search, setSearch] = useState("");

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
        saturdayLabel: `${a.saturdayStart}–${a.saturdayEnd}`,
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
        saturdayLabel: "Escala de revezamento",
        offLabel: "Folga compensatória",
        pausesLabel: "Intervalo padrão CLT",
      }));

    return [...cc, ...cd];
  }, [agents, controlDeskMembers]);

  const [selectedId, setSelectedId] = useState<string>(directory[0]?.id ?? "");

  // Composer inline de nova nota
  const [noteType, setNoteType] = useState<EmployeeNoteType>("feedback");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [authorName, setAuthorName] = useState("Gestão");
  const [noteFilter, setNoteFilter] = useState<"todos" | EmployeeNoteType>("todos");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const personNotes = useMemo(() => {
    if (!selectedPerson) return [];
    return notes
      .filter((n) => n.personId === selectedPerson.id)
      .filter((n) => (noteFilter === "todos" ? true : n.noteType === noteFilter))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [notes, selectedPerson, noteFilter]);

  const personAbsences = useMemo(() => {
    if (!selectedPerson) return [];
    return absences
      .filter((a) => a.personId === selectedPerson.id)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [absences, selectedPerson]);

  const personAllNotes = useMemo(
    () => (selectedPerson ? notes.filter((n) => n.personId === selectedPerson.id) : []),
    [notes, selectedPerson]
  );

  const avgRating = useMemo(() => {
    const rated = personAllNotes.filter((n) => n.rating !== null);
    if (rated.length === 0) return null;
    const sum = rated.reduce((acc, n) => acc + (n.rating || 0), 0);
    return sum / rated.length;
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

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedPerson) return;
    if (!title.trim() || !content.trim()) {
      setErrorMsg("Preencha o título e a anotação.");
      return;
    }

    setSaving(true);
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
    setSaving(false);

    if (res.error) {
      setErrorMsg(`Erro ao salvar no Supabase: ${res.error}`);
      return;
    }

    setTitle("");
    setContent("");
    setRating(null);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Coluna Esquerda: Diretório da Equipe */}
      <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-4">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Equipe ({directory.length})
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600">
              {notes.length} nota(s)
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por nome..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-800 focus:border-navy-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-[11px]">
            {(
              [
                { id: "todos", label: "Todos" },
                { id: "call_center", label: "Tele" },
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

        <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto">
          {filteredDirectory.map((person) => {
            const isSelected = selectedPerson?.id === person.id;
            const pNotes = notes.filter((n) => n.personId === person.id);
            const pOff = findAbsenceForPersonOnDate(person.id, todayIso, absences, false);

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
                        <span className="shrink-0 rounded-full bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-700">
                          OFF
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {person.roleLabel} · {person.scheduleLabel}
                    </p>
                  </div>
                </div>

                {pNotes.length > 0 && (
                  <span className="shrink-0 rounded-full bg-navy-100 px-2 py-0.5 font-mono text-[10px] font-bold text-navy-900">
                    {pNotes.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Coluna Direita: Dossiê 360° + Notas do Colaborador */}
      <section className="space-y-5 lg:col-span-8">
        {!selectedPerson ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
            Selecione um colaborador na lista ao lado.
          </div>
        ) : (
          <>
            {/* Ficha 360° */}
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
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                          OFF hoje · {ABSENCE_REASON_META[activeOffToday.reasonType].shortLabel}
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
                        Seg–Sex: <strong>{selectedPerson.scheduleLabel}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Coffee className="h-3.5 w-3.5 text-sky-600" />
                        Pausas: <strong>{selectedPerson.pausesLabel || "—"}</strong>
                      </span>
                      <span>
                        Folga: <strong>{selectedPerson.offLabel}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onQuickRegisterAbsence(selectedPerson.id)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  <CalendarOff className="h-3.5 w-3.5" />
                  Registrar OFF
                </button>
              </div>

              {/* Mini KPIs do colaborador */}
              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[11px] text-slate-500">Notas Registradas</span>
                  <p className="font-mono text-lg font-bold text-slate-900">
                    {personAllNotes.length}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[11px] text-slate-500">Média Avaliação</span>
                  <p className="flex items-center gap-1 font-mono text-lg font-bold text-amber-600">
                    {avgRating ? avgRating.toFixed(1) : "—"}
                    {avgRating && <Star className="h-4 w-4 fill-amber-400 text-amber-400" />}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[11px] text-slate-500">Dias OFF (histórico)</span>
                  <p className="font-mono text-lg font-bold text-navy-900">
                    {totalPersonOffDays}d
                  </p>
                </div>
              </div>
            </div>

            {/* Composer Rápido de Nova Nota */}
            <form
              onSubmit={handleAddNote}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm text-xs"
            >
              <div className="flex items-center justify-between">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <MessageSquarePlus className="h-4 w-4 text-navy-800" />
                  Adicionar Nota / Feedback para {selectedPerson.name}
                </h4>

                {/* Avaliação opcional em estrelas */}
                <div className="flex items-center gap-1">
                  <span className="mr-1 text-[11px] text-slate-400">Nota:</span>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(rating === star ? null : star)}
                      className="p-0.5 transition hover:scale-110"
                      title={`${star} estrela(s)`}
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

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                  {errorMsg}
                </div>
              )}

              {/* Chips do tipo de nota */}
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
                  placeholder="Título breve (ex: Ótimo TMA na semana / Alinhamento de pausas)"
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
                placeholder="Escreva os detalhes do feedback, ocorrência, combinados de 1:1 ou observações..."
                className="w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-800 focus:border-navy-700 focus:outline-none"
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-navy-800 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {saving ? "Salvando..." : "Salvar Nota no Dossiê"}
                </button>
              </div>
            </form>

            {/* Timeline de Notas */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <StickyNote className="h-4 w-4 text-navy-800" />
                  Histórico de Notas ({personNotes.length})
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
                  Nenhuma nota registrada para {selectedPerson.name} ainda.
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
                            title="Excluir nota"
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

            {/* Histórico de Ausências (OFF) deste colaborador */}
            {personAbsences.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <CalendarOff className="h-4 w-4 text-rose-600" />
                  Histórico de Ausências / OFF ({personAbsences.length})
                </h4>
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
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
