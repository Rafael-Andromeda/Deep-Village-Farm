import { QuestObjectiveType, type QuestDefinition, type QuestProgress } from "@/types/quest.types";

const START_CLUES: Record<string, string> = {
  "MQ-01": "Temui Elder Rowan di alun-alun plaza [E] lalu klik Terima Quest MQ-01.",
  "MQ-02": "Temui Lily di jalan dekat gerbang kebun timur [E] lalu klik Terima Quest MQ-02.",
  "MQ-03": "Bicara lagi dengan Lily di dekat gerbang kebun timur [E] lalu Terima Quest MQ-03.",
  "MQ-04": "Temui Elder Rowan di alun-alun [E] lalu klik Terima Quest MQ-04.",
  "MQ-05": "Temui Lily di dekat gerbang kebun timur [E] lalu klik Terima Quest MQ-05.",
  "MQ-06": "Temui Bram di bengkel (timur alun-alun) [E] lalu klik Terima Quest MQ-06.",
  "MQ-07": "Bicara lagi dengan Bram di bengkel [E] lalu klik Terima Quest MQ-07.",
  "MQ-08": "Temui Mira di kios pasar (utara-timur alun-alun) [E] lalu Terima Quest MQ-08.",
  "MQ-09": "Temui Elder Rowan di alun-alun [E] lalu klik Terima Quest MQ-09.",
  "MQ-10": "Capai Level 10, lalu temui Elder Rowan [E] & klik Terima Quest MQ-10.",
};

export function getStartQuestClue(def: Pick<QuestDefinition, "id" | "npcId">): string {
  return START_CLUES[def.id] ?? `Temui ${def.npcId ?? "NPC"} [E] untuk memulai ${def.id}.`;
}

export function getActiveQuestClue(quest: QuestProgress): string {
  const pending = quest.objectives.filter((o) => o.currentCount < o.requiredCount);
  if (pending.length === 0) {
    return "Semua objektif selesai!";
  }

  switch (quest.questId) {
    case "MQ-01":
      return "Klik 'Lapor / Selesaikan Bicara' pada dialog Elder Rowan [E].";
    case "MQ-02":
      return "Buka Kebun [F] (atau ke gerbang pagar timur) lalu klik 'Cangkul' pada petak.";
    case "MQ-03": {
      const needPlant = pending.some((o) => o.type === QuestObjectiveType.PLANT_CROP);
      const needWater = pending.some((o) => o.type === QuestObjectiveType.WATER_CROP);
      const needHarvest = pending.some((o) => o.type === QuestObjectiveType.HARVEST_CROP);
      if (needPlant) return "Buka Kebun [F], pilih benih (ambil +5 jika habis) & klik 'Tanam'.";
      if (needWater) return "Klik 'Siram' pada tanaman di Kebun [F].";
      if (needHarvest) return "Siram tiap tahap hingga siap, lalu klik 'Panen' di Kebun [F].";
      return "Panen selesai! Temui Lily [E] & klik 'Serahkan ...' untuk menyelesaikan quest.";
    }
    case "MQ-04": {
      const needHarvest = pending.some((o) => o.type === QuestObjectiveType.HARVEST_CROP);
      return needHarvest
        ? "Siram tanaman tiap tahap di Kebun [F] hingga siap, lalu klik 'Panen'."
        : "Panen selesai! Temui Elder Rowan [E] & klik 'Serahkan ...' hasil panen.";
    }
    case "MQ-05":
      return "Siapkan 1 hasil panen, temui Lily [E] & klik 'Serahkan ...'.";
    case "MQ-06": {
      const obj = pending[0];
      const left = Math.max(1, obj.requiredCount - obj.currentCount);
      return `Panen tanaman di Kebun [F] & serahkan ${left} lagi ke Bram [E].`;
    }
    case "MQ-07": {
      const needHarvest = pending.some((o) => o.type === QuestObjectiveType.HARVEST_CROP);
      return needHarvest
        ? "Tanam, siram & panen 1 tanaman lagi di Kebun [F]."
        : "Panen selesai! Temui Bram di bengkel [E] & klik 'Serahkan ...'.";
    }
    case "MQ-08":
      return "Siapkan 1 hasil panen, temui Mira di pasar [E] & klik 'Serahkan ...'.";
    case "MQ-09":
      return "Siapkan 1 hasil panen, temui Elder Rowan [E] & klik 'Serahkan ...'.";
    case "MQ-10":
      return "Klik 'Lapor / Selesaikan Bicara' pada Elder Rowan [E] untuk buka Hidden Oasis!";
    default: {
      const first = pending[0];
      return `Selesaikan ${first.type} (${first.currentCount}/${first.requiredCount}).`;
    }
  }
}

export function formatObjectiveLabel(type: QuestObjectiveType): string {
  switch (type) {
    case QuestObjectiveType.TALK_TO_NPC:
      return "Bicara";
    case QuestObjectiveType.TILL_SOIL:
      return "Cangkul";
    case QuestObjectiveType.PLANT_CROP:
      return "Tanam";
    case QuestObjectiveType.WATER_CROP:
      return "Siram";
    case QuestObjectiveType.HARVEST_CROP:
      return "Panen";
    case QuestObjectiveType.DELIVER_ITEM:
      return "Serahkan Panen";
  }
}
