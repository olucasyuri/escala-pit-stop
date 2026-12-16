"use client";

import React, { useCallback, useState } from "react";
import { EscalaApp } from "@/components/EscalaApp";
import { LoginScreen } from "@/components/LoginScreen";
import type { AuthUser } from "@/lib/hogwartsTheme";

interface AuthShellProps {
  initialUser: AuthUser | null;
}

export function AuthShell({ initialUser }: AuthShellProps) {
  const [user, setUser] = useState<AuthUser | null>(initialUser);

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
