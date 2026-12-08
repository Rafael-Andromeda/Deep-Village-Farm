import type { CropDefinition, FarmPlotState } from "../../../types/crop.types";
import { updateCropGrowth } from "../../../features/farming/CropGrowth";

export const GAME_MINUTES_PER_DAY = 24 * 60;

export interface GameTimeState {
  /** Absolute game minutes since the new game began. */
  currentGameMinute: number;
  /** One-based day number. */
  currentDay: number;
}

export interface OfflineCatchUpResult {
  currentGameMinute: number;
  elapsedRealMs: number;
  elapsedGameMinutes: number;
  plots: FarmPlotState[];
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer`);
  }
}

export function createGameTimeState(currentGameMinute = 0): GameTimeState {
  assertNonNegativeInteger(currentGameMinute, "currentGameMinute");
  return {
    currentGameMinute,
    currentDay: Math.floor(currentGameMinute / GAME_MINUTES_PER_DAY) + 1,
  };
}

/** Advance using game minutes supplied by the authoritative game clock. */
export function advanceGameTime(state: GameTimeState, elapsedGameMinutes: number): GameTimeState {
  assertNonNegativeInteger(state.currentGameMinute, "currentGameMinute");
  assertNonNegativeInteger(elapsedGameMinutes, "elapsedGameMinutes");
  return createGameTimeState(state.currentGameMinute + elapsedGameMinutes);
}

/** Convert elapsed wall time only at the persistence boundary for offline progression. */
export function calculateOfflineGameMinutes(
  lastSavedRealAt: number,
  nowRealAt: number,
  gameMinutesPerRealSecond: number,
): number {
  if (!Number.isFinite(lastSavedRealAt) || lastSavedRealAt < 0) throw new RangeError("lastSavedRealAt must be non-negative");
  if (!Number.isFinite(nowRealAt) || nowRealAt < lastSavedRealAt) throw new RangeError("nowRealAt must be >= lastSavedRealAt");
  if (!Number.isFinite(gameMinutesPerRealSecond) || gameMinutesPerRealSecond <= 0) {
    throw new RangeError("gameMinutesPerRealSecond must be > 0");
  }
  return Math.floor(((nowRealAt - lastSavedRealAt) / 1000) * gameMinutesPerRealSecond);
}

/**
 * Apply offline progression before returning a loaded save to the player.
 * Every occupied plot must have a matching crop definition; missing definitions
 * fail loudly rather than silently freezing a crop.
 */
export function catchUpOfflineFarm(
  savedGameMinute: number,
  lastSavedRealAt: number,
  nowRealAt: number,
  gameMinutesPerRealSecond: number,
  plots: FarmPlotState[],
  cropDefinitions: readonly CropDefinition[],
): OfflineCatchUpResult {
  assertNonNegativeInteger(savedGameMinute, "savedGameMinute");
  const elapsedRealMs = nowRealAt - lastSavedRealAt;
  const elapsedGameMinutes = calculateOfflineGameMinutes(lastSavedRealAt, nowRealAt, gameMinutesPerRealSecond);
  const currentGameMinute = savedGameMinute + elapsedGameMinutes;
  const cropsById = new Map(cropDefinitions.map((crop) => [crop.id, crop]));

  const updatedPlots = plots.map((plot) => {
    if (plot.status !== "growing" || plot.cropId === null) return { ...plot };
    const crop = cropsById.get(plot.cropId);
    if (!crop) throw new Error(`Missing crop definition for planted crop: ${plot.cropId}`);
    return updateCropGrowth(plot, currentGameMinute, crop);
  });

  return { currentGameMinute, elapsedRealMs, elapsedGameMinutes, plots: updatedPlots };
}
