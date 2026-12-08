import type { InventoryChange, InventoryStack } from "../../types/item.types";

function assertQuantity(quantity: number): void {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError("quantity must be a positive safe integer");
}

function validateInventory(inventory: readonly InventoryStack[]): void {
  const seen = new Set<string>();
  for (const stack of inventory) {
    if (!stack.itemId.trim()) throw new Error("itemId must not be empty");
    if (!Number.isSafeInteger(stack.quantity) || stack.quantity < 0) throw new RangeError(`Invalid quantity for ${stack.itemId}`);
    if (seen.has(stack.itemId)) throw new Error(`Duplicate inventory stack: ${stack.itemId}`);
    seen.add(stack.itemId);
  }
}

/** Immutable inventory operations. Stack limits/capacity are intentionally data-driven and not assumed here. */
export function addItem(inventory: readonly InventoryStack[], itemId: string, quantity: number, slotIndex: number | null = null): InventoryChange {
  validateInventory(inventory);
  if (!itemId.trim()) throw new Error("itemId must not be empty");
  assertQuantity(quantity);
  if (slotIndex !== null && (!Number.isSafeInteger(slotIndex) || slotIndex < 0)) throw new RangeError("slotIndex must be null or a non-negative integer");

  const existing = inventory.find((stack) => stack.itemId === itemId);
  const next = existing
    ? inventory.map((stack) => stack.itemId === itemId ? { ...stack, quantity: stack.quantity + quantity } : { ...stack })
    : [...inventory.map((stack) => ({ ...stack })), { itemId, quantity, slotIndex }];
  return { inventory: next, changedQuantity: quantity };
}

export function removeItem(inventory: readonly InventoryStack[], itemId: string, quantity: number): InventoryChange {
  validateInventory(inventory);
  if (!itemId.trim()) throw new Error("itemId must not be empty");
  assertQuantity(quantity);
  const existing = inventory.find((stack) => stack.itemId === itemId);
  if (!existing || existing.quantity < quantity) throw new Error(`Insufficient inventory quantity for ${itemId}`);

  const next = inventory
    .map((stack) => stack.itemId === itemId ? { ...stack, quantity: stack.quantity - quantity } : { ...stack })
    .filter((stack) => stack.quantity > 0);
  return { inventory: next, changedQuantity: quantity };
}

export function getItemQuantity(inventory: readonly InventoryStack[], itemId: string): number {
  validateInventory(inventory);
  return inventory.find((stack) => stack.itemId === itemId)?.quantity ?? 0;
}
