const test = require('node:test');
const assert = require('node:assert/strict');
const { applyQuestAction, createQuestProgress } = require('../../.test-dist/src/features/quest/QuestManager.js');

const quest = {
  id: 'MQ-TEST', questType: 'main', village: 'meadow-windmill', npcId: 'elder-rowan', title: 'Test Quest', expReward: 0,
  objectives: [
    { type: 'TILL_SOIL', requiredCount: 2, currentCount: 0 },
    { type: 'HARVEST_CROP', targetId: 'carrot', requiredCount: 3, currentCount: 0 },
  ],
};

test('quest progress starts at zero and advances only matching action targets', () => {
  const progress = createQuestProgress(quest);
  assert.equal(progress.status, 'not_started');
  const started = applyQuestAction(progress.objectives, 'in_progress', { type: 'TILL_SOIL', quantity: 2 });
  assert.equal(started.objectives[0].currentCount, 2);
  assert.equal(started.objectives[1].currentCount, 0);
  assert.equal(started.status, 'in_progress');
});

test('quest completes only after every objective reaches its required count', () => {
  let result = applyQuestAction(quest.objectives, 'in_progress', { type: 'TILL_SOIL', quantity: 2 });
  result = applyQuestAction(result.objectives, 'in_progress', { type: 'HARVEST_CROP', targetId: 'carrot', quantity: 5 });
  assert.equal(result.objectives[1].currentCount, 3);
  assert.equal(result.status, 'completed');
});

test('completed and not-started quests do not receive action progress', () => {
  const notStarted = applyQuestAction(quest.objectives, 'not_started', { type: 'TILL_SOIL' });
  assert.equal(notStarted.changed, false);
  assert.equal(notStarted.objectives[0].currentCount, 0);
  const completed = applyQuestAction(quest.objectives, 'completed', { type: 'TILL_SOIL' });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.changed, false);
});
