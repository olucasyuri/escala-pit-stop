"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  Megaphone,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  AnnouncementCategory,
  AnnouncementPriority,
  AnnouncementTarget,
  TeamAnnouncement,
} from "@/types/schedule";

interface AnnouncementsTabProps {
  announcements: TeamAnnouncement[];
  onSaveAnnouncement: (ann: TeamAnnouncement) => Promise<{ error: string | null }>;
  onDeleteAnnouncement: (id: string) => Promise<{ error: string | null }>;
}

const CATEGORY_META: Record<
  AnnouncementCategory,
  { label: string; badgeClass: string }
> = {
  escala: { label: "Escala", badgeClass: "bg-blue-100 text-blue-800" },
  operacao: { label: "Operação", badgeClass: "bg-indigo-100 text-indigo-800" },
  meta: { label: "Meta / TMA", badgeClass: "bg-emerald-100 text-emerald-800" },
  urgente: { label: "Urgente", badgeClass: "bg-rose-100 text-rose-800" },
  geral: { label: "Geral", badgeClass: "bg-slate-100 text-slate-700" },
};

const PRIORITY_META: Record<
  AnnouncementPriority,
  { label: string; border: string; pill: string }
> = {
  alta: {
    label: "Alta",
    border: "border-l-rose-500",
    pill: "bg-rose-50 text-rose-700 border-rose-200",
  },
  media: {
    label: "Média",
    border: "border-l-amber-500",
    pill: "bg-amber-50 text-amber-800 border-amber-200",
  },
  normal: {
    label: "Normal",
    border: "border-l-navy-700",
    pill: "bg-slate-50 text-slate-600 border-slate-200",
  },
};

const TARGET_LABEL: Record<AnnouncementTarget, string> = {
  todos: "Todo o Setor",
  call_center: "Call Center",
  control_desk: "Control Desk",
};

