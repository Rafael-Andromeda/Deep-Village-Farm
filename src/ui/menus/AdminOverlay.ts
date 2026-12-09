import { ApiClient, ApiError, type AdminPlayerDetail, type AdminPlayerSummary } from "@/services/ApiClient";
import { GameSessionStore } from "@/services/GameSessionStore";

export class AdminOverlay {
  private root: HTMLDivElement;
  private isOpen = false;
  private loading = false;
  private players: AdminPlayerSummary[] = [];
  private selectedDetail: AdminPlayerDetail | null = null;
  private statusMessage = "";
  private statusIsError = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "dvf-admin-overlay";
    Object.assign(this.root.style, {
      position: "fixed",
      inset: "0",
      display: "none",
      alignItems: "center",
      justifyContent: "center",
      background: "rgba(5, 8, 12, 0.72)",
      zIndex: "45",
      fontFamily: "monospace",
      padding: "16px",
    });
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return this.isOpen;
  }

  async open(): Promise<void> {
    if (GameSessionStore.session?.user.role !== "admin") {
      GameSessionStore.notify("403: Hanya akun admin yang dapat mengakses Panel Admin.", "error");
      return;
    }
    this.isOpen = true;
    this.statusMessage = "";
    this.statusIsError = false;
    GameSessionStore.setModalOpen(true);
    await this.loadPlayers();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.style.display = "none";
    GameSessionStore.setModalOpen(false);
  }

  private async loadPlayers(): Promise<void> {
    this.loading = true;
    this.render();
    try {
      const res = await ApiClient.adminListPlayers();
      this.players = res.players;
      if (this.selectedDetail) {
        this.selectedDetail = await ApiClient.adminGetPlayer(this.selectedDetail.user.id);
      } else if (this.players.length > 0) {
        this.selectedDetail = await ApiClient.adminGetPlayer(this.players[0].id);
      }
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Gagal memuat data admin.";
      this.statusIsError = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async selectPlayer(id: number): Promise<void> {
    this.loading = true;
    this.render();
    try {
      this.selectedDetail = await ApiClient.adminGetPlayer(id);
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Gagal memuat detail pemain.";
      this.statusIsError = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async runAdminMutation(label: string, fn: () => Promise<void>): Promise<void> {
    if (this.loading || !this.selectedDetail) return;
    this.loading = true;
    this.statusMessage = `${label}...`;
    this.statusIsError = false;
    this.render();
    try {
      await fn();
      await this.loadPlayers();
      if (this.selectedDetail?.user.id === GameSessionStore.session?.user.id) {
        await GameSessionStore.refreshFromServer();
      }
      this.statusMessage = `${label} berhasil.`;
      this.statusIsError = false;
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Mutasi admin gagal.";
      this.statusIsError = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private render(): void {
    if (!this.isOpen) {
      this.root.style.display = "none";
      return;
    }
    this.root.style.display = "flex";
    this.root.innerHTML = "";

    const panel = document.createElement("div");
    Object.assign(panel.style, {
      width: "min(780px, 95vw)",
      maxHeight: "88vh",
      overflowY: "auto",
      background: "#131c24",
      border: "2px solid #75a8d3",
      borderRadius: "10px",
      padding: "16px 18px",
      color: "#e8eff5",
      fontSize: "12px",
    });

    const header = document.createElement("div");
    Object.assign(header.style, {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      borderBottom: "1px solid #30475c",
      paddingBottom: "8px",
      marginBottom: "10px",
    });
    header.innerHTML = `<strong style="font-size:15px;color:#9cd0f8;">ADMIN PANEL — QA & CBT MANAGEMENT</strong>`;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "Tutup [ESC]";
    Object.assign(closeBtn.style, {
      padding: "5px 10px",
      background: "#2d3c4a",
      color: "#fff",
      border: "1px solid #597691",
      borderRadius: "5px",
      cursor: "pointer",
      fontFamily: "monospace",
    });
    closeBtn.onclick = () => this.close();
    header.appendChild(closeBtn);
    panel.appendChild(header);

    if (this.statusMessage) {
      const msg = document.createElement("div");
      msg.textContent = this.statusMessage;
      Object.assign(msg.style, {
        padding: "7px 10px",
        borderRadius: "5px",
        marginBottom: "10px",
        background: this.statusIsError ? "#4d1f24" : "#1c382c",
        border: `1px solid ${this.statusIsError ? "#d16b73" : "#67b28a"}`,
      });
      panel.appendChild(msg);
    }

    const playerTabs = document.createElement("div");
    Object.assign(playerTabs.style, { display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" });
    for (const p of this.players) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = `#${p.id} ${p.username} (Lv.${p.level})`;
      const selected = this.selectedDetail?.user.id === p.id;
      Object.assign(b.style, {
        padding: "5px 9px",
        background: selected ? "#2d5c82" : "#1d2a35",
        color: "#e8eff5",
        border: "1px solid #4d708e",
        borderRadius: "5px",
        cursor: "pointer",
        fontFamily: "monospace",
      });
      b.onclick = () => void this.selectPlayer(p.id);
      playerTabs.appendChild(b);
    }
    panel.appendChild(playerTabs);

    const detail = this.selectedDetail;
    if (detail) {
      const summary = document.createElement("div");
      Object.assign(summary.style, {
        background: "rgba(255,255,255,0.04)",
        padding: "10px",
        borderRadius: "6px",
        marginBottom: "10px",
        lineHeight: "1.55",
      });
      summary.innerHTML = [
        `<div><strong>User:</strong> ${detail.user.username} (${detail.user.role}) | <strong>Level:</strong> ${detail.progress.level} | <strong>EXP:</strong> ${detail.progress.currentExp}/${detail.progress.expToNextLevel}</div>`,
        `<div><strong>Inventory:</strong> ${detail.inventory.map((i) => `${i.itemId} x${i.quantity}`).join(", ") || "Kosong"}</div>`,
        `<div><strong>Plots:</strong> ${detail.farmPlots.length} | <strong>Quests:</strong> ${detail.quests.map((q) => `${q.questId}:${q.status}`).join(", ") || "Belum ada"}</div>`,
      ].join("");
      panel.appendChild(summary);

      const controls = document.createElement("div");
      Object.assign(controls.style, { display: "flex", flexWrap: "wrap", gap: "8px" });

      const addBtn = (label: string, onClick: () => void) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.disabled = this.loading;
        Object.assign(b.style, {
          padding: "6px 10px",
          background: "#2e5473",
          color: "#fff",
          border: "1px solid #6594ba",
          borderRadius: "5px",
          cursor: "pointer",
          fontFamily: "monospace",
        });
        b.onclick = onClick;
        controls.appendChild(b);
      };

      const uid = detail.user.id;
      addBtn("Spawn +10 Carrot", () => void this.runAdminMutation("Spawn 10 Carrot", () => ApiClient.adminSpawnItem(uid, "carrot", 10).then(() => {})));
      addBtn("Spawn +10 Carrot Seed", () => void this.runAdminMutation("Spawn 10 Seed", () => ApiClient.adminSpawnItem(uid, "seed-carrot", 10).then(() => {})));
      addBtn("Set Level 10", () => void this.runAdminMutation("Set Level 10", () => ApiClient.adminSetLevel(uid, 10).then(() => {})));
      addBtn("Add +100 EXP", () => void this.runAdminMutation("Add 100 EXP", () => ApiClient.adminSetExp(uid, detail.progress.currentExp + 100).then(() => {})));
      addBtn("Reset MQ-01", () => void this.runAdminMutation("Reset MQ-01", () => ApiClient.adminResetQuest(uid, "MQ-01").then(() => {})));
      panel.appendChild(controls);
    }

    this.root.appendChild(panel);
  }

  destroy(): void {
    this.close();
    this.root.remove();
  }
}
