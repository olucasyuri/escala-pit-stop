"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  CalendarDays,
  Clock,
  GraduationCap,
  Headphones,
  Megaphone,
  Palmtree,
  PhoneCall,
  RotateCcw,
  Sliders,
  Sparkles,
  TrendingUp,
  UserMinus,
  Utensils,
} from "lucide-react";
import {
  getAbsencePhase,
  getTodayIso,
  type DayCapacityReport,
  type WeekAnalyticsSummary,
} from "@/lib/scheduleEngine";
import type {
  AnalyticsSettings,
  EmployeeTraining,
  TeamAbsence,
  TeamAnnouncement,
} from "@/types/schedule";
import { SEED_SETTINGS } from "@/lib/seedData";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";
import type { ScheduleOptimizationPlan } from "@/lib/scheduleOptimizer";
import type { TelephonyAnalyticsResponse } from "@/types/telephony";
import type { WorkdeskTvLiveResponse } from "@/types/workdesk";

export type AppSectionId =
  | "overview"
  | "callcenter"
  | "hourly"
  | "smart_planner"
  | "controldesk"
  | "holidays"
  | "telephony"
  | "agenda_ocs"
  | "rhid"
  | "pause_audit"
  | "discord_bot"
  | "vacations"
  | "absences"
  | "people"
  | "announcements"
  | "chat"
  | "users";

interface OverviewAnalyticsTabProps {
  weekSummary: WeekAnalyticsSummary;
  settings: AnalyticsSettings;
  absences: TeamAbsence[];
  announcements: TeamAnnouncement[];
  trainings: EmployeeTraining[];
  telephonyData?: TelephonyAnalyticsResponse | null;
  workdeskLive?: WorkdeskTvLiveResponse | null;
  optimizationPlan?: ScheduleOptimizationPlan | null;
  onChangeSettings: (next: AnalyticsSettings) => void;
  onNavigateTab: (tab: AppSectionId) => void;
  onOpenOptimizer?: () => void;
  onSelectHourlyDay: (dayIndex: number) => void;
}

