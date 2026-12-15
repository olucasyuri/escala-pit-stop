"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Headphones,
  Megaphone,
  Pin,
  RotateCcw,
  ShieldCheck,
  Sliders,
  TrendingUp,
  UserMinus,
  Users,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  OPERATING_HOURS,
  addDays,
  computeControlDeskMonthSummary,
  daysBetweenInclusive,
  formatBrDate,
  formatDayMonth,
  getAbsencePhase,
  getTodayIso,
  type DayCapacityReport,
  type WeekAnalyticsSummary,
} from "@/lib/scheduleEngine";
import type {
  AnalyticsSettings,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  EmployeeNote,
  TeamAbsence,
  TeamAnnouncement,
} from "@/types/schedule";
import { SEED_SETTINGS } from "@/lib/seedData";

export type AppSectionId =
  | "overview"
  | "callcenter"
  | "hourly"
  | "controldesk"
  | "absences"
  | "announcements"
  | "people";

interface OverviewAnalyticsTabProps {
  weekSummary: WeekAnalyticsSummary;
  settings: AnalyticsSettings;
  controlDeskMembers: ControlDeskMember[];
  controlDeskShifts: ControlDeskSaturdayShift[];
  absences: TeamAbsence[];
  announcements: TeamAnnouncement[];
  notes: EmployeeNote[];
  onChangeSettings: (next: AnalyticsSettings) => void;
  onNavigateTab: (tab: AppSectionId) => void;
  onSelectHourlyDay: (dayIndex: number) => void;
}

