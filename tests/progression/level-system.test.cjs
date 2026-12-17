const test = require('node:test');
const assert = require('node:assert/strict');
const { grantExp, rollNextExpRequirement } = require('../../.test-dist/src/features/progression/LevelSystem.js');
const { expForAction } = require('../../.test-dist/src/features/progression/ExperienceSystem.js');
const { canAccessVillage, getVillageRequiredLevel } = require('../../.test-dist/src/features/village/VillageUnlock.js');
const { SeededRandom } = require('../../.test-dist/src/utils/random.js');

const noRoll = () => { throw new Error('RNG should not be called for fixed early thresholds'); };

test('new player starts at level 1 with 100 EXP requirement', () => {
  const state = { level: 1, currentExp: 0, expToNextLevel: 100 };
  assert.equal(state.expToNextLevel, 100);
  const result = grantExp(state, 100, noRoll);
  assert.deepEqual(result.state, { level: 2, currentExp: 0, expToNextLevel: 175 });
});

test('level 2 to 3 costs the persisted fixed 175 EXP threshold', () => {
  const result = grantExp({ level: 2, currentExp: 0, expToNextLevel: 175 }, 175, () => 50);
  assert.deepEqual(result.state, { level: 3, currentExp: 0, expToNextLevel: 225 });
});

test('level 3 and later add one deterministic 50..100 roll per level-up', () => {
  const rngA = new SeededRandom(1234);
  const rngB = new SeededRandom(1234);
  const a = rollNextExpRequirement(3, 175, (min, max) => rngA.intInclusive(min, max));
  const b = rollNextExpRequirement(3, 175, (min, max) => rngB.intInclusive(min, max));
  assert.equal(a, b);
  assert.ok(a >= 225 && a <= 275);
});

test('EXP overflow is carried across multiple levels', () => {
  let calls = 0;
  const result = grantExp({ level: 1, currentExp: 0, expToNextLevel: 100 }, 500, (min, max) => { calls++; return min; });
  assert.equal(result.state.level, 4);
  assert.equal(result.state.currentExp, 0);
  assert.equal(result.state.expToNextLevel, 275);
  assert.equal(calls, 2);
  assert.equal(result.levelUps.length, 3);
});

test('invalid EXP does not mutate the input state', () => {
  const state = { level: 1, currentExp: 0, expToNextLevel: 100 };
  assert.throws(() => grantExp(state, -1, noRoll), /EXP amount/);
  assert.deepEqual(state, { level: 1, currentExp: 0, expToNextLevel: 100 });
});


test('Hidden Oasis map switching is locked below Level 10 and unlocked at Level 10', () => {
  assert.equal(getVillageRequiredLevel('meadow-windmill'), 1);
  assert.equal(getVillageRequiredLevel('hidden-oasis'), 10);
  assert.equal(canAccessVillage('meadow-windmill', 1), true);
  assert.equal(canAccessVillage('hidden-oasis', 1), false);
  assert.equal(canAccessVillage('hidden-oasis', 9), false);
  assert.equal(canAccessVillage('hidden-oasis', 10), true);
});

test('each successful crop harvest grants +10 EXP', () => {
  assert.equal(expForAction('HARVEST_CROP'), 10);
  assert.equal(expForAction('HARVEST_CROP', 3), 30);
});
