import { formatObjectiveLabel, getActiveQuestClue } from "@/features/quest/QuestClues";
import { canStartQuest } from "@/features/quest/QuestManager";
import { ApiClient, ApiError, type DialogueEntry } from "@/services/ApiClient";
import { GameSessionStore, makeEventId } from "@/services/GameSessionStore";
import { QuestObjectiveType, type QuestDefinition, type QuestProgress } from "@/types/quest.types";

interface ParsedChoice {
  optionLine: string;
  replyLines: string[];
}

type DialogueStep =
  | { kind: "npc"; line: string }
  | { kind: "player"; line: string }
  | { kind: "system"; line: string }
  | { kind: "choice"; choices: ParsedChoice[] };

interface RevealedItem {
  kind: "npc" | "player" | "system" | "choice-reply";
  text: string;
}

function parseScriptToSteps(script: string[]): DialogueStep[] {
  const steps: DialogueStep[] = [];
  let i = 0;
  while (i < script.length) {
    const line = script[i];
    if (line.startsWith("Pilihan Dialog Pemain:")) {
      const choices: ParsedChoice[] = [];
      i += 1;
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
      if (choices.length > 0) {
        steps.push({ kind: "choice", choices });
      }
      continue;
    }

    if (line.startsWith("Pemain")) {
      steps.push({ kind: "player", line });
    } else if (line.startsWith("★")) {
      steps.push({ kind: "system", line });
    } else {
      steps.push({ kind: "npc", line });
    }
    i += 1;
  }
  return steps;
}

function extractPlayerReplyPreview(line: string): string {
  const colonIdx = line.indexOf(":");
  if (colonIdx === -1) return line;
  return line.slice(colonIdx + 1).trim();
}

export class DialogueOverlay {
  private root: HTMLDivElement;
  private isOpen = false;
  private npcId = "";
  private npcName = "";
  private npcRole = "";
  private dialogues: DialogueEntry[] = [];
  private activeDialogueIndex = 0;
  private steps: DialogueStep[] = [];
  private cursor = 0;
  private revealedItems: RevealedItem[] = [];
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
    this.steps = [];
    this.cursor = 0;
    this.revealedItems = [];
    GameSessionStore.setModalOpen(true);
    this.render();

