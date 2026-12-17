const test = require('node:test');
const assert = require('node:assert/strict');
const { canStartQuest, validateQuestDefinition } = require('../../.test-dist/src/features/quest/QuestManager.js');

const active = (questId, questType, npcId = 'elder-rowan') => ({
  questId, questType, npcId, status: 'in_progress', objectives: [],
});

test('active main quest locks side and other main quests from the same NPC', () => {
  const progress = [active('MQ-01', 'main')];
  assert.equal(canStartQuest({ id: 'SQ-01', questType: 'side', npcId: 'elder-rowan' }, progress).allowed, false);
  assert.equal(canStartQuest({ id: 'MQ-02', questType: 'main', npcId: 'elder-rowan' }, progress).allowed, false);
});

test('active side quest locks another side quest but not a main quest from same NPC', () => {
  const progress = [active('SQ-01', 'side')];
  assert.equal(canStartQuest({ id: 'SQ-02', questType: 'side', npcId: 'elder-rowan' }, progress).allowed, false);
  assert.equal(canStartQuest({ id: 'MQ-01', questType: 'main', npcId: 'elder-rowan' }, progress).allowed, true);
});

test('NPC locking is scoped per NPC and daily quests bypass it', () => {
  const progress = [active('MQ-01', 'main', 'elder-rowan')];
  assert.equal(canStartQuest({ id: 'SQ-02', questType: 'side', npcId: 'lily' }, progress).allowed, true);
  assert.equal(canStartQuest({ id: 'DQ-01', questType: 'daily', npcId: 'elder-rowan' }, progress).allowed, true);
  assert.equal(canStartQuest({ id: 'SQ-03', questType: 'side', npcId: null }, progress).allowed, true);
});

test('quest definitions reject objective counters outside valid bounds', () => {
  const quest = { id: 'MQ-01', questType: 'main', village: 'meadow-windmill', npcId: 'elder-rowan', title: 'First Steps', expReward: 10,
    objectives: [{ type: 'TILL_SOIL', requiredCount: 3, currentCount: 0 }] };
  assert.doesNotThrow(() => validateQuestDefinition(quest));
  assert.throws(() => validateQuestDefinition({ ...quest, objectives: [{ ...quest.objectives[0], currentCount: 4 }] }), /currentCount/);
});

test('main quests must be taken sequentially from MQ-01 through MQ-10', () => {
  assert.equal(canStartQuest({ id: 'MQ-01', questType: 'main', npcId: 'elder-rowan' }, []).allowed, true);
  assert.equal(canStartQuest({ id: 'MQ-02', questType: 'main', npcId: 'lily' }, []).allowed, false);
  assert.equal(canStartQuest({ id: 'MQ-03', questType: 'main', npcId: 'lily' }, [
    { questId: 'MQ-01', questType: 'main', npcId: 'elder-rowan', status: 'completed', objectives: [] },
  ]).allowed, false);

  const mq1And2Done = [
    { questId: 'MQ-01', questType: 'main', npcId: 'elder-rowan', status: 'completed', objectives: [] },
    { questId: 'MQ-02', questType: 'main', npcId: 'lily', status: 'completed', objectives: [] },
  ];
  assert.equal(canStartQuest({ id: 'MQ-03', questType: 'main', npcId: 'lily' }, mq1And2Done).allowed, true);
  assert.equal(canStartQuest({ id: 'MQ-04', questType: 'main', npcId: 'elder-rowan' }, mq1And2Done).allowed, false);

  // Active MQ-01 blocks starting MQ-02 or MQ-04 even on different NPCs.
  assert.equal(canStartQuest({ id: 'MQ-02', questType: 'main', npcId: 'lily' }, [active('MQ-01', 'main', 'elder-rowan')]).allowed, false);
});
