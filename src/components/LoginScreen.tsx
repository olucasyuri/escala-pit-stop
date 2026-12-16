"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Sparkles,
  User,
  Wand2,
} from "lucide-react";
import {
  AUTHORIZED_WIZARDS,
  HOGWARTS_HOUSES,
  WIZARDING_QUOTES,
  type AuthUser,
  type HogwartsHouse,
  type PublicWizardItem,
} from "@/lib/hogwartsTheme";

interface LoginScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

interface FloatingCandle {
  id: number;
  left: string;
  top: string;
  height: number;
  delay: string;
  duration: string;
}

const FLOATING_CANDLES: FloatingCandle[] = [
  { id: 1, left: "7%", top: "14%", height: 52, delay: "0s", duration: "5.2s" },
  { id: 2, left: "16%", top: "32%", height: 42, delay: "1.1s", duration: "6.0s" },
  { id: 3, left: "26%", top: "10%", height: 58, delay: "0.6s", duration: "5.8s" },
  { id: 4, left: "76%", top: "12%", height: 54, delay: "0.4s", duration: "5.5s" },
  { id: 5, left: "86%", top: "28%", height: 46, delay: "1.5s", duration: "6.3s" },
  { id: 6, left: "92%", top: "15%", height: 38, delay: "2.1s", duration: "4.9s" },
  { id: 7, left: "11%", top: "74%", height: 44, delay: "0.8s", duration: "6.1s" },
  { id: 8, left: "88%", top: "70%", height: 48, delay: "1.7s", duration: "5.4s" },
];