    try {
      const [dialogueRes] = await Promise.all([
        ApiClient.getDialogue({ npcId }),
        GameSessionStore.refreshFromServer(),
      ]);
      this.dialogues = dialogueRes.dialogues;
      this.activeDialogueIndex = this.pickDefaultDialogueIndex();
      this.initActiveDialogueConversation();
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

  private initActiveDialogueConversation(): void {
    const active = this.dialogues[this.activeDialogueIndex];
    this.steps = active ? parseScriptToSteps(active.script) : [];
    this.cursor = 0;
    this.revealedItems = [];
    // Show only the opening NPC line first; wait for player answer/continue before loading more.
    this.revealNextTurn();
  }

  private revealNextTurn(): void {
    if (this.cursor >= this.steps.length) return;
    const step = this.steps[this.cursor];
    if (step.kind === "choice") return;

    this.revealedItems.push({ kind: step.kind, text: step.line });
    this.cursor += 1;

    // Attach any immediate system milestone line ("★ ...") to the turn that triggered it.
    if (this.cursor < this.steps.length && this.steps[this.cursor].kind === "system") {
      const sys = this.steps[this.cursor];
      if (sys.kind === "system") {
        this.revealedItems.push({ kind: "system", text: sys.line });
        this.cursor += 1;
      }
    }
  }

  private handlePlayerReplyStep(): void {
    if (this.cursor >= this.steps.length) return;
    const step = this.steps[this.cursor];
    if (step.kind !== "player") return;

    // Player answers first, then NPC's immediate response appears.
    this.revealedItems.push({ kind: "player", text: step.line });
    this.cursor += 1;
    this.revealNextTurn();
    this.render();
  }

  private handleChoiceSelection(choice: ParsedChoice): void {
    if (this.cursor >= this.steps.length) return;
    const step = this.steps[this.cursor];
    if (step.kind !== "choice") return;

    this.revealedItems.push({ kind: "player", text: `Pemain: ${choice.optionLine.replace(/^Opsi\s+[A-Z]:\s*/, "")}` });
    for (const reply of choice.replyLines) {
      this.revealedItems.push({ kind: "choice-reply", text: reply });
    }
    this.cursor += 1;
    this.render();
  }

  private handleAdvanceNpcTurn(): void {
    if (this.cursor >= this.steps.length) return;
    this.revealNextTurn();
    this.render();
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

  private canReportToNpc(): { allowed: boolean; reason?: string } {
    const activeQuests = GameSessionStore.questProgress.filter((q) => q.status === "in_progress");
    const matchingTalkQuest = activeQuests.find((q) =>
      q.objectives.some(
        (o) =>
          o.type === QuestObjectiveType.TALK_TO_NPC &&
          (!o.targetId || o.targetId === this.npcId) &&
          o.currentCount < o.requiredCount,
      ),
    );
    if (!matchingTalkQuest) {
      const hasOtherActiveForNpc = activeQuests.some((q) => q.npcId === this.npcId);
      return {
        allowed: false,
        reason: hasOtherActiveForNpc
          ? "Selesaikan seluruh objektif quest aktif terlebih dahulu."
          : "Terima quest yang aktif terlebih dahulu sebelum melapor.",
      };
    }

    const unfinishedPrerequisite = matchingTalkQuest.objectives.find(
      (o) => o.type !== QuestObjectiveType.TALK_TO_NPC && o.currentCount < o.requiredCount,
    );
    if (unfinishedPrerequisite) {
      return {
        allowed: false,
        reason: `Quest ${matchingTalkQuest.questId} belum beres (${unfinishedPrerequisite.type} ${unfinishedPrerequisite.currentCount}/${unfinishedPrerequisite.requiredCount}).`,
      };
    }
    return { allowed: true };
  }

  private getQuestLockReason(def: QuestDefinition): string | null {
    const activeQuest = GameSessionStore.questProgress.find(
      (q) => q.status === "in_progress" && q.questId !== def.id,
    );
    if (activeQuest) {
      return `Selesaikan "${activeQuest.questId}" dulu`;
    }
    const check = canStartQuest(def, GameSessionStore.questProgress);
    if (!check.allowed) {
      return check.reason ?? "Quest terkunci";
    }
    const level = GameSessionStore.playerState?.progress.level ?? 1;
    if (def.id === "MQ-10" && level < 10) {
      return "Butuh Level 10";
    }
    return null;
  }

  private async handleCompleteTalk(): Promise<void> {
    const reportCheck = this.canReportToNpc();
    if (this.loading || !reportCheck.allowed) return;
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
          this.initActiveDialogueConversation();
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

      const scriptBox = document.createElement("div");
      scriptBox.dataset.testid = "dialogue-script";
      Object.assign(scriptBox.style, {
        background: "rgba(9, 16, 11, 0.78)",
        border: "1px solid #354e3a",
        borderRadius: "6px",
        padding: "10px 12px",
        fontSize: "12px",
        lineHeight: "1.55",
        marginBottom: "10px",
        maxHeight: "230px",
        overflowY: "auto",
      });

      this.revealedItems.forEach((item, idx) => {
        const p = document.createElement("div");
        p.textContent = item.text;
        const isLatest = idx === this.revealedItems.length - 1;
        Object.assign(p.style, {
          marginBottom: "6px",
          padding: "5px 8px",
          borderRadius: "5px",
          background: isLatest ? "rgba(90, 134, 73, 0.22)" : "transparent",
          borderLeft: item.kind === "player"
            ? "3px solid #7fb8d8"
            : item.kind === "system"
              ? "3px solid #f0c965"
              : "3px solid #8cb56e",
          color: item.kind === "player"
            ? "#cdeeff"
            : item.kind === "system"
              ? "#fae39c"
              : item.kind === "choice-reply"
                ? "#d6f2c2"
                : "#f4f1da",
        });
        scriptBox.appendChild(p);
      });

      panel.appendChild(scriptBox);
      scriptBox.scrollTop = scriptBox.scrollHeight;

      const nextStep = this.steps[this.cursor];
      const turnControls = document.createElement("div");
      turnControls.dataset.testid = "dialogue-turn-controls";
      Object.assign(turnControls.style, {
        display: "flex",
        flexDirection: "column",
        gap: "6px",
        marginBottom: "10px",
      });

      if (nextStep?.kind === "choice") {
        const prompt = document.createElement("div");
        prompt.textContent = "Pilih jawabanmu untuk melanjutkan percakapan:";
        Object.assign(prompt.style, { fontSize: "11px", color: "#f6df8f", fontWeight: "bold" });
        turnControls.appendChild(prompt);

        nextStep.choices.forEach((choice, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.testid = `dialogue-choice-${idx}`;
          btn.textContent = choice.optionLine;
          Object.assign(btn.style, {
            textAlign: "left",
            padding: "7px 10px",
            background: "#26402d",
            color: "#f4f1da",
            border: "1px solid #7ba86d",
            borderRadius: "5px",
            cursor: "pointer",
            fontFamily: "monospace",
            fontSize: "12px",
          });
          btn.onclick = () => this.handleChoiceSelection(choice);
          turnControls.appendChild(btn);
        });
      } else if (nextStep?.kind === "player") {
        const replyBtn = document.createElement("button");
        replyBtn.type = "button";
        replyBtn.dataset.testid = "dialogue-reply-btn";
        replyBtn.textContent = `Jawab: ${extractPlayerReplyPreview(nextStep.line)}`;
        Object.assign(replyBtn.style, {
          textAlign: "left",
          padding: "8px 12px",
          background: "#24495c",
          color: "#e6f7ff",
          border: "1px solid #72b2d4",
          borderRadius: "6px",
          cursor: "pointer",
          fontFamily: "monospace",
          fontSize: "12px",
          fontWeight: "bold",
        });
        replyBtn.onclick = () => this.handlePlayerReplyStep();
        turnControls.appendChild(replyBtn);
      } else if (nextStep) {
        const nextBtn = document.createElement("button");
        nextBtn.type = "button";
        nextBtn.dataset.testid = "dialogue-next-btn";
        nextBtn.textContent = "Lanjut ▶";
        Object.assign(nextBtn.style, {
          alignSelf: "flex-end",
          padding: "7px 14px",
          background: "#3c6334",
          color: "#ffffff",
          border: "1px solid #8cb56e",
          borderRadius: "6px",
          cursor: "pointer",
          fontFamily: "monospace",
          fontSize: "12px",
          fontWeight: "bold",
        });
        nextBtn.onclick = () => this.handleAdvanceNpcTurn();
        turnControls.appendChild(nextBtn);
      } else {
        const doneNote = document.createElement("div");
        doneNote.dataset.testid = "dialogue-finished";
        doneNote.textContent = "Percakapan selesai.";
        Object.assign(doneNote.style, { fontSize: "11px", color: "#a8c79d" });
        turnControls.appendChild(doneNote);
      }

      panel.appendChild(turnControls);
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
          .map((o) => `${formatObjectiveLabel(o.type)} ${o.currentCount}/${o.requiredCount}`)
          .join(", ");
        const rewardLabel = def.expReward ? ` (+${def.expReward} EXP)` : "";
        const info = document.createElement("div");
        info.innerHTML = `<strong>${def.id}</strong> — ${def.title}${rewardLabel}<br><span style="color:#a9c79f;">Status: ${status} | ${objSummary}</span>`;
        if (prog && status === "in_progress") {
          const clueNote = document.createElement("div");
          clueNote.textContent = `Clue: ${getActiveQuestClue(prog)}`;
          Object.assign(clueNote.style, { color: "#f5df96", fontSize: "11px", marginTop: "2px" });
          info.appendChild(clueNote);
        }
        row.appendChild(info);

        if (status === "not_started") {
          const lockReason = this.getQuestLockReason(def);
          const startBtn = document.createElement("button");
          startBtn.type = "button";
          startBtn.dataset.testid = `start-quest-${def.id}`;
          startBtn.textContent = lockReason ? "Terkunci" : "Terima Quest";
          startBtn.title = lockReason ?? `Mulai ${def.id}`;
          startBtn.disabled = this.loading || lockReason !== null;
          Object.assign(startBtn.style, {
            padding: "6px 10px",
            background: lockReason ? "#3a453d" : "#4f7d3e",
            color: lockReason ? "#aebcae" : "#ffffff",
            border: "none",
            borderRadius: "5px",
            cursor: lockReason ? "not-allowed" : "pointer",
            fontFamily: "monospace",
            whiteSpace: "nowrap",
            opacity: lockReason ? "0.7" : "1",
          });
          if (!lockReason) {
            startBtn.onclick = () => void this.handleStartQuest(def.id);
          } else {
            const lockNote = document.createElement("div");
            lockNote.textContent = lockReason;
            Object.assign(lockNote.style, { color: "#e5c887", fontSize: "11px", marginTop: "2px" });
            info.appendChild(lockNote);
          }
          row.appendChild(startBtn);
        }

        questSection.appendChild(row);
      }

      panel.appendChild(questSection);
    }

    const activeDeliveryQuest = npcQuests
      .map(({ prog }) => prog)
      .find((prog) =>
        prog?.status === "in_progress" &&
        prog.objectives.some(
          (o) => o.type === "DELIVER_ITEM" && (!o.targetId || o.targetId === this.npcId) && o.currentCount < o.requiredCount,
        ),
      );
    const activeDeliveryObjective = activeDeliveryQuest?.objectives.find(
      (o) => o.type === "DELIVER_ITEM" && (!o.targetId || o.targetId === this.npcId) && o.currentCount < o.requiredCount,
    );

    if (activeDeliveryQuest && activeDeliveryObjective) {
      const unfinishedFarmingStep = activeDeliveryQuest.objectives.find(
        (o) => o.type !== "DELIVER_ITEM" && o.currentCount < o.requiredCount,
      );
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

      if (unfinishedFarmingStep) {
        const waitMsg = document.createElement("div");
        waitMsg.textContent = `Selesaikan ${formatObjectiveLabel(unfinishedFarmingStep.type)} (${unfinishedFarmingStep.currentCount}/${unfinishedFarmingStep.requiredCount}) di Kebun [F] sampai panen sebelum menyerahkan hasil panen.`;
        waitMsg.style.color = "#e5c887";
        deliverSection.appendChild(waitMsg);
      } else if (harvestedInBag.length === 0) {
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

    const reportCheck = this.canReportToNpc();
    const footer = document.createElement("div");
    Object.assign(footer.style, {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      gap: "10px",
      flexWrap: "wrap",
      marginTop: "12px",
    });

    const reportHint = document.createElement("div");
    reportHint.dataset.testid = "npc-talk-hint";
    reportHint.textContent = reportCheck.allowed
      ? "Quest siap dilaporkan!"
      : (reportCheck.reason ?? "Quest belum selesai.");
    Object.assign(reportHint.style, {
      fontSize: "11px",
      color: reportCheck.allowed ? "#b9f09f" : "#c7b99b",
    });
    footer.appendChild(reportHint);

    const talkBtn = document.createElement("button");
    talkBtn.type = "button";
    talkBtn.dataset.testid = "npc-talk-btn";
    talkBtn.disabled = this.loading || !reportCheck.allowed;
    talkBtn.textContent = this.loading ? "Menyimpan..." : "Lapor / Selesaikan Bicara";
    Object.assign(talkBtn.style, {
      padding: "9px 14px",
      background: reportCheck.allowed ? "#4f7d3e" : "#3a453d",
      color: reportCheck.allowed ? "#ffffff" : "#aebcae",
      border: "none",
      borderRadius: "6px",
      cursor: reportCheck.allowed ? "pointer" : "not-allowed",
      fontFamily: "monospace",
      fontWeight: "bold",
      opacity: reportCheck.allowed ? "1" : "0.55",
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
