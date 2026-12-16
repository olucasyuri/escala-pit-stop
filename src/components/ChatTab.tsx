"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Loader2,
  MessageSquare,
  Pin,
  PinOff,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { HOGWARTS_HOUSES, type AuthUser } from "@/lib/hogwartsTheme";
import {
  CHAT_CATEGORY_META,
  makeDmChannelKey,
  type ChatCategory,
  type ChatChannelSummary,
  type ChatContact,
  type ChatMessage,
} from "@/types/chat";

interface ChatTabProps {
  currentUser: AuthUser;
  onUnreadCountChange: (totalUnread: number) => void;
  onNotify: (message: string) => void;
}

type FilterMode = "all" | "pinned" | ChatCategory;

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatDayBadge(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return "Hoje";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function ChatTab({
  currentUser,
  onUnreadCountChange,
  onNotify,
}: ChatTabProps) {
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [inbox, setInbox] = useState<ChatChannelSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeChannel, setActiveChannel] = useState<string>("geral");
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const [category, setCategory] = useState<ChatCategory>("geral");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);

  const inboxMap = useMemo(() => {
    const map = new Map<string, ChatChannelSummary>();
    for (const item of inbox) map.set(item.channelKey, item);
    return map;
  }, [inbox]);

  const activeContact = useMemo(() => {
    if (activeChannel === "geral") return null;
    return (
      contacts.find(
        (c) =>
          makeDmChannelKey(currentUser.username, c.username) === activeChannel
      ) || null
    );
  }, [activeChannel, contacts, currentUser.username]);

  const markChannelRead = useCallback(async (channelKey: string) => {
    try {
      await fetch("/api/chat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_read", channelKey }),
      });
    } catch {
      // silencioso
    }
  }, []);

  const fetchChatState = useCallback(
    async (channelKey: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(
          `/api/chat?channel=${encodeURIComponent(channelKey)}&t=${Date.now()}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          if (!silent) setErrorMsg("Não foi possível carregar o chat.");
          return;
        }
        const json = (await res.json()) as {
          contacts?: ChatContact[];
          inbox?: ChatChannelSummary[];
          totalUnread?: number;
          messages?: ChatMessage[];
        };
        const nextContacts = json.contacts || [];
        const nextInbox = json.inbox || [];
        const nextMessages = json.messages || [];

        setContacts(nextContacts);
        setInbox(nextInbox);
        setMessages(nextMessages);
        setErrorMsg(null);

        const activeSummary = nextInbox.find((i) => i.channelKey === channelKey);
        if (activeSummary && activeSummary.unreadCount > 0) {
          void markChannelRead(channelKey);
          const adjustedTotal = Math.max(
            0,
            (json.totalUnread || 0) - activeSummary.unreadCount
          );
          onUnreadCountChange(adjustedTotal);
          setInbox((prev) =>
            prev.map((item) =>
              item.channelKey === channelKey
                ? { ...item, unreadCount: 0 }
                : item
            )
          );
        } else {
          onUnreadCountChange(json.totalUnread || 0);
        }
      } catch {
        if (!silent) setErrorMsg("Erro de conexão ao consultar mensagens.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [markChannelRead, onUnreadCountChange]
  );

  // Carrega ao trocar de conversa + polling leve a cada 4s
  useEffect(() => {
    prevMsgCountRef.current = 0;
    void fetchChatState(activeChannel, false);
    const timer = setInterval(() => {
      void fetchChatState(activeChannel, true);
    }, 4000);
    return () => clearInterval(timer);
  }, [activeChannel, fetchChatState]);

  // Rola para o fim quando chegam novas mensagens
  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length]);

  const handleSelectChannel = (channelKey: string) => {
    setActiveChannel(channelKey);
    setFilterMode("all");
    setMobileShowThread(true);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelKey: activeChannel,
          recipientUsername: activeContact ? activeContact.username : null,
          category,
          body: text,
        }),
      });
      const json = (await res.json()) as {
        message?: ChatMessage;
        error?: string;
      };
      if (!res.ok || !json.message) {
        setErrorMsg(json.error || "Não foi possível enviar a mensagem.");
        return;
      }

      setDraft("");
      setMessages((prev) => [...prev, json.message!]);
      void fetchChatState(activeChannel, true);
    } catch {
      setErrorMsg("Erro de conexão ao enviar mensagem.");
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleTogglePin = async (msg: ChatMessage) => {
    try {
      const res = await fetch("/api/chat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_pin", messageId: msg.id }),
      });
      if (!res.ok) {
        onNotify("Sem permissão para fixar esta mensagem.");
        return;
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, pinned: !m.pinned } : m))
      );
      onNotify(
        msg.pinned ? "Mensagem desafixada." : "Mensagem fixada no topo da conversa!"
      );
    } catch {
      onNotify("Erro ao fixar mensagem.");
    }
  };

  const handleDelete = async (msg: ChatMessage) => {
    try {
      const res = await fetch(
        `/api/chat?id=${encodeURIComponent(msg.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        onNotify("Sem permissão para excluir esta mensagem.");
        return;
      }
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      onNotify("Mensagem removida.");
      void fetchChatState(activeChannel, true);
    } catch {
      onNotify("Erro ao excluir mensagem.");
    }
  };

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.pinned),
    [messages]
  );

  const visibleMessages = useMemo(() => {
    if (filterMode === "all") return messages;
    if (filterMode === "pinned") return messages.filter((m) => m.pinned);
    return messages.filter((m) => m.category === filterMode);
  }, [messages, filterMode]);

  const geralSummary = inboxMap.get("geral");

  return (
    <div className="overflow-hidden rounded-2xl border border-amber-300/70 bg-[#fffdf8] shadow-sm">
      <div className="grid h-[calc(100vh-12rem)] min-h-[540px] grid-cols-1 lg:grid-cols-12">
        {/* Coluna Esquerda: Lista de Conversas */}
        <aside
          className={`flex flex-col border-r border-amber-200/80 bg-[#fbf6ea] lg:col-span-4 ${
            mobileShowThread ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between border-b border-amber-200/80 bg-gradient-to-r from-[#1a132b] to-[#2a193d] px-4 py-3.5 text-amber-50">
            <div className="flex items-center gap-2">
              <span className="text-lg">🦉</span>
              <div>
                <h2 className="font-display text-sm font-bold tracking-wide text-amber-100">
                  Corujal da Operação
                </h2>
                <p className="text-[10px] text-amber-200/70">
                  Mensagens diretas &amp; sala geral
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void fetchChatState(activeChannel, false)}
              className="rounded-lg p-1.5 text-amber-200/80 transition hover:bg-white/10 hover:text-white"
              title="Atualizar conversas"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {/* Sala Geral */}
            <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-wider text-stone-500">
              Canal da Equipe
            </p>
            <button
              type="button"
              onClick={() => handleSelectChannel("geral")}
              className={`mb-4 flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                activeChannel === "geral"
                  ? "border-amber-400 bg-white shadow-sm ring-1 ring-amber-300/60"
                  : "border-transparent bg-white/60 hover:border-amber-200 hover:bg-white"
              }`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#740001] to-[#b8860b] text-amber-100">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-stone-900">
                    Salão Principal (Todos)
                  </span>
                  {geralSummary?.lastCreatedAt && (
                    <span className="shrink-0 font-mono text-[10px] text-stone-400">
                      {formatShortTime(geralSummary.lastCreatedAt)}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] text-stone-500">
                    {geralSummary
                      ? `${geralSummary.lastSenderName}: ${geralSummary.lastBody}`
                      : "Direcionamentos e reports gerais"}
                  </p>
                  {geralSummary && geralSummary.unreadCount > 0 && (
                    <span className="shrink-0 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {geralSummary.unreadCount}
                    </span>
                  )}
                </div>
              </div>
            </button>

            {/* Conversas 1 a 1 */}
            <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-wider text-stone-500">
              Mensagens Diretas ({contacts.length})
            </p>
            <div className="space-y-1.5">
              {contacts.map((contact) => {
                const dmKey = makeDmChannelKey(
                  currentUser.username,
                  contact.username
                );
                const summary = inboxMap.get(dmKey);
                const h = HOGWARTS_HOUSES[contact.house];
                const isSelected = activeChannel === dmKey;

                return (
                  <button
                    key={contact.username}
                    type="button"
                    onClick={() => handleSelectChannel(dmKey)}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-amber-400 bg-white shadow-sm ring-1 ring-amber-300/60"
                        : "border-transparent bg-white/60 hover:border-amber-200 hover:bg-white"
                    }`}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/60 bg-amber-50 text-lg">
                      {h.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-stone-900">
                          {contact.displayName}
                        </span>
                        {summary?.lastCreatedAt && (
                          <span className="shrink-0 font-mono text-[10px] text-stone-400">
                            {formatShortTime(summary.lastCreatedAt)}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-medium text-amber-800/80">
                        {contact.roleTitle} · {h.name}
                      </p>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-stone-500">
                          {summary
                            ? summary.lastBody
                            : "Clique para iniciar uma conversa"}
                        </p>
                        {summary && summary.unreadCount > 0 && (
                          <span className="shrink-0 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            {summary.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Coluna Direita: Mensagens & Composer */}
        <section
          className={`flex min-h-0 flex-col bg-[#fffdf8] lg:col-span-8 ${
            mobileShowThread ? "flex" : "hidden lg:flex"
          }`}
        >
          {/* Cabeçalho da Conversa */}
          <div className="border-b border-amber-200/80 bg-[#fffaf0] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="rounded-lg border border-amber-300 bg-white p-1.5 text-stone-700 lg:hidden"
                  aria-label="Voltar para conversas"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                {activeContact ? (
                  <>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-amber-50 text-base">
                      {HOGWARTS_HOUSES[activeContact.house].emoji}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-stone-900">
                        {activeContact.displayName}
                      </h3>
                      <p className="truncate text-[11px] text-stone-500">
                        {activeContact.roleTitle} ·{" "}
                        {HOGWARTS_HOUSES[activeContact.house].name} · Mensagem
                        privada
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#740001] to-[#b8860b] text-amber-100">
                      <Users className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-stone-900">
                        Salão Principal (Todos os Usuários)
                      </h3>
                      <p className="truncate text-[11px] text-stone-500">
                        Canal geral para avisos rápidos, reports e alinhamentos
                        da gestão
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Filtros por tipo */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Todas" },
                  { id: "direcionamento", label: "🎯 Direcionamentos" },
                  { id: "conhecimento", label: "📘 Conhecimento" },
                  { id: "operacao", label: "⚙️ Operação" },
                  { id: "urgente", label: "🚨 Urgente" },
                  {
                    id: "pinned",
                    label: `📌 Fixadas (${pinnedMessages.length})`,
                  },
                ] as { id: FilterMode; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    filterMode === f.id
                      ? "bg-[#1a132b] text-amber-100 shadow-sm"
                      : "border border-amber-200/80 bg-white text-stone-600 hover:bg-amber-50"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Faixa de Fixadas */}
          {pinnedMessages.length > 0 && filterMode === "all" && (
            <div className="border-b border-amber-200 bg-amber-50/90 px-4 py-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-2 text-amber-950">
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[#740001]" />
                  <span className="font-bold">Fixado:</span>
                  <span className="truncate">
                    {pinnedMessages[pinnedMessages.length - 1].body}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setFilterMode("pinned")}
                  className="shrink-0 font-bold text-[#740001] hover:underline"
                >
                  Ver ({pinnedMessages.length})
                </button>
              </div>
            </div>
          )}

          {/* Lista de Mensagens */}
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-stone-500">
                <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                Buscando corujas mensageiras...
              </div>
            ) : visibleMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-stone-500">
                <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-2xl">
                  🦉
                </div>
                <p className="text-sm font-bold text-stone-700">
                  {filterMode === "all"
                    ? "Nenhuma mensagem ainda nesta conversa"
                    : "Nenhuma mensagem com este filtro"}
                </p>
                <p className="mt-1 max-w-xs text-xs text-stone-500">
                  Envie um direcionamento operacional, report de conhecimento ou
                  alinhamento rápido usando o campo abaixo.
                </p>
              </div>
            ) : (
              visibleMessages.map((msg, idx) => {
                const isMine =
                  msg.senderUsername.toLowerCase() ===
                  currentUser.username.toLowerCase();
                const cat = CHAT_CATEGORY_META[msg.category];
                const house = HOGWARTS_HOUSES[msg.senderHouse];
                const prev = visibleMessages[idx - 1];
                const showDateBadge =
                  !prev ||
                  formatDayBadge(prev.createdAt) !==
                    formatDayBadge(msg.createdAt);

                const othersRead = msg.readBy.filter(
                  (u) => u.toLowerCase() !== msg.senderUsername.toLowerCase()
                );
                const canManage = isMine || currentUser.isAdmin;

                return (
                  <React.Fragment key={msg.id}>
                    {showDateBadge && (
                      <div className="flex justify-center py-1">
                        <span className="rounded-full border border-amber-200 bg-amber-50/90 px-3 py-0.5 text-[10px] font-bold text-stone-600">
                          {formatDayBadge(msg.createdAt)}
                        </span>
                      </div>
                    )}

                    <div
                      className={`flex ${
                        isMine ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`group relative max-w-[85%] rounded-2xl border px-3.5 py-2.5 shadow-sm sm:max-w-[75%] ${
                          isMine
                            ? "border-amber-400/40 bg-[#1a132b] text-amber-50"
                            : `bg-white text-stone-900 ${cat.bubbleBorderClass}`
                        }`}
                      >
                        {/* Topo do balão: remetente + categoria + ações */}
                        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {!isMine && (
                              <span className="text-xs font-bold text-stone-900">
                                {house.emoji} {msg.senderName}
                              </span>
                            )}
                            {msg.category !== "geral" && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${cat.pillClass}`}
                              >
                                {cat.emoji} {cat.label}
                              </span>
                            )}
                            {msg.pinned && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-600">
                                <Pin className="h-2.5 w-2.5" />
                                Fixada
                              </span>
                            )}
                          </div>

                          {canManage && (
                            <div className="flex items-center gap-1 opacity-70 transition group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={() => void handleTogglePin(msg)}
                                className={`rounded p-1 transition ${
                                  isMine
                                    ? "text-amber-200/80 hover:bg-white/10 hover:text-amber-200"
                                    : "text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                                }`}
                                title={
                                  msg.pinned
                                    ? "Desafixar mensagem"
                                    : "Fixar no topo"
                                }
                              >
                                {msg.pinned ? (
                                  <PinOff className="h-3 w-3" />
                                ) : (
                                  <Pin className="h-3 w-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(msg)}
                                className={`rounded p-1 transition ${
                                  isMine
                                    ? "text-rose-300/80 hover:bg-white/10 hover:text-rose-300"
                                    : "text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                }`}
                                title="Excluir mensagem"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Corpo da mensagem */}
                        <p className="whitespace-pre-wrap break-words text-xs leading-relaxed sm:text-[13px]">
                          {msg.body}
                        </p>

                        {/* Rodapé: hora e leitura */}
                        <div
                          className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${
                            isMine ? "text-amber-200/65" : "text-stone-400"
                          }`}
                        >
                          <span className="font-mono">
                            {formatShortTime(msg.createdAt)}
                          </span>
                          {isMine && (
                            <span
                              className="inline-flex items-center gap-0.5"
                              title={
                                othersRead.length > 0
                                  ? `Lida por: ${othersRead.join(", ")}`
                                  : "Enviada (aguardando leitura)"
                              }
                            >
                              {othersRead.length > 0 ? (
                                <>
                                  <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                                  <span>
                                    {activeChannel === "geral"
                                      ? `Lida (${othersRead.length})`
                                      : "Lida"}
                                  </span>
                                </>
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSend}
            className="border-t border-amber-200/80 bg-[#fbf6ea] p-3"
          >
            {/* Seletor rápido de tipo de mensagem */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-500">
                <Sparkles className="h-3 w-3 text-amber-600" />
                Tag:
              </span>
              {(Object.keys(CHAT_CATEGORY_META) as ChatCategory[]).map(
                (catKey) => {
                  const meta = CHAT_CATEGORY_META[catKey];
                  const active = category === catKey;
                  return (
                    <button
                      key={catKey}
                      type="button"
                      onClick={() => setCategory(catKey)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                        active
                          ? "border-amber-500 bg-[#1a132b] text-amber-100 shadow-sm"
                          : "border-amber-200/80 bg-white text-stone-600 hover:bg-amber-50"
                      }`}
                    >
                      {meta.emoji} {meta.shortLabel}
                    </button>
                  );
                }
              )}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  activeContact
                    ? `Escreva para ${activeContact.displayName}... (Enter envia, Shift+Enter quebra linha)`
                    : "Enviar mensagem para toda a gestão... (Enter envia, Shift+Enter quebra linha)"
                }
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-amber-300/80 bg-white px-3.5 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20 sm:text-sm"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#740001] via-[#9c1c1e] to-[#b8860b] px-4 text-xs font-bold text-amber-50 shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-stone-500">
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="h-3 w-3 text-amber-700" />
                {activeContact
                  ? `Conversa privada entre você e ${activeContact.displayName}`
                  : "Visível para todos os usuários ativos do portal"}
              </span>
              <span>Atualização automática ativa</span>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
