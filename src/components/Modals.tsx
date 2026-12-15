"use client";

import React, { useState } from "react";
import { Check, Copy, Database, RotateCcw, Trash2, X } from "lucide-react";
import { computeEndTime } from "@/lib/scheduleEngine";
import { buildInternPauses, buildNr17Pauses } from "@/lib/seedData";
import type {
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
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

// ============================================================================
// Modal: Criar / Editar Operador do Call Center
// ============================================================================
interface AgentModalProps {
  agent: CallCenterAgent | null; // null = novo
  nextSortOrder: number;
  onSave: (agent: CallCenterAgent) => void;
  onDelete?: (agentId: string) => void;
  onClose: () => void;
}

export function AgentModal({
  agent,
  nextSortOrder,
  onSave,
  onDelete,
  onClose,
}: AgentModalProps) {
  const [name, setName] = useState(agent?.name ?? "");
  const [period, setPeriod] = useState<ShiftPeriod>(agent?.period ?? "manhã");
  const [dailyMinutes, setDailyMinutes] = useState<number>(agent?.dailyMinutes ?? 432);
  const [defaultStart, setDefaultStart] = useState(agent?.defaultStart ?? "08:00");
  const [defaultEnd, setDefaultEnd] = useState(agent?.defaultEnd ?? "15:12");
  const [saturdayStart, setSaturdayStart] = useState(agent?.saturdayStart ?? "08:00");
  const [saturdayEnd, setSaturdayEnd] = useState(agent?.saturdayEnd ?? "15:12");
  const [defaultOffWeekday, setDefaultOffWeekday] = useState<number>(
    agent?.defaultOffWeekday ?? 6
  );

  const handlePeriodChange = (nextPeriod: ShiftPeriod) => {
    setPeriod(nextPeriod);
    if (nextPeriod === "estagiário") {
      setDailyMinutes(360);
      setDefaultEnd(computeEndTime(defaultStart, 360));
      setSaturdayEnd(computeEndTime(saturdayStart, 360));
    } else if (dailyMinutes === 360) {
      setDailyMinutes(432);
      setDefaultEnd(computeEndTime(defaultStart, 432));
      setSaturdayEnd(computeEndTime(saturdayStart, 432));
    }
  };

  const handleStartChange = (val: string) => {
    setDefaultStart(val);
    setDefaultEnd(computeEndTime(val, dailyMinutes));
  };

  const handleSatStartChange = (val: string) => {
    setSaturdayStart(val);
    setSaturdayEnd(computeEndTime(val, dailyMinutes));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const id =
      agent?.id ??
      `ag-${name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;

    const pauses =
      agent && agent.dailyMinutes === dailyMinutes && agent.pauses.length > 0
        ? agent.pauses
        : dailyMinutes <= 360
          ? buildInternPauses()
          : buildNr17Pauses((nextSortOrder % 4) * 10);

    onSave({
      id,
      name: name.trim(),
      period,
      dailyMinutes,
      defaultStart,
      defaultEnd,
      saturdayStart,
      saturdayEnd,
      defaultOffWeekday,
      pauses,
      active: true,
      sortOrder: agent?.sortOrder ?? nextSortOrder,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">
            {agent ? `Editar Operador — ${agent.name}` : "Novo Operador (Call Center)"}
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
              <label className="mb-1 block font-semibold text-slate-700">Turno / Perfil</label>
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

          <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Entrada Seg–Sex
              </label>
              <input
                type="time"
                value={defaultStart}
                onChange={(e) => handleStartChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Saída Seg–Sex (+{dailyMinutes === 360 ? "06:00" : "07:12"})
              </label>
              <input
                type="time"
                value={defaultEnd}
                onChange={(e) => setDefaultEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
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
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Folga fixa padrão na escala 5×2 (além do Domingo)
            </label>
            <select
              value={defaultOffWeekday}
              onChange={(e) => setDefaultOffWeekday(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
            >
              {WEEKDAY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            {agent && onDelete ? (
              <button
                type="button"
                onClick={() => onDelete(agent.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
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
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 px-4 py-2 font-semibold text-white hover:bg-navy-800"
              >
                Salvar Operador
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// Modal: Ajustar Horário de Um Dia Específico
// ============================================================================
interface DayShiftModalProps {
  agent: CallCenterAgent;
  shift: CallCenterShift;
  dayLabel: string;
  onSave: (updated: CallCenterShift) => void;
  onClose: () => void;
}

export function DayShiftModal({
  agent,
  shift,
  dayLabel,
  onSave,
  onClose,
}: DayShiftModalProps) {
  const [isOff, setIsOff] = useState(shift.isOff);
  const [startTime, setStartTime] = useState(shift.startTime || agent.defaultStart);
  const [endTime, setEndTime] = useState(shift.endTime || agent.defaultEnd);

  const handleStartChange = (val: string) => {
    setStartTime(val);
    setEndTime(computeEndTime(val, agent.dailyMinutes));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...shift,
      isOff,
      startTime: isOff ? null : startTime,
      endTime: isOff ? null : endTime,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Ajustar Turno — {agent.name}
            </h3>
            <p className="text-xs text-slate-500">{dayLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setIsOff(false)}
              className={`flex-1 rounded-xl border py-2.5 font-semibold transition ${
                !isOff
                  ? "border-navy-900 bg-navy-900 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-600"
              }`}
            >
              Trabalha
            </button>
            <button
              type="button"
              onClick={() => setIsOff(true)}
              className={`flex-1 rounded-xl border py-2.5 font-semibold transition ${
                isOff
                  ? "border-navy-900 bg-navy-900 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-600"
              }`}
            >
              Folga
            </button>
          </div>

          {!isOff && (
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Entrada</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => handleStartChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Saída (auto +{agent.dailyMinutes === 360 ? "06:00" : "07:12"})
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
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
              Salvar Horário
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
            {member ? `Editar Control Desk — ${member.name}` : "Novo Analista Control Desk"}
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
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-chave-anon-publica`;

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
                ? "Todas as alterações na escala, TMA e Control Desk são gravadas diretamente no seu banco PostgreSQL do Supabase."
                : "Você já pode testar todas as telas agora. Quando subir no Vercel, adicione as 2 variáveis abaixo para persistir na nuvem."}
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-800">
              Como conectar no Supabase + Vercel (3 passos):
            </p>
            <ol className="list-decimal space-y-1.5 pl-4">
              <li>
                No painel do <strong>Supabase → SQL Editor</strong>, cole e execute o
                arquivo <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">supabase/schema.sql</code>{" "}
                do repositório.
              </li>
              <li>
                Na <strong>Vercel → Project Settings → Environment Variables</strong> (ou
                no <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">.env.local</code>),
                adicione:
              </li>
            </ol>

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

            <p className="text-[11px] text-slate-500">
              3. Faça o deploy na Vercel. Na primeira abertura, clique em{" "}
              <strong>Enviar dados iniciais ao Supabase</strong> para gravar os 15
              operadores do Call Center + 3 analistas do Control Desk.
            </p>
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
