export type FarmPlotStatus = "empty" | "growing" | "ready_to_harvest" | "withered";

export interface CropDefinition {
  id: string;
  displayName: string;
  village: "meadow-windmill" | "hidden-oasis" | "hot-spring-pine";
  seedItemId: string;
  harvestItemId: string;
  growthStages: number;
  /** Durasi tiap tahap dalam menit game; panjangnya harus sama dengan growthStages. */
  stageDurationMinutes: number[];
  waterRequiredPerStage: number;
  witherIfNotWateredHours: number;
  regrowable: boolean;
  regrowthDurationMinutes?: number;
  seasonLocked?: string[];
}

export interface FarmPlotState {
  plotId: string;
  tilled: boolean;
  cropId: string | null;
  plantedAtGameMinute: number;
  currentStage: number;
  lastWateredAtGameMinute: number | null;
  wateredStagesCount: number;
  status: FarmPlotStatus;
  harvestCountSinceReplant: number;
}
