"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Copy,
  Database,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import {
  computeEndTime,
  formatMinutesAsHours,
  minutesToTime,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import { buildInternPauses, buildNr17Pauses } from "@/lib/seedData";
import type {
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  PauseBlock,
  ShiftPeriod,
  StorageMode,
} from "@/types/schedule";

const WEEKDAY_OPTIONS = [
  { value: 1, label: "Segunda-feira" },
  { value: 2, label: "Terça-feira" },
  { value: 3, label: "Quarta-feira" },
  { value: 4, label: "Quinta-feira" },
  { value: 5, label: "Sexta-feira" },
  { value: 6, label: "Sábado" },
];

const SHIFT_PRESETS = ["07:00", "07:30", "08:00", "09:00", "10:48", "11:08", "11:48"];
const PAUSE_DURATIONS = [10, 15, 20];

const PREVIEW_START = 7 * 60; // 07:00
const PREVIEW_END = 20 * 60; // 20:00
const PREVIEW_SPAN = PREVIEW_END - PREVIEW_START;

interface PauseDraft {
  uid: string;
  label: string;
  startTime: string; // "HH:MM" independente — nunca reseta durante a digitação!
  durationMinutes: number;
}

function isValidTime(val: string): boolean {
  return /^\d{2}:\d{2}$/.test(val);
}

function nudgeTime(hhmm: string, deltaMinutes: number): string {
  const base = isValidTime(hhmm) ? timeToMinutes(hhmm) : 8 * 60;
  const clamped = Math.max(5 * 60, Math.min(23 * 60 + 50, base + deltaMinutes));
  return minutesToTime(clamped);
}

function blocksToDrafts(blocks: PauseBlock[], shiftStart: string): PauseDraft[] {
  const startMin = isValidTime(shiftStart) ? timeToMinutes(shiftStart) : 8 * 60;
  return blocks.map((b, idx) => ({
    uid: `p-${idx}-${b.startMinuteOffset}-${b.durationMinutes}`,
    label: b.label,
    startTime: minutesToTime(startMin + b.startMinuteOffset),
    durationMinutes: b.durationMinutes,
  }));
}

function draftsToBlocks(drafts: PauseDraft[], shiftStart: string): PauseBlock[] {
  const startMin = isValidTime(shiftStart) ? timeToMinutes(shiftStart) : 8 * 60;
  return drafts
    .filter((d) => isValidTime(d.startTime) && d.durationMinutes > 0)
    .map((d) => ({
      label: d.label.trim() || `Pausa (${d.durationMinutes}m)`,
      startMinuteOffset: Math.max(0, timeToMinutes(d.startTime) - startMin),
      durationMinutes: Math.max(1, Math.round(d.durationMinutes)),
    }))
    .sort((a, b) => a.startMinuteOffset - b.startMinuteOffset);
}

function pctPreview(min: number): number {
  return Math.max(0, Math.min(100, ((min - PREVIEW_START) / PREVIEW_SPAN) * 100));
}

// ============================================================================
// Componente reutilizável: Preview Visual + Editor Fluido de Pausas
// ============================================================================
interface PauseListEditorProps {
  shiftStart: string;
  shiftEnd: string;
  drafts: PauseDraft[];
  tmaMinutes?: number;
  onChange: (next: PauseDraft[]) => void;
}

function PauseListEditor({
  shiftStart,
  shiftEnd,
  drafts,
  tmaMinutes = 10,
  onChange,
}: PauseListEditorProps) {
  const shiftStartMin = isValidTime(shiftStart) ? timeToMinutes(shiftStart) : 8 * 60;
  const shiftEndMin = isValidTime(shiftEnd) ? timeToMinutes(shiftEnd) : 15 * 60 + 12;
  const shiftDuration = Math.max(0, shiftEndMin - shiftStartMin);
  const totalPauseMin = drafts.reduce(
    (acc, d) => acc + (Number(d.durationMinutes) || 0),
    0
  );
  const effectiveMin = Math.max(0, shiftDuration - totalPauseMin);
  const callsEstimate = effectiveMin / Math.max(1, tmaMinutes);

  const outOfRangeCount = useMemo(() => {
    return drafts.filter((d) => {
      if (!isValidTime(d.startTime)) return true;
      const s = timeToMinutes(d.startTime);
      const e = s + d.durationMinutes;
      return s < shiftStartMin || e > shiftEndMin;
    }).length;
  }, [drafts, shiftStartMin, shiftEndMin]);

  const handleUpdate = (uid: string, patch: Partial<PauseDraft>) => {
    onChange(drafts.map((d) => (d.uid === uid ? { ...d, ...patch } : d)));
  };

  const handleApplyNr17 = () => {
    onChange(blocksToDrafts(buildNr17Pauses(0), shiftStart));
  };

  const handleApplyIntern = () => {
    onChange(blocksToDrafts(buildInternPauses(), shiftStart));
  };

  const handleAdd = () => {
    const last = drafts[drafts.length - 1];
    const nextStartMin = last && isValidTime(last.startTime)
      ? Math.min(shiftEndMin - 20, timeToMinutes(last.startTime) + last.durationMinutes + 90)
      : shiftStartMin + 100;
    onChange([
      ...drafts,
      {
        uid: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        label: `Pausa ${drafts.length + 1} (10m)`,
        startTime: minutesToTime(Math.max(shiftStartMin + 30, nextStartMin)),
        durationMinutes: 10,
      },
    ]);
  };

  const handleRemove = (uid: string) => {
    onChange(drafts.filter((d) => d.uid !== uid));
  };

  const leftPct = pctPreview(shiftStartMin);
  const widthPct = Math.max(1, pctPreview(shiftEndMin) - leftPct);

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
      {/* Mini Preview ao vivo do turno + pausas */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-slate-700">
            Prévia ao vivo:{" "}
            <span className="font-mono text-navy-900">
              {shiftStart}–{shiftEnd}
            </span>{" "}
            ({formatMinutesAsHours(shiftDuration)})
          </span>
          <span className="font-mono text-slate-600">
            Efetivo: <strong>{formatMinutesAsHours(effectiveMin)}</strong> ·{" "}
            <strong className="text-navy-900">{callsEstimate.toFixed(1)} lig./dia</strong>
          </span>
        </div>

        <div className="relative h-6 w-full overflow-hidden rounded-lg bg-slate-200/70">
          {/* Marcadores 07h, 10h, 13h, 16h, 19h */}
          {[8, 10, 12, 14, 16, 18].map((h) => (
            <div
              key={h}
              style={{ left: `${pctPreview(h * 60)}%` }}
              className="pointer-events-none absolute bottom-0 top-0 w-px bg-slate-300/80"
            />
          ))}
          {shiftEndMin > shiftStartMin && (
            <div
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className="absolute bottom-1 top-1 rounded-md bg-navy-900 transition-all duration-150"
            />
          )}
          {drafts.map((d) => {
            if (!isValidTime(d.startTime)) return null;
            const ps = timeToMinutes(d.startTime);
            const pe = ps + d.durationMinutes;
            const pLeft = pctPreview(ps);
            const pWidth = Math.max(0.8, pctPreview(pe) - pLeft);
            const invalid = ps < shiftStartMin || pe > shiftEndMin;
            return (
              <div
                key={d.uid}
                style={{ left: `${pLeft}%`, width: `${pWidth}%` }}
                title={`${d.label}: ${d.startTime}–${minutesToTime(pe)}`}
                className={`absolute bottom-1 top-1 z-10 rounded-sm transition-all duration-150 ${
                  invalid
                    ? "bg-rose-400 ring-1 ring-rose-600"
                    : "bg-sky-200 ring-1 ring-sky-400"
                }`}
              />
            );
          })}
        </div>
        <div className="flex justify-between font-mono text-[9px] text-slate-400">
          <span>07h</span>
          <span>10h</span>
          <span>13h</span>
          <span>16h</span>
          <span>19h</span>
        </div>
      </div>

      {/* Cabeçalho e atalhos das pausas */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
        <div className="flex items-center gap-1.5">
          <Coffee className="h-3.5 w-3.5 text-sky-700" />
          <span className="font-bold text-slate-800">Pausas (10-20-10)</span>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-800">
            {totalPauseMin} min
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={handleApplyNr17}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            10-20-10
          </button>
          <button
            type="button"
            onClick={handleApplyIntern}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            15m Estágio
          </button>
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-navy-800"
          >
            <Plus className="h-3 w-3" />
            Pausa
          </button>
        </div>
      </div>

      {outOfRangeCount > 0 && (
        <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          {outOfRangeCount} pausa(s) está(ão) fora do horário do turno ({shiftStart}–
          {shiftEnd}). Ajuste antes de salvar.
        </div>
      )}

      {/* Lista de pausas com −10m / +10m e digitação 100% livre */}
      {drafts.length === 0 ? (
        <p className="py-2 text-center text-[11px] text-slate-400">
          Sem pausas cadastradas. Clique em &ldquo;10-20-10&rdquo; ou &ldquo;+ Pausa&rdquo;.
        </p>
      ) : (
        <div className="space-y-2">
          {drafts.map((d) => {
            const valid = isValidTime(d.startTime);
            const ps = valid ? timeToMinutes(d.startTime) : 0;
            const pe = ps + d.durationMinutes;
            const outOfBounds = !valid || ps < shiftStartMin || pe > shiftEndMin;

            return (
              <div
                key={d.uid}
                className={`space-y-2 rounded-xl border bg-white p-2.5 transition ${
                  outOfBounds ? "border-rose-300 bg-rose-50/30" : "border-slate-200"
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={d.label}
                    onChange={(e) => handleUpdate(d.uid, { label: e.target.value })}
                    placeholder="Nome da pausa"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-navy-700 focus:outline-none"
                  />
                  <span
                    className={`shrink-0 font-mono text-[11px] font-semibold ${
                      outOfBounds ? "text-rose-600" : "text-slate-500"
                    }`}
                  >
                    {valid ? `${d.startTime}–${minutesToTime(pe)}` : "--:--"}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemove(d.uid)}
                    title="Remover pausa"
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Horário com −10m e +10m */}
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdate(d.uid, {
                          startTime: nudgeTime(d.startTime, -10),
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-200"
                    >
                      −10m
                    </button>
                    <input
                      type="time"
                      value={d.startTime}
                      onChange={(e) =>
                        handleUpdate(d.uid, { startTime: e.target.value })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-bold text-navy-900 focus:border-navy-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdate(d.uid, {
                          startTime: nudgeTime(d.startTime, 10),
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-200"
                    >
                      +10m
                    </button>
                  </div>

                  {/* Duração em pills + input numérico */}
                  <div className="inline-flex items-center gap-1">
                    {PAUSE_DURATIONS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() =>
                          handleUpdate(d.uid, { durationMinutes: mins })
                        }
                        className={`rounded-lg px-2 py-1 font-mono text-[11px] font-bold transition ${
                          d.durationMinutes === mins
                            ? "bg-navy-900 text-white"
                            : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {mins}m
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={d.durationMinutes}
                      onChange={(e) =>
                        handleUpdate(d.uid, {
                          durationMinutes: Math.max(1, Number(e.target.value) || 10),
                        })
                      }
                      title="Duração personalizada em minutos"
                      className="w-12 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-center font-mono text-[11px] font-semibold text-slate-800 focus:border-navy-700 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Modal: Criar / Editar Operador do Call Center
// ============================================================================
interface AgentModalProps {
  agent: CallCenterAgent | null; // null = novo
  nextSortOrder: number;
  tmaMinutes: number;
  onSave: (
    agent: CallCenterAgent,
    applyToExistingShifts: boolean
  ) => Promise<{ error: string | null }>;
  onDelete?: (agentId: string) => void;
  onClose: () => void;
}

export function AgentModal({
  agent,
  nextSortOrder,
  tmaMinutes,
  onSave,
  onDelete,
  onClose,
}: AgentModalProps) {
  const [name, setName] = useState(agent?.name ?? "");
  const [period, setPeriod] = useState<ShiftPeriod>(agent?.period ?? "manhã");
  const [dailyMinutes, setDailyMinutes] = useState<number>(agent?.dailyMinutes ?? 432);
  const [defaultStart, setDefaultStart] = useState(agent?.defaultStart ?? "08:00");
  const [defaultEnd, setDefaultEnd] = useState(agent?.defaultEnd ?? "15:12");
  const [lockDuration, setLockDuration] = useState<boolean>(true);
  const [saturdayStart, setSaturdayStart] = useState(agent?.saturdayStart ?? "08:00");
  const [saturdayEnd, setSaturdayEnd] = useState(agent?.saturdayEnd ?? "15:12");
  const [defaultOffWeekday, setDefaultOffWeekday] = useState<number>(
    agent?.defaultOffWeekday ?? 6
  );
  const [countsForVoice, setCountsForVoice] = useState<boolean>(
    agent?.countsForVoice !== false
  );
  const [pauseDrafts, setPauseDrafts] = useState<PauseDraft[]>(() => {
    const startRef = agent?.defaultStart ?? "08:00";
    const source =
      agent && agent.pauses.length > 0
        ? agent.pauses
        : buildNr17Pauses((nextSortOrder % 4) * 10);
    return blocksToDrafts(source, startRef);
  });
  const [applyToExistingShifts, setApplyToExistingShifts] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePeriodChange = (nextPeriod: ShiftPeriod) => {
    setPeriod(nextPeriod);
    if (nextPeriod === "estagiário") {
      setDailyMinutes(360);
      if (isValidTime(defaultStart)) setDefaultEnd(computeEndTime(defaultStart, 360));
      if (isValidTime(saturdayStart)) setSaturdayEnd(computeEndTime(saturdayStart, 360));
      setPauseDrafts(blocksToDrafts(buildInternPauses(), defaultStart));
    } else if (dailyMinutes === 360) {
      setDailyMinutes(432);
      if (isValidTime(defaultStart)) setDefaultEnd(computeEndTime(defaultStart, 432));
      if (isValidTime(saturdayStart)) setSaturdayEnd(computeEndTime(saturdayStart, 432));
      setPauseDrafts(blocksToDrafts(buildNr17Pauses((nextSortOrder % 4) * 10), defaultStart));
    }
  };

  const handleStartChange = (val: string) => {
    setDefaultStart(val);
    if (lockDuration && isValidTime(val)) {
      setDefaultEnd(computeEndTime(val, dailyMinutes));
    }
  };

  const handleEndChange = (val: string) => {
    setDefaultEnd(val);
    setLockDuration(false);
  };

  const handleSatStartChange = (val: string) => {
    setSaturdayStart(val);
    if (isValidTime(val)) {
      setSaturdayEnd(computeEndTime(val, dailyMinutes));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!name.trim()) {
      setErrorMsg("Informe o nome do operador.");
      return;
    }
    if (!isValidTime(defaultStart) || !isValidTime(defaultEnd)) {
      setErrorMsg("Preencha horários válidos de entrada e saída (HH:MM).");
      return;
    }
    if (timeToMinutes(defaultEnd) <= timeToMinutes(defaultStart)) {
      setErrorMsg("O horário de saída precisa ser maior que o de entrada.");
      return;
    }

    const id =
      agent?.id ??
      `ag-${name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;

    const computedDaily = Math.max(
      60,
      timeToMinutes(defaultEnd) - timeToMinutes(defaultStart)
    );
    const pauses = draftsToBlocks(pauseDrafts, defaultStart);

    setSaving(true);
    const res = await onSave(
      {
        id,
        name: name.trim(),
        period,
        dailyMinutes: computedDaily,
        defaultStart,
        defaultEnd,
        saturdayStart: isValidTime(saturdayStart) ? saturdayStart : defaultStart,
        saturdayEnd: isValidTime(saturdayEnd) ? saturdayEnd : defaultEnd,
        defaultOffWeekday,
        pauses,
        countsForVoice,
        active: true,
        sortOrder: agent?.sortOrder ?? nextSortOrder,
      },
      applyToExistingShifts
    );
    setSaving(false);

    if (res.error) {
      setErrorMsg(`Falha ao salvar no Supabase: ${res.error}`);
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {agent ? `Editar Operador — ${agent.name}` : "Novo Operador (Call Center)"}
            </h3>
            <p className="text-[11px] text-slate-500">
              Ajuste o turno padrão, horários e pausas 10-20-10 com prévia ao vivo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Nome</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Maicon Felipe"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Turno / Perfil
              </label>
              <select
                value={period}
                onChange={(e) => handlePeriodChange(e.target.value as ShiftPeriod)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              >
                <option value="manhã">Manhã (07:12)</option>
                <option value="tarde">Tarde (07:12)</option>
                <option value="estagiário">Estagiário (06:00)</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div>
              <span className="block font-semibold text-slate-800">
                Entra na capacidade de voz (fila de ligações)
              </span>
              <span className="text-[11px] text-slate-500">
                Desmarque para quem atua na gestão/apoio (ex: Diniz) e não atende telefone
              </span>
            </div>
            <input
              type="checkbox"
              checked={countsForVoice}
              onChange={(e) => setCountsForVoice(e.target.checked)}
              className="h-4 w-4 rounded accent-navy-900"
            />
          </label>

          {/* Turno Seg-Sex com atalhos rápidos e trava */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800">Horário Seg–Sex</span>
              <button
                type="button"
                onClick={() => {
                  const next = !lockDuration;
                  setLockDuration(next);
                  if (next && isValidTime(defaultStart)) {
                    setDefaultEnd(computeEndTime(defaultStart, dailyMinutes));
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  lockDuration
                    ? "bg-navy-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600"
                }`}
              >
                {lockDuration ? (
                  <Lock className="h-3 w-3" />
                ) : (
                  <Unlock className="h-3 w-3" />
                )}
                {lockDuration
                  ? `Auto +${dailyMinutes === 360 ? "06:00" : "07:12"}`
                  : "Saída livre"}
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              {SHIFT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleStartChange(preset)}
                  className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition ${
                    defaultStart === preset
                      ? "bg-navy-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Entrada</label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStartChange(nudgeTime(defaultStart, -10))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    −10m
                  </button>
                  <input
                    type="time"
                    value={defaultStart}
                    onChange={(e) => handleStartChange(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-navy-900"
                  />
                  <button
                    type="button"
                    onClick={() => handleStartChange(nudgeTime(defaultStart, 10))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    +10m
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-600">Saída</label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleEndChange(nudgeTime(defaultEnd, -10))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    −10m
                  </button>
                  <input
                    type="time"
                    value={defaultEnd}
                    onChange={(e) => handleEndChange(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-navy-900"
                  />
                  <button
                    type="button"
                    onClick={() => handleEndChange(nudgeTime(defaultEnd, 10))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    +10m
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Sábado + Folga fixa */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Entrada Sábado
              </label>
              <input
                type="time"
                value={saturdayStart}
                onChange={(e) => handleSatStartChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Saída Sábado
              </label>
              <input
                type="time"
                value={saturdayEnd}
                onChange={(e) => setSaturdayEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Folga fixa 5×2
              </label>
              <select
                value={defaultOffWeekday}
                onChange={(e) => setDefaultOffWeekday(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm focus:border-navy-700 focus:outline-none"
              >
                {WEEKDAY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Editor Fluido de Pausas */}
          <PauseListEditor
            shiftStart={defaultStart}
            shiftEnd={defaultEnd}
            drafts={pauseDrafts}
            tmaMinutes={tmaMinutes}
            onChange={setPauseDrafts}
          />

          {agent && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
              <input
                type="checkbox"
                checked={applyToExistingShifts}
                onChange={(e) => setApplyToExistingShifts(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-navy-900"
              />
              <span className="text-[11px] font-semibold text-emerald-950">
                Sincronizar este horário e pausas em todos os turnos já escalados deste
                operador
              </span>
            </label>
          )}

          <div className="sticky bottom-0 flex items-center justify-between border-t border-slate-200 bg-white pt-4">
            {agent && onDelete ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => onDelete(agent.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2 font-semibold text-white shadow-sm hover:bg-navy-800 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? "Salvando no Supabase..." : "Salvar Operador"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// Painel Lateral Fluido (Drawer): Ajustar Horário & Pausas no Gantt / Grade
// ============================================================================
export type ShiftApplyScope = "day" | "weekdays" | "saturday";

interface DayShiftModalProps {
  agent: CallCenterAgent;
  shift: CallCenterShift;
  dayLabel: string;
  isSaturday: boolean;
  tmaMinutes: number;
  hasPrev?: boolean;
  hasNext?: boolean;
  onNavigateSibling?: (direction: -1 | 1) => void;
  onSave: (payload: {
    updatedShift: CallCenterShift;
    scope: ShiftApplyScope;
    pauses: PauseBlock[];
  }) => Promise<{ error: string | null }>;
  onClose: () => void;
}

export function DayShiftModal({
  agent,
  shift,
  dayLabel,
  isSaturday,
  tmaMinutes,
  hasPrev = false,
  hasNext = false,
  onNavigateSibling,
  onSave,
  onClose,
}: DayShiftModalProps) {
  const initialStart =
    shift.startTime || (isSaturday ? agent.saturdayStart : agent.defaultStart);
  const initialEnd =
    shift.endTime || (isSaturday ? agent.saturdayEnd : agent.defaultEnd);

  const [isOff, setIsOff] = useState(shift.isOff);
  const [startTime, setStartTime] = useState(initialStart);
  const [endTime, setEndTime] = useState(initialEnd);
  const [lockDuration, setLockDuration] = useState<boolean>(true);
  const [scope, setScope] = useState<ShiftApplyScope>(isSaturday ? "day" : "weekdays");
  const [pauseDrafts, setPauseDrafts] = useState<PauseDraft[]>(() => {
    const source =
      shift.customPauses && shift.customPauses.length > 0
        ? shift.customPauses
        : isSaturday && agent.saturdayPauses && agent.saturdayPauses.length > 0
          ? agent.saturdayPauses
          : agent.pauses;
    return blocksToDrafts(source, initialStart);
  });
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const prevTargetKeyRef = React.useRef(`${agent.id}__${shift.shiftDate}`);

  // Recarrega o formulário quando o usuário navega com ← Anterior / Próximo →
  useEffect(() => {
    const currentKey = `${agent.id}__${shift.shiftDate}`;
    const isDifferentTarget = prevTargetKeyRef.current !== currentKey;
    prevTargetKeyRef.current = currentKey;

    const nextStart =
      shift.startTime || (isSaturday ? agent.saturdayStart : agent.defaultStart);
    const nextEnd =
      shift.endTime || (isSaturday ? agent.saturdayEnd : agent.defaultEnd);
    setIsOff(shift.isOff);
    setStartTime(nextStart);
    setEndTime(nextEnd);
    setLockDuration(true);
    const source =
      shift.customPauses && shift.customPauses.length > 0
        ? shift.customPauses
        : isSaturday && agent.saturdayPauses && agent.saturdayPauses.length > 0
          ? agent.saturdayPauses
          : agent.pauses;
    setPauseDrafts(blocksToDrafts(source, nextStart));
    setErrorMsg(null);
    if (isDifferentTarget) {
      setScope(isSaturday ? "day" : "weekdays");
      setSavedFeedback(null);
    }
  }, [agent, shift, isSaturday]);

  const handleStartChange = (val: string) => {
    setStartTime(val);
    if (lockDuration && isValidTime(val)) {
      setEndTime(computeEndTime(val, agent.dailyMinutes));
    }
  };

  const handleEndChange = (val: string) => {
    setEndTime(val);
    setLockDuration(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedFeedback(null);

    if (!isOff) {
      if (!isValidTime(startTime) || !isValidTime(endTime)) {
        setErrorMsg("Informe horários válidos no formato HH:MM.");
        return;
      }
      if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
        setErrorMsg("O horário de saída precisa ser maior que a entrada.");
        return;
      }
    }

    const pauses = isOff ? [] : draftsToBlocks(pauseDrafts, startTime);
    const updatedShift: CallCenterShift = {
      ...shift,
      isOff,
      startTime: isOff ? null : startTime,
      endTime: isOff ? null : endTime,
      customPauses: isOff ? null : scope === "day" ? pauses : null,
    };

    setSaving(true);
    const res = await onSave({
      updatedShift,
      scope: isOff ? "day" : scope,
      pauses,
    });
    setSaving(false);

    if (res.error) {
      setErrorMsg(`Erro ao salvar no Supabase: ${res.error}`);
      return;
    }

    if (onNavigateSibling && (hasNext || hasPrev)) {
      setSavedFeedback("Salvo no Supabase ✓");
      setTimeout(() => setSavedFeedback(null), 2200);
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[2px]">
      {/* Clique fora para fechar */}
      <div className="flex-1" onClick={onClose} />

      {/* Drawer lateral */}
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Cabeçalho fixo com navegação Anterior/Próximo */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-navy-900 px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-base font-bold">{agent.name}</h3>
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold">
                {agent.period}
              </span>
            </div>
            <p className="text-xs text-slate-300">Editando a partir de {dayLabel}</p>
          </div>

          <div className="flex items-center gap-1">
            {onNavigateSibling && (
              <>
                <button
                  type="button"
                  disabled={!hasPrev || saving}
                  onClick={() => onNavigateSibling(-1)}
                  title="Operador anterior"
                  className="rounded-lg bg-white/10 p-1.5 text-white transition hover:bg-white/20 disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!hasNext || saving}
                  onClick={() => onNavigateSibling(1)}
                  title="Próximo operador"
                  className="rounded-lg bg-white/10 p-1.5 text-white transition hover:bg-white/20 disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="ml-1 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Corpo rolável */}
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

            {savedFeedback && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 font-semibold text-emerald-800">
                <Check className="h-4 w-4" />
                {savedFeedback} — use as setas no topo para editar o próximo operador!
              </div>
            )}

            {/* Trabalha vs Folga */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsOff(false)}
                className={`rounded-xl border py-2.5 font-bold transition ${
                  !isOff
                    ? "border-navy-900 bg-navy-900 text-white shadow-sm"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                Trabalha
              </button>
              <button
                type="button"
                onClick={() => setIsOff(true)}
                className={`rounded-xl border py-2.5 font-bold transition ${
                  isOff
                    ? "border-navy-900 bg-navy-900 text-white shadow-sm"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                Folga ({dayLabel})
              </button>
            </div>

            {!isOff && (
              <>
                {/* Escopo: Só este dia vs Toda semana / Sábados */}
                <div className="space-y-1.5 rounded-xl border border-blue-200/80 bg-blue-50/60 p-3">
                  <span className="block text-[11px] font-bold text-navy-900">
                    Onde aplicar estas alterações?
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {!isSaturday ? (
                      <button
                        type="button"
                        onClick={() => setScope("weekdays")}
                        className={`rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition ${
                          scope === "weekdays"
                            ? "bg-navy-900 text-white shadow-sm"
                            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div>Seg–Sex (padrão)</div>
                        <div
                          className={`text-[10px] font-normal ${
                            scope === "weekdays" ? "text-slate-300" : "text-slate-400"
                          }`}
                        >
                          Atualiza todos os dias úteis
                        </div>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setScope("saturday")}
                        className={`rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition ${
                          scope === "saturday"
                            ? "bg-navy-900 text-white shadow-sm"
                            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div>Todos os Sábados</div>
                        <div
                          className={`text-[10px] font-normal ${
                            scope === "saturday" ? "text-slate-300" : "text-slate-400"
                          }`}
                        >
                          Salva como padrão de sábado
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setScope("day")}
                      className={`rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition ${
                        scope === "day"
                          ? "bg-navy-900 text-white shadow-sm"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div>Só {dayLabel}</div>
                      <div
                        className={`text-[10px] font-normal ${
                          scope === "day" ? "text-slate-300" : "text-slate-400"
                        }`}
                      >
                        Exceção pontual deste dia
                      </div>
                    </button>
                  </div>
                </div>

                {/* Horário de Entrada & Saída */}
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">Entrada &amp; Saída</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !lockDuration;
                        setLockDuration(next);
                        if (next && isValidTime(startTime)) {
                          setEndTime(computeEndTime(startTime, agent.dailyMinutes));
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                        lockDuration
                          ? "bg-navy-900 text-white"
                          : "border border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      {lockDuration ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <Unlock className="h-3 w-3" />
                      )}
                      {lockDuration
                        ? `Auto +${agent.dailyMinutes === 360 ? "06:00" : "07:12"}`
                        : "Saída livre"}
                    </button>
                  </div>

                  {/* Chips de entrada rápida */}
                  <div className="flex flex-wrap gap-1">
                    {SHIFT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleStartChange(preset)}
                        className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition ${
                          startTime === preset
                            ? "bg-navy-900 text-white"
                            : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-600">
                        Entrada
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleStartChange(nudgeTime(startTime, -10))}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                        >
                          −10m
                        </button>
                        <input
                          type="time"
                          value={startTime}
                          onChange={(e) => handleStartChange(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-sm font-bold text-navy-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleStartChange(nudgeTime(startTime, 10))}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                        >
                          +10m
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block font-semibold text-slate-600">
                        Saída
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEndChange(nudgeTime(endTime, -10))}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                        >
                          −10m
                        </button>
                        <input
                          type="time"
                          value={endTime}
                          onChange={(e) => handleEndChange(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-sm font-bold text-navy-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleEndChange(nudgeTime(endTime, 10))}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                        >
                          +10m
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Editor de Pausas SEMPRE visível e interativo */}
                <PauseListEditor
                  shiftStart={startTime}
                  shiftEnd={endTime}
                  drafts={pauseDrafts}
                  tmaMinutes={tmaMinutes}
                  onChange={setPauseDrafts}
                />
              </>
            )}
          </div>

          {/* Rodapé fixo de salvamento */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2 font-bold text-white shadow-sm transition hover:bg-navy-800 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving
                ? "Salvando..."
                : isOff
                  ? `Marcar Folga (${dayLabel})`
                  : scope === "weekdays"
                    ? "Salvar em Seg–Sex"
                    : scope === "saturday"
                      ? "Salvar nos Sábados"
                      : `Salvar só em ${dayLabel}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// Modal: Criar / Editar Analista do Control Desk
// ============================================================================
interface ControlDeskMemberModalProps {
  member: ControlDeskMember | null;
  nextSortOrder: number;
  onSave: (member: ControlDeskMember) => void;
  onDelete?: (memberId: string) => void;
  onClose: () => void;
}

export function ControlDeskMemberModal({
  member,
  nextSortOrder,
  onSave,
  onDelete,
  onClose,
}: ControlDeskMemberModalProps) {
  const [name, setName] = useState(member?.name ?? "");
  const [defaultSchedule, setDefaultSchedule] = useState(
    member?.defaultSchedule ?? "08h às 18h"
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id =
      member?.id ??
      `cd-${name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
    onSave({
      id,
      name: name.trim(),
      defaultSchedule: defaultSchedule.trim() || "08h às 18h",
      active: true,
      sortOrder: member?.sortOrder ?? nextSortOrder,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            {member
              ? `Editar Control Desk — ${member.name}`
              : "Novo Analista Control Desk"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">Nome</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Zenaide"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Horário Padrão
            </label>
            <input
              type="text"
              value={defaultSchedule}
              onChange={(e) => setDefaultSchedule(e.target.value)}
              placeholder="08h às 18h"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm focus:border-navy-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            {member && onDelete ? (
              <button
                type="button"
                onClick={() => onDelete(member.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 px-4 py-2 font-semibold text-white hover:bg-navy-800"
              >
                Salvar
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// Modal: Conexão & Sincronização Supabase
// ============================================================================
interface SupabaseSetupModalProps {
  mode: StorageMode;
  needsSeed: boolean;
  onSeedSupabase: () => Promise<void>;
  onResetLocalSeed: () => void;
  onClose: () => void;
}

const ENV_SNIPPET = `NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_sua_chave`;

export function SupabaseSetupModal({
  mode,
  needsSeed,
  onSeedSupabase,
  onResetLocalSeed,
  onClose,
}: SupabaseSetupModalProps) {
  const [copied, setCopied] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignora
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Integração Supabase &amp; Dados
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs text-slate-600">
          <div
            className={`rounded-xl border p-3.5 ${
              mode === "supabase"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <p className="font-bold">
              Status atual:{" "}
              {mode === "supabase"
                ? "Conectado ao Supabase (salvamento em nuvem ativo)"
                : "Modo Local (salvando no navegador até configurar o Supabase)"}
            </p>
            <p className="mt-1 text-[11px] opacity-90">
              {mode === "supabase"
                ? "Todas as alterações na escala, horários, pausas 10-20-10, TMA e Control Desk são gravadas diretamente no PostgreSQL do Supabase."
                : "Configure as variáveis NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY para salvar em nuvem."}
            </p>
          </div>

          <div className="relative rounded-xl bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
            <pre className="overflow-x-auto">{ENV_SNIPPET}</pre>
            <button
              type="button"
              onClick={handleCopy}
              className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] text-white hover:bg-white/20"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onResetLocalSeed}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar dados das planilhas
            </button>

            {mode === "supabase" && (
              <button
                type="button"
                disabled={seeding}
                onClick={async () => {
                  setSeeding(true);
                  await onSeedSupabase();
                  setSeeding(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Database className="h-3.5 w-3.5" />
                {seeding
                  ? "Enviando..."
                  : needsSeed
                    ? "Popular dados iniciais no Supabase"
                    : "Sincronizar estado atual com Supabase"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
