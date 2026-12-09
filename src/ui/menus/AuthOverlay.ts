import { ApiClient, ApiError } from "@/services/ApiClient";
import { GameSessionStore } from "@/services/GameSessionStore";
import { StorageService } from "@/services/StorageService";

export interface AuthOverlayCallbacks {
  onAuthenticated: () => void;
  onStartWorld: () => void;
}

export class AuthOverlay {
  private root: HTMLDivElement;
  private mode: "login" | "register" = "login";
  private loading = false;
  private errorMessage = "";
  private infoMessage = "";
  private unsubscribe?: () => void;

  constructor(
    parent: HTMLElement,
    private readonly callbacks: AuthOverlayCallbacks,
  ) {
    this.root = document.createElement("div");
    this.root.id = "dvf-auth-overlay";
    Object.assign(this.root.style, {
      position: "fixed",
      inset: "0",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      pointerEvents: "none",
      zIndex: "20",
      fontFamily: "monospace",
    });
    parent.appendChild(this.root);
    this.unsubscribe = GameSessionStore.subscribe(() => this.render());
    void this.tryRecoverSession();
  }

  setNotice(message: string, isError = false): void {
    if (isError) {
      this.errorMessage = message;
      this.infoMessage = "";
    } else {
      this.infoMessage = message;
      this.errorMessage = "";
    }
    this.render();
  }

