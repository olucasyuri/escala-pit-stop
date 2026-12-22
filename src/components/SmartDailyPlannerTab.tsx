"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Copy,
  Loader2,
  ShieldCheck,
  Sparkles,
  UserMinus,
  Users,
  Wand2,
} from "lucide-react";
import {
  addDays,
  formatDayMonth,
  getCurrentWeekMondayIso,
  getTodayIso,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import {
  formatDailySmartPlanForWhatsApp,
  type DailySmartAgentItem,
  type DailySmartPlan,
  type PerformanceTier,
  type WeeklySmartPlan,
} from "@/lib/dailySmartPlanner";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";

interface SmartDailyPlannerTabProps {
  weekMonday: string;
  weekPlan: WeeklySmartPlan;
  selectedDayIdx: number;
  applying: boolean;
  onChangeWeekMonday: (nextMonday: string) => void;
  onSelectDayIdx: (idx: number) => void;
  onApplyDay: (dayPlan: DailySmartPlan) => Promise<void>;
  onApplyWeek: (weekPlan: WeeklySmartPlan) => Promise<void>;
  onApplySingle: (dateIso: string, item: DailySmartAgentItem) => Promise<void>;
  onToast: (message: string) => void;
}

const GANTT_START_MIN = 7 * 60;
const GANTT_END_MIN = 19 * 60 + 30;
const GANTT_SPAN = GANTT_END_MIN - GANTT_START_MIN;
const GANTT_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];

function pctFromMinutes(min: number): number {
  return Math.max(0, Math.min(100, ((min - GANTT_START_MIN) / GANTT_SPAN) * 100));
}

