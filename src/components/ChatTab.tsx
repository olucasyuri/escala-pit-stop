"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BellRing,
  Check,
  CheckCheck,
  Clock,
  CornerUpLeft,
  Download,
  ImagePlus,
  Loader2,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  SmilePlus,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { HOGWARTS_HOUSES, type AuthUser } from "@/lib/hogwartsTheme";
import {
  getDesktopPermission,
  playDiscordLikeChime,
  prepareChatImageFile,
  requestDesktopPermission,
  showDesktopPopup,
  type DesktopPermissionState,
} from "@/lib/desktopNotifications";
import {
  CHAT_CATEGORY_META,
  QUICK_REACTIONS,
  makeDmChannelKey,
  type ChatCategory,
  type ChatChannelSummary,
  type ChatContact,
  type ChatGroup,
  type ChatMessage,
  type ChatReplyPreview,
} from "@/types/chat";

interface ChatTabProps {
  currentUser: AuthUser;
  initialChannelKey?: string | null;
  onActiveChannelChange?: (channelKey: string) => void;
  onUnreadCountChange: (totalUnread: number) => void;
  onNotify: (message: string) => void;
}

type FilterMode = "all" | "pinned" | ChatCategory;

interface UiChatMessage extends ChatMessage {
  clientStatus?: "sending" | "failed";
  localFile?: File | null;
}

