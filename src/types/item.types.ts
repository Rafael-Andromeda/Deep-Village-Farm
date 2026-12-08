export interface InventoryStack {
  itemId: string;
  quantity: number;
  slotIndex: number | null;
}

export interface InventoryChange {
  inventory: InventoryStack[];
  changedQuantity: number;
}