export function OverviewAnalyticsTab({
  weekSummary,
  settings,
  controlDeskMembers,
  controlDeskShifts,
  absences,
  announcements,
  notes,
  onChangeSettings,
  onNavigateTab,
  onSelectHourlyDay,
}: OverviewAnalyticsTabProps) {
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);
  const todayIso = useMemo(() => getTodayIso(), []);

  const pinnedAnnouncements = useMemo(() => {
    const pinned = announcements.filter((a) => a.pinned);
    return (pinned.length > 0 ? pinned : announcements).slice(0, 2);
  }, [announcements]);

  const activeOrUpcomingAbsences = useMemo(() => {
    return absences
      .map((ab) => ({
        ...ab,
        phase: getAbsencePhase(ab, todayIso),
        totalDays: daysBetweenInclusive(ab.startDate, ab.endDate),
        returnDate: addDays(ab.endDate, 1),
      }))
      .filter((a) => a.phase === "ativo" || a.phase === "programado")
      .sort((a, b) => {
        if (a.phase !== b.phase) return a.phase === "ativo" ? -1 : 1;
        return a.startDate.localeCompare(b.startDate);
      });
  }, [absences, todayIso]);

  const activeOffTodayCount = activeOrUpcomingAbsences.filter(
    (a) => a.phase === "ativo"
  ).length;

  const selectedDay: DayCapacityReport =
    weekSummary.days[selectedDayIdx] ?? weekSummary.days[0];

  // Control Desk: cobertura na semana atual (mapeando folgas compensatórias e sábado)
  const activeCdMembers = useMemo(
    () => controlDeskMembers.filter((m) => m.active),
    [controlDeskMembers]
  );

  const cdDecSummary = useMemo(
    () => computeControlDeskMonthSummary(controlDeskMembers, controlDeskShifts, 2026, 12),
    [controlDeskMembers, controlDeskShifts]
  );

  const cdJanSummary = useMemo(
    () => computeControlDeskMonthSummary(controlDeskMembers, controlDeskShifts, 2027, 1),
    [controlDeskMembers, controlDeskShifts]
  );

  // Para cada dia da semana exibida, calcula quantos do Control Desk estão presentes
  const cdCoverageByWeekDay = useMemo(() => {
    return weekSummary.days.map((day) => {
      if (day.isSaturday) {
        const working = activeCdMembers.filter((m) =>
          controlDeskShifts.some(
            (s) => s.memberId === m.id && s.saturdayDate === day.date && s.works
          )
        );
        return {
          date: day.date,
          presentCount: working.length,
          presentNames: working.map((m) => m.name),
          offNames: activeCdMembers
            .filter((m) => !working.some((w) => w.id === m.id))
            .map((m) => m.name),
          isSaturday: true,
        };
      }

      const compOffMembers = activeCdMembers.filter((m) =>
        controlDeskShifts.some(
          (s) => s.memberId === m.id && s.works && s.compOffDate === day.date
        )
      );
      const present = activeCdMembers.filter(
        (m) => !compOffMembers.some((off) => off.id === m.id)
      );
      return {
        date: day.date,
        presentCount: present.length,
        presentNames: present.map((m) => m.name),
        offNames: compOffMembers.map((m) => m.name),
        isSaturday: false,
      };
    });
  }, [weekSummary.days, activeCdMembers, controlDeskShifts]);

  // Maior valor no gráfico de barras para escala proporcional
  const chartMaxCalls = useMemo(() => {
    let maxVal = 10;
    for (const slot of selectedDay.hourly) {
      maxVal = Math.max(maxVal, slot.grossCallsCapacity, slot.demandCalls);
    }
    return Math.ceil(maxVal / 10) * 10;
  }, [selectedDay]);

  // Máximo global do heatmap
  const heatmapMaxCalls = useMemo(() => {
    let maxVal = 1;
    for (const d of weekSummary.days) {
      for (const h of d.hourly) {
        if (h.netCallsCapacity > maxVal) maxVal = h.netCallsCapacity;
      }
    }
    return maxVal;
  }, [weekSummary.days]);

  const callsPerAgentHour = 60 / Math.max(1, settings.tmaMinutes);
  const callsPerAgentDay7h12 =
    ((432 - (settings.discountPauses ? 40 : 0)) * settings.occupancyRate) /
    Math.max(1, settings.tmaMinutes);

  const totalStaff = weekSummary.activeAgentsCount + activeCdMembers.length;

  return (
    <div className="space-y-6">
      {/* Faixa de Comando da Gestão: Avisos Fixados + Quem está OFF */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Mural de Avisos Fixados */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy-900">
                <Megaphone className="h-4 w-4 text-navy-800" />
                Avisos &amp; Comunicados da Gestão
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab("announcements")}
                className="text-xs font-semibold text-navy-800 hover:underline"
              >
                Abrir Mural ({announcements.length}) →
              </button>
            </div>

            {pinnedAnnouncements.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                Nenhum aviso publicado ainda. Clique em &ldquo;Abrir Mural&rdquo; para
                criar um comunicado para a equipe.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {pinnedAnnouncements.map((ann) => (
                  <div
                    key={ann.id}
                    className={`rounded-xl border border-slate-200 border-l-4 bg-slate-50/70 p-3 ${
                      ann.priority === "alta"
                        ? "border-l-rose-500"
                        : ann.priority === "media"
                          ? "border-l-amber-500"
                          : "border-l-navy-800"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      {ann.pinned && <Pin className="h-3 w-3 text-navy-700" />}
                      <p className="text-xs font-bold text-slate-900">{ann.title}</p>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                      {ann.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
            <span>
              Notas da equipe registradas:{" "}
              <strong className="font-mono text-slate-800">{notes.length}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab("people")}
              className="font-semibold text-navy-800 hover:underline"
            >
              Ver Dossiê &amp; Notas →
            </button>
          </div>
        </div>

        {/* Quem está OFF Agora & Próximos */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                <UserMinus className="h-4 w-4 text-rose-600" />
                Quem está OFF
                {activeOffTodayCount > 0 && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-700">
                    {activeOffTodayCount} hoje
                  </span>
                )}
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab("absences")}
                className="text-xs font-semibold text-rose-700 hover:underline"
              >
                Gerenciar OFF →
              </button>
            </div>

            {activeOrUpcomingAbsences.length === 0 ? (
              <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-bold">Equipe 100% ativa!</p>
                  <p className="text-[11px] text-emerald-800">
                    Ninguém OFF hoje ou programado. Use &ldquo;Gerenciar OFF&rdquo; para
                    lançar férias, atestados ou folgas extras.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                {activeOrUpcomingAbsences.slice(0, 3).map((ab) => {
                  const meta = ABSENCE_REASON_META[ab.reasonType];
                  return (
                    <div
                      key={ab.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-bold text-slate-900">
                            {ab.personName}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500">
                          {ab.phase === "ativo"
                            ? `OFF hoje · volta ${formatDayMonth(ab.returnDate)}`
                            : `Inicia ${formatDayMonth(ab.startDate)}`}
                          {ab.reasonDetail ? ` · ${ab.reasonDetail}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-white px-2 py-1 font-mono text-[11px] font-extrabold text-navy-900 ring-1 ring-slate-200">
                        {ab.totalDays}d
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
            Ausências ativas descontam automaticamente da capacidade TMA.
          </div>
        </div>
      </section>

      {/* Barra de Simulação Operacional em Tempo Real */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Parâmetros de Capacidade &amp; Simulador (What-If)
              </h2>
              <p className="text-xs text-slate-500">
                1 agente em hora cheia ={" "}
                <span className="font-mono font-semibold text-navy-900">
                  {callsPerAgentHour.toFixed(1)} lig./h
                </span>{" "}
                · Jornada 07:12{" "}
                {settings.discountPauses ? "(desc. pausas 10-20-10)" : "(bruta)"} ={" "}
                <span className="font-mono font-semibold text-navy-900">
                  {callsPerAgentDay7h12.toFixed(1)} lig./dia
                </span>{" "}
                por operador
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* TMA */}
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <label
                htmlFor="tma-input"
                className="text-xs font-medium text-slate-600"
              >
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
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono text-sm font-semibold text-navy-900 focus:border-navy-700 focus:outline-none"
              />
            </div>

            {/* Ocupação */}
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <label
                htmlFor="occ-range"
                className="text-xs font-medium text-slate-600"
              >
                Ocupação
              </label>
              <input
                id="occ-range"
                type="range"
                min={65}
                max={100}
                step={5}
                value={Math.round(settings.occupancyRate * 100)}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    occupancyRate: Number(e.target.value) / 100,
                  })
                }
                className="h-1.5 w-20 accent-navy-900"
              />
              <span className="w-10 text-right font-mono text-xs font-semibold text-navy-900">
                {Math.round(settings.occupancyRate * 100)}%
              </span>
            </div>

            {/* Toggle Pausas 10-20-10 */}
            <button
              type="button"
              onClick={() =>
                onChangeSettings({
                  ...settings,
                  discountPauses: !settings.discountPauses,
                })
              }
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                settings.discountPauses
                  ? "border-navy-900 bg-navy-900 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Pausas 10-20-10: {settings.discountPauses ? "Descontadas" : "Ignoradas"}
            </button>

            <button
              type="button"
              title="Restaurar TMA 10 min, 100% e pausas descontadas"
              onClick={() =>
                onChangeSettings({
                  ...settings,
                  tmaMinutes: SEED_SETTINGS.tmaMinutes,
                  discountPauses: SEED_SETTINGS.discountPauses,
                  occupancyRate: SEED_SETTINGS.occupancyRate,
                })
              }
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Padrão
            </button>
          </div>
        </div>
      </section>

      {/* Cards Executivos (KPIs) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Capacidade Semanal & Diária */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Capacidade Líquida
            </span>
            <div className="rounded-lg bg-navy-50 p-2 text-navy-800">
              <Headphones className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900">
              {Math.round(weekSummary.totalWeeklyNetCalls).toLocaleString("pt-BR")}
            </span>
            <span className="text-xs font-medium text-slate-500">lig./semana</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span>
              Seg–Sex:{" "}
              <strong className="font-mono text-slate-900">
                {Math.round(weekSummary.avgWeekdayNetCalls)}/dia
              </strong>
            </span>
            <span>
              Sáb:{" "}
              <strong className="font-mono text-slate-900">
                {Math.round(weekSummary.saturdayNetCalls)}
              </strong>
            </span>
          </div>
          {settings.discountPauses && (
            <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
              Impacto pausas 10-20-10:{" "}
              <span className="font-mono font-medium text-amber-700">
                −{Math.round(weekSummary.totalWeeklyPauseLossCalls)} lig./sem
              </span>{" "}
              (bruto: {Math.round(weekSummary.totalWeeklyGrossCalls)})
            </p>
          )}
        </div>

        {/* KPI 2: Pico por Hora */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pico de Atendimento
            </span>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900">
              {weekSummary.peakHourlyCalls.calls.toFixed(0)}
            </span>
            <span className="text-xs font-medium text-slate-500">ligações/hora</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Melhor janela:{" "}
            <strong className="text-slate-900">
              {weekSummary.peakHourlyCalls.dayLabel} às {weekSummary.peakHourlyCalls.hourLabel}
            </strong>{" "}
            ({weekSummary.peakHourlyCalls.agents} atendendo)
          </p>
          <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
            {weekSummary.deficitHoursCount === 0 ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Nenhuma faixa horária abaixo da meta
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-rose-600">
                <AlertTriangle className="h-3.5 w-3.5" />
                {weekSummary.deficitHoursCount} faixa(s) na semana abaixo da meta
              </span>
            )}
          </p>
        </div>

        {/* KPI 3: Equipe & Aderência 5x2 */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Aderência Escala 5×2
            </span>
            <div className="rounded-lg bg-blue-50 p-2 text-blue-700">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900">
              {weekSummary.compliant5x2Count}/{weekSummary.activeAgentsCount}
            </span>
            <span className="text-xs font-medium text-slate-500">no Call Center</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Setor total:{" "}
            <strong className="text-slate-900">{totalStaff} pessoas</strong> (
            {weekSummary.activeAgentsCount} Tele + {activeCdMembers.length} Control Desk)
          </p>
          <button
            type="button"
            onClick={() => onNavigateTab("callcenter")}
            className="mt-2 inline-flex items-center gap-1 border-t border-slate-100 pt-2 text-[11px] font-semibold text-navy-800 hover:underline"
          >
            Abrir grade semanal 5×2 →
          </button>
        </div>

        {/* KPI 4: Control Desk Sábados & Folgas */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Control Desk (5×2)
            </span>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-700">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900">
              {cdDecSummary.totalSaturdaysScheduled + cdJanSummary.totalSaturdaysScheduled}
            </span>
            <span className="text-xs font-medium text-slate-500">
              sábados (Dez/26 + Jan/27)
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Cada sábado (08h–18h) gera{" "}
            <strong className="text-slate-900">1 folga compensatória</strong> na semana.
          </p>
          <button
            type="button"
            onClick={() => onNavigateTab("controldesk")}
            className="mt-2 inline-flex items-center gap-1 border-t border-slate-100 pt-2 text-[11px] font-semibold text-indigo-700 hover:underline"
          >
            Gerenciar sábados e folgas →
          </button>
        </div>
      </section>

      {/* Gráfico Principal: Capacidade vs Demanda Hora a Hora */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <BarChart3 className="h-4 w-4 text-navy-800" />
              Capacidade de Ligações por Hora vs Meta ({selectedDay.fullLabel} —{" "}
              {selectedDay.dayMonth})
            </h3>
            <p className="text-xs text-slate-500">
              Barras em azul marinho = capacidade líquida real · Topo claro = parcela
              absorvida pelas pausas 10-20-10 · Marcador âmbar = demanda/meta configurada
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {weekSummary.days.map((d, idx) => (
              <button
                key={d.date}
                type="button"
                onClick={() => setSelectedDayIdx(idx)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  idx === selectedDayIdx
                    ? "bg-navy-900 text-white shadow-sm"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {d.shortLabel} {d.dayMonth}
              </button>
            ))}
          </div>
        </div>

        {/* Resumo do dia selecionado */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-5">
          <div>
            <span className="text-[11px] text-slate-500">Escalados Tele</span>
            <p className="font-mono text-base font-bold text-slate-900">
              {selectedDay.scheduledCount} agentes
            </p>
          </div>
          <div>
            <span className="text-[11px] text-slate-500">Cap. Líquida Dia</span>
            <p className="font-mono text-base font-bold text-navy-900">
              {selectedDay.totalNetCalls.toFixed(0)} lig.
            </p>
          </div>
          <div>
            <span className="text-[11px] text-slate-500">Meta do Dia</span>
            <p className="font-mono text-base font-bold text-slate-700">
              {selectedDay.totalDemandCalls.toFixed(0)} lig.
            </p>
          </div>
          <div>
            <span className="text-[11px] text-slate-500">Saldo do Dia</span>
            <p
              className={`font-mono text-base font-bold ${
                selectedDay.totalBalanceCalls >= 0 ? "text-emerald-600" : "text-rose-600"
              }`}
            >
              {selectedDay.totalBalanceCalls >= 0 ? "+" : ""}
              {selectedDay.totalBalanceCalls.toFixed(0)} lig.
            </p>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                onSelectHourlyDay(selectedDayIdx);
                onNavigateTab("hourly");
              }}
              className="rounded-lg border border-navy-200 bg-white px-3 py-1.5 text-xs font-semibold text-navy-800 transition hover:bg-navy-50"
            >
              Ver Gantt do dia →
            </button>
          </div>
        </div>

        {/* Gráfico de Barras Interativo */}
        <div className="mt-6 overflow-x-auto pb-2">
          <div className="min-w-[660px]">
            <div className="flex h-60 items-end gap-2 border-b border-slate-200 px-2 pb-1">
              {selectedDay.hourly.map((slot) => {
                const netPct = Math.min(100, (slot.netCallsCapacity / chartMaxCalls) * 100);
                const pausePct = Math.min(
                  100 - netPct,
                  (slot.pauseLossCalls / chartMaxCalls) * 100
                );
                const demandPct = Math.min(100, (slot.demandCalls / chartMaxCalls) * 100);
                const isDeficit = slot.demandCalls > 0 && slot.balanceCalls < -0.1;

                return (
                  <div
                    key={slot.hour}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end"
                  >
                    {/* Tooltip on hover */}
                    <div className="pointer-events-none absolute -top-2 z-20 hidden w-44 -translate-y-full rounded-xl bg-slate-900 p-2.5 text-[11px] text-white shadow-lg group-hover:block">
                      <p className="font-semibold text-slate-200">{slot.rangeLabel}</p>
                      <div className="mt-1 space-y-0.5 font-mono">
                        <p>No turno (hh:30): {slot.agentsAtHalfHour}</p>
                        <p>Atendendo: {slot.attendingAtHalfHour}</p>
                        <p className="text-sky-300">
                          Cap. líquida: {slot.netCallsCapacity.toFixed(1)} lig.
                        </p>
                        {settings.discountPauses && (
                          <p className="text-amber-300">
                            Pausas: −{slot.pauseLossCalls.toFixed(1)} lig.
                          </p>
                        )}
                        <p>Meta: {slot.demandCalls} lig.</p>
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

                    {/* Valor no topo */}
                    <span
                      className={`mb-1 font-mono text-[11px] font-bold ${
                        isDeficit ? "text-rose-600" : "text-slate-700"
                      }`}
                    >
                      {slot.netCallsCapacity > 0 ? slot.netCallsCapacity.toFixed(0) : "0"}
                    </span>

                    {/* Container da coluna */}
                    <div className="relative flex h-44 w-full max-w-[42px] flex-col justify-end rounded-t-lg bg-slate-100/70">
                      {/* Linha de meta/demanda */}
                      {slot.demandCalls > 0 && (
                        <div
                          style={{ bottom: `${demandPct}%` }}
                          className="absolute -left-1 -right-1 z-10 h-0.5 bg-amber-500 shadow-sm"
                        >
                          <span className="absolute -right-0.5 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-500" />
                        </div>
                      )}

                      {/* Parcela de pausas 10-20-10 */}
                      {settings.discountPauses && pausePct > 0 && (
                        <div
                          style={{ height: `${pausePct}%` }}
                          className="w-full rounded-t-md bg-sky-200/90 transition-all"
                        />
                      )}

                      {/* Capacidade Líquida */}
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

            {/* Rótulos do eixo X + badge sobra/falta */}
            <div className="mt-2 flex gap-2 px-2">
              {selectedDay.hourly.map((slot) => {
                const isDeficit = slot.demandCalls > 0 && slot.balanceCalls < -0.1;
                return (
                  <div key={slot.hour} className="flex flex-1 flex-col items-center">
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      {slot.label}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {slot.attendingAtHalfHour} ag.
                    </span>
                    {slot.demandCalls > 0 ? (
                      <span
                        className={`mt-0.5 rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
                          isDeficit
                            ? "bg-rose-50 text-rose-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {slot.balanceCalls >= 0 ? "+" : ""}
                        {slot.balanceCalls.toFixed(0)}
                      </span>
                    ) : (
                      <span className="mt-0.5 text-[10px] text-slate-300">—</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Legenda */}
        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-navy-900" /> Cap. líquida (atendendo meta)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-rose-500" /> Cap. abaixo da meta (déficit)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-sky-200" /> Pausas 10-20-10 descontadas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-4 rounded bg-amber-500" /> Meta/Demanda por hora
          </span>
        </div>
      </section>

      {/* Heatmap Semanal + Visão Integrada do Setor (Call Center + Control Desk) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Heatmap Hora x Dia da Semana */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Mapa de Calor — Ligações Comportadas por Hora
              </h3>
              <p className="text-xs text-slate-500">
                Visão panorâmica Seg–Sáb (07h às 19h). Células com borda vermelha indicam
                faixa abaixo da meta.
              </p>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-separate border-spacing-1 text-center text-xs">
              <thead>
                <tr>
                  <th className="w-16 py-1 text-left font-semibold text-slate-500">Hora</th>
                  {weekSummary.days.map((d) => (
                    <th key={d.date} className="py-1 font-semibold text-slate-700">
                      <div>{d.shortLabel}</div>
                      <div className="text-[10px] font-normal text-slate-400">
                        {d.dayMonth}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {OPERATING_HOURS.map((hour, hIdx) => (
                  <tr key={hour}>
                    <td className="py-1 text-left font-mono text-[11px] font-semibold text-slate-600">
                      {String(hour).padStart(2, "0")}:00
                    </td>
                    {weekSummary.days.map((d) => {
                      const slot = d.hourly[hIdx];
                      const ratio = slot.netCallsCapacity / heatmapMaxCalls;
                      const isDeficit = slot.demandCalls > 0 && slot.balanceCalls < -0.1;

                      let bgClass = "bg-slate-50 text-slate-400";
                      if (slot.netCallsCapacity > 0) {
                        if (ratio >= 0.78) bgClass = "bg-navy-900 text-white";
                        else if (ratio >= 0.55) bgClass = "bg-navy-700 text-white";
                        else if (ratio >= 0.35) bgClass = "bg-navy-200 text-navy-950";
                        else bgClass = "bg-navy-50 text-navy-800";
                      }

                      return (
                        <td key={`${d.date}-${hour}`} className="p-0">
                          <div
                            title={`${d.shortLabel} ${slot.rangeLabel}: ${slot.netCallsCapacity.toFixed(1)} lig. (meta: ${slot.demandCalls} | agentes: ${slot.attendingAtHalfHour})`}
                            className={`rounded-md py-1.5 font-mono text-[11px] font-semibold transition ${bgClass} ${
                              isDeficit ? "ring-2 ring-inset ring-rose-500" : ""
                            }`}
                          >
                            {slot.netCallsCapacity > 0
                              ? slot.netCallsCapacity.toFixed(0)
                              : "—"}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Visão Integrada Call Center + Control Desk na Semana */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <CalendarCheck2 className="h-4 w-4 text-indigo-700" />
                Presença Integrada do Setor
              </h3>
              <p className="text-xs text-slate-500">
                Call Center (07:12) + Control Desk (08h–18h) dia a dia na semana
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {weekSummary.days.map((day, idx) => {
              const cd = cdCoverageByWeekDay[idx];
              const totalSectorPresent = day.scheduledCount + cd.presentCount;

              return (
                <div
                  key={day.date}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                          day.isSaturday
                            ? "bg-indigo-100 text-indigo-800"
                            : "bg-navy-900 text-white"
                        }`}
                      >
                        {day.shortLabel} {day.dayMonth}
                      </span>
                      <span className="text-xs font-semibold text-slate-700">
                        {totalSectorPresent} no setor
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold text-navy-900">
                      {day.totalNetCalls.toFixed(0)} lig./dia
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>
                      Tele: <strong>{day.scheduledCount}</strong> escalados ·{" "}
                      {day.offCount} folgas
                    </span>
                    <span>
                      Control Desk:{" "}
                      <strong
                        className={
                          cd.presentCount === 0 ? "text-rose-600" : "text-indigo-700"
                        }
                      >
                        {cd.presentCount}/{activeCdMembers.length}
                      </strong>{" "}
                      {cd.isSaturday
                        ? cd.presentNames.length > 0
                          ? `(${cd.presentNames.join(", ")})`
                          : "(sem plantão!)"
                        : cd.offNames.length > 0
                          ? `(folga comp.: ${cd.offNames.join(", ")})`
                          : "(time completo)"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Próximas Folgas Compensatórias Control Desk */}
          <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wide text-indigo-900">
              Folgas Compensatórias Control Desk (Dez/26 e Jan/27)
            </h4>
            <div className="mt-2 space-y-1.5 text-xs text-indigo-950">
              {controlDeskShifts
                .filter((s) => s.works && s.compOffDate)
                .sort((a, b) => (a.compOffDate || "").localeCompare(b.compOffDate || ""))
                .slice(0, 6)
                .map((s) => {
                  const member = controlDeskMembers.find((m) => m.id === s.memberId);
                  return (
                    <div
                      key={s.id}
                      className="flex items-center justify-between border-b border-indigo-100/80 pb-1 last:border-b-0 last:pb-0"
                    >
                      <span className="font-medium">{member?.name || s.memberId}</span>
                      <span className="font-mono text-[11px] text-indigo-800">
                        Sáb {formatDayMonth(s.saturdayDate)} → Folga{" "}
                        <strong>{s.compOffDate ? formatBrDate(s.compOffDate) : "-"}</strong>
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