const GROUP_EMOJIS = ["⚡", "🦉", "🎯", "📘", "⚙️", "🏰", "🛡️", "🔥"];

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
  initialChannelKey = null,
  onActiveChannelChange,
  onUnreadCountChange,
  onNotify,
}: ChatTabProps) {
  const [allUsers, setAllUsers] = useState<ChatContact[]>([]);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [inbox, setInbox] = useState<ChatChannelSummary[]>([]);
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [activeChannel, setActiveChannel] = useState<string>(
    initialChannelKey || "geral"
  );
  const [mobileShowThread, setMobileShowThread] = useState(
    Boolean(initialChannelKey)
  );

  const [category, setCategory] = useState<ChatCategory>("geral");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Discord-style: Reply, Image Attachment, Drag-Drop, Lightbox, Reaction Picker
  const [replyingTo, setReplyingTo] = useState<ChatReplyPreview | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(
    null
  );
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [openReactionPickerId, setOpenReactionPickerId] = useState<
    string | null
  >(null);
  const [deskPerm, setDeskPerm] = useState<DesktopPermissionState>("granted");

  // Modal Criar / Editar Grupo
  const [groupModalMode, setGroupModalMode] = useState<"create" | "edit" | null>(
    null
  );
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [groupEmoji, setGroupEmoji] = useState("⚡");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);
  const [groupFormError, setGroupFormError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const channelCacheRef = useRef<Map<string, UiChatMessage[]>>(new Map());
  const pendingByChannelRef = useRef<Map<string, UiChatMessage[]>>(new Map());
  const pollInFlightRef = useRef<boolean>(false);
  const activeChannelRef = useRef<string>(activeChannel);
  activeChannelRef.current = activeChannel;

  useEffect(() => {
    setDeskPerm(getDesktopPermission());
  }, []);

  useEffect(() => {
    if (initialChannelKey && initialChannelKey !== activeChannelRef.current) {
      setActiveChannel(initialChannelKey);
      setMobileShowThread(true);
    }
  }, [initialChannelKey]);

  useEffect(() => {
    onActiveChannelChange?.(activeChannel);
  }, [activeChannel, onActiveChannelChange]);

  const inboxMap = useMemo(() => {
    const map = new Map<string, ChatChannelSummary>();
    for (const item of inbox) map.set(item.channelKey, item);
    return map;
  }, [inbox]);

  const userDisplayMap = useMemo(() => {
    const map = new Map<string, string>();
    map.set(currentUser.username.toLowerCase(), currentUser.displayName);
    for (const u of allUsers) {
      map.set(u.username.toLowerCase(), u.displayName);
    }
    return map;
  }, [allUsers, currentUser.displayName, currentUser.username]);

  const activeGroup = useMemo(() => {
    if (!activeChannel.startsWith("grp:")) return null;
    return groups.find((g) => g.channelKey === activeChannel) || null;
  }, [activeChannel, groups]);

  const activeContact = useMemo(() => {
    if (activeChannel === "geral" || activeChannel.startsWith("grp:")) {
      return null;
    }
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
      if (silent && pollInFlightRef.current) return;
      if (silent && typeof document !== "undefined" && document.hidden) return;
      if (silent) pollInFlightRef.current = true;
      if (!silent) {
        const cached = channelCacheRef.current.get(channelKey);
        if (cached) {
          setMessages(cached);
          setLoading(false);
        } else {
          setLoading(true);
        }
      }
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
          allUsers?: ChatContact[];
          contacts?: ChatContact[];
          groups?: ChatGroup[];
          inbox?: ChatChannelSummary[];
          totalUnread?: number;
          messages?: ChatMessage[];
        };
        const nextAll = json.allUsers || [];
        const nextContacts = json.contacts || [];
        const nextGroups = json.groups || [];
        const nextInbox = json.inbox || [];
        const serverMessages: UiChatMessage[] = json.messages || [];

        const pendingList = pendingByChannelRef.current.get(channelKey) || [];
        const mergedMessages: UiChatMessage[] =
          pendingList.length > 0
            ? [...serverMessages, ...pendingList]
            : serverMessages;

        channelCacheRef.current.set(channelKey, mergedMessages);

        setAllUsers(nextAll);
        setContacts(nextContacts);
        setGroups(nextGroups);
        setInbox(nextInbox);
        if (activeChannelRef.current === channelKey) {
          setMessages(mergedMessages);
        }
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
        if (silent) pollInFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [markChannelRead, onUnreadCountChange]
  );

  useEffect(() => {
    prevMsgCountRef.current = 0;
    void fetchChatState(activeChannel, false);
    const timer = setInterval(() => {
      void fetchChatState(activeChannel, true);
    }, 2000);
    return () => clearInterval(timer);
  }, [activeChannel, fetchChatState]);

  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length]);

  const clearPendingImage = () => {
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingFile(null);
    setPendingPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const attachImageFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      onNotify("Envie apenas imagens (PNG, JPG, WEBP ou GIF).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify("Imagem muito grande. Escolha uma imagem menor que 10 MB.");
      return;
    }
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPendingFile(file);
    setPendingPreviewUrl(URL.createObjectURL(file));
    textareaRef.current?.focus();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          attachImageFile(
            new File([file], `print-${Date.now()}.png`, { type: file.type })
          );
          break;
        }
      }
    }
  };

  const handleSelectChannel = (channelKey: string) => {
    setActiveChannel(channelKey);
    setFilterMode("all");
    setSearchOpen(false);
    setSearchQuery("");
    setReplyingTo(null);
    setMobileShowThread(true);
    const cached = channelCacheRef.current.get(channelKey);
    if (cached) {
      setMessages(cached);
    }
  };

  const dispatchMessage = useCallback(
    async (
      tempId: string,
      targetChannel: string,
      recipientUsername: string | null,
      msgCategory: ChatCategory,
      text: string,
      imageFile: File | null,
      replyToId: string | null
    ) => {
      try {
        let attachmentUrl: string | null = null;
        let attachmentName: string | null = null;

        if (imageFile) {
          const optimized = await prepareChatImageFile(imageFile);
          const fd = new FormData();
          fd.append("file", optimized);
          const upRes = await fetch("/api/chat/upload", {
            method: "POST",
            body: fd,
          });
          const upJson = (await upRes.json()) as {
            url?: string;
            name?: string;
            error?: string;
          };
          if (!upRes.ok || !upJson.url) {
            throw new Error(upJson.error || "Falha ao enviar imagem");
          }
          attachmentUrl = upJson.url;
          attachmentName = upJson.name || imageFile.name;
        }

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channelKey: targetChannel,
            recipientUsername,
            category: msgCategory,
            body: text,
            attachmentUrl,
            attachmentName,
            replyToId,
          }),
        });
        const json = (await res.json()) as {
          message?: ChatMessage;
          error?: string;
        };
        if (!res.ok || !json.message) {
          throw new Error(json.error || "Falha ao enviar");
        }

        const confirmed = json.message;
        const restPending = (
          pendingByChannelRef.current.get(targetChannel) || []
        ).filter((m) => m.id !== tempId);
        pendingByChannelRef.current.set(targetChannel, restPending);

        const replaceInList = (list: UiChatMessage[]): UiChatMessage[] => {
          const withoutDup = list.filter((m) => m.id !== confirmed.id);
          const idx = withoutDup.findIndex((m) => m.id === tempId);
          if (idx >= 0) {
            const copy = [...withoutDup];
            copy[idx] = confirmed;
            return copy;
          }
          return [...withoutDup, confirmed];
        };

        const cached = channelCacheRef.current.get(targetChannel) || [];
        channelCacheRef.current.set(targetChannel, replaceInList(cached));

        if (activeChannelRef.current === targetChannel) {
          setMessages((prev) => replaceInList(prev));
        }
      } catch {
        const markFailed = (list: UiChatMessage[]): UiChatMessage[] =>
          list.map((m) =>
            m.id === tempId ? { ...m, clientStatus: "failed" as const } : m
          );

        const curPending = pendingByChannelRef.current.get(targetChannel) || [];
        pendingByChannelRef.current.set(targetChannel, markFailed(curPending));

        const cached = channelCacheRef.current.get(targetChannel) || [];
        channelCacheRef.current.set(targetChannel, markFailed(cached));

        if (activeChannelRef.current === targetChannel) {
          setMessages((prev) => markFailed(prev));
        }
      }
    },
    []
  );

  const handleSend = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = draft.trim();
    const imageFile = pendingFile;
    if (!text && !imageFile) return;

    const targetChannel = activeChannel;
    const recipientUsername = activeContact ? activeContact.username : null;
    const msgCategory = category;
    const currentReply = replyingTo;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();
    const localObjUrl = imageFile ? URL.createObjectURL(imageFile) : null;

    const optimisticMsg: UiChatMessage = {
      id: tempId,
      channelKey: targetChannel,
      senderUsername: currentUser.username.toLowerCase(),
      senderName: currentUser.displayName,
      senderHouse: currentUser.house,
      recipientUsername,
      category: msgCategory,
      body: text,
      attachmentUrl: localObjUrl,
      attachmentName: imageFile ? imageFile.name : null,
      replyToId: currentReply ? currentReply.id : null,
      replyPreview: currentReply,
      reactions: {},
      pinned: false,
      readBy: [currentUser.username.toLowerCase()],
      createdAt: nowIso,
      clientStatus: "sending",
      localFile: imageFile,
    };

    // 1. Limpa o campo, anexo e resposta IMEDIATAMENTE (0ms)
    setDraft("");
    setReplyingTo(null);
    clearPendingImage();
    setErrorMsg(null);
    if (filterMode !== "all" && filterMode !== msgCategory) {
      setFilterMode("all");
    }

    const curPending = pendingByChannelRef.current.get(targetChannel) || [];
    pendingByChannelRef.current.set(targetChannel, [
      ...curPending,
      optimisticMsg,
    ]);

    setMessages((prev) => {
      const next = [...prev, optimisticMsg];
      channelCacheRef.current.set(targetChannel, next);
      return next;
    });

    setInbox((prev) => {
      const idx = prev.findIndex((i) => i.channelKey === targetChannel);
      const updatedSummary: ChatChannelSummary = {
        channelKey: targetChannel,
        unreadCount: 0,
        lastMessageId: tempId,
        lastBody: text || "📷 Imagem",
        lastHasImage: Boolean(imageFile),
        lastSenderUsername: currentUser.username.toLowerCase(),
        lastSenderName: currentUser.displayName,
        lastCategory: msgCategory,
        lastCreatedAt: nowIso,
      };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = updatedSummary;
        return copy;
      }
      return [...prev, updatedSummary];
    });

    textareaRef.current?.focus();

    // 2. Upload + gravação em segundo plano
    void dispatchMessage(
      tempId,
      targetChannel,
      recipientUsername,
      msgCategory,
      text,
      imageFile,
      currentReply ? currentReply.id : null
    );
  };

  const handleRetrySend = (msg: UiChatMessage) => {
    const markSending = (list: UiChatMessage[]): UiChatMessage[] =>
      list.map((m) =>
        m.id === msg.id ? { ...m, clientStatus: "sending" as const } : m
      );
    const curPending = pendingByChannelRef.current.get(msg.channelKey) || [];
    pendingByChannelRef.current.set(msg.channelKey, markSending(curPending));
    setMessages((prev) => markSending(prev));

    void dispatchMessage(
      msg.id,
      msg.channelKey,
      msg.recipientUsername,
      msg.category,
      msg.body,
      msg.localFile || null,
      msg.replyToId
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleToggleReaction = async (msg: UiChatMessage, emoji: string) => {
    if (msg.clientStatus) return;
    setOpenReactionPickerId(null);
    const me = currentUser.username.toLowerCase();

    // Otimista (0ms)
    const applyLocal = (list: UiChatMessage[]) =>
      list.map((m) => {
        if (m.id !== msg.id) return m;
        const cur = { ...(m.reactions || {}) };
        const arr = [...(cur[emoji] || [])];
        const idx = arr.indexOf(me);
        if (idx >= 0) {
          arr.splice(idx, 1);
        } else {
          arr.push(me);
        }
        if (arr.length === 0) {
          delete cur[emoji];
        } else {
          cur[emoji] = arr;
        }
        return { ...m, reactions: cur };
      });

    setMessages((prev) => {
      const next = applyLocal(prev);
      channelCacheRef.current.set(msg.channelKey, next);
      return next;
    });

    try {
      const res = await fetch("/api/chat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_reaction",
          messageId: msg.id,
          emoji,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          reactions?: Record<string, string[]>;
        };
        if (json.reactions) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id ? { ...m, reactions: json.reactions! } : m
            )
          );
        }
      }
    } catch {
      // sincroniza no próximo poll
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
        msg.pinned
          ? "Mensagem desafixada."
          : "Mensagem fixada no topo da conversa!"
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

  const handleEnableDesktopFromChat = async () => {
    const perm = await requestDesktopPermission();
    setDeskPerm(perm);
    if (perm === "granted") {
      playDiscordLikeChime();
      showDesktopPopup({
        title: "🦉 Corujal — Pop-ups no PC ativados!",
        body: "Novas mensagens aparecerão no canto da sua tela igual ao Discord.",
        tag: "hp-chat-enabled",
      });
      onNotify("Notificações na tela do PC ativadas!");
    }
  };

  const openCreateGroupModal = () => {
    setGroupModalMode("create");
    setEditingGroupId(null);
    setGroupName("");
    setGroupDesc("");
    setGroupEmoji("⚡");
    setGroupMembers(contacts.map((c) => c.username));
    setGroupFormError(null);
  };

  const openEditGroupModal = (grp: ChatGroup) => {
    setGroupModalMode("edit");
    setEditingGroupId(grp.id);
    setGroupName(grp.name);
    setGroupDesc(grp.description);
    setGroupEmoji(grp.emoji);
    setGroupMembers(
      grp.members.filter(
        (m) => m.toLowerCase() !== currentUser.username.toLowerCase()
      )
    );
    setGroupFormError(null);
  };

  const toggleGroupMember = (uname: string) => {
    setGroupMembers((prev) =>
      prev.includes(uname) ? prev.filter((x) => x !== uname) : [...prev, uname]
    );
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupFormError(null);
    const cleanName = groupName.trim();
    if (cleanName.length < 2) {
      setGroupFormError("Digite um nome para o grupo (mín. 2 caracteres).");
      return;
    }

    setSavingGroup(true);
    try {
      if (groupModalMode === "create") {
        const res = await fetch("/api/chat/groups", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: cleanName,
            description: groupDesc.trim(),
            emoji: groupEmoji,
            members: groupMembers,
          }),
        });
        const json = (await res.json()) as {
          group?: ChatGroup;
          message?: string;
          error?: string;
        };
        if (!res.ok || !json.group) {
          setGroupFormError(json.error || "Não foi possível criar o grupo.");
          return;
        }
        setGroupModalMode(null);
        onNotify(json.message || `Grupo "${cleanName}" criado!`);
        setActiveChannel(json.group.channelKey);
        setMobileShowThread(true);
        void fetchChatState(json.group.channelKey, false);
      } else if (groupModalMode === "edit" && editingGroupId) {
        const res = await fetch("/api/chat/groups", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: editingGroupId,
            name: cleanName,
            description: groupDesc.trim(),
            members: groupMembers,
          }),
        });
        const json = (await res.json()) as { message?: string; error?: string };
        if (!res.ok) {
          setGroupFormError(json.error || "Não foi possível atualizar o grupo.");
          return;
        }
        setGroupModalMode(null);
        onNotify(json.message || "Grupo atualizado!");
        void fetchChatState(activeChannel, true);
      }
    } catch {
      setGroupFormError("Erro de conexão ao salvar o grupo.");
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!editingGroupId) return;
    setSavingGroup(true);
    try {
      const res = await fetch(
        `/api/chat/groups?id=${encodeURIComponent(editingGroupId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        setGroupFormError("Sem permissão para remover este grupo.");
        return;
      }
      setGroupModalMode(null);
      setActiveChannel("geral");
      onNotify("Grupo removido com sucesso.");
      void fetchChatState("geral", false);
    } finally {
      setSavingGroup(false);
    }
  };

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.pinned),
    [messages]
  );

  const visibleMessages = useMemo(() => {
    let list = messages;
    if (filterMode === "pinned") {
      list = list.filter((m) => m.pinned);
    } else if (filterMode !== "all") {
      list = list.filter((m) => m.category === filterMode);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.body.toLowerCase().includes(q) ||
          m.senderName.toLowerCase().includes(q) ||
          (m.attachmentName || "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [messages, filterMode, searchQuery]);

  const geralSummary = inboxMap.get("geral");
  const isGroupChannel = activeChannel === "geral" || Boolean(activeGroup);

  const activeGroupMemberContacts = useMemo(() => {
    if (activeChannel === "geral") return allUsers;
    if (!activeGroup) return [];
    const set = new Set(activeGroup.members.map((m) => m.toLowerCase()));
    return allUsers.filter((u) => set.has(u.username.toLowerCase()));
  }, [activeChannel, activeGroup, allUsers]);

  const canManageActiveGroup =
    Boolean(activeGroup) &&
    (currentUser.isAdmin ||
      activeGroup?.createdBy.toLowerCase() ===
        currentUser.username.toLowerCase());

  return (
    <div className="overflow-hidden rounded-2xl border border-amber-300/70 bg-[#fffdf8] shadow-sm">
      <div className="grid h-[calc(100vh-12rem)] min-h-[560px] grid-cols-1 lg:grid-cols-12">
        {/* Coluna Esquerda: Canais & DMs (estilo Discord) */}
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
                  Grupos, DMs, imagens &amp; reações
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openCreateGroupModal}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-400/15 px-2 py-1 text-[11px] font-bold text-amber-200 transition hover:bg-amber-400/25"
                title="Criar novo grupo de conversa"
              >
                <Plus className="h-3.5 w-3.5" />
                Grupo
              </button>
              <button
                type="button"
                onClick={() => void fetchChatState(activeChannel, false)}
                className="rounded-lg p-1.5 text-amber-200/80 transition hover:bg-white/10 hover:text-white"
                title="Atualizar conversas"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {/* Grupos de Alinhamento */}
            <div className="mb-1.5 flex items-center justify-between px-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                # Canais em Grupo ({1 + groups.length})
              </p>
              <button
                type="button"
                onClick={openCreateGroupModal}
                className="text-[10px] font-bold text-[#740001] hover:underline"
              >
                + Novo grupo
              </button>
            </div>

            <div className="mb-4 space-y-1.5">
              {/* Grupo Fixo: Alinhamento Geral (Todos) */}
              <button
                type="button"
                onClick={() => handleSelectChannel("geral")}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                  activeChannel === "geral"
                    ? "border-amber-500 bg-gradient-to-r from-[#fffaf0] to-white shadow-sm ring-1 ring-amber-400/70"
                    : "border-amber-200/80 bg-white/80 hover:border-amber-300 hover:bg-white"
                }`}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#740001] to-[#b8860b] text-amber-100 shadow-sm">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-extrabold text-stone-900">
                      # alinhamento-geral
                    </span>
                    {geralSummary?.lastCreatedAt && (
                      <span className="shrink-0 font-mono text-[10px] text-stone-400">
                        {formatShortTime(geralSummary.lastCreatedAt)}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] font-semibold text-[#740001]">
                    Todos ({allUsers.length || contacts.length + 1} membros)
                  </p>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p className="truncate text-[11px] text-stone-500">
                      {geralSummary
                        ? `${geralSummary.lastSenderName}: ${
                            geralSummary.lastHasImage && !geralSummary.lastBody
                              ? "📷 Imagem"
                              : geralSummary.lastBody
                          }`
                        : "Envie um alinhamento para toda a equipe"}
                    </p>
                    {geralSummary && geralSummary.unreadCount > 0 && (
                      <span className="shrink-0 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        {geralSummary.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>

              {/* Grupos Personalizados */}
              {groups.map((grp) => {
                const summary = inboxMap.get(grp.channelKey);
                const isSelected = activeChannel === grp.channelKey;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => handleSelectChannel(grp.channelKey)}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-amber-500 bg-white shadow-sm ring-1 ring-amber-400/70"
                        : "border-transparent bg-white/65 hover:border-amber-200 hover:bg-white"
                    }`}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/70 bg-[#1a132b] text-lg">
                      {grp.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-stone-900">
                          # {grp.name}
                        </span>
                        {summary?.lastCreatedAt && (
                          <span className="shrink-0 font-mono text-[10px] text-stone-400">
                            {formatShortTime(summary.lastCreatedAt)}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-medium text-amber-800/80">
                        Grupo · {grp.members.length} membros
                      </p>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-stone-500">
                          {summary
                            ? `${summary.lastSenderName}: ${
                                summary.lastHasImage && !summary.lastBody
                                  ? "📷 Imagem"
                                  : summary.lastBody
                              }`
                            : grp.description || "Nenhuma mensagem ainda"}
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

            {/* Conversas Individuais 1 a 1 */}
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
                            ? summary.lastHasImage && !summary.lastBody
                              ? "📷 Imagem"
                              : summary.lastBody
                            : "Clique para conversar no privado"}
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

        {/* Coluna Direita: Mensagens, Drag & Drop de Imagens & Composer */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDraggingFile) setIsDraggingFile(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setIsDraggingFile(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file) attachImageFile(file);
          }}
          className={`relative flex min-h-0 flex-col bg-[#fffdf8] lg:col-span-8 ${
            mobileShowThread ? "flex" : "hidden lg:flex"
          }`}
        >
          {/* Overlay de Drag & Drop */}
          {isDraggingFile && (
            <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-amber-500 bg-[#1a132b]/85 text-amber-100 backdrop-blur-sm">
              <ImagePlus className="h-10 w-10 text-amber-300" />
              <p className="mt-2 font-display text-sm font-bold">
                Solte a imagem aqui para enviar no Corujal
              </p>
            </div>
          )}

          {/* Banner sutil para ativar Pop-up na tela do PC (estilo Discord) */}
          {deskPerm === "default" && (
            <div className="flex items-center justify-between gap-2 border-b border-amber-300/80 bg-gradient-to-r from-amber-100/90 to-amber-50 px-4 py-2 text-[11px] text-amber-950">
              <span className="flex items-center gap-1.5 font-semibold">
                <BellRing className="h-3.5 w-3.5 text-[#740001]" />
                Quer receber pop-ups na tela do PC igual ao Discord quando
                chegar mensagem ou aviso?
              </span>
              <button
                type="button"
                onClick={() => void handleEnableDesktopFromChat()}
                className="shrink-0 rounded-lg bg-[#1a132b] px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-[#2a1c44]"
              >
                Ativar Pop-ups
              </button>
            </div>
          )}

          {/* Cabeçalho da Conversa */}
          <div className="border-b border-amber-200/80 bg-[#fffaf0] px-4 py-3">
            <div className="flex items-start justify-between gap-2">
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
                        direta
                      </p>
                    </div>
                  </>
                ) : activeGroup ? (
                  <>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-[#1a132b] text-base">
                      {activeGroup.emoji}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-stone-900">
                        # {activeGroup.name}
                      </h3>
                      <p className="truncate text-[11px] text-stone-500">
                        {activeGroup.description ||
                          `Grupo personalizado · ${activeGroup.members.length} membros`}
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
                        # alinhamento-geral (Todos)
                      </h3>
                      <p className="truncate text-[11px] text-stone-500">
                        Alinhamento geral recebido por todos os usuários ativos
                      </p>
                    </div>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen((prev) => !prev);
                    if (searchOpen) setSearchQuery("");
                  }}
                  className={`rounded-lg border p-1.5 transition ${
                    searchOpen
                      ? "border-amber-500 bg-[#1a132b] text-amber-200"
                      : "border-amber-300 bg-white text-stone-600 hover:bg-amber-50"
                  }`}
                  title="Buscar mensagens nesta conversa"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
                {canManageActiveGroup && activeGroup && (
                  <button
                    type="button"
                    onClick={() => openEditGroupModal(activeGroup)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 transition hover:bg-amber-50"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Membros
                  </button>
                )}
              </div>
            </div>

            {searchOpen && (
              <div className="mt-2.5 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-400" />
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar texto, remetente ou nome de imagem..."
                    className="w-full rounded-lg border border-amber-300 bg-white py-1.5 pl-8 pr-3 text-xs text-stone-800 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="text-xs font-semibold text-stone-500 hover:text-stone-800"
                  >
                    Limpar
                  </button>
                )}
              </div>
            )}

            {/* Participantes visíveis quando for Grupo */}
            {isGroupChannel && activeGroupMemberContacts.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  No grupo:
                </span>
                {activeGroupMemberContacts.map((m) => (
                  <span
                    key={m.username}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700"
                  >
                    <span>{HOGWARTS_HOUSES[m.house].emoji}</span>
                    <span>{m.displayName}</span>
                  </span>
                ))}
              </div>
            )}

            {/* Filtros por tipo */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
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
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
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
                    {pinnedMessages[pinnedMessages.length - 1].body ||
                      "📷 Imagem fixada"}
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

          {/* Feed de Mensagens */}
          <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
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
                  {activeGroup ? activeGroup.emoji : isGroupChannel ? "🏛️" : "🦉"}
                </div>
                <p className="text-sm font-bold text-stone-700">
                  {searchQuery
                    ? "Nenhuma mensagem encontrada para essa busca"
                    : filterMode === "all"
                      ? isGroupChannel
                        ? "Inicie o alinhamento geral com o grupo!"
                        : "Nenhuma mensagem ainda nesta conversa"
                      : "Nenhuma mensagem com este filtro"}
                </p>
                <p className="mt-1 max-w-xs text-xs text-stone-500">
                  Dica: você pode colar prints direto com{" "}
                  <kbd className="rounded border border-stone-300 bg-white px-1 font-mono text-[10px]">
                    Ctrl+V
                  </kbd>{" "}
                  ou arrastar uma imagem para cá!
                </p>
              </div>
            ) : (
              visibleMessages.map((msg, idx) => {
                const isVoldemort =
                  msg.senderUsername.toLowerCase() === "lord_voldemort";
                const isMine =
                  !isVoldemort &&
                  msg.senderUsername.toLowerCase() ===
                    currentUser.username.toLowerCase();
                const cat = CHAT_CATEGORY_META[msg.category];
                const house = HOGWARTS_HOUSES[msg.senderHouse];
                const prev = visibleMessages[idx - 1];
                const showDateBadge =
                  !prev ||
                  formatDayBadge(prev.createdAt) !==
                    formatDayBadge(msg.createdAt);

                const othersReadNames = msg.readBy
                  .filter(
                    (u) => u.toLowerCase() !== msg.senderUsername.toLowerCase()
                  )
                  .map((u) => userDisplayMap.get(u.toLowerCase()) || u);

                const canManage = isMine || currentUser.isAdmin;
                const reactionEntries = Object.entries(
                  msg.reactions || {}
                ).filter(([, users]) => users.length > 0);
                const myUsername = currentUser.username.toLowerCase();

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
                      className={`group flex flex-col ${
                        isMine ? "items-end" : "items-start"
                      }`}
                    >
                      <div className="relative max-w-[88%] sm:max-w-[76%]">
                        {/* Barra flutuante de ações estilo Discord ao passar o mouse */}
                        {!msg.clientStatus && (
                          <div
                            className={`absolute -top-3.5 z-10 hidden items-center gap-0.5 rounded-lg border border-amber-300/80 bg-[#fffdf8] px-1 py-0.5 shadow-md group-hover:flex ${
                              isMine ? "right-2" : "left-2"
                            }`}
                          >
                            {["👍", "✅", "👀"].map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void handleToggleReaction(msg, em)}
                                className="rounded px-1 py-0.5 text-xs transition hover:scale-110 hover:bg-amber-100"
                                title={`Reagir com ${em}`}
                              >
                                {em}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                setOpenReactionPickerId((cur) =>
                                  cur === msg.id ? null : msg.id
                                )
                              }
                              className="rounded p-1 text-stone-500 hover:bg-amber-100 hover:text-stone-800"
                              title="Mais reações"
                            >
                              <SmilePlus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReplyingTo({
                                  id: msg.id,
                                  senderName: msg.senderName,
                                  body: msg.body,
                                  hasImage: Boolean(msg.attachmentUrl),
                                });
                                textareaRef.current?.focus();
                              }}
                              className="rounded p-1 text-stone-500 hover:bg-amber-100 hover:text-stone-800"
                              title="Responder citando esta mensagem"
                            >
                              <CornerUpLeft className="h-3.5 w-3.5" />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleTogglePin(msg)}
                                  className="rounded p-1 text-stone-500 hover:bg-amber-100 hover:text-amber-800"
                                  title={
                                    msg.pinned ? "Desafixar" : "Fixar no topo"
                                  }
                                >
                                  {msg.pinned ? (
                                    <PinOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Pin className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(msg)}
                                  className="rounded p-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                                  title="Excluir mensagem"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}

                        {/* Picker expandido de emojis */}
                        {openReactionPickerId === msg.id && (
                          <div
                            className={`absolute -top-11 z-20 flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-2 py-1 shadow-xl ${
                              isMine ? "right-2" : "left-2"
                            }`}
                          >
                            {QUICK_REACTIONS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() =>
                                  void handleToggleReaction(msg, em)
                                }
                                className="rounded-lg p-1 text-sm transition hover:scale-125 hover:bg-amber-100"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Balão da mensagem */}
                        <div
                          className={`rounded-2xl border px-3.5 py-2.5 shadow-sm ${
                            isVoldemort
                              ? "border-emerald-500/70 bg-gradient-to-br from-[#071c14] via-[#0b2a1e] to-[#081c14] text-emerald-50 ring-1 ring-emerald-400/20"
                              : isMine
                                ? "border-amber-400/40 bg-[#1a132b] text-amber-50"
                                : `bg-white text-stone-900 ${cat.bubbleBorderClass}`
                          }`}
                        >
                          {/* Cabeçalho remetente + categoria + fixada */}
                          {(!isMine ||
                            isVoldemort ||
                            msg.category !== "geral" ||
                            msg.pinned) && (
                            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                              {isVoldemort ? (
                                <>
                                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-950 text-xs">
                                    🐍
                                  </span>
                                  <span className="text-xs font-extrabold text-emerald-200">
                                    Lord Voldemort
                                  </span>
                                  <span className="inline-flex items-center rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                                    Assistente · Auditoria
                                  </span>
                                </>
                              ) : (
                                !isMine && (
                                  <span className="text-xs font-bold text-stone-900">
                                    {house.emoji} {msg.senderName}
                                  </span>
                                )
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
                          )}

                          {/* Citação de Resposta (estilo Discord) */}
                          {msg.replyPreview && (
                            <div
                              className={`mb-2 rounded-lg border-l-2 px-2.5 py-1.5 text-[11px] ${
                                isMine
                                  ? "border-amber-400 bg-white/10 text-amber-100/85"
                                  : "border-[#740001] bg-amber-50/80 text-stone-600"
                              }`}
                            >
                              <span className="block text-[10px] font-bold">
                                ↩ {msg.replyPreview.senderName}
                              </span>
                              <span className="line-clamp-1">
                                {msg.replyPreview.hasImage &&
                                !msg.replyPreview.body
                                  ? "📷 Imagem"
                                  : msg.replyPreview.body || "📷 Imagem"}
                              </span>
                            </div>
                          )}

                          {/* Imagem anexada */}
                          {msg.attachmentUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  url: msg.attachmentUrl!,
                                  name: msg.attachmentName || "imagem.png",
                                })
                              }
                              className="mb-2 block overflow-hidden rounded-xl border border-amber-300/40 bg-black/10 transition hover:opacity-95"
                              title="Clique para ampliar a imagem"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={msg.attachmentUrl}
                                alt={msg.attachmentName || "Imagem enviada"}
                                className="max-h-72 w-auto max-w-full rounded-xl object-contain"
                                loading="lazy"
                              />
                            </button>
                          )}

                          {/* Texto */}
                          {msg.body && (
                            <p className="whitespace-pre-wrap break-words text-xs leading-relaxed sm:text-[13px]">
                              {msg.body}
                            </p>
                          )}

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
                                  msg.clientStatus === "sending"
                                    ? "Enviando..."
                                    : msg.clientStatus === "failed"
                                      ? "Falha ao enviar"
                                      : othersReadNames.length > 0
                                        ? `Lido por: ${othersReadNames.join(", ")}`
                                        : "Enviada (aguardando leitura)"
                                }
                              >
                                {msg.clientStatus === "sending" ? (
                                  <Clock className="h-3 w-3 animate-pulse text-amber-300/80" />
                                ) : msg.clientStatus === "failed" ? (
                                  <button
                                    type="button"
                                    onClick={() => handleRetrySend(msg)}
                                    className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 font-semibold text-rose-200 hover:bg-rose-500/35"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Reenviar
                                  </button>
                                ) : othersReadNames.length > 0 ? (
                                  <>
                                    <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                                    <span>
                                      {isGroupChannel
                                        ? `Lido por ${othersReadNames.join(", ")}`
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

                        {/* Chips de Reações estilo Discord */}
                        {reactionEntries.length > 0 && (
                          <div
                            className={`mt-1 flex flex-wrap gap-1 ${
                              isMine ? "justify-end" : "justify-start"
                            }`}
                          >
                            {reactionEntries.map(([emoji, users]) => {
                              const reactedByMe = users.includes(myUsername);
                              const names = users
                                .map((u) => userDisplayMap.get(u) || u)
                                .join(", ");
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() =>
                                    void handleToggleReaction(msg, emoji)
                                  }
                                  title={`Reagido por: ${names}`}
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold transition ${
                                    reactedByMe
                                      ? "border-amber-500 bg-amber-100 text-amber-950 shadow-sm"
                                      : "border-stone-200 bg-white text-stone-700 hover:border-amber-300 hover:bg-amber-50"
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  <span className="font-mono text-[10px]">
                                    {users.length}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer estilo Discord */}
          <form
            onSubmit={handleSend}
            className="border-t border-amber-200/80 bg-[#fbf6ea] p-3"
          >
            {/* Barra de "Respondendo a..." */}
            {replyingTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-stone-700">
                <div className="flex min-w-0 items-center gap-2">
                  <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-[#740001]" />
                  <span className="shrink-0 font-bold text-stone-900">
                    Respondendo a {replyingTo.senderName}:
                  </span>
                  <span className="truncate text-stone-600">
                    {replyingTo.body || (replyingTo.hasImage ? "📷 Imagem" : "")}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="rounded p-0.5 text-stone-500 hover:bg-amber-200/60 hover:text-stone-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Prévia de imagem anexada antes de enviar */}
            {pendingPreviewUrl && pendingFile && (
              <div className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-white p-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingPreviewUrl}
                    alt="Prévia"
                    className="h-12 w-12 rounded-lg border border-stone-200 object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-stone-800">
                      {pendingFile.name}
                    </p>
                    <p className="text-[10px] text-stone-500">
                      {(pendingFile.size / 1024).toFixed(0)} KB · Pronta para
                      enviar
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearPendingImage}
                  className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                  title="Remover imagem"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Tags operacionais */}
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
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) attachImageFile(f);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-white text-stone-700 shadow-sm transition hover:border-amber-500 hover:bg-amber-50 hover:text-[#740001]"
                title="Enviar imagem (ou cole print com Ctrl+V)"
              >
                <ImagePlus className="h-5 w-5" />
              </button>

              <textarea
                ref={textareaRef}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder={
                  activeContact
                    ? `Mensagem para ${activeContact.displayName}... (Enter envia · Ctrl+V cola print)`
                    : activeGroup
                      ? `Mensagem em #${activeGroup.name}... (Enter envia · Ctrl+V cola print)`
                      : "Mensagem em #alinhamento-geral... (Enter envia · Ctrl+V cola print)"
                }
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-amber-300/80 bg-white px-3.5 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20 sm:text-sm"
              />
              <button
                type="submit"
                disabled={!draft.trim() && !pendingFile}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#740001] via-[#9c1c1e] to-[#b8860b] px-4 text-xs font-bold text-amber-50 shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-stone-500">
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="h-3 w-3 text-amber-700" />
                {activeContact
                  ? `DM privada com ${activeContact.displayName}`
                  : activeGroup
                    ? `Grupo #${activeGroup.name} (${activeGroup.members.length} membros)`
                    : `Grupo Geral (${allUsers.length || contacts.length + 1} usuários)`}
              </span>
              <span>Ctrl+V cola imagem · Arraste e solte para anexar</span>
            </div>
          </form>
        </section>
      </div>

      {/* Lightbox de Zoom de Imagem */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0916]/90 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-[92vw]"
          >
            <div className="mb-2 flex items-center justify-between gap-3 text-amber-50">
              <span className="truncate text-xs font-semibold">
                {lightboxImage.name}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxImage.url}
                  target="_blank"
                  rel="noreferrer"
                  download={lightboxImage.name}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-amber-100 hover:bg-white/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  Abrir / Baixar
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              className="max-h-[82vh] max-w-[90vw] rounded-2xl border border-amber-400/30 object-contain shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Grupo */}
      {groupModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0916]/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-400/50 bg-[#fffdf8] shadow-2xl">
            <div className="flex items-center justify-between border-b border-amber-400/30 bg-gradient-to-r from-[#1a132b] to-[#3a1624] px-5 py-4 text-amber-50">
              <div className="flex items-center gap-2">
                <span className="text-lg">{groupEmoji}</span>
                <h3 className="font-display text-sm font-bold tracking-wide text-amber-100">
                  {groupModalMode === "create"
                    ? "Criar Novo Grupo de Conversa"
                    : "Editar Grupo & Participantes"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGroupModalMode(null)}
                className="rounded-lg p-1 text-amber-200/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGroup} className="space-y-4 p-5">
              {groupModalMode === "create" && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                    Ícone do Grupo
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {GROUP_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setGroupEmoji(em)}
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border text-base transition ${
                          groupEmoji === em
                            ? "border-amber-500 bg-amber-100 ring-1 ring-amber-400"
                            : "border-stone-200 bg-white hover:border-amber-300"
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Nome do Grupo
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Ex: Control Desk, Alinhamento Sábado, Liderança..."
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Objetivo / Descrição (opcional)
                </label>
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Ex: Alinhamento rápido das escalas e TMA"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-stone-700">
                    Participantes (você já está incluído)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setGroupMembers(
                        groupMembers.length === contacts.length
                          ? []
                          : contacts.map((c) => c.username)
                      )
                    }
                    className="text-[11px] font-bold text-[#740001] hover:underline"
                  >
                    {groupMembers.length === contacts.length
                      ? "Desmarcar todos"
                      : "Selecionar todos"}
                  </button>
                </div>

                <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/70 p-2">
                  {contacts.map((c) => {
                    const checked = groupMembers.includes(c.username);
                    const h = HOGWARTS_HOUSES[c.house];
                    return (
                      <label
                        key={c.username}
                        className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition ${
                          checked
                            ? "border-amber-400 bg-amber-50/80 font-semibold text-stone-900"
                            : "border-transparent bg-white text-stone-700 hover:border-stone-200"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleGroupMember(c.username)}
                            className="h-4 w-4 rounded border-stone-300 text-[#740001] focus:ring-amber-500"
                          />
                          <span>{h.emoji}</span>
                          <span>{c.displayName}</span>
                        </span>
                        <span className="text-[10px] text-stone-500">
                          {c.roleTitle}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {groupFormError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {groupFormError}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {groupModalMode === "edit" ? (
                  <button
                    type="button"
                    disabled={savingGroup}
                    onClick={() => void handleDeleteGroup()}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGroupModalMode(null)}
                    className="rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingGroup}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#740001] to-[#b8860b] px-4 py-2 text-xs font-bold text-amber-50 shadow-sm hover:brightness-110 disabled:opacity-60"
                  >
                    {savingGroup && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {groupModalMode === "create"
                      ? "Criar Grupo"
                      : "Salvar Alterações"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
