"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Calendar,
  Fingerprint,
  Loader2,
  RefreshCw,
  Save,
  Settings2,
  X,
} from "lucide-react";
import {
  formatSignedMinutes,
  formatUnsignedMinutes,
  type RhidDetailResponse,
} from "@/types/rhid";
import {
  PEV_REGIONS,
  type PevPointAuditFlag,
  type PevPointAuditRow,
  type PevPointDashboardResponse,
  type PevRhidMode,
} from "@/types/pev";

interface PevRhidTabProps {
  isAdmin: boolean;
  onToast?: (msg: string) => void;
}

const FLAG_STYLES: Record<PevPointAuditFlag, string> = {
  no_activity_after_punch: "border-rose-300 bg-rose-100 text-rose-900",
  slow_start: "border-rose-300 bg-rose-100 text-rose-900",
  idle_between_ocs: "border-amber-300 bg-amber-100 text-amber-900",
  presencial_start: "border-sky-300 bg-sky-100 text-sky-900",
  no_punch: "border-slate-300 bg-slate-100 text-slate-700",
  ok: "border-emerald-300 bg-emerald-100 text-emerald-900",
  rhid_pending: "border-amber-200 bg-amber-50 text-amber-800",
  off: "border-purple-300 bg-purple-100 text-purple-900",
};

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

