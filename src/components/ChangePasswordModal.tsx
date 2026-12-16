"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  HOGWARTS_HOUSES,
  type AuthUser,
  type HogwartsHouse,
} from "@/lib/hogwartsTheme";

interface ChangePasswordModalProps {
  user: AuthUser;
  onClose: () => void;
  onUserUpdated: (updatedUser: AuthUser) => void;
}

export function ChangePasswordModal({
  user,
  onClose,
  onUserUpdated,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingHouse, setSavingHouse] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const strengthScore =
    newPassword.length === 0
      ? 0
      : newPassword.length < 4
        ? 1
        : newPassword.length < 7
          ? 2
          : /[A-Z0-9@#$%!&*]/.test(newPassword)
            ? 3
            : 2;

  const strengthLabel =
    strengthScore === 0
      ? ""
      : strengthScore === 1
        ? "Feitiço fraco (mín. 4 caracteres)"
        : strengthScore === 2
          ? "Protego (Boa senha)"
          : "Protego Maxima (Senha forte!)";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setErrorMsg("Preencha todos os campos de senha.");
      return;
    }
    if (newPassword.trim().length < 4) {
      setErrorMsg("A nova senha precisa ter pelo menos 4 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("A confirmação não coincide com a nova senha.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword: newPassword.trim(),
        }),
      });
      const json = (await res.json()) as {
        user?: AuthUser;
        message?: string;
        error?: string;
      };

      if (!res.ok || !json.user) {
        setErrorMsg(json.error || "Não foi possível alterar sua senha.");
        setSaving(false);
        return;
      }

      onUserUpdated(json.user);
      setSuccessMsg(
        json.message || "Protego Maxima! Sua nova senha foi salva com sucesso."
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setErrorMsg("Erro de conexão ao salvar nova senha.");
    } finally {
      setSaving(false);
    }
  };

  const handleSelectHouse = async (house: HogwartsHouse) => {
    if (house === user.house || savingHouse) return;
    setSavingHouse(true);
    try {
      const res = await fetch("/api/auth/house", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ house }),
      });
      const json = (await res.json()) as { user?: AuthUser };
      if (res.ok && json.user) {
        onUserUpdated(json.user);
      }
    } finally {
      setSavingHouse(false);
    }
  };

  const currentHouse = HOGWARTS_HOUSES[user.house];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0916]/75 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-amber-400/50 bg-[#fffdf8] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-400/30 bg-gradient-to-r from-[#1a132b] via-[#241638] to-[#3a1624] px-5 py-4 text-amber-50">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/45 bg-amber-400/15 text-lg">
              {currentHouse.emoji}
            </div>
            <div>
              <h2 className="font-display text-sm font-bold tracking-wide text-amber-100">
                Perfil &amp; Senha Secreta — {user.displayName}
              </h2>
              <p className="text-[11px] text-amber-200/75">
                {currentHouse.name} · {user.roleTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-amber-200/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[82vh] overflow-y-auto p-5">
          {user.mustChangePassword && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Você ainda está usando a senha padrão. Atualize abaixo para sua
                senha pessoal — ela fica salva criptografada no Supabase.
              </span>
            </div>
          )}

          {/* House Selector */}
          <div className="mb-5">
            <label className="mb-2 block text-xs font-bold text-stone-700">
              Sua Casa de Hogwarts (Chapéu Seletor)
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(HOGWARTS_HOUSES) as HogwartsHouse[]).map((hKey) => {
                const h = HOGWARTS_HOUSES[hKey];
                const active = user.house === hKey;
                return (
                  <button
                    key={hKey}
                    type="button"
                    disabled={savingHouse}
                    onClick={() => void handleSelectHouse(hKey)}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                      active
                        ? "border-amber-500 bg-amber-50 text-stone-900 ring-1 ring-amber-400"
                        : "border-stone-200 bg-white text-stone-700 hover:border-amber-300 hover:bg-amber-50/40"
                    }`}
                  >
                    <span className="text-base">{h.emoji}</span>
                    <div className="min-w-0">
                      <p className="truncate font-bold">{h.name}</p>
                      <p className="truncate text-[10px] font-normal text-stone-500">
                        {h.traits}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Password Change Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="flex items-center justify-between border-t border-stone-200 pt-4">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-800">
                <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                Atualizar Minha Senha
              </span>
              <button
                type="button"
                onClick={() => setShowPasswords((p) => !p)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:underline"
              >
                {showPasswords ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Ocultar
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Mostrar
                  </>
                )}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Senha Atual
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Digite sua senha atual"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Nova Senha
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo de 4 caracteres"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
              {strengthScore > 0 && (
                <div className="mt-1.5">
                  <div className="flex gap-1">
                    {[1, 2, 3].map((step) => (
                      <div
                        key={step}
                        className={`h-1.5 flex-1 rounded-full ${
                          strengthScore >= step
                            ? strengthScore === 1
                              ? "bg-rose-500"
                              : strengthScore === 2
                                ? "bg-amber-500"
                                : "bg-emerald-600"
                            : "bg-stone-200"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="mt-1 text-[10px] font-semibold text-stone-500">
                    {strengthLabel}
                  </p>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Confirmar Nova Senha
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Fechar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#740001] to-[#b8860b] px-4 py-2 text-xs font-bold text-amber-50 shadow-sm transition hover:brightness-110 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {saving ? "Salvando..." : "Salvar Nova Senha"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
