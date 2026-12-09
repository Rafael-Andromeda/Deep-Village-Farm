import { ApiClient, ApiError, type DialogueEntry } from "@/services/ApiClient";
import { GameSessionStore, makeEventId } from "@/services/GameSessionStore";
import type { QuestDefinition, QuestProgress } from "@/types/quest.types";

interface ParsedChoice {
  optionLine: string;
  replyLines: string[];
}

interface ParsedDialogueDisplay {
  introLines: string[];
  choices: ParsedChoice[];
  outroLines: string[];
}

function parseDocxScript(script: string[]): ParsedDialogueDisplay {
  const choiceMarkerIdx = script.findIndex((line) => line.startsWith("Pilihan Dialog Pemain:"));
  if (choiceMarkerIdx === -1) {
    return { introLines: script, choices: [], outroLines: [] };
  }

  const introLines = script.slice(0, choiceMarkerIdx);
  const choices: ParsedChoice[] = [];
  let i = choiceMarkerIdx + 1;
  while (i < script.length && script[i].startsWith("Opsi ")) {
    const optionLine = script[i];
    const replyLines: string[] = [];
    i += 1;
    while (i < script.length && script[i].startsWith("↳")) {
      replyLines.push(script[i]);
      i += 1;
    }
    choices.push({ optionLine, replyLines });
  }
  const outroLines = script.slice(i);
  return { introLines, choices, outroLines };
}