export function PevRhidTab({ isAdmin, onToast }: PevRhidTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [selectedRegion, setSelectedRegion] = useState("all");
  const [data, setData] = useState<PevPointDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Painel de configuração RHiD PEV
  const [showConfig, setShowConfig] = useState(false);
  const [rhidMode, setRhidMode] = useState<PevRhidMode>("same_env");
  const [rhidEmail, setRhidEmail] = useState("");
  const [rhidPassword, setRhidPassword] = useState("");
  const [firstResponseGapMin, setFirstResponseGapMin] = useState(30);
  const [idleGapBetweenOcsMin, setIdleGapBetweenOcsMin] = useState(60);
  const [discordNotifyEnabled, setDiscordNotifyEnabled] = useState(true);
  const [notifyVacationDay1, setNotifyVacationDay1] = useState(true);
  const [notifyDayoffDaily, setNotifyDayoffDaily] = useState(true);
  const [notifyPointGapAlert, setNotifyPointGapAlert] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [checkingGaps, setCheckingGaps] = useState(false);

  // Espelho 15 dias
  const [detailTarget, setDetailTarget] = useState<PevPointAuditRow | null>(null);
  const [detailData, setDetailData] = useState<RhidDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          date: selectedDate,
          region: selectedRegion,
          t: String(Date.now()),
        });
        if (forceRefresh) qs.set("refresh", "1");
        const res = await fetch(`/api/pev/rhid?${qs.toString()}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as PevPointDashboardResponse & {
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setData(json);
        if (json.config) {
          setRhidMode(json.config.rhidMode);
          setFirstResponseGapMin(json.config.firstResponseGapMin);
          setIdleGapBetweenOcsMin(json.config.idleGapBetweenOcsMin);
          setDiscordNotifyEnabled(json.config.discordNotifyEnabled);
          setNotifyVacationDay1(json.config.notifyVacationDay1);
          setNotifyDayoffDaily(json.config.notifyDayoffDaily);
          setNotifyPointGapAlert(json.config.notifyPointGapAlert);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Erro ao carregar Ponto & Auditoria PEV."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDate, selectedRegion]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const res = await fetch("/api/pev/rhid", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rhidMode,
          rhidEmail: rhidEmail.trim() || undefined,
          rhidPassword: rhidPassword.trim() || undefined,
          firstResponseGapMin,
          idleGapBetweenOcsMin,
          discordNotifyEnabled,
          notifyVacationDay1,
          notifyDayoffDaily,
          notifyPointGapAlert,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setRhidPassword("");
      onToast?.("✅ Configuração RHiD PEV salva!");
      setShowConfig(false);
      await loadData(true);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCheckGapsNow = async () => {
    setCheckingGaps(true);
    try {
      const res = await fetch("/api/pev/rhid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check_point_gaps_now",
          dateIso: selectedDate,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: { sentCount?: number; flaggedCount?: number; error?: string | null };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (json.result?.error && (json.result?.sentCount ?? 0) === 0) {
        onToast?.(`⚠️ ${json.result.error}`);
      } else {
        onToast?.(
          `Auditoria concluída: ${json.result?.flaggedCount ?? 0} alerta(s) · ${json.result?.sentCount ?? 0} enviado(s) no Discord!`
        );
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Erro na auditoria.");
    } finally {
      setCheckingGaps(false);
    }
  };

  const openDetail = async (row: PevPointAuditRow) => {
    if (!row.rhidPersonId) return;
    setDetailTarget(row);
    setDetailData(null);
    setDetailLoading(true);
    try {
      const res = await fetch(
        `/api/pev/rhid?mode=detail&personId=${row.rhidPersonId}&personName=${encodeURIComponent(row.rhidPersonName || row.name)}&endDate=${selectedDate}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as RhidDetailResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setDetailData(json);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : "Erro ao abrir espelho 15 dias."
      );
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <section className="rounded-2xl border border-indigo-300/60 bg-gradient-to-r from-[#131d38] via-[#1c1a3a] to-[#0b2a2d] px-4 py-4 text-white shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-indigo-300/40 bg-indigo-500/20 text-indigo-200">
              <Fingerprint className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">
                Ponto &amp; Auditoria PEV — RHiD × 1ª Resposta na Agenda
              </h2>
              <p className="mt-0.5 text-xs text-indigo-100/80">
                Controle pedido por Zenaide: detecta quando o colaborador bate o ponto (ex.: 08:00) e demora mais que{" "}
                <strong>{data?.config.firstResponseGapMin ?? firstResponseGapMin} min</strong> para iniciar o 1º atendimento na Agenda.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-xs">
              <Calendar className="h-3.5 w-3.5 text-indigo-200" />
              <input
                type="date"
                value={selectedDate}
                max={todayIso}
                onChange={(e) => setSelectedDate(e.target.value || todayIso)}
                className="bg-transparent font-mono text-[11px] font-bold text-white focus:outline-none [color-scheme:dark]"
              />
            </div>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowConfig((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Configurar Ponto PEV
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                disabled={checkingGaps}
                onClick={() => void handleCheckGapsNow()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-rose-400 disabled:opacity-60"
              >
                {checkingGaps ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BellRing className="h-3.5 w-3.5" />
                )}
                Checar Gaps Agora
              </button>
            )}

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void loadData(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-500 px-2.5 py-1.5 text-[11px] font-extrabold text-[#062224] hover:bg-teal-400 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Atualizar
            </button>
          </div>
        </div>
      </section>

      {/* Banner de status da conexão RHiD PEV */}
      {data && data.connectionStatus !== "connected" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>Ponto RHiD PEV pronto para ativar:</strong> {data.connectionMessage}
            </span>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowConfig(true)}
              className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-500"
            >
              Informar Credenciais RHiD PEV
            </button>
          )}
        </div>
      )}

      {/* Painel de Configuração RHiD PEV */}
      {showConfig && isAdmin && (
        <section className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 shadow-sm text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-indigo-950">
              Conexão RHiD &amp; Alertas Discord do PEV
            </h3>
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="rounded p-1 hover:bg-indigo-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                Origem do Ponto (RHiD)
              </label>
              <select
                value={rhidMode}
                onChange={(e) => setRhidMode(e.target.value as PevRhidMode)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-bold"
              >
                <option value="same_env">Usar mesmo RHiD da Matriz</option>
                <option value="dedicated">Credenciais dedicadas do PEV</option>
                <option value="disabled">Aguardando acesso (desativado)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                Tolerância Ponto → 1ª OC (min)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={firstResponseGapMin}
                onChange={(e) => setFirstResponseGapMin(Number(e.target.value) || 30)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                Alerta Gap entre OCs (min)
              </label>
              <input
                type="number"
                min={15}
                max={360}
                value={idleGapBetweenOcsMin}
                onChange={(e) => setIdleGapBetweenOcsMin(Number(e.target.value) || 60)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono"
              />
            </div>
          </div>

          {rhidMode === "dedicated" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  E-mail RHiD PEV{" "}
                  {data?.config.emailHint && (
                    <span className="font-mono text-[10px] text-emerald-700">
                      (salvo: {data.config.emailHint})
                    </span>
                  )}
                </label>
                <input
                  type="email"
                  value={rhidEmail}
                  onChange={(e) => setRhidEmail(e.target.value)}
                  placeholder="Deixe em branco para manter o atual"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  Senha RHiD PEV{" "}
                  {data?.config.hasDedicatedCredentials && (
                    <span className="text-[10px] text-emerald-700">(salva)</span>
                  )}
                </label>
                <input
                  type="password"
                  value={rhidPassword}
                  onChange={(e) => setRhidPassword(e.target.value)}
                  placeholder="Deixe em branco para manter a atual"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Alertas Discord PEV ativos", discordNotifyEnabled, setDiscordNotifyEnabled],
              ["Dia 1º: Férias do mês", notifyVacationDay1, setNotifyVacationDay1],
              ["Todo dia: Folgas/Faltas", notifyDayoffDaily, setNotifyDayoffDaily],
              ["Alerta Demora Pós-Ponto", notifyPointGapAlert, setNotifyPointGapAlert],
            ].map(([lbl, checked, setter]) => (
              <label
                key={String(lbl)}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-bold text-slate-800"
              >
                <input
                  type="checkbox"
                  checked={Boolean(checked)}
                  onChange={(e) =>
                    (setter as React.Dispatch<React.SetStateAction<boolean>>)(
                      e.target.checked
                    )
                  }
                  className="accent-indigo-600"
                />
                <span>{String(lbl)}</span>
              </label>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2 font-extrabold text-white hover:bg-indigo-600 disabled:opacity-60"
            >
              {savingConfig ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Salvar Configuração
            </button>
          </div>
        </section>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {[
          ["Colaboradores", data?.kpis.totalMembers ?? 0, "text-slate-900"],
          ["Vínculo RHiD", data?.kpis.linkedToRhid ?? 0, "text-indigo-700"],
          ["Bateram Ponto", data?.kpis.punchedToday ?? 0, "text-emerald-700"],
          ["Demora Pós-Ponto", data?.kpis.slowStartCount ?? 0, "text-rose-700"],
          ["Sem 1ª OC", data?.kpis.noActivityCount ?? 0, "text-rose-800"],
          ["Ausentes (OFF)", data?.kpis.offCount ?? 0, "text-purple-700"],
        ].map(([label, val, cls]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm"
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {label}
            </p>
            <p className={`mt-1 font-mono text-2xl font-black ${cls}`}>{val}</p>
          </div>
        ))}
      </section>

      {/* Filtro de região */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <button
          type="button"
          onClick={() => setSelectedRegion("all")}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
            selectedRegion === "all"
              ? "border-slate-900 bg-slate-900 text-white"
              : "border-slate-200 bg-slate-50 text-slate-600"
          }`}
        >
          Todas (7)
        </button>
        {PEV_REGIONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setSelectedRegion(r)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              selectedRegion === r
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      {/* Tabela Ponto × 1ª Resposta na Agenda */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Cruzando Ponto RHiD × Agenda PEV...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Colaborador / Região</th>
                  <th className="px-3 py-2.5">Batidas RHiD</th>
                  <th className="px-3 py-2.5">1ª OC Agenda</th>
                  <th className="px-3 py-2.5">Gap Pós-Ponto</th>
                  <th className="px-3 py-2.5">Produção Hoje</th>
                  <th className="px-3 py-2.5">Banco de Horas</th>
                  <th className="px-4 py-2.5 text-right">Status / Espelho</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.rows || []).map((row) => (
                  <tr
                    key={row.memberId}
                    className={
                      row.flag === "slow_start" ||
                      row.flag === "no_activity_after_punch"
                        ? "bg-rose-50/60"
                        : "hover:bg-slate-50"
                    }
                  >
                    <td className="px-4 py-2.5">
                      <p className="font-extrabold text-slate-900">{row.name}</p>
                      <p className="text-[10px] text-slate-500">
                        {row.region} · Escala {row.scheduledStart}–{row.scheduledEnd}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      {row.rhidSummary && row.rhidSummary.realPunches.length > 0 ? (
                        <div className="space-y-0.5">
                          <span className="font-bold text-slate-900">
                            {row.rhidSummary.realPunches.map((p) => p.time).join(" · ")}
                          </span>
                          {row.rhidSummary.lateEntryMinutes > 5 && (
                            <span className="block text-[10px] font-bold text-amber-700">
                              Atraso entrada: +{row.rhidSummary.lateEntryMinutes}m
                            </span>
                          )}
                        </div>
                      ) : row.rhidPersonId ? (
                        <span className="text-slate-400">Sem batida hoje</span>
                      ) : (
                        <span className="text-[10px] text-amber-700">
                          Sem vínculo RHiD
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      {row.firstAgendaHHMM ? (
                        <span>
                          <strong>{row.firstAgendaHHMM}</strong>
                          {row.firstOcIsPresencial && (
                            <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-sans font-bold text-amber-900">
                              Presencial
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] font-bold">
                      {row.gapPunchToFirstOcMin !== null ? (
                        <span
                          className={
                            row.gapPunchToFirstOcMin >
                            (data?.config.firstResponseGapMin ?? 30)
                              ? "text-rose-700"
                              : "text-emerald-700"
                          }
                        >
                          {row.gapPunchToFirstOcMin} min
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {row.maxIdleBetweenOcsMin !== null &&
                        row.maxIdleBetweenOcsMin >
                          (data?.config.idleGapBetweenOcsMin ?? 60) && (
                          <span className="block text-[9px] font-sans text-amber-700">
                            Gap interno: {row.maxIdleBetweenOcsMin}m
                          </span>
                        )}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] font-bold">
                      <span className="font-mono text-slate-900">
                        {row.totalOcsToday} OCs
                      </span>
                      <span className="ml-1 text-[10px] text-slate-500">
                        (💻{row.remotoCount} · 🚗{row.presencialCount})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] font-bold">
                      {row.rhidSummary ? (
                        <span
                          className={
                            row.rhidSummary.bhConsolidatedMinutes >= 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {formatSignedMinutes(row.rhidSummary.bhConsolidatedMinutes)}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${FLAG_STYLES[row.flag]}`}
                        >
                          {row.flagLabel}
                        </span>
                        {row.rhidPersonId && (
                          <button
                            type="button"
                            onClick={() => void openDetail(row)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            15d
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Espelho 15 dias */}
      {detailTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setDetailTarget(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#131d38] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-extrabold">
                  Espelho de Ponto (15d) — {detailTarget.name}
                </h3>
                <p className="text-[11px] text-indigo-200">
                  {detailTarget.region} · {detailTarget.rhidPersonName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="rounded-lg p-1 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 text-xs">
              {detailLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Buscando histórico no RHiD...
                </div>
              ) : !detailData ? (
                <p className="py-8 text-center text-slate-500">Sem dados.</p>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-slate-50 p-2.5 text-center">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Trabalhado
                      </span>
                      <p className="font-mono font-extrabold text-slate-900">
                        {formatUnsignedMinutes(detailData.totalWorkedMinutes)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 p-2.5 text-center">
                      <span className="text-[10px] font-bold uppercase text-emerald-700">
                        Banco Consolidado
                      </span>
                      <p className="font-mono font-extrabold text-emerald-800">
                        {formatSignedMinutes(detailData.latestConsolidatedBhMinutes)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-rose-50 p-2.5 text-center">
                      <span className="text-[10px] font-bold uppercase text-rose-700">
                        Atrasos/Faltas
                      </span>
                      <p className="font-mono font-extrabold text-rose-800">
                        {formatUnsignedMinutes(detailData.totalDelayMinutes)}
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {detailData.days.map((d) => (
                      <div
                        key={d.date}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="font-mono font-bold text-slate-800">
                          {d.date.split("-").reverse().join("/")}
                        </span>
                        <span className="font-mono text-[11px] text-slate-700">
                          {d.realPunches.length > 0
                            ? d.realPunches.map((p) => p.time).join(" · ")
                            : d.isDayOff
                              ? "Folga"
                              : d.isFullAbsence
                                ? "Falta"
                                : "—"}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-bold ${
                            d.bhBalanceMinutes >= 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          BH {formatSignedMinutes(d.bhBalanceMinutes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