const STARS = [
  { left: "10%", top: "18%", size: 2, delay: "0s" },
  { left: "22%", top: "8%", size: 3, delay: "1.2s" },
  { left: "35%", top: "16%", size: 2, delay: "0.5s" },
  { left: "48%", top: "6%", size: 3, delay: "1.8s" },
  { left: "63%", top: "14%", size: 2, delay: "0.9s" },
  { left: "78%", top: "7%", size: 3, delay: "2.1s" },
  { left: "84%", top: "46%", size: 2, delay: "0.3s" },
  { left: "15%", top: "55%", size: 2, delay: "1.5s" },
  { left: "29%", top: "82%", size: 3, delay: "0.7s" },
  { left: "71%", top: "85%", size: 2, delay: "1.9s" },
  { left: "54%", top: "90%", size: 3, delay: "1.1s" },
  { left: "4%", top: "40%", size: 2, delay: "2.4s" },
  { left: "95%", top: "52%", size: 3, delay: "0.2s" },
];

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [wizards, setWizards] = useState<PublicWizardItem[]>(() =>
    AUTHORIZED_WIZARDS.map((w) => ({
      username: w.username,
      displayName: w.displayName,
      house: w.defaultHouse,
      roleTitle: w.roleTitle,
    }))
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [lumos, setLumos] = useState(true);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [mousePos, setMousePos] = useState({ x: 50, y: 35 });

  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/wizards", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { wizards?: PublicWizardItem[] } | null) => {
        if (active && json?.wizards && json.wizards.length > 0) {
          setWizards(json.wizards);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const matchedWizard = wizards.find(
    (w) =>
      w.username === username.trim().toLowerCase() ||
      w.displayName.toLowerCase() === username.trim().toLowerCase()
  );
  const activeHouse: HogwartsHouse = matchedWizard?.house || "gryffindor";
  const houseMeta = HOGWARTS_HOUSES[activeHouse];
  const currentQuote = WIZARDING_QUOTES[quoteIdx % WIZARDING_QUOTES.length];

  useEffect(() => {
    const timer = setInterval(() => {
      setQuoteIdx((prev) => (prev + 1) % WIZARDING_QUOTES.length);
    }, 9000);
    return () => clearInterval(timer);
  }, []);

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setMousePos({ x, y });
  };

  const handleQuickSelect = (wizardUsername: string) => {
    setUsername(wizardUsername);
    setErrorMsg(null);
    setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErrorMsg("Informe seu nome e a senha secreta para abrir o retrato.");
      setShakeKey((k) => k + 1);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const json = (await res.json()) as {
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !json.user) {
        setErrorMsg(
          json.error ||
            "Acesso negado pela Mulher Gorda! Usuário ou senha incorretos."
        );
        setShakeKey((k) => k + 1);
        setSubmitting(false);
        return;
      }

      setUnlocked(true);
      const loggedUser = json.user;
      setTimeout(() => {
        onAuthenticated(loggedUser);
      }, 650);
    } catch {
      setErrorMsg("Falha na coruja mensageira (erro de conexão). Tente novamente.");
      setShakeKey((k) => k + 1);
      setSubmitting(false);
    }
  };

  return (
    <div
      onMouseMove={handlePointerMove}
      className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#0c0916] px-4 py-8 text-amber-50 selection:bg-amber-400/30 selection:text-amber-100"
    >
      {/* Dynamic Lumos / Wand Spotlight */}
      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-500"
        style={{
          background: lumos
            ? `radial-gradient(620px circle at ${mousePos.x}% ${mousePos.y}%, rgba(212, 175, 55, 0.22), rgba(116, 0, 1, 0.08) 42%, rgba(12, 9, 22, 0.96) 78%)`
            : `radial-gradient(360px circle at ${mousePos.x}% ${mousePos.y}%, rgba(212, 175, 55, 0.08), rgba(12, 9, 22, 0.98) 72%)`,
        }}
      />

      {/* Ambient Great Hall Gradient */}
      <div
        className="pointer-events-none fixed inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(ellipse at top, rgba(48, 28, 74, 0.55) 0%, rgba(12, 9, 22, 0.1) 55%, rgba(9, 6, 17, 0.95) 100%)",
        }}
      />

      {/* Twinkling Starfield */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {STARS.map((star, idx) => (
          <span
            key={idx}
            className="hp-twinkle absolute rounded-full bg-amber-200"
            style={{
              left: star.left,
              top: star.top,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDelay: star.delay,
            }}
          />
        ))}
      </div>

      {/* Floating Great Hall Candles */}
      <div className="pointer-events-none fixed inset-0 hidden overflow-hidden sm:block">
        {FLOATING_CANDLES.map((candle) => (
          <div
            key={candle.id}
            className="hp-float-candle absolute flex flex-col items-center"
            style={{
              left: candle.left,
              top: candle.top,
              animationDelay: candle.delay,
              animationDuration: candle.duration,
              opacity: lumos ? 0.9 : 0.32,
            }}
          >
            {/* Flame */}
            <div className="hp-flicker relative mb-0.5 flex items-center justify-center">
              <div className="h-3.5 w-2 rounded-full bg-gradient-to-t from-amber-500 via-yellow-300 to-white blur-[0.4px]" />
              <div className="absolute h-8 w-8 rounded-full bg-amber-400/25 blur-md" />
            </div>
            {/* Wax Body */}
            <div
              className="w-2.5 rounded-b-sm rounded-t-[2px] bg-gradient-to-b from-[#f8eed6] via-[#e7d6b1] to-[#c7b185] shadow-md"
              style={{ height: `${candle.height}px` }}
            />
          </div>
        ))}
      </div>

      {/* Top Controls: Lumos / Nox Toggle & Platform 9 3/4 Badge */}
      <div className="fixed left-4 right-4 top-4 z-20 flex items-center justify-between">
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-[#171126]/85 px-3.5 py-1.5 text-xs font-semibold text-amber-200 backdrop-blur-md">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#740001] text-[10px] font-black text-amber-200 ring-1 ring-amber-400/50">
            9¾
          </span>
          <span className="font-display tracking-wide">Plataforma 9¾ · Gestão</span>
        </div>

        <button
          type="button"
          onClick={() => setLumos((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-[#171126]/85 px-3.5 py-1.5 text-xs font-semibold text-amber-200 shadow-lg backdrop-blur-md transition hover:border-amber-300/70 hover:bg-[#231938]"
          title="Acender ou apagar a varinha (Lumos / Nox)"
        >
          {lumos ? (
            <>
              <Flame className="h-3.5 w-3.5 text-amber-300" />
              <span>Lumos Ativo</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-indigo-300" />
              <span>Modo Nox</span>
            </>
          )}
        </button>
      </div>

      {/* Main Interactive Card */}
      <div
        key={shakeKey}
        className={`relative z-10 w-full max-w-[470px] ${
          errorMsg ? "hp-shake" : ""
        }`}
      >
        {/* Outer Enchanted Gold Frame */}
        <div
          className="relative overflow-hidden rounded-3xl border border-amber-400/40 bg-gradient-to-b from-[#1a132b]/95 via-[#140f22]/95 to-[#100c1b]/95 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
          style={{ boxShadow: houseMeta.glowStyle }}
        >
          {/* Decorative Corner Filigree */}
          <div className="pointer-events-none absolute left-3 top-3 h-5 w-5 rounded-tl-lg border-l-2 border-t-2 border-amber-400/50" />
          <div className="pointer-events-none absolute right-3 top-3 h-5 w-5 rounded-tr-lg border-r-2 border-t-2 border-amber-400/50" />
          <div className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 rounded-bl-lg border-b-2 border-l-2 border-amber-400/50" />
          <div className="pointer-events-none absolute bottom-3 right-3 h-5 w-5 rounded-br-lg border-b-2 border-r-2 border-amber-400/50" />

          {/* Crest + Title */}
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/50 bg-gradient-to-br from-[#740001] via-[#4a0e1d] to-[#1a132b] shadow-lg shadow-amber-900/30">
              {/* Custom Deathly Hallows + Lightning Spark SVG */}
              <svg
                viewBox="0 0 64 64"
                className="h-10 w-10 text-amber-300"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="32,8 56,52 8,52" />
                <circle cx="32" cy="37" r="13.5" />
                <line x1="32" y1="8" x2="32" y2="52" />
              </svg>
            </div>

            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-amber-300/85">
              Ministério da Escala · Call Center &amp; Control Desk
            </p>
            <h1 className="font-display mt-1.5 text-2xl font-bold tracking-wide text-amber-100 sm:text-[26px]">
              Mapa do Maroto Ops
            </h1>
            <p className="mt-1 text-xs italic text-amber-200/70">
              “Eu juro solenemente não fazer nada de bom.”
            </p>
          </div>

          {/* Quick Wizard Selector */}
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/75">
                Bruxos Autorizados
              </span>
              <span className="text-[10px] text-amber-300/70">
                Clique para selecionar
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {wizards.map((wiz) => {
                const h = HOGWARTS_HOUSES[wiz.house];
                const isSelected =
                  username.trim().toLowerCase() === wiz.username ||
                  username.trim().toLowerCase() ===
                    wiz.displayName.toLowerCase();
                return (
                  <button
                    key={wiz.username}
                    type="button"
                    onClick={() => handleQuickSelect(wiz.username)}
                    className={`group flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition ${
                      isSelected
                        ? "border-amber-300 bg-amber-400/15 shadow-md shadow-amber-500/10 ring-1 ring-amber-300/60"
                        : "border-amber-400/20 bg-white/[0.03] hover:border-amber-400/45 hover:bg-white/[0.07]"
                    }`}
                  >
                    <span className="text-lg transition-transform group-hover:scale-110">
                      {h.emoji}
                    </span>
                    <span className="mt-1 truncate max-w-full text-xs font-bold text-amber-50">
                      {wiz.displayName}
                    </span>
                    <span className="text-[9px] font-medium text-amber-200/65">
                      {h.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="hp-username"
                className="mb-1.5 flex items-center justify-between text-xs font-semibold text-amber-100/90"
              >
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-amber-300" />
                  Usuário
                </span>
                {matchedWizard && (
                  <span className="rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    {houseMeta.emoji} {houseMeta.name}
                  </span>
                )}
              </label>
              <input
                id="hp-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="Ex: Yuri, Zenaide, Jannekeli ou Diniz"
                className="w-full rounded-xl border border-amber-400/30 bg-[#0d0a17]/90 px-3.5 py-2.5 text-sm font-medium text-amber-50 placeholder:text-amber-200/35 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-400/25"
              />
            </div>

            <div>
              <label
                htmlFor="hp-password"
                className="mb-1.5 flex items-center justify-between text-xs font-semibold text-amber-100/90"
              >
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                  Senha Secreta do Retrato
                </span>
                <span className="text-[10px] text-amber-200/55">
                  Editável após entrar
                </span>
              </label>
              <div className="relative">
                <input
                  ref={passwordInputRef}
                  id="hp-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="Digite sua senha..."
                  className="w-full rounded-xl border border-amber-400/30 bg-[#0d0a17]/90 py-2.5 pl-3.5 pr-10 text-sm font-medium text-amber-50 placeholder:text-amber-200/35 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-400/25"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-amber-200/60 transition hover:bg-white/10 hover:text-amber-100"
                  title={showPassword ? "Ocultar senha" : "Revelio (mostrar senha)"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/45 bg-rose-950/60 px-3 py-2.5 text-xs font-medium text-rose-200">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            {unlocked && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/45 bg-emerald-950/60 px-3 py-2.5 text-xs font-bold text-emerald-200">
                <Sparkles className="h-4 w-4 animate-spin text-amber-300" />
                <span>Alohomora! Abrindo o Mapa do Maroto...</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || unlocked}
              className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl border border-amber-300/60 bg-gradient-to-r from-[#740001] via-[#9c1c1e] to-[#b8860b] px-4 py-3 text-sm font-bold text-amber-50 shadow-lg shadow-amber-900/30 transition hover:brightness-110 disabled:opacity-65"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-amber-200" />
                  <span>Lançando Alohomora...</span>
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4 text-amber-200 transition-transform group-hover:-rotate-12" />
                  <span>Alohomora — Entrar no Portal</span>
                </>
              )}
            </button>
          </form>

          {/* Interactive Quote Footer */}
          <button
            type="button"
            onClick={() =>
              setQuoteIdx((prev) => (prev + 1) % WIZARDING_QUOTES.length)
            }
            className="mt-5 w-full rounded-xl border border-amber-400/20 bg-white/[0.03] px-3.5 py-2.5 text-left transition hover:border-amber-400/40 hover:bg-white/[0.06]"
            title="Clique para trocar a citação mágica"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300/80">
                <Sparkles className="h-3 w-3" />
                Profeta Diário · Clique para nova frase
              </span>
              <span className="text-[10px] text-amber-200/50">
                {quoteIdx + 1}/{WIZARDING_QUOTES.length}
              </span>
            </div>
            <p className="mt-1 text-[11px] italic leading-relaxed text-amber-100/80">
              “{currentQuote.quote}”
            </p>
            <p className="mt-0.5 text-right text-[10px] font-semibold text-amber-300/75">
              — {currentQuote.author}
            </p>
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-amber-200/45">
          Acesso restrito · Escala 5×2 Call Center &amp; Control Desk
        </p>
      </div>
    </div>
  );
}
