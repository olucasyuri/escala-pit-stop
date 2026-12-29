"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Calendar,
  CheckCircle2,
  Loader2,
  Palmtree,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  PEV_REGIONS,
  type PevAbsence,
  type PevAbsenceType,
  type PevMember,
  type PevRegion,
} from "@/types/pev";

interface PevAbsencesTabProps {
  onToast?: (msg: string) => void;
}

const ABSENCE_META: Record<
  PevAbsenceType,
  { label: string; emoji: string; cls: string }
> = {
  ferias: {
    label: "Férias",
    emoji: "🏖️",
    cls: "border-sky-300 bg-sky-100 text-sky-900",
  },
  folga: {
    label: "Folga",
    emoji: "🗓️",
    cls: "border-amber-300 bg-amber-100 text-amber-900",
  },
  falta: {
    label: "Falta",
    emoji: "🚫",
    cls: "border-rose-300 bg-rose-100 text-rose-900",
  },
  atestado: {
    label: "Atestado",
    emoji: "🩺",
    cls: "border-purple-300 bg-purple-100 text-purple-900",
  },
  licenca: {
    label: "Licença",
    emoji: "📄",
    cls: "border-slate-300 bg-slate-100 text-slate-800",
  },
};

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

function fmtBr(iso: string): string {
  if (!iso || iso.length < 10) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function PevAbsencesTab({ onToast }: PevAbsencesTabProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [dispatchMonth, setDispatchMonth] = useState(todayIso.slice(0, 7));
  const [monthFilter, setMonthFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [absences, setAbsences] = useState<PevAbsence[]>([]);
  const [members, setMembers] = useState<PevMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notifying, setNotifying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Formulário de lançamento rápido
  const [memberId, setMemberId] = useState("");
  const [region, setRegion] = useState<PevRegion>("Aracaju");
  const [type, setType] = useState<PevAbsenceType>("folga");
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [announcedInAdvance, setAnnouncedInAdvance] = useState(true);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/pev/absences?t=${Date.now()}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        absences?: PevAbsence[];
        members?: PevMember[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setAbsences(json.absences || []);
      setMembers((json.members || []).filter((m) => m.active));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao carregar ausências PEV."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectMember = (id: string) => {
    setMemberId(id);
    const found = members.find((m) => m.id === id);
    if (found) setRegion(found.region);
  };

  const handleSave = async () => {
    const selectedMember = members.find((m) => m.id === memberId);
    if (!selectedMember) {
      onToast?.("Selecione um colaborador PEV.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/pev/absences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          memberId: selectedMember.id,
          memberName: selectedMember.name,
          region,
          type,
          startDate,
          endDate: endDate < startDate ? startDate : endDate,
          announcedInAdvance,
          reason: reason.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setReason("");
      setNotes("");
      setAnnouncedInAdvance(true);
      onToast?.("✅ Ausência PEV registrada!");
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao salvar.";
      setError(msg);
      onToast?.(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Excluir este registro de ausência PEV?")) return;
    try {
      const res = await fetch(
        `/api/pev/absences?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
      onToast?.("Registro removido.");
      await loadData();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Erro ao remover.");
    }
  };

  const handleNotify = async (kind: "vacations" | "today") => {
    setNotifying(kind);
    try {
      const res = await fetch("/api/pev/absences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kind === "vacations"
            ? { action: "notify_vacations_month", monthIso: dispatchMonth }
            : { action: "notify_today_absences", dateIso: todayIso }
        ),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: { count?: number; targets?: string[] };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      onToast?.(
        `🐍 Disparo enviado para: ${json.result?.targets?.join(", ") || "Control Desk"} (${json.result?.count ?? 0} registro(s))!`
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Falha no disparo Discord.");
    } finally {
      setNotifying(null);
    }
  };

  const activeToday = useMemo(
    () =>
      absences.filter(
        (a) => a.startDate <= todayIso && a.endDate >= todayIso
      ),
    [absences, todayIso]
  );

  const monthVacations = useMemo(() => {
    const startMonth = `${dispatchMonth}-01`;
    const [y, m] = dispatchMonth.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const endMonth = `${dispatchMonth}-${String(lastDay).padStart(2, "0")}`;
    return absences
      .filter(
        (a) =>
          a.type === "ferias" &&
          a.startDate <= endMonth &&
          a.endDate >= startMonth
      )
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [absences, dispatchMonth]);

  const filtered = useMemo(
    () =>
      absences
        .filter((a) => {
          if (regionFilter !== "all" && a.region !== regionFilter) return false;
          if (typeFilter !== "all" && a.type !== typeFilter) return false;
          if (monthFilter) {
            const startMonth = `${monthFilter}-01`;
            const [y, m] = monthFilter.split("-").map(Number);
            const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
            const endMonth = `${monthFilter}-${String(lastDay).padStart(2, "0")}`;
            if (a.startDate > endMonth || a.endDate < startMonth) return false;
          }
          return true;
        })
        .sort((a, b) => {
          const cmp = a.startDate.localeCompare(b.startDate);
          return cmp !== 0 ? cmp : a.memberName.localeCompare(b.memberName, "pt-BR");
        }),
    [absences, regionFilter, typeFilter, monthFilter]
  );

  return (
    <div className="space-y-4">
      {/* Cabeçalho com automações */}
      <section className="rounded-2xl border border-purple-300/60 bg-gradient-to-r from-[#231438] via-[#17213a] to-[#0b2a2d] px-4 py-4 text-white shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-purple-300/40 bg-purple-500/20 text-purple-200">
              <Palmtree className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">
                Férias, Folgas &amp; Faltas — PEV (Separado da Matriz)
              </h2>
              <p className="mt-0.5 text-xs text-purple-100/80">
                <BellRing className="mr-1 inline h-3 w-3" />
                Automação Discord → Control Desk (Zenaide, Fernanda, Jannekeli) + Yuri: <strong>dia 1º do mês</strong> dispara quem inicia férias; <strong>todo dia (08h–11h)</strong> dispara folgas e faltas do dia.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={notifying !== null}
              onClick={() => void handleNotify("vacations")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300/50 bg-sky-500/25 px-3 py-1.5 text-[11px] font-bold text-sky-100 hover:bg-sky-500/40 disabled:opacity-60"
            >
              {notifying === "vacations" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Disparar Férias do Mês
            </button>
            <button
              type="button"
              disabled={notifying !== null}
              onClick={() => void handleNotify("today")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-extrabold text-amber-950 hover:bg-amber-300 disabled:opacity-60"
            >
              {notifying === "today" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Disparar Folgas de Hoje
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* Destaques: Férias do mês & Ausentes hoje */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-sky-900">
              🏖️ Férias em {dispatchMonth.split("-").reverse().join("/")} (Disparo do Dia 1º) — {monthVacations.length}
            </h3>
            <input
              type="month"
              value={dispatchMonth}
              onChange={(e) => setDispatchMonth(e.target.value || todayIso.slice(0, 7))}
              className="rounded-lg border border-sky-300 bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-sky-900 focus:outline-none"
            />
          </div>
          {monthVacations.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              Nenhum colaborador PEV com férias cadastradas neste mês.
            </p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {monthVacations.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs"
                >
                  <span className="font-bold text-slate-900">
                    {v.memberName}{" "}
                    <span className="font-normal text-slate-500">({v.region})</span>
                  </span>
                  <span className="font-mono text-[11px] font-bold text-sky-800">
                    {fmtBr(v.startDate).slice(0, 5)} → {fmtBr(v.endDate).slice(0, 5)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
            📋 Ausentes Hoje ({fmtBr(todayIso)}) (Disparo Diário) — {activeToday.length}
          </h3>
          {activeToday.length === 0 ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Equipe PEV completa hoje (nenhuma ausência cadastrada).
            </p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {activeToday.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                >
                  <span className="font-bold text-slate-900">
                    {a.memberName}{" "}
                    <span className="font-normal text-slate-500">({a.region})</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!a.announcedInAdvance && (
                      <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                        🚨 Sem aviso prévio
                      </span>
                    )}
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${ABSENCE_META[a.type].cls}`}
                    >
                      {ABSENCE_META[a.type].emoji} {ABSENCE_META[a.type].label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Formulário rápido */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-extrabold text-slate-900">
          Registrar Férias, Folga ou Falta PEV
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={memberId}
            onChange={(e) => handleSelectMember(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold lg:col-span-2"
          >
            <option value="">Selecione o colaborador PEV *</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — {m.region}
              </option>
            ))}
          </select>

          <select
            value={region}
            onChange={(e) => setRegion(e.target.value as PevRegion)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {PEV_REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            value={type}
            onChange={(e) => setType(e.target.value as PevAbsenceType)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold"
          >
            {(Object.keys(ABSENCE_META) as PevAbsenceType[]).map((k) => (
              <option key={k} value={k}>
                {ABSENCE_META[k].emoji} {ABSENCE_META[k].label}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (e.target.value > endDate) setEndDate(e.target.value);
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
          />

          <input
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
          />
        </div>

        <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-center">
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Motivo (opcional)"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Observação para o Control Desk (ex: passar OCs para Fulano)"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold ${
              announcedInAdvance
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-300 bg-rose-50 text-rose-900"
            }`}
          >
            <input
              type="checkbox"
              checked={announcedInAdvance}
              onChange={(e) => setAnnouncedInAdvance(e.target.checked)}
              className="accent-emerald-600"
            />
            {announcedInAdvance ? "Avisou previamente" : "Sem aviso prévio!"}
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-teal-600 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Salvar
          </button>
        </div>
      </section>

      {/* Filtros e listagem */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-extrabold text-slate-900">
            Registros ({filtered.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs">
              <Calendar className="h-3.5 w-3.5 text-slate-500" />
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="font-mono text-[11px] font-bold focus:outline-none"
              />
              {monthFilter && (
                <button
                  type="button"
                  onClick={() => setMonthFilter("")}
                  className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-300"
                >
                  Todos
                </button>
              )}
            </div>
            {!monthFilter && (
              <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">
                Todos os meses
              </span>
            )}
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
            >
              <option value="all">Todas as regiões</option>
              {PEV_REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
            >
              <option value="all">Todos os tipos</option>
              {(Object.keys(ABSENCE_META) as PevAbsenceType[]).map((k) => (
                <option key={k} value={k}>
                  {ABSENCE_META[k].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando ausências PEV...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Nenhuma ausência registrada neste filtro.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((a) => {
              const meta = ABSENCE_META[a.type];
              return (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs hover:bg-slate-50"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-extrabold text-slate-900">
                        {a.memberName}
                      </span>
                      <span className="text-[11px] font-semibold text-teal-800">
                        {a.region}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}
                      >
                        {meta.emoji} {meta.label}
                      </span>
                      {!a.announcedInAdvance && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          Sem aviso prévio
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      <span className="font-mono font-bold text-slate-700">
                        {fmtBr(a.startDate)} → {fmtBr(a.endDate)}
                      </span>
                      {a.reason ? ` · ${a.reason}` : ""}
                      {a.notes ? ` · ${a.notes}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(a.id)}
                    className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                    title="Excluir registro"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
