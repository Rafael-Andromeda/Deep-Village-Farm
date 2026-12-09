export interface StoredSession {
  token: string;
  expiresAt: number;
  user: {
    id: number;
    username: string;
    role: string;
  };
}

const SESSION_KEY = "dvf_auth_session";

/**
 * Stores ONLY authentication session credentials in browser storage.
 * Gameplay state (level, EXP, inventory, plots, quests) remains authoritative on the SQLite backend.
 */
export const StorageService = {
  getSession(): StoredSession | null {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StoredSession>;
      if (!parsed || typeof parsed.token !== "string" || !parsed.token) {
        this.clearSession();
        return null;
      }
      if (typeof parsed.expiresAt === "number" && parsed.expiresAt <= Date.now()) {
        this.clearSession();
        return null;
      }
      if (!parsed.user || typeof parsed.user.username !== "string") {
        this.clearSession();
        return null;
      }
      return parsed as StoredSession;
    } catch {
      this.clearSession();
      return null;
    }
  },

  setSession(session: StoredSession): void {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  },

  clearSession(): void {
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage access errors during teardown.
    }
  },
};
