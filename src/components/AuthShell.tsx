"use client";

import React, { useCallback, useEffect, useState } from "react";
import { EscalaApp } from "@/components/EscalaApp";
import { LoginScreen } from "@/components/LoginScreen";
import type { AuthUser } from "@/lib/hogwartsTheme";

interface AuthShellProps {
  initialUser: AuthUser | null;
}

export function AuthShell({ initialUser }: AuthShellProps) {
  const [user, setUser] = useState<AuthUser | null>(initialUser);

  // Sincroniza permissões (ex.: isAdmin/house/mustChangePassword) com o Supabase ao abrir
  useEffect(() => {
    if (!initialUser) return;
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { user?: AuthUser | null } | null) => {
        if (active && json && "user" in json) {
          setUser(json.user ?? null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialUser]);

  const handleLogout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
    }
  }, []);

  if (!user) {
    return <LoginScreen onAuthenticated={(u) => setUser(u)} />;
  }

  return (
    <EscalaApp
      currentUser={user}
      onUserChange={(u) => setUser(u)}
      onLogout={handleLogout}
    />
  );
}
