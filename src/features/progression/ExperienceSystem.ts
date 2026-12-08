/** Central action-to-EXP mapping. Quest rewards should pass their explicit reward amount. */
export const ACTION_EXP = {
  HARVEST_CROP: 10,
} as const;

export type ExperienceAction = keyof typeof ACTION_EXP;

export function expForAction(action: ExperienceAction, quantity = 1): number {
  if (!Number.isInteger(quantity) || quantity < 0) throw new RangeError("quantity must be an integer >= 0");
  return ACTION_EXP[action] * quantity;
}