const TIER_META: Record<PerformanceTier, { label: string; badge: string }> = {
  alto: {
    label: "Alta Entrega",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  medio: {
    label: "Consistente",
    badge: "bg-sky-100 text-sky-800 border-sky-200",
  },
  desenvolvimento: {
    label: "Reforço",
    badge: "bg-amber-100 text-amber-900 border-amber-200",
  },
};

export function SmartDailyPlannerTab({
  weekMonday,
  weekPlan,
  selectedDayIdx,
  applying,
  onChangeWeekMonday,
  onSelectDayIdx,
  onApplyDay,
  onApplyWeek,
  onApplySingle,
  onToast,
}: SmartDailyPlannerTabProps) {
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const todayIso = useMemo(() => getTodayIso(), []);
  const currentWeekMonday = useMemo(() => getCurrentWeekMondayIso(), []);

  const dayPlan: DailySmartPlan =
    weekPlan.days[selectedDayIdx] ?? weekPlan.days[0];

  const weekRangeLabel = `${formatDayMonth(weekMonday)} a ${formatDayMonth(
    addDays(weekMonday, 5)
  )}`;

  const totalWeekChanged = useMemo(
    () =>
      weekPlan.days.reduce((acc, d) => acc + d.metrics.changedArrivalsCount, 0),
    [weekPlan]
  );

  const hourlyMax = useMemo(() => {
    let mx = 10;
    for (const h of dayPlan.hourly) {
      mx = Math.max(mx, h.demand, h.suggestedWeightedCap);
    }
    return Math.ceil(mx / 5) * 5;
  }, [dayPlan]);

  const handleCopyWhatsApp = async () => {
    const text = formatDailySmartPlanForWhatsApp(dayPlan);
    try {
      await navigator.clipboard.writeText(text);
      onToast(`Escala de ${dayPlan.shortLabel} (${dayPlan.dayMonth}) copiada para o WhatsApp!`);
    } catch {
      onToast("Não foi possível copiar automaticamente. Tente selecionar o texto.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra de Navegação Semanal + Ações em 1 Clique */}
      <section className="rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#171127] via-[#1f1635] to-[#171127] p-4 text-amber-50 shadow-sm">
        <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center rounded-xl border border-amber-300/30 bg-white/10 p-1">
              <button
                type="button"
                onClick={() => onChangeWeekMonday(addDays(weekMonday, -7))}
                className="rounded-lg p-1.5 text-amber-200 transition hover:bg-white/10 hover:text-white"
                title="Semana anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-3 text-xs font-extrabold text-amber-100">
                Semana {weekRangeLabel}
              </span>
              <button
                type="button"
                onClick={() => onChangeWeekMonday(addDays(weekMonday, 7))}
                className="rounded-lg p-1.5 text-amber-200 transition hover:bg-white/10 hover:text-white"
                title="Próxima semana"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {weekMonday !== currentWeekMonday && (
              <button
                type="button"
                onClick={() => onChangeWeekMonday(currentWeekMonday)}
                className="rounded-xl border border-amber-300/30 bg-white/10 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-white/20"
              >
                Semana Atual
              </button>
            )}

            <span className="hidden text-xs text-amber-200/75 sm:inline">
              Chegadas e pausas NR-17 recalculadas dia a dia conforme desempenho + folgas
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-white/20"
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar p/ WhatsApp
            </button>

            <button
              type="button"
              disabled={applying || dayPlan.workingCount === 0}
              onClick={() => {
                if (
                  window.confirm(
                    `Aplicar os horários de chegada e pausas NR-17 sugeridos para ${dayPlan.fullLabel} (${dayPlan.dayMonth}) em ${dayPlan.workingCount} operadores?`
                  )
                ) {
                  void onApplyDay(dayPlan);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-600 disabled:opacity-60"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Aplicar Dia ({dayPlan.shortLabel})
            </button>

            <button
              type="button"
              disabled={applying}
              onClick={() => {
                if (
                  window.confirm(
                    `Aplicar as chegadas e pausas NR-17 otimizadas para TODOS os 6 dias da semana (${weekRangeLabel})? Isso atualizará a escala no Supabase e o Excel.`
                  )
                ) {
                  void onApplyWeek(weekPlan);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-[#171127] shadow-sm transition hover:bg-amber-300 disabled:opacity-60"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Aplicar Semana ({totalWeekChanged} aj.)
            </button>
          </div>
        </div>
      </section>

      {/* 6 Cards Seletores de Dia (Seg .. Sáb) */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {weekPlan.days.map((d, idx) => {
          const active = idx === selectedDayIdx;
          const isToday = d.date === todayIso;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => onSelectDayIdx(idx)}
              className={`rounded-2xl border p-3 text-left transition ${
                active
                  ? "border-navy-900 bg-navy-900 text-white shadow-md"
                  : isToday
                    ? "border-emerald-300 bg-emerald-50/70 text-slate-900 hover:bg-emerald-50"
                    : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-extrabold">
                  {d.shortLabel} {d.dayMonth}
                </span>
                {isToday && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      active
                        ? "bg-emerald-400/25 text-emerald-200"
                        : "bg-emerald-200 text-emerald-900"
                    }`}
                  >
                    Hoje
                  </span>
                )}
              </div>
              <p
                className={`mt-1 text-[11px] font-semibold ${
                  active ? "text-amber-200" : "text-slate-500"
                }`}
              >
                {d.workingCount} voz · {d.offCount} folgas
              </p>
              <div className="mt-1.5 flex items-center justify-between text-[10px]">
                <span
                  className={`font-mono font-bold ${
                    active
                      ? d.metrics.overlapMinutesAllDay === 0
                        ? "text-emerald-300"
                        : "text-amber-300"
                      : d.metrics.overlapMinutesAllDay === 0
                        ? "text-emerald-700"
                        : "text-amber-700"
                  }`}
                >
                  {d.metrics.overlapMinutesAllDay === 0
                    ? "0m choque"
                    : `${d.metrics.overlapMinutesAllDay}m choque`}
                </span>
                {d.metrics.changedArrivalsCount > 0 && (
                  <span
                    className={`rounded px-1 font-mono font-bold ${
                      active
                        ? "bg-amber-400/25 text-amber-200"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {d.metrics.changedArrivalsCount} aj.
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </section>

      {/* Banner de Folgas & OFFs deste Dia */}
      <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
            <UserMinus className="h-4 w-4 text-rose-600" />
            Folgas / OFF em {dayPlan.fullLabel} ({dayPlan.dayMonth}):
          </span>
          {dayPlan.offAgents.length === 0 ? (
            <span className="font-medium text-emerald-700">
              Equipe completa (ninguém de folga/OFF)
            </span>
          ) : (
            dayPlan.offAgents.map((off) => (
              <span
                key={off.agentId}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  off.reasonLabel === "Férias"
                    ? "border-sky-200 bg-sky-50 text-sky-800"
                    : off.reasonLabel === "Atestado"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-slate-200 bg-slate-100 text-slate-700"
                }`}
              >
                {off.agentName} · {off.reasonLabel}
              </span>
            ))
          )}
        </div>
        {dayPlan.nonVoiceWorkingNames.length > 0 && (
          <span className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900">
            Gestão (fora de voz): {dayPlan.nonVoiceWorkingNames.join(", ")}
          </span>
        )}
      </section>

      {/* 4 KPIs Executivos do Dia */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Operadores em Voz
            </span>
            <Users className="h-4 w-4 text-navy-900" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
            {dayPlan.workingCount}{" "}
            <span className="text-xs font-medium text-slate-400">
              ativos / {dayPlan.offCount} off
            </span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Abertura 07h: <strong>{dayPlan.metrics.openers07Count}</strong>
            {!dayPlan.isSaturday && (
              <>
                {" "}
                · Fech. 19h: <strong>{dayPlan.metrics.closers19Count}</strong>
              </>
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Ajustes de Chegada
            </span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900">
            {dayPlan.metrics.changedArrivalsCount}
            <span className="ml-1 text-xs font-medium text-slate-400">sugestão(ões)</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Horas em déficit:{" "}
            <strong className="text-rose-600">{dayPlan.metrics.currentDeficitHours}h</strong>{" "}
            →{" "}
            <strong className="text-emerald-700">{dayPlan.metrics.suggestedDeficitHours}h</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              Pausas NR-17 do Dia
            </span>
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-800">
            {dayPlan.metrics.overlapMinutesAllDay === 0
              ? "0 min"
              : `${dayPlan.metrics.overlapMinutesAllDay} min`}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {dayPlan.metrics.nr17Compliant ? "NR-17 OK" : "Revisar NR-17"} · Máx.{" "}
            {dayPlan.metrics.maxSimultaneousAllDay} op. por vez
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Capacidade vs Demanda
            </span>
            <BarChart3 className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
            {Math.round(dayPlan.metrics.totalSuggestedCapacity)}
            <span className="ml-1 text-xs font-medium text-slate-400">
              / {Math.round(dayPlan.metrics.totalDemand)} lig.
            </span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Ponderada pela entrega real de quem trabalha hoje
          </p>
        </div>
      </section>

      {/* Tabela Principal: Chegadas & Pausas NR-17 por Operador */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Coffee className="h-4 w-4 text-sky-600" />
              Plano Diário de Chegadas &amp; Pausas — {dayPlan.fullLabel} ({dayPlan.dayMonth})
            </h3>
            <p className="text-xs text-slate-500">
              Ordenado por horário de chegada sugerido. Clique em{" "}
              <strong>Aplicar</strong> para gravar individualmente ou use o botão no topo
              para aplicar o dia inteiro.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Operador</th>
                <th className="px-2.5 py-3">Desempenho Central</th>
                <th className="px-2.5 py-3">Chegada → Saída</th>
                <th className="px-2.5 py-3 text-center">Pausa 1 (10m)</th>
                <th className="px-2.5 py-3 text-center">Lanche (20m)</th>
                <th className="px-2.5 py-3 text-center">Pausa 2 (10m)</th>
                <th className="px-2.5 py-3">Motivo</th>
                <th className="px-4 py-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dayPlan.items.map((item) => {
                const tier = TIER_META[item.performance.tier];
                const isBusy = busyAgentId === item.agentId || applying;
                return (
                  <tr
                    key={item.agentId}
                    className={`transition hover:bg-slate-50/80 ${
                      item.changedArrival ? "bg-amber-50/35" : ""
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-slate-900">{item.agentName}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-medium capitalize text-slate-500">
                          {item.period}
                        </span>
                        {item.constraintTag && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                            {item.constraintTag}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-2.5 py-2.5">
                      <span
                        title={`Base: ${item.performance.sourceLabel} | Ocupação: ${item.performance.occupancyPct}% | Pausas/d: ${item.performance.avgPausesPerDay}`}
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${tier.badge}`}
                      >
                        {tier.label}
                      </span>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        {item.performance.callsPerDay.toFixed(1)}/d · TMA{" "}
                        {formatSecAsMmSs(item.performance.tmaSec)}
                      </p>
                    </td>

                    <td className="px-2.5 py-2.5 font-mono">
                      {item.changedArrival ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[10px] text-slate-400 line-through">
                            {item.currentStart}–{item.currentEnd}
                          </span>
                          <span className="inline-flex w-fit items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                            <ArrowRight className="h-3 w-3" />
                            {item.suggestedStart}–{item.suggestedEnd}
                          </span>
                        </div>
                      ) : (
                        <span className="font-bold text-emerald-700">
                          {item.suggestedStart}–{item.suggestedEnd}
                        </span>
                      )}
                    </td>

                    <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-sky-800">
                      {item.p1Label}
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-bold text-navy-900">
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 ring-1 ring-sky-200/80">
                        {item.lancheLabel}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-sky-800">
                      {item.p2Label}
                    </td>

                    <td className="max-w-[230px] px-2.5 py-2.5 text-[11px] leading-snug text-slate-600">
                      {item.reason}
                    </td>

                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyAgentId(item.agentId);
                          try {
                            await onApplySingle(dayPlan.date, item);
                          } finally {
                            setBusyAgentId(null);
                          }
                        }}
                        className="rounded-lg bg-navy-900 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-navy-800 disabled:opacity-50"
                      >
                        Aplicar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Linha do Tempo Visual (Gantt NR-17 sem choque) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-navy-800" />
              Prévia Visual — Turnos &amp; Pausas Sugeridas ({dayPlan.shortLabel} {dayPlan.dayMonth})
            </h3>
            <p className="text-xs text-slate-500">
              Confira visualmente que os blocos claros (pausas NR-17) nunca se sobrepõem
              ao longo do expediente.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-4 rounded bg-navy-900" /> Atendimento
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-4 rounded border border-sky-300 bg-sky-200" /> Pausa NR-17
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <div className="min-w-[740px]">
            <div className="flex items-center border-b border-slate-200 pb-2 text-[11px] font-mono text-slate-500">
              <div className="w-40 shrink-0 pr-3 font-sans font-semibold text-slate-700">
                Operador
              </div>
              <div className="relative flex-1">
                <div className="h-4">
                  {GANTT_HOURS.map((h) => {
                    const isPeak = dayPlan.hourly.some((x) => x.hour === h && x.isPeak);
                    return (
                      <span
                        key={h}
                        style={{ left: `${pctFromMinutes(h * 60)}%` }}
                        className={`absolute -translate-x-1/2 ${
                          isPeak ? "rounded bg-rose-100 px-1 font-bold text-rose-700" : ""
                        }`}
                      >
                        {String(h).padStart(2, "0")}h
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {dayPlan.items.map((item) => {
                const sMin = timeToMinutes(item.suggestedStart);
                const eMin = timeToMinutes(item.suggestedEnd);
                const leftPct = pctFromMinutes(sMin);
                const widthPct = Math.max(1, pctFromMinutes(eMin) - leftPct);

                return (
                  <div key={item.agentId} className="flex items-center py-1.5">
                    <div className="w-40 shrink-0 pr-3">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {item.agentName}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500">
                        {item.suggestedStart}–{item.suggestedEnd}
                      </p>
                    </div>
                    <div className="relative h-6 flex-1 rounded-md bg-slate-100/80">
                      {GANTT_HOURS.map((h) => (
                        <div
                          key={h}
                          style={{ left: `${pctFromMinutes(h * 60)}%` }}
                          className="pointer-events-none absolute bottom-0 top-0 w-px bg-slate-200/80"
                        />
                      ))}
                      <div
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className="absolute bottom-0.5 top-0.5 rounded bg-navy-900"
                      />
                      {item.suggestedPauses.map((p, idx) => {
                        const ps = sMin + p.startMinuteOffset;
                        const pe = ps + p.durationMinutes;
                        const pLeft = pctFromMinutes(ps);
                        const pWidth = Math.max(0.7, pctFromMinutes(pe) - pLeft);
                        return (
                          <div
                            key={`${item.agentId}-sp-${idx}`}
                            style={{ left: `${pLeft}%`, width: `${pWidth}%` }}
                            title={`${item.agentName} · ${p.label}`}
                            className="absolute bottom-0.5 top-0.5 z-10 rounded-sm bg-sky-200 ring-1 ring-sky-400"
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Curva Hora a Hora: Capacidade Ponderada vs Demanda Real */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Capacidade Ponderada vs Demanda Real ({dayPlan.fullLabel})
            </h3>
            <p className="text-xs text-slate-500">
              Barras mostram quantas ligações/hora os operadores presentes conseguem entregar
              de fato (considerando o desempenho real de cada um na Central).
            </p>
          </div>
        </div>

        <div className="mt-5 flex h-44 items-end gap-2 border-b border-slate-200 px-1 pb-1">
          {dayPlan.hourly.map((h) => {
            const capPct = Math.min(100, (h.suggestedWeightedCap / hourlyMax) * 100);
            const demPct = Math.min(100, (h.demand / hourlyMax) * 100);
            const isDeficit = h.demand >= 2 && h.suggestedWeightedCap + 0.5 < h.demand;
            return (
              <div
                key={h.hour}
                className="relative flex h-full flex-1 flex-col items-center justify-end"
                title={`${h.label} · Cap. sugerida: ${h.suggestedWeightedCap} lig/h | Demanda: ${h.demand} lig/h | Agentes: ${h.suggestedOnline} | Pausas na hora: ${h.pausesInHour}`}
              >
                <span
                  className={`mb-1 font-mono text-[10px] font-bold ${
                    isDeficit ? "text-rose-600" : "text-navy-900"
                  }`}
                >
                  {h.suggestedWeightedCap.toFixed(0)}
                </span>
                <div className="relative flex h-[78%] w-full max-w-[34px] flex-col justify-end rounded-t bg-slate-100">
                  {h.demand > 0 && (
                    <div
                      style={{ bottom: `${demPct}%` }}
                      className="absolute -left-1 -right-1 z-10 h-0.5 bg-amber-500"
                    />
                  )}
                  <div
                    style={{ height: `${capPct}%` }}
                    className={`w-full rounded-t ${
                      isDeficit ? "bg-rose-500" : "bg-navy-900"
                    }`}
                  />
                </div>
                <span
                  className={`mt-1 font-mono text-[10px] font-bold ${
                    h.isPeak ? "text-rose-700" : "text-slate-600"
                  }`}
                >
                  {h.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
