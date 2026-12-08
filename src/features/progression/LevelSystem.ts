import type { RandomIntInclusive } from "../../utils/random";

export interface LevelState {
  level: number;
  currentExp: number;
  /** Requirement for the next level; persist this value with player progress. */
  expToNextLevel: number;
}

export interface LevelUpEvent {
  previousLevel: number;
  newLevel: number;
  nextExpRequirement: number;
}

export interface GrantExpResult {
  state: LevelState;
  levelUps: LevelUpEvent[];
}

/** Validate data loaded from persistence before using it in gameplay. */
export function validateLevelState(state: LevelState): void {
  if (!Number.isInteger(state.level) || state.level < 1) throw new RangeError("level must be an integer >= 1");
  if (!Number.isInteger(state.currentExp) || state.currentExp < 0) throw new RangeError("currentExp must be an integer >= 0");
  if (!Number.isInteger(state.expToNextLevel) || state.expToNextLevel < 1) throw new RangeError("expToNextLevel must be an integer >= 1");
}

/** The level-1-to-2 threshold starts at 100 in the initial state. After reaching level 2, the next threshold is fixed at 175; later thresholds add a one-time 50..100 roll. */
export function rollNextExpRequirement(newLevel: number, previousRequirement: number, randomInt: RandomIntInclusive): number {
  if (newLevel === 2) return 175;
  const increment = randomInt(50, 100);
  if (!Number.isInteger(increment) || increment < 50 || increment > 100) {
    throw new RangeError("RNG must return an integer from 50 through 100");
  }
  return previousRequirement + increment;
}

/** Pure state transition. Save the returned expToNextLevel; never reroll it on load. */
export function grantExp(state: LevelState, amount: number, randomInt: RandomIntInclusive): GrantExpResult {
  validateLevelState(state);
  if (!Number.isInteger(amount) || amount < 0) throw new RangeError("EXP amount must be an integer >= 0");

  let { level, currentExp, expToNextLevel } = state;
  currentExp += amount;
  const levelUps: LevelUpEvent[] = [];

  while (currentExp >= expToNextLevel) {
    const previousLevel = level;
    currentExp -= expToNextLevel;
    level += 1;
    expToNextLevel = rollNextExpRequirement(level, expToNextLevel, randomInt);
    levelUps.push({ previousLevel, newLevel: level, nextExpRequirement: expToNextLevel });
  }

  return { state: { level, currentExp, expToNextLevel }, levelUps };
}
