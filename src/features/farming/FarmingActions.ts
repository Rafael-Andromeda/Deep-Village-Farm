import type { CropDefinition, FarmPlotState } from "../../types/crop.types";
import { validateCropDefinition } from "./CropGrowth";

function assertGameMinute(minute: number): void {
  if (!Number.isFinite(minute) || minute < 0) throw new RangeError("Game minute must be a non-negative number");
}

export function tillSoil(plot: FarmPlotState): FarmPlotState {
  if (plot.status === "growing" || plot.status === "ready_to_harvest" || plot.status === "withered") throw new Error("Cannot till a plot that contains a crop");
  return { ...plot, tilled: true };
}

export function plantCrop(plot: FarmPlotState, crop: CropDefinition, currentGameMinute: number): FarmPlotState {
  validateCropDefinition(crop);
  assertGameMinute(currentGameMinute);
  if (!plot.tilled) throw new Error("Plot must be tilled before planting");
  if (plot.status !== "empty" || plot.cropId !== null) throw new Error("Plot must be empty before planting");
  return {
    ...plot, cropId: crop.id, plantedAtGameMinute: currentGameMinute, currentStage: 0,
    lastWateredAtGameMinute: null, wateredStagesCount: 0, status: "growing", harvestCountSinceReplant: 0,
  };
}

export function waterCrop(plot: FarmPlotState, currentGameMinute: number): FarmPlotState {
  assertGameMinute(currentGameMinute);
  if (plot.status !== "growing") throw new Error("Only growing crops can be watered");
  if (currentGameMinute < plot.plantedAtGameMinute) throw new Error("Cannot water before the crop was planted");
  if (plot.lastWateredAtGameMinute !== null && currentGameMinute < plot.lastWateredAtGameMinute) throw new Error("Cannot water in the past");
  return { ...plot, lastWateredAtGameMinute: currentGameMinute, wateredStagesCount: plot.wateredStagesCount + 1 };
}

export interface HarvestResult {
  plot: FarmPlotState;
  harvestedItemId: string;
  quantity: 1;
}

export function harvestCrop(plot: FarmPlotState, crop: CropDefinition, currentGameMinute: number): HarvestResult {
  validateCropDefinition(crop);
  assertGameMinute(currentGameMinute);
  if (plot.cropId !== crop.id || plot.status !== "ready_to_harvest") throw new Error("Crop is not ready to harvest");
  if (crop.regrowable) {
    return {
      harvestedItemId: crop.harvestItemId, quantity: 1,
      plot: {
        ...plot, plantedAtGameMinute: currentGameMinute, currentStage: 0,
        lastWateredAtGameMinute: currentGameMinute, wateredStagesCount: 0,
        status: "growing", harvestCountSinceReplant: plot.harvestCountSinceReplant + 1,
      },
    };
  }
  return {
    harvestedItemId: crop.harvestItemId, quantity: 1,
    plot: {
      ...plot, cropId: null, currentStage: 0, lastWateredAtGameMinute: null,
      wateredStagesCount: 0, status: "empty", harvestCountSinceReplant: 0,
    },
  };
}

export function clearWitheredPlot(plot: FarmPlotState): FarmPlotState {
  if (plot.status !== "withered") throw new Error("Only withered crops can be cleared");
  return {
    ...plot, cropId: null, currentStage: 0, lastWateredAtGameMinute: null,
    wateredStagesCount: 0, status: "empty", harvestCountSinceReplant: 0,
  };
}