export function OverviewAnalyticsTab({
  weekSummary,
  settings,
  absences,
  announcements,
  trainings,
  telephonyData,
  workdeskLive,
  optimizationPlan,
  onChangeSettings,
  onNavigateTab,
  onOpenOptimizer,
  onSelectHourlyDay,
}: OverviewAnalyticsTabProps) {
  const [todayIso, setTodayIso] = useState<string>(() => getTodayIso());
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(() => {
    const today = getTodayIso();
    const idx = weekSummary.days.findIndex((d) => d.date === today);
    return idx >= 0 ? idx : 0;
  });

  // Mantém a data "Hoje" atualizada caso o navegador fique aberto na virada do dia
  useEffect(() => {
    const syncToday = () => {
      const current = getTodayIso();
      setTodayIso((prev) => (prev === current ? prev : current));
    };
    const onVis = () => {
      if (document.visibilityState === "visible") syncToday();
    };
    const interval = setInterval(syncToday, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const todayIndexInWeek = useMemo(
    () => weekSummary.days.findIndex((d) => d.date === todayIso),
    [weekSummary.days, todayIso]
  );

  // Sempre que mudar a semana exibida ou virar o dia, seleciona "Hoje" se estiver na semana
  useEffect(() => {
    setSelectedDayIdx(todayIndexInWeek >= 0 ? todayIndexInWeek : 0);
  }, [weekSummary.weekMonday, todayIndexInWeek]);

  const selectedDay: DayCapacityReport =
    weekSummary.days[selectedDayIdx] ?? weekSummary.days[0];
  const isSelectedToday = selectedDay.date === todayIso;

  // Média por hora nas faixas ativas do dia selecionado (> 0 ligações)
  const activeHours = useMemo(
    () => selectedDay.hourly.filter((h) => h.netCallsCapacity >= 1),
    [selectedDay]
  );

  const avgCallsPerHour = useMemo(() => {
    if (activeHours.length === 0) return 0;
    return selectedDay.totalNetCalls / activeHours.length;
  }, [activeHours.length, selectedDay.totalNetCalls]);

  // Capacidade mensal estimada: 22 dias úteis + 4 sábados
  const monthlyEstimatedCalls = useMemo(() => {
    return weekSummary.avgWeekdayNetCalls * 22 + weekSummary.saturdayNetCalls * 4;
  }, [weekSummary.avgWeekdayNetCalls, weekSummary.saturdayNetCalls]);

  // Escala do gráfico hora a hora
  const chartMaxCalls = useMemo(() => {
    let maxVal = 10;
    for (const slot of selectedDay.hourly) {
      maxVal = Math.max(maxVal, slot.grossCallsCapacity, slot.demandCalls);
    }
    return Math.ceil(maxVal / 10) * 10;
  }, [selectedDay]);

  const callsPerAgentHour = (60 / Math.max(1, settings.tmaMinutes)) * settings.occupancyRate;

  const realHourlyMap = useMemo(() => {
    const map = new Map<number, { totalAvg: number; abandonRate: number }>();
    if (!telephonyData) return map;
    const list = selectedDay.isSaturday
      ? telephonyData.hourlySaturdays
      : telephonyData.hourlyWeekdays;
    for (const h of list) {
      map.set(h.hour, { totalAvg: h.totalAvg, abandonRate: h.abandonRate });
    }
    return map;
  }, [telephonyData, selectedDay.isSaturday]);

  // Contadores compactos para atalhos no rodapé
  const activeVacations = useMemo(
    () =>
      absences.filter(
        (a) =>
          a.reasonType === "ferias" && getAbsencePhase(a, todayIso) !== "encerrado"
      ).length,
    [absences, todayIso]
  );
  const offTodayCount = useMemo(
    () =>
      absences.filter((a) => getAbsencePhase(a, todayIso) === "ativo").length,
    [absences, todayIso]
  );
  const pendingTrainings = useMemo(
    () => trainings.filter((t) => t.status !== "concluido").length,
    [trainings]
  );

  return (
    <div className="space-y-5">
      {/* Barra Enxuta de Parâmetros TMA */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white">
            <Sliders className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900">Simulador de Capacidade</p>
            <p className="text-[11px] text-slate-500">
              1 operador ={" "}
              <strong className="font-mono text-navy-900">
                {callsPerAgentHour.toFixed(1)} lig./h reais
              </strong>{" "}
              · TMA {settings.tmaMinutes} min · {Math.round(settings.occupancyRate * 100)}% voz
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <label htmlFor="tma-input" className="text-xs font-medium text-slate-600">
              TMA (min)
            </label>
            <input
              id="tma-input"
              type="number"
              min={2}
              max={60}
              step={0.5}
              value={settings.tmaMinutes}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (!Number.isNaN(val) && val >= 1 && val <= 120) {
                  onChangeSettings({ ...settings, tmaMinutes: val });
                }
              }}
              className="w-14 rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-xs font-bold text-navy-900 focus:border-navy-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <label htmlFor="occ-range" className="text-xs font-medium text-slate-600">
              Ocupação
            </label>
            <input
              id="occ-range"
              type="range"
              min={30}
              max={100}
              step={5}
              value={Math.round(settings.occupancyRate * 100)}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  occupancyRate: Number(e.target.value) / 100,
                })
              }
              className="h-1.5 w-16 accent-navy-900"
            />
            <span className="w-9 text-right font-mono text-xs font-bold text-navy-900">
              {Math.round(settings.occupancyRate * 100)}%
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                discountPauses: !settings.discountPauses,
              })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              settings.discountPauses
                ? "border-navy-900 bg-navy-900 text-white"
                : "border-slate-200 bg-slate-50 text-slate-700"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Pausas 10-20-10: {settings.discountPauses ? "Descontadas" : "Bruto"}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                tmaMinutes: SEED_SETTINGS.tmaMinutes,
                discountPauses: SEED_SETTINGS.discountPauses,
                occupancyRate: SEED_SETTINGS.occupancyRate,
              })
            }
            title="Restaurar padrão"
            className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Faixa Central Telefônica — Dados Reais (≥10s) & Atalho de Otimização */}
      {telephonyData && telephonyData.kpis.totalCalls > 0 && (
        <section className="rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#171127] via-[#1f1635] to-[#171127] p-4 text-amber-50 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15 text-amber-300">
                <PhoneCall className="h-4 w-4" />
              </div>
              <div>
                <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-amber-100">
                  Pulso Real da Central Telefônica (TV Workdesk)
                  {workdeskLive && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Ao Vivo: {workdeskLive.live.telephony.waiting} fila ·{" "}
                      {workdeskLive.live.telephony.talking} falando ·{" "}
                      {workdeskLive.live.metrics.onlineCount} online
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-amber-200/75">
                  {workdeskLive
                    ? `Hoje (Workdesk): ${workdeskLive.live.telephony.answered} atend. / ${workdeskLive.live.telephony.abandoned} aband. · Captura automática Seg–Sex 07:00–23:59.`
                    : "Toda a capacidade, pausas e sugestões da escala são guiadas por esta curva real."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenOptimizer && (
                <button
                  type="button"
                  onClick={onOpenOptimizer}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-300 px-3.5 py-2 text-xs font-extrabold text-[#171127] shadow-sm transition hover:brightness-105"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Sugestões de Entradas &amp; Pausas
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateTab("telephony")}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300/35 bg-white/10 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-white/20"
              >
                Abrir Central →
              </button>
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">
                Demanda Real/Dia
              </span>
              <p className="mt-0.5 font-mono text-base font-extrabold text-white">
                {Math.round(telephonyData.kpis.avgWeekdayTotal)}{" "}
                <span className="text-[11px] font-normal text-amber-200/70">
                  ({Math.round(telephonyData.kpis.avgWeekdayAnswered)} atend.)
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">
                Abandono Real ≥10s
              </span>
              <p
                className={`mt-0.5 font-mono text-base font-extrabold ${
                  telephonyData.kpis.abandonRate >= 15
                    ? "text-rose-300"
                    : telephonyData.kpis.abandonRate >= 10
                      ? "text-amber-300"
                      : "text-emerald-300"
                }`}
              >
                {telephonyData.kpis.abandonRate.toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">
                TMA Real vs Meta
              </span>
              <p className="mt-0.5 font-mono text-base font-extrabold text-amber-200">
                {formatSecAsMmSs(telephonyData.kpis.avgTmaSec)}{" "}
                <span className="text-[11px] font-normal text-amber-200/70">
                  / {settings.tmaMinutes}:00
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/70">
                Ocupação Real Voz
              </span>
              <p className="mt-0.5 font-mono text-base font-extrabold text-emerald-300">
                {telephonyData.kpis.avgVoiceOccupancyPct.toFixed(1)}%
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 sm:col-span-1">
              <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-200">
                <Utensils className="h-3 w-3" />
                Almoço Ideal Gestão
              </span>
              <p className="mt-0.5 font-mono text-sm font-extrabold text-emerald-100">
                {optimizationPlan?.lunchSuggestion.best2hRange ?? "12:00 às 14:00"}
              </p>
              {optimizationPlan && (
                <p className="text-[10px] text-emerald-200/80">
                  Menor abandono ({optimizationPlan.lunchSuggestion.avgAbandonInWindow.toFixed(1)}%)
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 4 KPIs Essenciais: Hora · Dia · Semana · Mês */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Por Hora */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Ligações / Hora
            </span>
            <div className="rounded-xl bg-emerald-50 p-2 text-emerald-700">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-extrabold text-slate-900">
              {Math.round(avgCallsPerHour)}
            </span>
            <span className="text-xs font-medium text-slate-500">média/hora</span>
          </div>
          <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
            Pico no dia:{" "}
            <strong className="font-mono text-emerald-700">
              {Math.round(selectedDay.peakSlot.netCallsCapacity)} lig./h
            </strong>{" "}
            ({selectedDay.peakSlot.label})
          </p>
        </div>

        {/* 2. Capacidade no Dia */}
        <div className="rounded-2xl border border-navy-200 bg-white p-5 shadow-sm ring-1 ring-navy-100">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-navy-800">
              Capacidade no Dia
            </span>
            <div className="rounded-xl bg-navy-900 p-2 text-white">
              <Headphones className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-extrabold text-navy-900">
              {Math.round(selectedDay.totalNetCalls).toLocaleString("pt-BR")}
            </span>
            <span className="text-xs font-medium text-slate-500">lig./dia</span>
          </div>
          <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
            <strong>
              {selectedDay.shortLabel} {selectedDay.dayMonth}
            </strong>{" "}
            · {selectedDay.voiceScheduledCount} em voz
            {selectedDay.nonVoiceScheduledCount > 0
              ? ` (+${selectedDay.nonVoiceScheduledCount} gestão)`
              : ""}{" "}
            · {selectedDay.offCount} folgas/OFF
          </p>
        </div>

        {/* 3. Capacidade na Semana */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Capacidade / Semana
            </span>
            <div className="rounded-xl bg-blue-50 p-2 text-blue-700">
              <CalendarDays className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-extrabold text-slate-900">
              {Math.round(weekSummary.totalWeeklyNetCalls).toLocaleString("pt-BR")}
            </span>
            <span className="text-xs font-medium text-slate-500">lig./semana</span>
          </div>
          <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
            Seg–Sex:{" "}
            <strong className="font-mono text-slate-900">
              {Math.round(weekSummary.avgWeekdayNetCalls)}/dia
            </strong>{" "}
            · Sáb:{" "}
            <strong className="font-mono text-slate-900">
              {Math.round(weekSummary.saturdayNetCalls)}
            </strong>
          </p>
        </div>

        {/* 4. Capacidade no Mês */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Capacidade / Mês
            </span>
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-700">
              <Calendar className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-extrabold text-slate-900">
              {Math.round(monthlyEstimatedCalls).toLocaleString("pt-BR")}
            </span>
            <span className="text-xs font-medium text-slate-500">lig./mês</span>
          </div>
          <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
            Projeção: <strong>22 dias úteis</strong> + <strong>4 sábados</strong>
          </p>
        </div>
      </section>

      {/* Gráfico Principal Limpo: Ligações Comportadas por Hora */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex flex-wrap items-center gap-2 text-base font-bold text-slate-900">
              <BarChart3 className="h-4 w-4 text-navy-800" />
              Quantas Ligações Comporto por Hora — {selectedDay.fullLabel} (
              {selectedDay.dayMonth})
              {isSelectedToday && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                  Hoje
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500">
              Capacidade líquida real por faixa horária (07h às 19h). Passe o mouse para
              ver detalhes ou clique no dia para alternar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {weekSummary.days.map((d, idx) => {
              const isTodayBtn = d.date === todayIso;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setSelectedDayIdx(idx)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    idx === selectedDayIdx
                      ? "bg-navy-900 text-white shadow-sm"
                      : isTodayBtn
                        ? "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <span>
                    {d.shortLabel} {d.dayMonth}
                  </span>
                  {isTodayBtn && (
                    <span
                      className={`rounded px-1 text-[9px] font-bold uppercase ${
                        idx === selectedDayIdx
                          ? "bg-emerald-400/25 text-emerald-200"
                          : "bg-emerald-200/80 text-emerald-900"
                      }`}
                    >
                      Hoje
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Barras Hora a Hora */}
        <div className="mt-6 overflow-x-auto pb-1">
          <div className="min-w-[660px]">
            <div className="flex h-56 items-end gap-2 border-b border-slate-200 px-2 pb-1">
              {selectedDay.hourly.map((slot) => {
                const netPct = Math.min(100, (slot.netCallsCapacity / chartMaxCalls) * 100);
                const pausePct = Math.min(
                  100 - netPct,
                  (slot.pauseLossCalls / chartMaxCalls) * 100
                );
                const demandPct = Math.min(100, (slot.demandCalls / chartMaxCalls) * 100);
                const isDeficit = slot.demandCalls > 0 && slot.balanceCalls < -0.1;
                const realSlot = realHourlyMap.get(slot.hour);

                return (
                  <div
                    key={slot.hour}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end"
                  >
                    <div className="pointer-events-none absolute -top-2 z-20 hidden w-48 -translate-y-full rounded-xl bg-slate-900 p-2.5 text-[11px] text-white shadow-lg group-hover:block">
                      <p className="font-semibold text-slate-200">{slot.rangeLabel}</p>
                      <div className="mt-1 space-y-0.5 font-mono">
                        <p>Atendendo: {slot.attendingAtHalfHour} agentes</p>
                        <p className="text-sky-300">
                          Comporta: {slot.netCallsCapacity.toFixed(1)} lig.
                        </p>
                        <p>Meta: {slot.demandCalls} lig.</p>
                        {realSlot && realSlot.totalAvg > 0 && (
                          <p className="text-amber-300">
                            Central: {realSlot.totalAvg.toFixed(1)} lig. ({realSlot.abandonRate.toFixed(0)}% abd.)
                          </p>
                        )}
                        <p
                          className={
                            slot.balanceCalls >= 0 ? "text-emerald-300" : "text-rose-300"
                          }
                        >
                          Saldo: {slot.balanceCalls >= 0 ? "+" : ""}
                          {slot.balanceCalls.toFixed(1)} lig.
                        </p>
                      </div>
                    </div>

                    <span
                      className={`mb-1 font-mono text-xs font-extrabold ${
                        isDeficit ? "text-rose-600" : "text-navy-900"
                      }`}
                    >
                      {slot.netCallsCapacity > 0 ? Math.round(slot.netCallsCapacity) : "0"}
                    </span>

                    <div className="relative flex h-40 w-full max-w-[44px] flex-col justify-end rounded-t-lg bg-slate-100/70">
                      {slot.demandCalls > 0 && (
                        <div
                          style={{ bottom: `${demandPct}%` }}
                          className="absolute -left-1 -right-1 z-10 h-0.5 bg-amber-500"
                        >
                          <span className="absolute -right-0.5 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-500" />
                        </div>
                      )}

                      {settings.discountPauses && pausePct > 0 && (
                        <div
                          style={{ height: `${pausePct}%` }}
                          className="w-full rounded-t-md bg-sky-200/90"
                        />
                      )}

                      <div
                        style={{ height: `${netPct}%` }}
                        className={`w-full transition-all ${
                          settings.discountPauses && pausePct > 0 ? "" : "rounded-t-md"
                        } ${
                          isDeficit
                            ? "bg-rose-500 group-hover:bg-rose-600"
                            : "bg-navy-900 group-hover:bg-navy-800"
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex gap-2 px-2">
              {selectedDay.hourly.map((slot) => {
                const realSlot = realHourlyMap.get(slot.hour);
                const isHighAbd = Boolean(realSlot && realSlot.totalAvg >= 3 && realSlot.abandonRate >= 17);
                return (
                  <div key={slot.hour} className="flex flex-1 flex-col items-center">
                    <span className="font-mono text-xs font-bold text-slate-700">
                      {slot.label}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {slot.attendingAtHalfHour} ag.
                    </span>
                    {realSlot && realSlot.totalAvg >= 3 && (
                      <span
                        title="Taxa real de abandono na Central (≥10s) nesta faixa"
                        className={`mt-0.5 rounded px-1 font-mono text-[9px] font-bold ${
                          isHighAbd
                            ? "bg-rose-100 text-rose-700"
                            : realSlot.abandonRate < 7
                              ? "bg-emerald-50 text-emerald-700"
                              : "text-slate-400"
                        }`}
                      >
                        {realSlot.abandonRate.toFixed(0)}% abd
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Rodapé do Gráfico */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-navy-900" /> Capacidade líquida
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-rose-500" /> Abaixo da meta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-sky-200" /> Pausas 10-20-10
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1 w-4 rounded bg-amber-500" /> Meta/hora
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              onSelectHourlyDay(selectedDayIdx);
              onNavigateTab("hourly");
            }}
            className="font-semibold text-navy-800 hover:underline"
          >
            Abrir Gantt &amp; editar metas →
          </button>
        </div>
      </section>

      {/* Atalhos Rápidos de Gestão (1 linha compacta, sem poluição) */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <button
          type="button"
          onClick={() => onNavigateTab("telephony")}
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-left text-xs shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50"
        >
          <span className="flex items-center gap-2 font-bold text-emerald-900">
            <PhoneCall className="h-4 w-4 text-emerald-700" />
            Telefonia Real
          </span>
          <span className="font-mono font-bold text-emerald-700">→</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab("vacations")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs shadow-sm transition hover:border-sky-300 hover:bg-sky-50/40"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-700">
            <Palmtree className="h-4 w-4 text-sky-600" />
            Férias
          </span>
          <span className="font-mono font-bold text-sky-700">{activeVacations}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("absences")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs shadow-sm transition hover:border-rose-300 hover:bg-rose-50/40"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-700">
            <UserMinus className="h-4 w-4 text-rose-600" />
            OFF Hoje
          </span>
          <span className="font-mono font-bold text-rose-600">{offTodayCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("people")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs shadow-sm transition hover:border-amber-300 hover:bg-amber-50/40"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-700">
            <GraduationCap className="h-4 w-4 text-amber-600" />
            Treinamentos
          </span>
          <span className="font-mono font-bold text-amber-700">{pendingTrainings}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("announcements")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs shadow-sm transition hover:border-navy-300 hover:bg-navy-50/40"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-700">
            <Megaphone className="h-4 w-4 text-navy-800" />
            Avisos
          </span>
          <span className="font-mono font-bold text-navy-900">
            {announcements.length}
          </span>
        </button>
      </section>
    </div>
  );
}
