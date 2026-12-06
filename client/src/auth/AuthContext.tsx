import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { fetchMe, login as apiLogin, register as apiRegister } from "../api/client";
import { readAuthToken, writeAuthToken } from "../config";
import type { User } from "../types";

interface AuthState {
  user: User | null;
  /** True until the stored token has been checked. */
  loading: boolean;
  isOfficial: boolean;
  isAdmin: boolean;
  login(email: string, password: string): Promise<User>;
  register(name: string, email: string, password: string): Promise<User>;
  logout(): void;
  refresh(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => !!readAuthToken());

  const refresh = useCallback(async () => {
    if (!readAuthToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const { user: me, token } = await fetchMe();
      writeAuthToken(token); // carries the current role
      setUser(me);
    } catch {
      writeAuthToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      isOfficial: user?.role === "OFFICIAL" || user?.role === "ADMIN",
      isAdmin: user?.role === "ADMIN",
      async login(email, password) {
        const r = await apiLogin(email, password);
        writeAuthToken(r.token);
        setUser(r.user);
        return r.user;
      },
      async register(name, email, password) {
        const r = await apiRegister(name, email, password);
        writeAuthToken(r.token);
        setUser(r.user);
        return r.user;
      },
      logout() {
        writeAuthToken(null);
        setUser(null);
      },
      refresh,
    }),
    [user, loading, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