function formatDateTimePt(iso: string): string {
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

export function AnnouncementsTab({
  announcements,
  onSaveAnnouncement,
  onDeleteAnnouncement,
}: AnnouncementsTabProps) {
  const [filter, setFilter] = useState<"todos" | "fixados" | AnnouncementTarget>("todos");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<TeamAnnouncement | null>(null);

  const sorted = useMemo(() => {
    return [...announcements]
      .filter((a) => {
        if (filter === "fixados") return a.pinned;
        if (filter === "call_center" || filter === "control_desk") {
          return a.targetSector === filter || a.targetSector === "todos";
        }
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [announcements, filter]);

  const handleCopyWhatsApp = async (ann: TeamAnnouncement) => {
    const icon = ann.priority === "alta" || ann.category === "urgente" ? "🚨" : "📢";
    const text = `${icon} *${ann.title}*\n\n${ann.content}\n\n— ${ann.authorName} (${TARGET_LABEL[ann.targetSector]})`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(ann.id);
      setTimeout(() => setCopiedId(null), 2200);
    } catch {
      // ignora
    }
  };

  const handleTogglePin = async (ann: TeamAnnouncement) => {
    await onSaveAnnouncement({ ...ann, pinned: !ann.pinned });
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho & Filtros */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
            {(
              [
                { id: "todos", label: `Todos (${announcements.length})` },
                {
                  id: "fixados",
                  label: `Fixados (${announcements.filter((a) => a.pinned).length})`,
                },
                { id: "call_center", label: "Call Center" },
                { id: "control_desk", label: "Control Desk" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  filter === opt.id
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setDrawerOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          Novo Aviso
        </button>
      </section>

      {/* Cards de Avisos */}
      {sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Megaphone className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-slate-800">
            Nenhum aviso neste filtro
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Crie comunicados de escala, metas, pausas ou alertas operacionais. Avisos
            fixados aparecem no topo do Painel Geral e podem ser copiados em 1 clique para
            o WhatsApp da equipe.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {sorted.map((ann) => {
            const cat = CATEGORY_META[ann.category];
            const prio = PRIORITY_META[ann.priority];
            return (
              <article
                key={ann.id}
                className={`rounded-2xl border border-slate-200 border-l-4 bg-white p-5 shadow-sm transition hover:shadow-md ${prio.border}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ann.pinned && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-2 py-0.5 text-[10px] font-bold text-white">
                          <Pin className="h-2.5 w-2.5" />
                          Fixado no Painel
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cat.badgeClass}`}
                      >
                        {cat.label}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${prio.pill}`}
                      >
                        Prioridade {prio.label}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        {TARGET_LABEL[ann.targetSector]}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900">{ann.title}</h3>
                  </div>

                  {/* Ações */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsApp(ann)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      {copiedId === ann.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copiado!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar p/ WhatsApp
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleTogglePin(ann)}
                      title={ann.pinned ? "Desafixar do Painel" : "Fixar no Painel Geral"}
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                    >
                      {ann.pinned ? (
                        <PinOff className="h-3.5 w-3.5" />
                      ) : (
                        <Pin className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditing(ann);
                        setDrawerOpen(true);
                      }}
                      title="Editar aviso"
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void onDeleteAnnouncement(ann.id)}
                      title="Excluir aviso"
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                  {ann.content}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
                  <span>
                    Publicado por <strong className="text-slate-600">{ann.authorName}</strong>
                  </span>
                  <span>{formatDateTimePt(ann.createdAt)}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {drawerOpen && (
        <AnnouncementDrawer
          announcement={editing}
          onSave={async (ann) => {
            const res = await onSaveAnnouncement(ann);
            if (!res.error) setDrawerOpen(false);
            return res;
          }}
          onClose={() => setDrawerOpen(false)}
        />
      )}
    </div>
  );
}

interface AnnouncementDrawerProps {
  announcement: TeamAnnouncement | null;
  onSave: (ann: TeamAnnouncement) => Promise<{ error: string | null }>;
  onClose: () => void;
}

function AnnouncementDrawer({
  announcement,
  onSave,
  onClose,
}: AnnouncementDrawerProps) {
  const [title, setTitle] = useState(announcement?.title ?? "");
  const [content, setContent] = useState(announcement?.content ?? "");
  const [category, setCategory] = useState<AnnouncementCategory>(
    announcement?.category ?? "escala"
  );
  const [priority, setPriority] = useState<AnnouncementPriority>(
    announcement?.priority ?? "normal"
  );
  const [targetSector, setTargetSector] = useState<AnnouncementTarget>(
    announcement?.targetSector ?? "todos"
  );
  const [pinned, setPinned] = useState<boolean>(announcement?.pinned ?? true);
  const [authorName, setAuthorName] = useState(announcement?.authorName ?? "Gestão");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!title.trim() || !content.trim()) {
      setErrorMsg("Preencha o título e a mensagem do aviso.");
      return;
    }

    setSaving(true);
    const res = await onSave({
      id:
        announcement?.id ??
        `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      content: content.trim(),
      category,
      priority,
      pinned,
      targetSector,
      authorName: authorName.trim() || "Gestão",
      expiresAt: announcement?.expiresAt ?? null,
      createdAt: announcement?.createdAt ?? new Date().toISOString(),
    });
    setSaving(false);

    if (res.error) {
      setErrorMsg(`Erro ao salvar no Supabase: ${res.error}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[2px]">
      <div className="flex-1" onClick={onClose} />
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-navy-900 px-5 py-4 text-white">
          <div>
            <h3 className="text-base font-bold">
              {announcement ? "Editar Aviso" : "Novo Aviso para a Equipe"}
            </h3>
            <p className="text-xs text-slate-300">
              Publique comunicados no mural e no Painel Geral
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden text-xs">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="mb-1 block font-bold text-slate-700">Título</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Reajuste nas pausas 10-20-10 a partir de segunda"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold focus:border-navy-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-bold text-slate-700">Mensagem</label>
              <textarea
                rows={5}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Escreva o comunicado completo para o setor..."
                className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-800 focus:border-navy-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block font-bold text-slate-700">Categoria</label>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(CATEGORY_META) as AnnouncementCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-xl border px-3 py-1.5 font-semibold transition ${
                      category === cat
                        ? "border-navy-900 bg-navy-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {CATEGORY_META[cat].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-bold text-slate-700">Prioridade</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as AnnouncementPriority)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                >
                  <option value="alta">Alta (Destaque)</option>
                  <option value="media">Média</option>
                  <option value="normal">Normal</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-700">Público-alvo</label>
                <select
                  value={targetSector}
                  onChange={(e) => setTargetSector(e.target.value as AnnouncementTarget)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                >
                  <option value="todos">Todo o Setor</option>
                  <option value="call_center">Call Center</option>
                  <option value="control_desk">Control Desk</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-bold text-slate-700">Autor</label>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Ex: Yuri / Gestão"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="h-4 w-4 rounded accent-navy-900"
              />
              <div>
                <span className="block font-bold text-slate-900">
                  Fixar no topo do Painel Geral
                </span>
                <span className="text-[11px] text-slate-500">
                  Mantém este aviso visível logo na tela inicial da gestão.
                </span>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2 font-bold text-white shadow-sm hover:bg-navy-800 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? "Publicando..." : "Publicar Aviso"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
