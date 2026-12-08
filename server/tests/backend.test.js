import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, inTransaction } from '../src/persistence/database.js';
import { Repository } from '../src/persistence/repository.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'dvf-db-'));
  const db=openDatabase({filename:join(dir,'game.db'),migrationDir:join(process.cwd(),'src/persistence/migrations')});
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  return {db,repo:new Repository(db)};
}

test('migration creates required tables and enforces foreign keys',t=>{
  const {db}=fixture(t);
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);
  for(const name of ['users','player_progress','inventory_items','farm_plots','quest_progress','unlocked_seeds','npc_relationship','sessions'])assert.ok(names.includes(name));
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
  assert.throws(()=>db.prepare("INSERT INTO inventory_items(user_id,item_id,quantity) VALUES(999,'seed',1)").run());
});

test('user creation and complete state survive repository reload',t=>{
  const {repo}=fixture(t);
  const id=repo.createUser({username:'farmer',passwordHash:'hash'});
  repo.saveState(id,{progress:{level:3,currentExp:22,expToNextLevel:250,currentVillage:'meadow-windmill',gameMinuteElapsed:900,posX:12,posY:18},inventory:[{itemId:'seed-carrot',quantity:4,slotIndex:0}],farmPlots:[{plotId:'meadow:plot:1_1',tilled:true,cropId:null,plantedAtGameMinute:0,currentStage:0,lastWateredAtGameMinute:null,wateredStagesCount:0,status:'empty',harvestCountSinceReplant:0}],quests:[{questId:'SQ-test',questType:'side',npcId:'npc-a',status:'in_progress',objectives:[{type:'TILL_SOIL',requiredCount:2,currentCount:1}]}],unlockedSeeds:[{seedId:'seed-carrot'}],npcRelationships:[{npcId:'npc-a',affinity:5}]});
  const loaded=repo.loadState(id);
  assert.equal(loaded.progress.level,3);assert.equal(loaded.progress.expToNextLevel,250);assert.equal(loaded.progress.gameMinuteElapsed,900);
  assert.equal(loaded.inventory[0].quantity,4);assert.equal(loaded.farmPlots[0].tilled,true);assert.equal(loaded.quests[0].objectives[0].currentCount,1);assert.equal(loaded.unlockedSeeds[0].seedId,'seed-carrot');assert.equal(loaded.npcRelationships[0].affinity,5);
});

test('transaction rolls back all changes on failure',t=>{
  const {db,repo}=fixture(t);const id=repo.createUser({username:'rollback',passwordHash:'hash'});
  assert.throws(()=>inTransaction(db,()=>{db.prepare("UPDATE player_progress SET level=9 WHERE user_id=?").run(id);throw new Error('abort');}));
  assert.equal(repo.loadState(id).progress.level,1);
});

test('password hash verifies only matching password',async()=>{
  const hash=await hashPassword('correct horse battery');
  assert.notEqual(hash,'correct horse battery');assert.equal(await verifyPassword('correct horse battery',hash),true);assert.equal(await verifyPassword('wrong password',hash),false);
});

test('user state and session survive closing and reopening SQLite database',t=>{
  const dir=mkdtempSync(join(tmpdir(),'dvf-restart-'));
  const filename=join(dir,'game.db');
  let db=openDatabase({filename,migrationDir:join(process.cwd(),'src/persistence/migrations')});
  const repo=new Repository(db);const id=repo.createUser({username:'restart-user',passwordHash:'hash'});
  repo.createSession('persisted-token',id,Date.now()+60000);
  repo.savePosition(id,{posX:31,posY:42,gameMinutesPerRealSecond:0});
  db.close();
  db=openDatabase({filename,migrationDir:join(process.cwd(),'src/persistence/migrations')});
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  const reopened=new Repository(db);
  assert.equal(reopened.session('persisted-token').user_id,id);
  const state=reopened.loadState(id);
  assert.equal(state.progress.posX,31);assert.equal(state.progress.posY,42);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count,2);
});

test('admin progression changes write an EXP audit log',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'exp-log-user',passwordHash:'hash'});
  repo.setLevel(id,4,300);
  repo.setExp(id,25,4,300,4,25);
  const rows=repo.expLog(id);
  assert.equal(rows.length,2);
  assert.equal(rows[0].source,'admin:set-exp');
  assert.equal(rows[1].source,'admin:set-level');
  assert.equal(repo.playerDetail(id).expLog.length,2);
});
