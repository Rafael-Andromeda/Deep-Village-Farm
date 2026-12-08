const test = require('node:test');
const assert = require('node:assert/strict');
const { addItem, removeItem, getItemQuantity } = require('../../.test-dist/src/features/inventory/InventoryManager.js');

test('adding an item creates or increments a single stack immutably', () => {
  const first = addItem([], 'carrot', 2, 0);
  const second = addItem(first.inventory, 'carrot', 3);
  assert.deepEqual(first.inventory, [{ itemId: 'carrot', quantity: 2, slotIndex: 0 }]);
  assert.equal(getItemQuantity(second.inventory, 'carrot'), 5);
});

test('removing items decrements and removes empty stacks', () => {
  const inventory = [{ itemId: 'carrot', quantity: 2, slotIndex: 0 }];
  assert.deepEqual(removeItem(inventory, 'carrot', 1).inventory, [{ itemId: 'carrot', quantity: 1, slotIndex: 0 }]);
  assert.deepEqual(removeItem(inventory, 'carrot', 2).inventory, []);
  assert.throws(() => removeItem(inventory, 'carrot', 3), /Insufficient/);
});

test('inventory rejects invalid quantities and duplicate input stacks', () => {
  assert.throws(() => addItem([], 'carrot', 0), /positive/);
  assert.throws(() => getItemQuantity([{ itemId: 'carrot', quantity: 1, slotIndex: null }, { itemId: 'carrot', quantity: 2, slotIndex: 1 }], 'carrot'), /Duplicate/);
});
