const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmptyPlot, updateCropGrowth } = require('../../.test-dist/src/features/farming/CropGrowth.js');
const { tillSoil, plantCrop, waterCrop, harvestCrop, clearWitheredPlot } = require('../../.test-dist/src/features/farming/FarmingActions.js');

const crop = {
  id: 'turnip', displayName: 'Turnip', village: 'meadow-windmill',
  seedItemId: 'turnip-seed', harvestItemId: 'turnip', growthStages: 2,
  stageDurationMinutes: [10, 10], waterRequiredPerStage: 1,
  witherIfNotWateredHours: 24, regrowable: false,
};
const regrowCrop = { ...crop, id: 'tomato', seedItemId: 'tomato-seed', harvestItemId: 'tomato', regrowable: true, regrowthDurationMinutes: 5 };
function planted(def = crop, at = 100) {
  return plantCrop(tillSoil(createEmptyPlot('meadow:plot:1_1')), def, at);
}

test('growth waits for watering, then catches up to elapsed stage boundaries', () => {
  let plot = planted();
  assert.equal(updateCropGrowth(plot, 120, crop).currentStage, 0);
  plot = waterCrop(plot, 120);
  plot = updateCropGrowth(plot, 120, crop);
  assert.equal(plot.currentStage, 2); // both time boundaries elapsed; one watering releases the elapsed growth, per spec algorithm
  assert.equal(plot.status, 'ready_to_harvest');
});

test('watering cannot happen before planting', () => {
  assert.throws(() => waterCrop(planted(crop, 100), 99), /before the crop was planted/);
});

test('crop withers only after the configured unwatered limit is exceeded', () => {
  const plot = planted();
  assert.equal(updateCropGrowth(plot, 1540, crop).status, 'growing');
  assert.equal(updateCropGrowth(plot, 1541, crop).status, 'withered');
});

test('harvest rejects crops that are not ready', () => {
  assert.throws(() => harvestCrop(planted(), crop, 120), /not ready/);
});

test('non-regrowable harvest clears crop but keeps tilled soil', () => {
  const ready = { ...planted(), status: 'ready_to_harvest', currentStage: 2 };
  const result = harvestCrop(ready, crop, 120);
  assert.equal(result.harvestedItemId, 'turnip');
  assert.equal(result.quantity, 1);
  assert.equal(result.plot.status, 'empty');
  assert.equal(result.plot.cropId, null);
  assert.equal(result.plot.tilled, true);
});

test('regrowable crop restarts its regrowth timer after harvest', () => {
  const ready = { ...planted(regrowCrop), status: 'ready_to_harvest', currentStage: 2 };
  const result = harvestCrop(ready, regrowCrop, 130);
  assert.equal(result.plot.status, 'growing');
  assert.equal(result.plot.harvestCountSinceReplant, 1);
  assert.equal(result.plot.plantedAtGameMinute, 130);
  const watered = waterCrop(result.plot, 130);
  assert.equal(updateCropGrowth(watered, 135, regrowCrop).status, 'ready_to_harvest');
});

test('only withered crops can be cleared', () => {
  assert.throws(() => clearWitheredPlot(planted()), /Only withered/);
  const withered = { ...planted(), status: 'withered' };
  const cleared = clearWitheredPlot(withered);
  assert.equal(cleared.status, 'empty');
  assert.equal(cleared.cropId, null);
});

test('domain actions do not mutate their input plot', () => {
  const original = createEmptyPlot('meadow:plot:immutable');
  tillSoil(original);
  assert.equal(original.tilled, false);
  assert.equal(original.status, 'empty');
});
