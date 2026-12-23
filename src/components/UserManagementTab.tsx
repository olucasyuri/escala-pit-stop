"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Unlock,
  UserPlus,
  Users,
} from "lucide-react";
import {
  HOGWARTS_HOUSES,
  type AuthUser,
  type HogwartsHouse,
  type ManagedUser,
} from "@/lib/hogwartsTheme";

interface UserManagementTabProps {
  currentUser: AuthUser;
  onNotify: (message: string) => void;
}

function slugifyLogin(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._-]/g, "");
}

function formatDateTimeBr(iso: string | null): string {
  if (!iso) return "Nunca entrou";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function UserManagementTab({
  currentUser,
  onNotify,
}: UserManagementTabProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form Novo Usuário
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [password, setPassword] = useState("qaz@123");
  const [roleTitle, setRoleTitle] = useState("Operações Call Center");
  const [house, setHouse] = useState<HogwartsHouse>("gryffindor");
  const [isAdmin, setIsAdmin] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyUsername, setBusyUsername] = useState<string | null>(null);

  // Conector Meta Muse (WhatsApp)
  const [museLoading, setMuseLoading] = useState(true);
  const [museBusy, setMuseBusy] = useState(false);
  const [museShowKey, setMuseShowKey] = useState(false);
  const [museData, setMuseData] = useState<{
    enabled: boolean;
    apiKey: string;
    endpointUrl: string;
    lastUsedAt: string | null;
    requestCount: number;
    tools: Array<{ name: string; description: string }>;
  } | null>(null);

  const loadMuseConfig = useCallback(async () => {
    setMuseLoading(true);
    try {
      const res = await fetch("/api/muse-config", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        enabled: boolean;
        apiKey: string;
        endpointUrl: string;
        lastUsedAt: string | null;
        requestCount: number;
        tools: Array<{ name: string; description: string }>;
      };
      setMuseData(json);
    } catch {
      // silencioso
    } finally {
      setMuseLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMuseConfig();
  }, [loadMuseConfig]);

  const handleMuseToggle = async () => {
    if (!museData) return;
    setMuseBusy(true);
    try {
      const res = await fetch("/api/muse-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", enabled: !museData.enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setMuseData(json);
      onNotify(
        json.enabled
          ? "Conector Meta Muse ativado!"
          : "Conector Meta Muse pausado."
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Erro ao alternar Muse.");
    } finally {
      setMuseBusy(false);
    }
  };

  const handleMuseRotate = async () => {
    if (
      !window.confirm(
        "Gerar uma nova API Key? A chave antiga deixará de funcionar imediatamente no Muse."
      )
    ) {
      return;
    }
    setMuseBusy(true);
    try {
      const res = await fetch("/api/muse-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate_key" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setMuseData(json);
      setMuseShowKey(true);
      onNotify("Nova API Key gerada! Atualize no cofre do Muse.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Erro ao rotacionar chave.");
    } finally {
      setMuseBusy(false);
    }
  };

  const copyText = async (txt: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onNotify(okMsg);
    } catch {
      onNotify("Não foi possível copiar automaticamente.");
    }
  };

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/users", { cache: "no-store" });
      const json = (await res.json()) as {
        users?: ManagedUser[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(json.error || "Não foi possível carregar os usuários.");
        return;
      }
      setUsers(json.users || []);
    } catch {
      setErrorMsg("Erro de conexão ao consultar usuários.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleDisplayNameChange = (val: string) => {
    setDisplayName(val);
    if (!usernameTouched) {
      setUsername(slugifyLogin(val));
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = displayName.trim();
    const cleanLogin = slugifyLogin(username || cleanName);

    if (cleanName.length < 2) {
      setFormError("Informe o nome do usuário (mínimo 2 letras).");
      return;
    }
    if (cleanLogin.length < 2) {
      setFormError("Informe um login válido (sem espaços).");
      return;
    }
    if (password.trim().length < 4) {
      setFormError("A senha inicial precisa ter pelo menos 4 caracteres.");
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: cleanName,
          username: cleanLogin,
          password: password.trim(),
          roleTitle: roleTitle.trim() || "Equipe Operações",
          house,
          isAdmin,
        }),
      });
      const json = (await res.json()) as {
        user?: ManagedUser;
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        setFormError(json.error || "Não foi possível criar o usuário.");
        return;
      }

      onNotify(
        json.message || `Usuário ${cleanName} criado com sucesso!`
      );
      setDisplayName("");
      setUsername("");
      setUsernameTouched(false);
      setPassword("qaz@123");
      setRoleTitle("Operações Call Center");
      setHouse("gryffindor");
      setIsAdmin(false);
      await loadUsers();
    } catch {
      setFormError("Erro de conexão ao criar usuário.");
    } finally {
      setCreating(false);
    }
  };

  const handleResetPassword = async (target: ManagedUser) => {
    setBusyUsername(target.username);
    try {
      const res = await fetch("/api/auth/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_password",
          targetUsername: target.username,
          newPassword: "qaz@123",
        }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        onNotify(json.error || "Erro ao redefinir senha.");
        return;
      }
      onNotify(
        `Senha de ${target.displayName} redefinida para a padrão (qaz@123).`
      );
      await loadUsers();
    } finally {
      setBusyUsername(null);
    }
  };

  const handleToggleActive = async (target: ManagedUser) => {
    setBusyUsername(target.username);
    try {
      const res = await fetch("/api/auth/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_active",
          targetUsername: target.username,
          active: !target.active,
        }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        onNotify(json.error || "Erro ao atualizar acesso.");
        return;
      }
      onNotify(
        json.message ||
          (!target.active
            ? `Acesso de ${target.displayName} reativado.`
            : `Acesso de ${target.displayName} bloqueado.`)
      );
      await loadUsers();
    } finally {
      setBusyUsername(null);
    }
  };

  const handleToggleAdmin = async (target: ManagedUser) => {
    setBusyUsername(target.username);
    try {
      const res = await fetch("/api/auth/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_admin",
          targetUsername: target.username,
          isAdmin: !target.isAdmin,
        }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        onNotify(json.error || "Erro ao atualizar permissão.");
        return;
      }
      onNotify(json.message || "Permissão atualizada.");
      await loadUsers();
    } finally {
      setBusyUsername(null);
    }
  };

  const activeCount = users.filter((u) => u.active).length;

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#1a132b] via-[#241638] to-[#3a1624] p-5 text-amber-50 shadow-sm sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/45 bg-amber-400/15 text-amber-300">
            <Crown className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300/85">
              Painel Exclusivo do Gerente · {currentUser.displayName}
            </p>
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-50">
              Livro de Admissões — Acessos ao Portal
            </h2>
            <p className="mt-0.5 text-xs text-amber-200/75">
              Crie novos usuários, redefina senhas para o padrão (
              <span className="font-mono font-bold text-amber-200">qaz@123</span>
              ) ou bloqueie acessos. Novos usuários aparecem automaticamente na
              tela de login.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="rounded-xl border border-amber-400/30 bg-white/10 px-3.5 py-2 text-center">
            <span className="block text-[10px] text-amber-200/70">Ativos</span>
            <strong className="font-mono text-base text-amber-200">
              {activeCount}/{users.length}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="rounded-xl border border-amber-400/35 bg-white/10 p-2.5 text-amber-200 transition hover:bg-white/20"
            title="Atualizar lista"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form: Criar Novo Usuário */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-amber-300/60 bg-[#fffdf8] p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2 border-b border-amber-200/70 pb-3">
              <UserPlus className="h-4 w-4 text-[#740001]" />
              <h3 className="font-display text-sm font-bold text-[#1f1630]">
                Cadastrar Novo Usuário
              </h3>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Nome do Usuário
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => handleDisplayNameChange(e.target.value)}
                  placeholder="Ex: Fernanda, Henrique, Mariana..."
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Login de Acesso
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsernameTouched(true);
                      setUsername(e.target.value);
                    }}
                    placeholder="ex: fernanda"
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-mono text-xs text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Senha Inicial
                  </label>
                  <input
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="qaz@123"
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-mono text-xs text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Cargo / Setor
                </label>
                <input
                  type="text"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="Ex: Control Desk, Supervisão, Call Center"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                  Casa de Hogwarts
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(HOGWARTS_HOUSES) as HogwartsHouse[]).map(
                    (hKey) => {
                      const h = HOGWARTS_HOUSES[hKey];
                      const selected = house === hKey;
                      return (
                        <button
                          key={hKey}
                          type="button"
                          onClick={() => setHouse(hKey)}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition ${
                            selected
                              ? "border-amber-500 bg-amber-50 text-stone-900 ring-1 ring-amber-400"
                              : "border-stone-200 bg-white text-stone-700 hover:border-amber-300"
                          }`}
                        >
                          <span>{h.emoji}</span>
                          <span>{h.name}</span>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/50 px-3 py-2.5 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={isAdmin}
                  onChange={(e) => setIsAdmin(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-[#740001] focus:ring-amber-500"
                />
                <span>
                  <strong>Permissão de Gerente</strong> (também pode criar e
                  gerenciar usuários)
                </span>
              </label>

              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={creating}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#740001] via-[#9c1c1e] to-[#b8860b] px-4 py-2.5 text-xs font-bold text-amber-50 shadow-sm transition hover:brightness-110 disabled:opacity-60"
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {creating ? "Criando acesso..." : "Criar Acesso no Portal"}
              </button>
            </form>
          </div>
        </div>

        {/* Lista de Usuários Existentes */}
        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-amber-300/60 bg-[#fffdf8] p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between border-b border-amber-200/70 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#1f1630]" />
                <h3 className="font-display text-sm font-bold text-[#1f1630]">
                  Bruxos com Acesso ({users.length})
                </h3>
              </div>
              <span className="text-[11px] text-stone-500">
                Cada usuário pode alterar sua senha no menu
              </span>
            </div>

            {errorMsg && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-stone-500">
                <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                Consultando o Livro de Admissões...
              </div>
            ) : (
              <div className="space-y-3">
                {users.map((u) => {
                  const h = HOGWARTS_HOUSES[u.house];
                  const isSelf =
                    u.username.toLowerCase() ===
                    currentUser.username.toLowerCase();
                  const busy = busyUsername === u.username;

                  return (
                    <div
                      key={u.id}
                      className={`rounded-xl border p-3.5 transition ${
                        u.active
                          ? "border-amber-200/80 bg-white"
                          : "border-stone-200 bg-stone-100/75 opacity-75"
                      }`}
                    >
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/60 bg-amber-50 text-lg">
                            {h.emoji}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-stone-900">
                                {u.displayName}
                              </span>
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-600">
                                @{u.username}
                              </span>
                              {u.isAdmin && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#740001] px-2 py-0.5 text-[10px] font-bold text-amber-100">
                                  <Crown className="h-2.5 w-2.5" />
                                  Gerente
                                </span>
                              )}
                              {!u.active && (
                                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                  Bloqueado
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500">
                              <span>
                                {h.name} · {u.roleTitle}
                              </span>
                              <span>
                                Último acesso: {formatDateTimeBr(u.lastLoginAt)}
                              </span>
                              {u.mustChangePassword ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                  <KeyRound className="h-3 w-3" />
                                  Senha padrão
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Senha pessoal
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleResetPassword(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                            title="Redefinir senha para o padrão qaz@123"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Resetar (qaz@123)
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleAdmin(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
                                title={
                                  u.isAdmin
                                    ? "Remover permissão de gerente"
                                    : "Conceder permissão de gerente"
                                }
                              >
                                <ShieldCheck className="h-3 w-3" />
                                {u.isAdmin ? "Tirar Gerente" : "Tornar Gerente"}
                              </button>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleActive(u)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                                  u.active
                                    ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                {u.active ? (
                                  <>
                                    <Lock className="h-3 w-3" />
                                    Bloquear
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="h-3 w-3" />
                                    Reativar
                                  </>
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Conector Meta Muse (WhatsApp) — MCP / REST somente leitura */}
      <section className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-emerald-100 bg-gradient-to-r from-[#0b231d] via-[#12263a] to-[#1a132b] px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/20 text-emerald-200">
              <MessageSquare className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold">
                  Conector Meta Muse (WhatsApp) — MCP &amp; REST
                </h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    museData?.enabled
                      ? "bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40"
                      : "bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/40"
                  }`}
                >
                  {museData?.enabled ? "Ativo · Somente leitura" : "Pausado"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-emerald-100/80">
                Permite perguntar no WhatsApp ao <strong>Muse da Meta</strong> sobre a fila da TV, rechamados de hoje, Agenda PITSTOP, escala e atrasos.
              </p>
            </div>
          </div>

          {museData && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-white/10 px-2.5 py-1 font-mono text-[10px] text-emerald-100">
                {museData.requestCount} consulta(s) · último:{" "}
                {museData.lastUsedAt ? formatDateTimeBr(museData.lastUsedAt) : "nunca"}
              </span>
              <button
                type="button"
                disabled={museBusy}
                onClick={() => void handleMuseToggle()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition disabled:opacity-60 ${
                  museData.enabled
                    ? "bg-rose-500/90 text-white hover:bg-rose-500"
                    : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                }`}
              >
                <Power className="h-3.5 w-3.5" />
                {museData.enabled ? "Pausar" : "Ativar"}
              </button>
            </div>
          )}
        </div>

        <div className="space-y-4 p-5 text-xs">
          {museLoading && !museData ? (
            <div className="flex items-center gap-2 text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando configuração do conector...
            </div>
          ) : museData ? (
            <>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    URL do Endpoint MCP / REST
                  </span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={museData.endpointUrl}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(museData.endpointUrl, "URL do endpoint copiada!")
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                    >
                      <Copy className="h-3 w-3" />
                      Copiar
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    API Key Secreta (Bearer Token)
                  </span>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type={museShowKey ? "text" : "password"}
                      readOnly
                      value={museData.apiKey}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setMuseShowKey((v) => !v)}
                      title={museShowKey ? "Ocultar chave" : "Mostrar chave"}
                      className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                    >
                      {museShowKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          museData.apiKey,
                          "API Key copiada! Cole no cofre seguro do Muse quando ele pedir."
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                    >
                      <Copy className="h-3 w-3" />
                      Copiar
                    </button>
                    <button
                      type="button"
                      disabled={museBusy}
                      onClick={() => void handleMuseRotate()}
                      title="Gerar nova API Key"
                      className="rounded-lg border border-amber-300 bg-amber-50 p-1.5 text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-emerald-950">
                    📲 Mensagem pronta para enviar ao Muse (WhatsApp / app)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        `Crie um conector customizado para minha operação em ${museData.endpointUrl} usando transporte HTTP MCP com autenticação Bearer API Key. Me peça a chave para salvar no cofre seguro.`,
                        "Mensagem copiada! Cole no chat do Muse."
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                  >
                    <Copy className="h-3 w-3" />
                    Copiar Comando
                  </button>
                </div>
                <p className="mt-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-800">
                  Crie um conector customizado para minha operação em {museData.endpointUrl} usando transporte HTTP MCP com autenticação Bearer API Key. Me peça a chave para salvar no cofre seguro.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {museData.tools.map((t) => (
                  <div
                    key={t.name}
                    className="rounded-xl border border-slate-200 bg-white p-2.5"
                  >
                    <code className="text-[11px] font-bold text-emerald-800">
                      {t.name}
                    </code>
                    <p className="mt-1 text-[11px] leading-snug text-slate-600">
                      {t.description}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-slate-500">
              Não foi possível carregar o conector Muse.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
