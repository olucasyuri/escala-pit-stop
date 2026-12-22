"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Copy,
  ExternalLink,
  Loader2,
  Palmtree,
  ShieldCheck,
  Sparkles,
  UserMinus,
  Users,
  Wand2,
} from "lucide-react";
import {
  addDays,
  formatBrDate,
  formatDayMonth,
  getCurrentWeekMondayIso,
  getTodayIso,
  shiftMonth,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import {
  formatDailySmartPlanForWhatsApp,
  formatMonthlySmartPlanForWhatsApp,
  type DailySmartAgentItem,
  type DailySmartPlan,
  type MonthlySmartPlan,
  type PerformanceTier,
  type WeeklySmartPlan,
} from "@/lib/dailySmartPlanner";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";

interface SmartDailyPlannerTabProps {
  weekMonday: string;
  weekPlan: WeeklySmartPlan;
  selectedDayIdx: number;
  plannerMonth: { year: number; month: number };
  monthlyPlan: MonthlySmartPlan;
  applying: boolean;
  onChangeWeekMonday: (nextMonday: string) => void;
  onSelectDayIdx: (idx: number) => void;
  onChangePlannerMonth: (next: { year: number; month: number }) => void;
  onApplyDay: (dayPlan: DailySmartPlan) => Promise<void>;
  onApplyWeek: (weekPlan: WeeklySmartPlan) => Promise<void>;
  onApplyMonth: (monthPlan: MonthlySmartPlan) => Promise<void>;
  onApplySingle: (dateIso: string, item: DailySmartAgentItem) => Promise<void>;
  onOpenVacations: () => void;
  onToast: (message: string) => void;
}

const GANTT_START_MIN = 7 * 60;
const GANTT_END_MIN = 19 * 60 + 30;
const GANTT_SPAN = GANTT_END_MIN - GANTT_START_MIN;
const GANTT_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const CALENDAR_HEADERS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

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

interface DayDetailPanelProps {
  dayPlan: DailySmartPlan;
  applying: boolean;
  busyAgentId: string | null;
  setBusyAgentId: (id: string | null) => void;
  onApplyDay: (dayPlan: DailySmartPlan) => Promise<void>;
  onApplySingle: (dateIso: string, item: DailySmartAgentItem) => Promise<void>;
  onCopyDayWhatsApp: (dayPlan: DailySmartPlan) => Promise<void>;
}

function DayDetailPanel({
  dayPlan,
  applying,
  busyAgentId,
  setBusyAgentId,
  onApplyDay,
  onApplySingle,
  onCopyDayWhatsApp,
}: DayDetailPanelProps) {
  const hourlyMax = useMemo(() => {
    let mx = 10;
    for (const h of dayPlan.hourly) {
      mx = Math.max(mx, h.demand, h.suggestedWeightedCap);
    }
    return Math.ceil(mx / 5) * 5;
  }, [dayPlan]);

  if (dayPlan.isHoliday) {
    return (
      <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6 text-center shadow-sm">
        <p className="inline-flex items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-indigo-800">
          <CalendarDays className="h-3.5 w-3.5" />
          Feriado
        </p>
        <h3 className="mt-2 text-lg font-extrabold text-slate-900">
          {dayPlan.fullLabel} ({dayPlan.dayMonth}) — {dayPlan.holidayTitle || "Sem expediente"}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Nenhum turno operacional foi projetado para esta data. Ela é ignorada ao aplicar o mês inteiro na escala.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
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
        <div className="flex flex-wrap items-center gap-2">
          {dayPlan.nonVoiceWorkingNames.length > 0 && (
            <span className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900">
              Gestão (fora de voz): {dayPlan.nonVoiceWorkingNames.join(", ")}
            </span>
          )}
          <button
            type="button"
            onClick={() => void onCopyDayWhatsApp(dayPlan)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100"
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar Dia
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {applying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Aplicar Dia ({dayPlan.dayMonth})
          </button>
        </div>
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
              <strong>Aplicar</strong> para gravar individualmente ou use o botão acima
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
            <div className="flex items-center border-b border-slate-200 pb-2 font-mono text-[11px] text-slate-500">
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

export function SmartDailyPlannerTab({
  weekMonday,
  weekPlan,
  selectedDayIdx,
  plannerMonth,
  monthlyPlan,
  applying,
  onChangeWeekMonday,
  onSelectDayIdx,
  onChangePlannerMonth,
  onApplyDay,
  onApplyWeek,
  onApplyMonth,
  onApplySingle,
  onOpenVacations,
  onToast,
}: SmartDailyPlannerTabProps) {
  const [viewMode, setViewMode] = useState<"monthly" | "weekly">("monthly");
  const [monthlySubView, setMonthlySubView] = useState<"summary" | "calendar">("summary");
  const [selectedMonthDate, setSelectedMonthDate] = useState<string>("");
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);

  const todayIso = useMemo(() => getTodayIso(), []);
  const currentWeekMonday = useMemo(() => getCurrentWeekMondayIso(), []);

  const weekDayPlan: DailySmartPlan =
    weekPlan.days[selectedDayIdx] ?? weekPlan.days[0];

  const weekRangeLabel = `${formatDayMonth(weekMonday)} a ${formatDayMonth(
    addDays(weekMonday, 5)
  )}`;

  const totalWeekChanged = useMemo(
    () =>
      weekPlan.days.reduce((acc, d) => acc + d.metrics.changedArrivalsCount, 0),
    [weekPlan]
  );

  // Seleciona automaticamente o 1º dia útil não-feriado do mês caso o usuário troque de mês
  const activeMonthDayPlan: DailySmartPlan = useMemo(() => {
    const exact = monthlyPlan.days.find((d) => d.date === selectedMonthDate);
    if (exact) return exact;
    const firstNonHolidayWeekday = monthlyPlan.days.find(
      (d) => !d.isHoliday && !d.isSaturday
    );
    return firstNonHolidayWeekday ?? monthlyPlan.days[0];
  }, [monthlyPlan, selectedMonthDate]);

  const leadingEmptyCells = useMemo(() => {
    if (monthlyPlan.days.length === 0) return 0;
    return Math.max(0, monthlyPlan.days[0].weekday - 1);
  }, [monthlyPlan]);

  const activeSummaries = useMemo(
    () => monthlyPlan.agentSummaries.filter((a) => !a.isFullMonthVacation),
    [monthlyPlan]
  );

  const handleCopyDayWhatsApp = async (dayPlan: DailySmartPlan) => {
    const text = formatDailySmartPlanForWhatsApp(dayPlan);
    try {
      await navigator.clipboard.writeText(text);
      onToast(`Escala de ${dayPlan.shortLabel} (${dayPlan.dayMonth}) copiada para o WhatsApp!`);
    } catch {
      onToast("Não foi possível copiar automaticamente. Tente selecionar o texto.");
    }
  };

  const handleCopyMonthWhatsApp = async () => {
    const text = formatMonthlySmartPlanForWhatsApp(monthlyPlan);
    try {
      await navigator.clipboard.writeText(text);
      onToast(`Projeção de ${monthlyPlan.monthLabel} copiada para o WhatsApp!`);
    } catch {
      onToast("Não foi possível copiar automaticamente. Tente selecionar o texto.");
    }
  };

  const voiceVacationsInMonth = monthlyPlan.vacationsInMonth.filter(
    (v) => v.countsForVoice
  );
  const nonVoiceVacationsInMonth = monthlyPlan.vacationsInMonth.filter(
    (v) => !v.countsForVoice
  );

  return (
    <div className="space-y-5">
      {/* Barra Executiva Superior: Alternância Mensal/Semanal + Navegação + Ações em 1 Clique */}
      <section className="rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#171127] via-[#1f1635] to-[#171127] p-4 text-amber-50 shadow-sm">
        <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Toggle Mensal vs Semanal */}
            <div className="inline-flex rounded-xl border border-amber-300/30 bg-black/25 p-1">
              <button
                type="button"
                onClick={() => setViewMode("monthly")}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                  viewMode === "monthly"
                    ? "bg-amber-400 text-[#171127] shadow-sm"
                    : "text-amber-100 hover:bg-white/10"
                }`}
              >
                Projeção Mensal
              </button>
              <button
                type="button"
                onClick={() => setViewMode("weekly")}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                  viewMode === "weekly"
                    ? "bg-amber-400 text-[#171127] shadow-sm"
                    : "text-amber-100 hover:bg-white/10"
                }`}
              >
                Visão Semanal
              </button>
            </div>

            {viewMode === "monthly" ? (
              <>
                <div className="inline-flex items-center rounded-xl border border-amber-300/30 bg-white/10 p-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChangePlannerMonth(
                        shiftMonth(plannerMonth.year, plannerMonth.month, -1)
                      )
                    }
                    className="rounded-lg p-1.5 text-amber-200 transition hover:bg-white/10 hover:text-white"
                    title="Mês anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[132px] px-3 text-center text-xs font-extrabold text-amber-100">
                    {monthlyPlan.monthLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangePlannerMonth(
                        shiftMonth(plannerMonth.year, plannerMonth.month, 1)
                      )
                    }
                    className="rounded-lg p-1.5 text-amber-200 transition hover:bg-white/10 hover:text-white"
                    title="Próximo mês"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {(plannerMonth.year !== 2027 || plannerMonth.month !== 1) && (
                  <button
                    type="button"
                    onClick={() => onChangePlannerMonth({ year: 2027, month: 1 })}
                    className="rounded-xl border border-sky-300/40 bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-sky-100 transition hover:bg-sky-500/30"
                  >
                    Ir p/ Jan/2027
                  </button>
                )}
              </>
            ) : (
              <>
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
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "monthly" ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyMonthWhatsApp()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-white/20"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar Mês p/ WhatsApp
                </button>
                <button
                  type="button"
                  disabled={applying || monthlyPlan.metrics.operatingDaysCount === 0}
                  onClick={() => {
                    const vacNames = monthlyPlan.vacationsInMonth
                      .filter((v) => v.countsForVoice)
                      .map((v) => v.personName)
                      .join(", ");
                    const vacNote = vacNames
                      ? `\n\nColaboradores em férias (${vacNames}) serão mantidos fora da escala durante o período.`
                      : "";
                    if (
                      window.confirm(
                        `Aplicar a projeção otimizada de ${monthlyPlan.monthLabel} (${monthlyPlan.metrics.operatingDaysCount} dias operacionais, ignorando feriados e folgas) no Supabase e no Excel?${vacNote}`
                      )
                    ) {
                      void onApplyMonth(monthlyPlan);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-[#171127] shadow-sm transition hover:bg-amber-300 disabled:opacity-60"
                >
                  {applying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  Aplicar {monthlyPlan.monthLabel} ({monthlyPlan.metrics.operatingDaysCount}d)
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyDayWhatsApp(weekDayPlan)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-white/20"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar p/ WhatsApp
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
                  {applying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  Aplicar Semana ({totalWeekChanged} aj.)
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* MODO 1: PROJEÇÃO MENSAL (INTEGRADA À TELA DE FÉRIAS)                 */}
      {/* =================================================================== */}
      {viewMode === "monthly" && (
        <div className="space-y-5">
          {/* Pill de Picos Protegidos da TV + Restrições Mantidas */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-950 shadow-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-950">
              <BarChart3 className="h-3 w-3" />
              Picos protegidos (TV)
            </span>
            <span className="font-bold">08h · 09h · 15h · 16h</span>
            <span className="text-amber-700">|</span>
            <span>
              <strong>Santos (09:48–17:00)</strong> e <strong>Maria Fernanda (10:30–17:42)</strong> mantidos · Pontes <strong>09:48</strong> reforçando 15h–16h · <strong>0 min de choque NR-17</strong>
            </span>
          </div>

          {/* Banner de Férias no Mês */}
          {monthlyPlan.vacationsInMonth.length > 0 ? (
            <section className="rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 via-indigo-50/60 to-sky-50 p-4 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-900">
                      <Palmtree className="h-4 w-4 text-sky-600" />
                      Férias em {monthlyPlan.monthLabel} ({monthlyPlan.vacationsInMonth.length})
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700 ring-1 ring-sky-200">
                      Voz ativa no mês: <strong>{monthlyPlan.metrics.activeVoiceAgentsInMonth}</strong>{" "}
                      operadores
                      {voiceVacationsInMonth.length > 0
                        ? ` (${voiceVacationsInMonth.length} em férias)`
                        : ""}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {monthlyPlan.vacationsInMonth.map((v) => {
                      const roleLabel =
                        v.sector === "control_desk"
                          ? "Control Desk"
                          : v.countsForVoice
                            ? "Call Center · Voz"
                            : "Gestão · Não-voz";
                      return (
                        <div
                          key={v.absenceId}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs shadow-xs ${
                            v.countsForVoice
                              ? "border-sky-300 bg-white text-sky-950"
                              : "border-indigo-200 bg-white/80 text-indigo-900"
                          }`}
                        >
                          <span className="font-extrabold">{v.personName}</span>
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                            {roleLabel}
                          </span>
                          <span className="font-mono text-[11px] text-slate-600">
                            {formatDayMonth(v.startDate)} a {formatDayMonth(v.endDate)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {nonVoiceVacationsInMonth.length > 0 && voiceVacationsInMonth.length > 0 && (
                    <p className="text-[11px] text-slate-600">
                      Ausências de <strong>Voz</strong> já foram removidas automaticamente da projeção de horários e pausas NR-17 de {monthlyPlan.monthLabel}.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onOpenVacations}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3 py-2 text-xs font-bold text-sky-900 transition hover:bg-sky-100"
                >
                  Gerenciar Férias
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          ) : (
            <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs">
              <span className="inline-flex items-center gap-2 font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Nenhuma férias cadastrada em {monthlyPlan.monthLabel} — equipe completa ({monthlyPlan.metrics.activeVoiceAgentsInMonth} voz) considerada na projeção.
              </span>
              <button
                type="button"
                onClick={onOpenVacations}
                className="inline-flex items-center gap-1 font-bold text-emerald-800 underline-offset-2 hover:underline"
              >
                Ver Tela de Férias
                <ExternalLink className="h-3 w-3" />
              </button>
            </section>
          )}

          {/* 4 KPIs Executivos do Mês */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Equipe Ativa no Mês
                </span>
                <Users className="h-4 w-4 text-navy-900" />
              </div>
              <p className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
                {monthlyPlan.metrics.activeVoiceAgentsInMonth}{" "}
                <span className="text-xs font-medium text-slate-400">
                  voz / {monthlyPlan.metrics.vacationVoiceAgentsCount} férias
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Média escalada/dia: <strong>{monthlyPlan.metrics.avgDailyWorkingVoice}</strong>{" "}
                op. ({monthlyPlan.metrics.operatingDaysCount} dias úteis/sáb)
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Pausas NR-17 no Mês
                </span>
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
              </div>
              <p className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-800">
                {monthlyPlan.metrics.basePatternOverlapMinutes === 0
                  ? "0 min"
                  : `${monthlyPlan.metrics.basePatternOverlapMinutes} min`}
              </p>
              <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {monthlyPlan.metrics.weekdayZeroOverlapDays}/
                {monthlyPlan.metrics.totalWeekdayOperatingDays} dias úteis 0m choque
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
                {monthlyPlan.metrics.changedArrivalsAgentsCount}
                <span className="ml-1 text-xs font-medium text-slate-400">
                  operador(es)
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {monthlyPlan.metrics.holidayDaysCount > 0
                  ? `${monthlyPlan.metrics.holidayDaysCount} feriado(s) ignorado(s) no mês`
                  : "Recalculado com base nas férias do mês"}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Capacidade Projetada
                </span>
                <BarChart3 className="h-4 w-4 text-sky-700" />
              </div>
              <p className="mt-1.5 font-mono text-2xl font-extrabold text-navy-900">
                {monthlyPlan.metrics.totalMonthlyCapacity.toLocaleString("pt-BR")}
                <span className="ml-1 text-xs font-medium text-slate-400">
                  / {monthlyPlan.metrics.totalMonthlyDemand.toLocaleString("pt-BR")} lig.
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Entrega real acumulada dos {monthlyPlan.metrics.operatingDaysCount} dias
              </p>
            </div>
          </section>

          {/* Sub-toggle: Padrão Mensal vs Calendário Dia a Dia */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setMonthlySubView("summary")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
                  monthlySubView === "summary"
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Coffee className="h-3.5 w-3.5" />
                Padrão Mensal (Chegadas &amp; Pausas)
              </button>
              <button
                type="button"
                onClick={() => setMonthlySubView("calendar")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
                  monthlySubView === "calendar"
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Calendário Dia a Dia ({monthlyPlan.days.length} dias)
              </button>
            </div>

            <span className="text-xs text-slate-500">
              Período: <strong>{formatBrDate(monthlyPlan.startDate)}</strong> a{" "}
              <strong>{formatBrDate(monthlyPlan.endDate)}</strong>
            </span>
          </div>

          {/* SUB-VIEW 1: PADRÃO MENSAL RECOMENDADO */}
          {monthlySubView === "summary" && (
            <div className="space-y-5">
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Sparkles className="h-4 w-4 text-amber-500" />
                      Padrão Recomendado de Chegadas &amp; Pausas — {monthlyPlan.monthLabel}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Grade base Seg–Sex já ajustada para quem está ativo no mês (com pausas NR-17 sem sobreposição). Colaboradores de férias aparecem destacados ao final.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1040px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">Operador</th>
                        <th className="px-2.5 py-3">Entrega</th>
                        <th className="px-2.5 py-3 text-center">Folga 5×2 / Dias</th>
                        <th className="px-2.5 py-3">Seg–Sex Recomendado</th>
                        <th className="px-2.5 py-3 text-center">Pausa 1 (10m)</th>
                        <th className="px-2.5 py-3 text-center">Lanche (20m)</th>
                        <th className="px-2.5 py-3 text-center">Pausa 2 (10m)</th>
                        <th className="px-2.5 py-3 text-center">Sábado</th>
                        <th className="px-4 py-3">Observação do Mês</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthlyPlan.agentSummaries.map((ag) => {
                        const tier = TIER_META[ag.performance.tier];
                        if (ag.isFullMonthVacation) {
                          return (
                            <tr key={ag.agentId} className="bg-sky-50/70 text-sky-950">
                              <td className="px-4 py-3">
                                <p className="font-bold">{ag.agentName}</p>
                                <span className="inline-flex items-center gap-1 rounded bg-sky-200/80 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-900">
                                  <Palmtree className="h-3 w-3" />
                                  FÉRIAS
                                </span>
                              </td>
                              <td className="px-2.5 py-3 font-mono text-[10px] text-sky-700">
                                {ag.performance.callsPerDay.toFixed(1)}/d
                              </td>
                              <td className="px-2.5 py-3 text-center font-mono text-[11px] font-bold text-sky-800">
                                0d ativos
                              </td>
                              <td colSpan={5} className="px-2.5 py-3 text-center">
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-white px-3 py-1 text-[11px] font-extrabold text-sky-900">
                                  <Palmtree className="h-3.5 w-3.5 text-sky-600" />
                                  Em férias de {ag.vacationRangeLabel || monthlyPlan.monthLabel} — fora da escala de voz
                                </span>
                              </td>
                              <td className="px-4 py-3 text-[11px] text-sky-800">
                                {ag.monthNote}
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr
                            key={ag.agentId}
                            className={`transition hover:bg-slate-50/80 ${
                              ag.changedWeekdayArrival ? "bg-amber-50/35" : ""
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <p className="font-bold text-slate-900">{ag.agentName}</p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                <span className="text-[10px] font-medium capitalize text-slate-500">
                                  {ag.period}
                                </span>
                                {ag.constraintTag && (
                                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                                    {ag.constraintTag}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-2.5 py-2.5">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${tier.badge}`}
                              >
                                {tier.label}
                              </span>
                              <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                                {ag.performance.callsPerDay.toFixed(1)}/d ·{" "}
                                {formatSecAsMmSs(ag.performance.tmaSec)}
                              </p>
                            </td>

                            <td className="px-2.5 py-2.5 text-center">
                              <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                                {ag.defaultOffWeekdayLabel}
                              </span>
                              <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                                {ag.workingDaysCount}d trab.
                              </p>
                            </td>

                            <td className="px-2.5 py-2.5 font-mono">
                              {ag.changedWeekdayArrival ? (
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[10px] text-slate-400 line-through">
                                    {ag.currentWeekdayStart}–{ag.currentWeekdayEnd}
                                  </span>
                                  <span className="inline-flex w-fit items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                                    <ArrowRight className="h-3 w-3" />
                                    {ag.recommendedWeekdayStart}–{ag.recommendedWeekdayEnd}
                                  </span>
                                </div>
                              ) : (
                                <span className="font-bold text-emerald-700">
                                  {ag.recommendedWeekdayStart}–{ag.recommendedWeekdayEnd}
                                </span>
                              )}
                            </td>

                            <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-sky-800">
                              {ag.p1Label}
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-bold text-navy-900">
                              <span className="rounded bg-sky-50 px-1.5 py-0.5 ring-1 ring-sky-200/80">
                                {ag.lancheLabel}
                              </span>
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-sky-800">
                              {ag.p2Label}
                            </td>

                            <td className="px-2.5 py-2.5 text-center font-mono text-[11px] text-slate-700">
                              {ag.recommendedSaturdayStart && ag.recommendedSaturdayEnd ? (
                                <span className="font-semibold">
                                  {ag.recommendedSaturdayStart}–{ag.recommendedSaturdayEnd}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            <td className="max-w-[230px] px-4 py-2.5 text-[11px] leading-snug text-slate-600">
                              {ag.monthNote}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Gantt Visual do Padrão Base do Mês */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Clock className="h-4 w-4 text-navy-800" />
                      Linha do Tempo Base — Seg–Sex em {monthlyPlan.monthLabel} ({activeSummaries.length} operadores)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Blocos claros representam as pausas NR-17 sugeridas para o mês inteiro (
                      {monthlyPlan.metrics.basePatternOverlapMinutes === 0
                        ? "0 min de choque"
                        : `${monthlyPlan.metrics.basePatternOverlapMinutes}m choque máx. ${monthlyPlan.metrics.basePatternMaxSimultaneous} op.`}
                      ).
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
                    <div className="flex items-center border-b border-slate-200 pb-2 font-mono text-[11px] text-slate-500">
                      <div className="w-44 shrink-0 pr-3 font-sans font-semibold text-slate-700">
                        Operador (Folga)
                      </div>
                      <div className="relative flex-1">
                        <div className="h-4">
                          {GANTT_HOURS.map((h) => (
                            <span
                              key={h}
                              style={{ left: `${pctFromMinutes(h * 60)}%` }}
                              className="absolute -translate-x-1/2"
                            >
                              {String(h).padStart(2, "0")}h
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {activeSummaries.map((ag) => {
                        const sMin = timeToMinutes(ag.recommendedWeekdayStart);
                        const eMin = timeToMinutes(ag.recommendedWeekdayEnd);
                        const leftPct = pctFromMinutes(sMin);
                        const widthPct = Math.max(1, pctFromMinutes(eMin) - leftPct);

                        return (
                          <div key={ag.agentId} className="flex items-center py-1.5">
                            <div className="w-44 shrink-0 pr-3">
                              <p className="truncate text-xs font-bold text-slate-900">
                                {ag.agentName}{" "}
                                <span className="font-normal text-slate-400">
                                  ({ag.defaultOffWeekdayLabel})
                                </span>
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {ag.recommendedWeekdayStart}–{ag.recommendedWeekdayEnd}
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
                              {ag.recommendedPauses.map((p, idx) => {
                                const ps = sMin + p.startMinuteOffset;
                                const pe = ps + p.durationMinutes;
                                const pLeft = pctFromMinutes(ps);
                                const pWidth = Math.max(0.7, pctFromMinutes(pe) - pLeft);
                                return (
                                  <div
                                    key={`${ag.agentId}-mp-${idx}`}
                                    style={{ left: `${pLeft}%`, width: `${pWidth}%` }}
                                    title={`${ag.agentName} · ${p.label}`}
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
            </div>
          )}

          {/* SUB-VIEW 2: CALENDÁRIO MENSAL DIA A DIA */}
          {monthlySubView === "calendar" && (
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800">
                    Clique em qualquer dia de <strong>{monthlyPlan.monthLabel}</strong> para ver chegadas, folgas, férias e pausas NR-17 exatas daquele dia:
                  </p>
                  <span className="text-[11px] text-slate-500">
                    Domingos (folga fixa 5×2) ocultados
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <div className="min-w-[680px]">
                    <div className="mb-2 grid grid-cols-6 gap-2 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {CALENDAR_HEADERS.map((lbl) => (
                        <div key={lbl}>{lbl}</div>
                      ))}
                    </div>

                    <div className="grid grid-cols-6 gap-2">
                      {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
                        <div
                          key={`empty-${idx}`}
                          className="rounded-xl border border-dashed border-slate-100 bg-slate-50/40"
                        />
                      ))}

                      {monthlyPlan.days.map((d) => {
                        const isSelected = activeMonthDayPlan?.date === d.date;
                        const isToday = d.date === todayIso;
                        const vacCount = d.offAgents.filter(
                          (o) => o.reasonLabel === "Férias"
                        ).length;

                        return (
                          <button
                            key={d.date}
                            type="button"
                            onClick={() => setSelectedMonthDate(d.date)}
                            className={`rounded-xl border p-2.5 text-left transition ${
                              isSelected
                                ? "border-navy-900 bg-navy-900 text-white shadow-md"
                                : d.isHoliday
                                  ? "border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100"
                                  : d.isSaturday
                                    ? "border-amber-200 bg-amber-50/50 text-slate-800 hover:bg-amber-50"
                                    : isToday
                                      ? "border-emerald-300 bg-emerald-50/70 text-slate-900 hover:bg-emerald-50"
                                      : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-xs font-extrabold">
                                {d.dayMonth}
                              </span>
                              {d.isHoliday ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                                    isSelected
                                      ? "bg-indigo-400/30 text-indigo-100"
                                      : "bg-indigo-200 text-indigo-900"
                                  }`}
                                >
                                  Feriado
                                </span>
                              ) : isToday ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                    isSelected
                                      ? "bg-emerald-400/25 text-emerald-200"
                                      : "bg-emerald-200 text-emerald-900"
                                  }`}
                                >
                                  Hoje
                                </span>
                              ) : null}
                            </div>

                            {d.isHoliday ? (
                              <p
                                className={`mt-1 truncate text-[10px] font-semibold ${
                                  isSelected ? "text-indigo-200" : "text-indigo-700"
                                }`}
                              >
                                {d.holidayTitle || "Sem expediente"}
                              </p>
                            ) : (
                              <>
                                <p
                                  className={`mt-1 text-[10px] font-semibold ${
                                    isSelected ? "text-amber-200" : "text-slate-600"
                                  }`}
                                >
                                  {d.workingCount} voz · {d.offCount} off
                                </p>
                                <div className="mt-1 flex items-center justify-between text-[9px]">
                                  <span
                                    className={`font-mono font-bold ${
                                      isSelected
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
                                  {vacCount > 0 && (
                                    <span
                                      className={`rounded px-1 font-bold ${
                                        isSelected
                                          ? "bg-sky-400/30 text-sky-100"
                                          : "bg-sky-100 text-sky-800"
                                      }`}
                                    >
                                      {vacCount} férias
                                    </span>
                                  )}
                                </div>
                              </>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {activeMonthDayPlan && (
                <DayDetailPanel
                  dayPlan={activeMonthDayPlan}
                  applying={applying}
                  busyAgentId={busyAgentId}
                  setBusyAgentId={setBusyAgentId}
                  onApplyDay={onApplyDay}
                  onApplySingle={onApplySingle}
                  onCopyDayWhatsApp={handleCopyDayWhatsApp}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODO 2: VISÃO SEMANAL (6 DIAS SEG–SÁB)                               */}
      {/* =================================================================== */}
      {viewMode === "weekly" && (
        <div className="space-y-5">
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
                      : d.isHoliday
                        ? "border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100"
                        : isToday
                          ? "border-emerald-300 bg-emerald-50/70 text-slate-900 hover:bg-emerald-50"
                          : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold">
                      {d.shortLabel} {d.dayMonth}
                    </span>
                    {d.isHoliday ? (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          active
                            ? "bg-indigo-400/30 text-indigo-100"
                            : "bg-indigo-200 text-indigo-900"
                        }`}
                      >
                        Feriado
                      </span>
                    ) : isToday ? (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          active
                            ? "bg-emerald-400/25 text-emerald-200"
                            : "bg-emerald-200 text-emerald-900"
                        }`}
                      >
                        Hoje
                      </span>
                    ) : null}
                  </div>
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      active ? "text-amber-200" : "text-slate-500"
                    }`}
                  >
                    {d.isHoliday
                      ? d.holidayTitle || "Sem expediente"
                      : `${d.workingCount} voz · ${d.offCount} off`}
                  </p>
                  {!d.isHoliday && (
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
                  )}
                </button>
              );
            })}
          </section>

          <DayDetailPanel
            dayPlan={weekDayPlan}
            applying={applying}
            busyAgentId={busyAgentId}
            setBusyAgentId={setBusyAgentId}
            onApplyDay={onApplyDay}
            onApplySingle={onApplySingle}
            onCopyDayWhatsApp={handleCopyDayWhatsApp}
          />
        </div>
      )}
    </div>
  );
}