  private async tryRecoverSession(): Promise<void> {
    const stored = StorageService.getSession();
    if (!stored) {
      GameSessionStore.setSession(null);
      this.render();
      return;
    }

    this.loading = true;
    this.infoMessage = "Memulihkan sesi pemain dari server...";
    this.errorMessage = "";
    this.render();

    try {
      GameSessionStore.setSession(stored);
      await GameSessionStore.refreshFromServer();
      this.infoMessage = `Sesi aktif sebagai ${stored.user.username}.`;
      this.callbacks.onAuthenticated();
    } catch (err) {
      StorageService.clearSession();
      GameSessionStore.setSession(null);
      this.errorMessage = err instanceof ApiError ? err.message : "Sesi tidak berlaku, silakan login ulang.";
      this.infoMessage = "";
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async handleSubmit(username: string, password: string): Promise<void> {
    if (this.loading) return;
    const trimmed = username.trim();
    if (!trimmed || !password) {
      this.errorMessage = "Username dan password wajib diisi.";
      this.render();
      return;
    }

    this.loading = true;
    this.errorMessage = "";
    this.infoMessage = this.mode === "register" ? "Mendaftarkan akun baru..." : "Masuk ke server...";
    this.render();

    try {
      if (this.mode === "register") {
        await ApiClient.register(trimmed, password);
      }
      const session = await ApiClient.login(trimmed, password);
      GameSessionStore.setSession(session);
      await GameSessionStore.refreshFromServer();
      this.infoMessage = `Berhasil masuk sebagai ${session.user.username}.`;
      this.callbacks.onAuthenticated();
    } catch (err) {
      this.errorMessage = err instanceof ApiError ? err.message : "Gagal menghubungi server.";
      this.infoMessage = "";
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async handleLogout(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.render();
    try {
      await ApiClient.logout();
      GameSessionStore.setSession(null);
      this.infoMessage = "Berhasil logout.";
      this.errorMessage = "";
    } finally {
      this.loading = false;
      this.render();
    }
  }

  render(): void {
    const session = GameSessionStore.session;
    const state = GameSessionStore.playerState;

    this.root.innerHTML = "";
    const card = document.createElement("div");
    Object.assign(card.style, {
      pointerEvents: "auto",
      width: "min(380px, 92vw)",
      background: "rgba(18, 30, 22, 0.94)",
      border: "2px solid #7fa663",
      borderRadius: "10px",
      padding: "18px 20px",
      color: "#f3f0d5",
      boxShadow: "0 14px 36px rgba(0, 0, 0, 0.55)",
      marginTop: "48px",
    });

    const title = document.createElement("div");
    title.textContent = "DEEP VILLAGE FARM — LOGIN";
    Object.assign(title.style, {
      fontSize: "15px",
      fontWeight: "bold",
      letterSpacing: "0.5px",
      color: "#e6efb7",
      marginBottom: "10px",
      textAlign: "center",
    });
    card.appendChild(title);

    if (this.errorMessage) {
      const errBox = document.createElement("div");
      errBox.dataset.testid = "auth-error";
      errBox.textContent = this.errorMessage;
      Object.assign(errBox.style, {
        background: "#4d1f24",
        border: "1px solid #d16b73",
        color: "#ffd9dc",
        padding: "8px 10px",
        borderRadius: "6px",
        fontSize: "12px",
        marginBottom: "10px",
      });
      card.appendChild(errBox);
    }

    if (this.infoMessage) {
      const infoBox = document.createElement("div");
      infoBox.dataset.testid = "auth-info";
      infoBox.textContent = this.infoMessage;
      Object.assign(infoBox.style, {
        background: "#203929",
        border: "1px solid #6b9e63",
        color: "#d9f3d2",
        padding: "8px 10px",
        borderRadius: "6px",
        fontSize: "12px",
        marginBottom: "10px",
      });
      card.appendChild(infoBox);
    }

    if (session && state) {
      const summary = document.createElement("div");
      summary.dataset.testid = "auth-session-summary";
      summary.innerHTML = [
        `<div><strong>Pemain:</strong> ${session.user.username} (${session.user.role})</div>`,
        `<div><strong>Level:</strong> ${state.progress.level} &nbsp;|&nbsp; <strong>EXP:</strong> ${state.progress.currentExp}/${state.progress.expToNextLevel}</div>`,
        `<div><strong>Area Terakhir:</strong> ${state.progress.currentVillage === "hidden-oasis" ? "Hidden Oasis" : "Meadow Windmill"}</div>`,
      ].join("");
      Object.assign(summary.style, {
        fontSize: "12px",
        lineHeight: "1.6",
        background: "rgba(255,255,255,0.05)",
        padding: "10px",
        borderRadius: "6px",
        marginBottom: "12px",
      });
      card.appendChild(summary);

      const btnRow = document.createElement("div");
      Object.assign(btnRow.style, { display: "flex", gap: "8px" });

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.dataset.testid = "auth-start-btn";
      playBtn.textContent = "Masuk Dunia Game";
      playBtn.disabled = this.loading;
      Object.assign(playBtn.style, {
        flex: "1",
        padding: "10px",
        background: "#4f7d3e",
        color: "#ffffff",
        border: "none",
        borderRadius: "6px",
        cursor: "pointer",
        fontFamily: "monospace",
        fontWeight: "bold",
      });
      playBtn.onclick = () => this.callbacks.onStartWorld();
      btnRow.appendChild(playBtn);

      const logoutBtn = document.createElement("button");
      logoutBtn.type = "button";
      logoutBtn.dataset.testid = "auth-logout-btn";
      logoutBtn.textContent = "Logout";
      logoutBtn.disabled = this.loading;
      Object.assign(logoutBtn.style, {
        padding: "10px 14px",
        background: "#453335",
        color: "#f5d7da",
        border: "1px solid #7f5559",
        borderRadius: "6px",
        cursor: "pointer",
        fontFamily: "monospace",
      });
      logoutBtn.onclick = () => void this.handleLogout();
      btnRow.appendChild(logoutBtn);

      card.appendChild(btnRow);
      this.root.appendChild(card);
      return;
    }

    const tabs = document.createElement("div");
    Object.assign(tabs.style, { display: "flex", gap: "6px", marginBottom: "12px" });
    for (const tabMode of ["login", "register"] as const) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.testid = `auth-tab-${tabMode}`;
      btn.textContent = tabMode === "login" ? "Login" : "Register";
      Object.assign(btn.style, {
        flex: "1",
        padding: "7px",
        background: this.mode === tabMode ? "#496b3b" : "#1f3024",
        color: "#f3f0d5",
        border: "1px solid #597c4c",
        borderRadius: "6px",
        cursor: "pointer",
        fontFamily: "monospace",
        fontWeight: this.mode === tabMode ? "bold" : "normal",
      });
      btn.onclick = () => {
        this.mode = tabMode;
        this.errorMessage = "";
        this.render();
      };
      tabs.appendChild(btn);
    }
    card.appendChild(tabs);

    const form = document.createElement("form");
    form.dataset.testid = "auth-form";
    Object.assign(form.style, { display: "flex", flexDirection: "column", gap: "10px" });

    const userInput = document.createElement("input");
    userInput.type = "text";
    userInput.name = "username";
    userInput.placeholder = "Username (huruf/angka/_/-)";
    userInput.autocomplete = "username";
    userInput.required = true;
    Object.assign(userInput.style, {
      padding: "9px 10px",
      background: "#101b14",
      color: "#f3f0d5",
      border: "1px solid #537449",
      borderRadius: "6px",
      fontFamily: "monospace",
    });

    const passInput = document.createElement("input");
    passInput.type = "password";
    passInput.name = "password";
    passInput.placeholder = "Password (min 8 karakter)";
    passInput.autocomplete = this.mode === "register" ? "new-password" : "current-password";
    passInput.required = true;
    Object.assign(passInput.style, {
      padding: "9px 10px",
      background: "#101b14",
      color: "#f3f0d5",
      border: "1px solid #537449",
      borderRadius: "6px",
      fontFamily: "monospace",
    });

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.dataset.testid = "auth-submit-btn";
    submitBtn.disabled = this.loading;
    submitBtn.textContent = this.loading
      ? "Memproses..."
      : this.mode === "register"
        ? "Daftar & Masuk"
        : "Login";
    Object.assign(submitBtn.style, {
      padding: "10px",
      background: "#4f7d3e",
      color: "#ffffff",
      border: "none",
      borderRadius: "6px",
      cursor: this.loading ? "wait" : "pointer",
      fontFamily: "monospace",
      fontWeight: "bold",
    });

    form.appendChild(userInput);
    form.appendChild(passInput);
    form.appendChild(submitBtn);
    form.onsubmit = (e) => {
      e.preventDefault();
      void this.handleSubmit(userInput.value, passInput.value);
    };

    card.appendChild(form);
    this.root.appendChild(card);
  }

  destroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.root.remove();
  }
}