export class DialogueOverlay {
  private root: HTMLDivElement;
  private isOpen = false;
  private npcId = "";
  private npcName = "";
  private npcRole = "";
  private dialogues: DialogueEntry[] = [];
  private activeDialogueIndex = 0;
  private selectedChoiceIdx: number | null = null;
  private loading = false;
  private statusMessage = "";
  private statusIsError = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "dvf-dialogue-overlay";
    Object.assign(this.root.style, {
      position: "fixed",
      inset: "0",
      display: "none",
      alignItems: "flex-end",
      justifyContent: "center",
      padding: "20px",
      background: "rgba(6, 12, 8, 0.55)",
      zIndex: "35",
      fontFamily: "monospace",
    });
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return this.isOpen;
  }

  async open(npcId: string, npcName: string, npcRole: string): Promise<void> {
    this.npcId = npcId;
    this.npcName = npcName;
    this.npcRole = npcRole;
    this.isOpen = true;
    this.loading = true;
    this.statusMessage = "";
    this.statusIsError = false;
    this.selectedChoiceIdx = null;
    GameSessionStore.setModalOpen(true);
    this.render();

    try {
      const [dialogueRes] = await Promise.all([
        ApiClient.getDialogue({ npcId }),
        GameSessionStore.refreshFromServer(),
      ]);
      this.dialogues = dialogueRes.dialogues;
      this.activeDialogueIndex = this.pickDefaultDialogueIndex();
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Gagal memuat dialog NPC.";
      this.statusIsError = true;
      this.dialogues = [];
    } finally {
      this.loading = false;
      this.render();
    }
  }

  close(): void {
    this.isOpen = false;
    this.root.style.display = "none";
    GameSessionStore.setModalOpen(false);
  }

  private pickDefaultDialogueIndex(): number {
    if (this.dialogues.length === 0) return 0;
    const progressById = new Map(GameSessionStore.questProgress.map((q) => [q.questId, q]));
    const inProgressIdx = this.dialogues.findIndex((d) =>
      d.questId.split("/").some((qid) => progressById.get(qid)?.status === "in_progress"),
    );
    if (inProgressIdx !== -1) return inProgressIdx;
    const unstartedIdx = this.dialogues.findIndex((d) =>
      d.questId.split("/").some((qid) => {
        const status = progressById.get(qid)?.status;
        return !status || status === "not_started";
      }),
    );
    return unstartedIdx !== -1 ? unstartedIdx : 0;
  }

  private getNpcQuests(): Array<{ def: QuestDefinition; prog?: QuestProgress }> {
    const progressMap = new Map(GameSessionStore.questProgress.map((q) => [q.questId, q]));
    return GameSessionStore.questDefinitions
      .filter((q) => q.npcId === this.npcId)
      .map((def) => ({ def, prog: progressMap.get(def.id) }));
  }

  private async handleStartQuest(questId: string): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.statusMessage = "";
    this.statusIsError = false;
    this.render();
    try {
      const res = await ApiClient.startQuest(questId);
      await GameSessionStore.refreshFromServer();
      this.statusMessage = res.alreadyStarted
        ? `Quest ${questId} sudah aktif.`
        : `Quest ${questId} dimulai!`;
      this.statusIsError = false;
      GameSessionStore.notify(this.statusMessage, "success");
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Gagal memulai quest.";
      this.statusIsError = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async handleDeliverCrop(itemId: string, quantity: number): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.statusMessage = "";
    this.statusIsError = false;
    this.render();
    try {
      const res = await ApiClient.deliverItem(this.npcId, itemId, quantity, makeEventId(`deliver-${this.npcId}`));
      await GameSessionStore.refreshFromServer();
      if (res.completedQuests.length > 0) {
        const names = res.completedQuests.map((q) => `${q.questId} (+${q.expReward} EXP)`).join(", ");
        this.statusMessage = `Berhasil menyerahkan ${res.itemId} x${res.deliveredQuantity}. Quest selesai: ${names}!`;
        GameSessionStore.notify(this.statusMessage, "success");
      } else {
        this.statusMessage = `Berhasil menyerahkan ${res.itemId} x${res.deliveredQuantity} kepada ${this.npcName}.`;
        GameSessionStore.notify(this.statusMessage, "info");
      }
      this.statusIsError = false;
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Gagal menyerahkan hasil panen.";
      this.statusIsError = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async handleCompleteTalk(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.statusMessage = "";
    this.statusIsError = false;
    this.render();
    try {
      const res = await ApiClient.talkToNpc(this.npcId, makeEventId(`talk-${this.npcId}`));
      await GameSessionStore.refreshFromServer();
      if (res.completedQuests.length > 0) {
        const names = res.completedQuests.map((q) => `${q.questId} (+${q.expReward} EXP)`).join(", ");
        this.statusMessage = `Quest selesai: ${names}!`;
        GameSessionStore.notify(this.statusMessage, "success");
      } else {
        this.statusMessage = `Berbicara dengan ${this.npcName} tercatat (+1 afinitas).`;
        GameSessionStore.notify(this.statusMessage, "info");
      }
      this.statusIsError = false;
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Gagal mengirim interaksi dialog.";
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
      width: "min(760px, 95vw)",
      maxHeight: "82vh",
      overflowY: "auto",
      background: "rgba(18, 29, 21, 0.97)",
      border: "2px solid #8cb56e",
      borderRadius: "10px",
      padding: "16px 18px",
      color: "#f4f1da",
      boxShadow: "0 16px 40px rgba(0, 0, 0, 0.65)",
    });

    const header = document.createElement("div");
    Object.assign(header.style, {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      borderBottom: "1px solid #3c5942",
      paddingBottom: "8px",
      marginBottom: "10px",
    });
    const titleWrap = document.createElement("div");
    titleWrap.innerHTML = `<strong style="font-size:15px;color:#e7f3ba;">${this.npcName}</strong> <span style="font-size:12px;color:#a8c79d;">(${this.npcRole})</span>`;
    header.appendChild(titleWrap);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.dataset.testid = "dialogue-close-btn";
    closeBtn.textContent = "Tutup [ESC]";
    Object.assign(closeBtn.style, {
      background: "#36463b",
      color: "#f4f1da",
      border: "1px solid #6b8870",
      borderRadius: "6px",
      padding: "5px 10px",
      cursor: "pointer",
      fontFamily: "monospace",
    });
    closeBtn.onclick = () => this.close();
    header.appendChild(closeBtn);
    panel.appendChild(header);

    if (this.statusMessage) {
      const msg = document.createElement("div");
      msg.dataset.testid = "dialogue-status";
      msg.textContent = this.statusMessage;
      Object.assign(msg.style, {
        padding: "8px 10px",
        borderRadius: "6px",
        marginBottom: "10px",
        fontSize: "12px",
        background: this.statusIsError ? "#4d1f24" : "#213c2a",
        border: `1px solid ${this.statusIsError ? "#d16b73" : "#70a868"}`,
        color: this.statusIsError ? "#ffd8dc" : "#dbf7d3",
      });
      panel.appendChild(msg);
    }

    if (this.dialogues.length > 1) {
      const tabs = document.createElement("div");
      Object.assign(tabs.style, { display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "10px" });
      this.dialogues.forEach((d, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = d.questId;
        Object.assign(b.style, {
          padding: "4px 10px",
          fontSize: "12px",
          fontFamily: "monospace",
          background: idx === this.activeDialogueIndex ? "#4d7640" : "#223327",
          color: "#f4f1da",
          border: "1px solid #64895b",
          borderRadius: "5px",
          cursor: "pointer",
        });
        b.onclick = () => {
          this.activeDialogueIndex = idx;
          this.selectedChoiceIdx = null;
          this.render();
        };
        tabs.appendChild(b);
      });
      panel.appendChild(tabs);
    }

    const active = this.dialogues[this.activeDialogueIndex];
    if (active) {
      const sub = document.createElement("div");
      sub.textContent = `${active.questId}: ${active.title}`;
      Object.assign(sub.style, { fontSize: "12px", color: "#c2dba8", marginBottom: "8px", fontWeight: "bold" });
      panel.appendChild(sub);

      const parsed = parseDocxScript(active.script);
      const scriptBox = document.createElement("div");
      scriptBox.dataset.testid = "dialogue-script";
      Object.assign(scriptBox.style, {
        background: "rgba(9, 16, 11, 0.72)",
        border: "1px solid #354e3a",
        borderRadius: "6px",
        padding: "10px 12px",
        fontSize: "12px",
        lineHeight: "1.55",
        marginBottom: "10px",
      });

      for (const line of parsed.introLines) {
        const p = document.createElement("div");
        p.textContent = line;
        p.style.marginBottom = "4px";
        scriptBox.appendChild(p);
      }

      if (parsed.choices.length > 0) {
        const choiceHeader = document.createElement("div");
        choiceHeader.textContent = "Pilihan Dialog Pemain:";
        Object.assign(choiceHeader.style, { color: "#f6df8f", marginTop: "8px", marginBottom: "6px", fontWeight: "bold" });
        scriptBox.appendChild(choiceHeader);

        const choiceButtons = document.createElement("div");
        Object.assign(choiceButtons.style, { display: "flex", flexDirection: "column", gap: "6px", marginBottom: "8px" });
        parsed.choices.forEach((choice, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.testid = `dialogue-choice-${idx}`;
          btn.textContent = choice.optionLine;
          const selected = this.selectedChoiceIdx === idx;
          Object.assign(btn.style, {
            textAlign: "left",
            padding: "7px 10px",
            background: selected ? "#4d7640" : "#1d2d22",
            color: "#f4f1da",
            border: `1px solid ${selected ? "#a7d487" : "#4b6951"}`,
            borderRadius: "5px",
            cursor: "pointer",
            fontFamily: "monospace",
            fontSize: "12px",
          });
          btn.onclick = () => {
            this.selectedChoiceIdx = idx;
            this.render();
          };
          choiceButtons.appendChild(btn);
        });
        scriptBox.appendChild(choiceButtons);

        if (this.selectedChoiceIdx !== null && parsed.choices[this.selectedChoiceIdx]) {
          for (const reply of parsed.choices[this.selectedChoiceIdx].replyLines) {
            const rp = document.createElement("div");
            rp.textContent = reply;
            Object.assign(rp.style, { color: "#ccecb8", marginBottom: "6px", paddingLeft: "8px" });
            scriptBox.appendChild(rp);
          }
        }
      }

      for (const line of parsed.outroLines) {
        const p = document.createElement("div");
        p.textContent = line;
        p.style.marginBottom = "4px";
        scriptBox.appendChild(p);
      }

      panel.appendChild(scriptBox);
    }

    const npcQuests = this.getNpcQuests();
    if (npcQuests.length > 0) {
      const questSection = document.createElement("div");
      Object.assign(questSection.style, {
        borderTop: "1px solid #3c5942",
        paddingTop: "10px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      });

      const qTitle = document.createElement("div");
      qTitle.textContent = "Quest NPC (Authoritative Backend):";
      Object.assign(qTitle.style, { fontSize: "12px", fontWeight: "bold", color: "#e6efb7" });
      questSection.appendChild(qTitle);

      for (const { def, prog } of npcQuests) {
        const status = prog?.status ?? "not_started";
        const row = document.createElement("div");
        Object.assign(row.style, {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          background: "rgba(255,255,255,0.04)",
          padding: "7px 10px",
          borderRadius: "6px",
          fontSize: "12px",
        });

        const objSummary = (prog?.objectives ?? def.objectives)
          .map((o) => `${o.type} ${o.currentCount}/${o.requiredCount}`)
          .join(", ");
        const rewardLabel = def.expReward ? ` (+${def.expReward} EXP)` : "";
        const info = document.createElement("div");
        info.innerHTML = `<strong>${def.id}</strong> — ${def.title}${rewardLabel}<br><span style="color:#a9c79f;">Status: ${status} | ${objSummary}</span>`;
        row.appendChild(info);

        if (status === "not_started") {
          const startBtn = document.createElement("button");
          startBtn.type = "button";
          startBtn.dataset.testid = `start-quest-${def.id}`;
          startBtn.textContent = "Terima Quest";
          startBtn.disabled = this.loading;
          Object.assign(startBtn.style, {
            padding: "6px 10px",
            background: "#4f7d3e",
            color: "#ffffff",
            border: "none",
            borderRadius: "5px",
            cursor: "pointer",
            fontFamily: "monospace",
            whiteSpace: "nowrap",
          });
          startBtn.onclick = () => void this.handleStartQuest(def.id);
          row.appendChild(startBtn);
        }

        questSection.appendChild(row);
      }

      panel.appendChild(questSection);
    }

    const activeDeliveryObjective = npcQuests
      .filter(({ prog }) => prog?.status === "in_progress")
      .flatMap(({ prog }) => prog?.objectives ?? [])
      .find((o) => o.type === "DELIVER_ITEM" && (!o.targetId || o.targetId === this.npcId) && o.currentCount < o.requiredCount);

    if (activeDeliveryObjective) {
      const cropItems = new Set(GameSessionStore.catalog.items.filter((i) => i.kind === "crop").map((i) => i.id));
      const harvestedInBag = (GameSessionStore.playerState?.inventory ?? []).filter((i) => cropItems.has(i.itemId) && i.quantity > 0);
      const remaining = Math.max(1, activeDeliveryObjective.requiredCount - activeDeliveryObjective.currentCount);

      const deliverSection = document.createElement("div");
      deliverSection.dataset.testid = "dialogue-deliver-section";
      Object.assign(deliverSection.style, {
        borderTop: "1px solid #3c5942",
        paddingTop: "10px",
        marginTop: "10px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        fontSize: "12px",
      });

      const dTitle = document.createElement("div");
      dTitle.textContent = `Serahkan Hasil Panen ke ${this.npcName} (Butuh ${remaining} lagi):`;
      dTitle.style.color = "#f6df8f";
      dTitle.style.fontWeight = "bold";
      deliverSection.appendChild(dTitle);

      if (harvestedInBag.length === 0) {
        const emptyMsg = document.createElement("div");
        emptyMsg.textContent = "Belum ada hasil panen di tas. Panen tanaman di Area Ladang terlebih dahulu.";
        emptyMsg.style.color = "#c7d8bb";
        deliverSection.appendChild(emptyMsg);
      } else {
        const row = document.createElement("div");
        Object.assign(row.style, { display: "flex", gap: "8px", flexWrap: "wrap" });
        for (const item of harvestedInBag) {
          const sendQty = Math.min(item.quantity, remaining);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.testid = `deliver-${item.itemId}`;
          btn.disabled = this.loading;
          btn.textContent = `Serahkan ${item.itemId} x${sendQty} (Stok: ${item.quantity})`;
          Object.assign(btn.style, {
            padding: "6px 10px",
            background: "#b88924",
            color: "#ffffff",
            border: "none",
            borderRadius: "5px",
            cursor: "pointer",
            fontFamily: "monospace",
            fontSize: "11px",
          });
          btn.onclick = () => void this.handleDeliverCrop(item.itemId, sendQty);
          row.appendChild(btn);
        }
        deliverSection.appendChild(row);
      }

      panel.appendChild(deliverSection);
    }

    const footer = document.createElement("div");
    Object.assign(footer.style, { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "12px" });

    const talkBtn = document.createElement("button");
    talkBtn.type = "button";
    talkBtn.dataset.testid = "npc-talk-btn";
    talkBtn.disabled = this.loading;
    talkBtn.textContent = this.loading ? "Menyimpan..." : "Lapor / Selesaikan Bicara";
    Object.assign(talkBtn.style, {
      padding: "9px 14px",
      background: "#4f7d3e",
      color: "#ffffff",
      border: "none",
      borderRadius: "6px",
      cursor: "pointer",
      fontFamily: "monospace",
      fontWeight: "bold",
    });
    talkBtn.onclick = () => void this.handleCompleteTalk();
    footer.appendChild(talkBtn);

    panel.appendChild(footer);
    this.root.appendChild(panel);
  }

  destroy(): void {
    this.close();
    this.root.remove();
  }
}
