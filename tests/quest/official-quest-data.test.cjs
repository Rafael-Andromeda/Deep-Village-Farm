const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const quests = JSON.parse(fs.readFileSync(path.join(root, 'src/data/villages/meadow-windmill/quests.json'), 'utf8'));
const npcs = JSON.parse(fs.readFileSync(path.join(root, 'src/data/villages/meadow-windmill/npcs.json'), 'utf8'));

test('official Meadow Windmill MQ-01..MQ-10 have source-backed IDs, titles, EXP, and NPC references', () => {
  assert.deepEqual(quests.map(q => q.id), Array.from({length:10}, (_,i)=>`MQ-${String(i+1).padStart(2,'0')}`));
  assert.deepEqual(quests.map(q => q.expReward), [100,100,100,150,100,150,150,150,150,150]);
  const npcIds = new Set(npcs.map(n=>n.id));
  for (const quest of quests) {
    assert.equal(quest.questType, 'main');
    assert.equal(quest.village, 'meadow-windmill');
    assert.ok(npcIds.has(quest.npcId), `unknown NPC in ${quest.id}`);
    assert.ok(quest.objectives.length > 0);
    for (const objective of quest.objectives) {
      assert.ok(['TALK_TO_NPC','TILL_SOIL','PLANT_CROP','WATER_CROP','HARVEST_CROP','DELIVER_ITEM'].includes(objective.type));
      assert.ok(Number.isInteger(objective.requiredCount) && objective.requiredCount > 0);
      assert.equal(objective.currentCount, 0);
    }
  }
  assert.equal(quests.find(q=>q.id==='MQ-06').objectives[0].requiredCount,30);
  assert.equal(quests.find(q=>q.id==='MQ-10').unlocksVillage,undefined);
  for (const id of ['MQ-03', 'MQ-04', 'MQ-07']) {
    const q = quests.find(x => x.id === id);
    assert.ok(q.objectives.some(o => o.type === 'HARVEST_CROP'), `${id} must require HARVEST_CROP`);
    const deliver = q.objectives.find(o => o.type === 'DELIVER_ITEM');
    assert.ok(deliver && deliver.targetId === q.npcId, `${id} must require delivering harvested crop to ${q.npcId}`);
  }
});
