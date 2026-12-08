const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameTimeState, advanceGameTime, calculateOfflineGameMinutes, catchUpOfflineFarm } = require('../../.test-dist/src/game/systems/time/TimeSystem.js');
const { createEmptyPlot } = require('../../.test-dist/src/features/farming/CropGrowth.js');
const { tillSoil, plantCrop, waterCrop } = require('../../.test-dist/src/features/farming/FarmingActions.js');

const carrot = {
  id: 'carrot', displayName: 'Carrot', village: 'meadow-windmill',
  seedItemId: 'carrot-seed', harvestItemId: 'carrot', growthStages: 2,
  stageDurationMinutes: [30, 30], waterRequiredPerStage: 1,
  witherIfNotWateredHours: 24, regrowable: false,
};

test('game day is one-based and rolls over every 1440 game minutes', () => {
  assert.deepEqual(createGameTimeState(0), { currentGameMinute: 0, currentDay: 1 });
  assert.deepEqual(advanceGameTime(createGameTimeState(1430), 10), { currentGameMinute: 1440, currentDay: 2 });
});

test('offline elapsed wall time is converted only at save-load boundary', () => {
  assert.equal(calculateOfflineGameMinutes(1000, 61000, 10), 600);
  assert.equal(calculateOfflineGameMinutes(1000, 1099, 10), 0);
  assert.throws(() => calculateOfflineGameMinutes(2000, 1000, 10), /nowRealAt/);
});

test('offline catch-up advances crop state before the save is returned', () => {
  let plot = createEmptyPlot('meadow:plot:1_1');
  plot = plantCrop(tillSoil(plot), carrot, 100);
  plot = waterCrop(plot, 100);
  const result = catchUpOfflineFarm(100, 1000, 31000, 1, [plot], [carrot]);
  assert.equal(result.elapsedGameMinutes, 30);
  assert.equal(result.currentGameMinute, 130);
  assert.equal(result.plots[0].currentStage, 1);
  assert.equal(result.plots[0].status, 'growing');
});

test('offline catch-up marks unwatered crops withered', () => {
  let plot = createEmptyPlot('meadow:plot:1_2');
  plot = plantCrop(tillSoil(plot), carrot, 0);
  const result = catchUpOfflineFarm(0, 1000, 86402000, 1, [plot], [carrot]);
  assert.equal(result.plots[0].status, 'withered');
});

test('offline catch-up rejects occupied plots with missing crop definitions', () => {
  let plot = createEmptyPlot('meadow:plot:missing');
  plot = plantCrop(tillSoil(plot), carrot, 0);
  assert.throws(() => catchUpOfflineFarm(0, 1000, 2000, 1, [plot], []), /Missing crop definition/);
});
