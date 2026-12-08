import type { CropDefinition, FarmPlotState } from "../../types/crop.types";

export function validateCropDefinition(crop: CropDefinition): void {
  if (!crop.id || !crop.seedItemId || !crop.harvestItemId) throw new Error("Crop ids must not be empty");
  if (!Number.isInteger(crop.growthStages) || crop.growthStages < 1) throw new RangeError("growthStages must be >= 1");
  if (crop.stageDurationMinutes.length !== crop.growthStages || crop.stageDurationMinutes.some((n) => !Number.isFinite(n) || n <= 0)) {
    throw new RangeError("stageDurationMinutes must contain one positive duration per growth stage");
  }
  if (!Number.isInteger(crop.waterRequiredPerStage) || crop.waterRequiredPerStage < 1) throw new RangeError("waterRequiredPerStage must be >= 1");
  if (!Number.isFinite(crop.witherIfNotWateredHours) || crop.witherIfNotWateredHours <= 0) throw new RangeError("witherIfNotWateredHours must be > 0");
  if (crop.regrowable && (!Number.isFinite(crop.regrowthDurationMinutes) || (crop.regrowthDurationMinutes ?? 0) <= 0)) {
    throw new RangeError("Regrowable crops require regrowthDurationMinutes > 0");
  }
}

export function createEmptyPlot(plotId: string): FarmPlotState {
  if (!plotId.trim()) throw new Error("plotId must not be empty");
  return {
    plotId, tilled: false, cropId: null, plantedAtGameMinute: 0, currentStage: 0,
    lastWateredAtGameMinute: null, wateredStagesCount: 0, status: "empty", harvestCountSinceReplant: 0,
  };
}

function durationsFor(plot: FarmPlotState, crop: CropDefinition): number[] {
  // Subsequent harvests of a regrowable crop use one regrowth timer.
  if (crop.regrowable && plot.harvestCountSinceReplant > 0) return [crop.regrowthDurationMinutes as number];
  return crop.stageDurationMinutes;
}

/** Advances growth using absolute game minutes, never wall-clock time. Returns a new state. */
export function updateCropGrowth(plot: FarmPlotState, currentGameMinute: number, crop: CropDefinition): FarmPlotState {
  validateCropDefinition(crop);
  if (!Number.isFinite(currentGameMinute) || currentGameMinute < plot.plantedAtGameMinute) {
    throw new RangeError("currentGameMinute must be >= plantedAtGameMinute");
  }
  if (plot.status !== "growing" || plot.cropId !== crop.id) return { ...plot };

  const lastWatered = plot.lastWateredAtGameMinute ?? plot.plantedAtGameMinute;
  if (currentGameMinute - lastWatered > crop.witherIfNotWateredHours * 60) {
    return { ...plot, status: "withered" };
  }

  const durations = durationsFor(plot, crop);
  const elapsed = currentGameMinute - plot.plantedAtGameMinute;
  let targetStage = 0;
  let boundary = 0;
  for (const duration of durations) {
    boundary += duration;
    if (elapsed >= boundary) targetStage += 1;
    else break;
  }
  // A regrowth cycle has one timer, but the crop still returns to its final visual stage.
  if (crop.regrowable && plot.harvestCountSinceReplant > 0 && targetStage >= 1) {
    targetStage = crop.growthStages;
  } else {
    targetStage = Math.min(targetStage, crop.growthStages);
  }

  let currentStage = plot.currentStage;
  let wateredStagesCount = plot.wateredStagesCount;
  if (wateredStagesCount >= crop.waterRequiredPerStage && targetStage > currentStage) {
    currentStage = targetStage;
    wateredStagesCount = 0;
  }

  return {
    ...plot,
    currentStage,
    wateredStagesCount,
    status: currentStage >= crop.growthStages ? "ready_to_harvest" : "growing",
  };
}
