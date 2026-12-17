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
  for(const name of ['users','player_progress','inventory_items','farm_plots','quest_progress','unlocked_seeds','npc_relationship','sessions','api_audit_log','gameplay_action_receipts'])assert.ok(names.includes(name));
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
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count,5);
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

test('API audit log records route metadata without payload data',t=>{
  const {db,repo}=fixture(t);const id=repo.createUser({username:'audit-user',passwordHash:'hash'});
  repo.recordApiAudit({userId:id,method:'POST',path:'/player/save',statusCode:200,remoteAddress:'127.0.0.1'});
  const row=db.prepare('SELECT user_id AS userId,method,path,status_code AS statusCode,remote_address AS remoteAddress FROM api_audit_log').get();
  assert.equal(row.userId,id);assert.equal(row.method,'POST');assert.equal(row.path,'/player/save');assert.equal(row.statusCode,200);assert.equal(row.remoteAddress,'127.0.0.1');
});

test('periodic autosave checkpoints game time once per active player and expires stale sessions',t=>{
  const {db,repo}=fixture(t);
  const activeId=repo.createUser({username:'autosave-active',passwordHash:'hash'});
  const inactiveId=repo.createUser({username:'autosave-inactive',passwordHash:'hash'});
  const checkpointAt=2_000_000_000_000;
  db.prepare('UPDATE player_progress SET last_saved_real_at=? WHERE user_id IN (?,?)').run(checkpointAt-2500,activeId,inactiveId);
  repo.createSession('active-token-a',activeId,checkpointAt+60_000);
  repo.createSession('active-token-b',activeId,checkpointAt+90_000);
  repo.createSession('expired-token',inactiveId,checkpointAt-1);

  const changed=repo.checkpointActivePlayers({timestamp:checkpointAt,gameMinutesPerRealSecond:10});
  assert.equal(changed,1);
  const active=repo.loadState(activeId).progress;
  const inactive=repo.loadState(inactiveId).progress;
  assert.equal(active.gameMinuteElapsed,25);
  assert.equal(active.lastSavedRealAt,checkpointAt);
  assert.equal(inactive.gameMinuteElapsed,0);
  assert.equal(inactive.lastSavedRealAt,checkpointAt-2500);
  assert.equal(repo.session('active-token-a').user_id,activeId);
  assert.equal(repo.session('active-token-b').user_id,activeId);
  assert.equal(repo.session('expired-token'),undefined);
  assert.equal(repo.checkpointActivePlayers({timestamp:checkpointAt+1000,gameMinutesPerRealSecond:10}),1);
  assert.equal(repo.loadState(activeId).progress.gameMinuteElapsed,35);
});


test('API audit retention deletes only expired rows in bounded batches',t=>{
  const {db,repo}=fixture(t);
  const userId=repo.createUser({username:'audit-retention-user',passwordHash:'hash'});
  const old=Date.now()-100000;
  const recent=Date.now();
  db.prepare('INSERT INTO api_audit_log(user_id,method,path,status_code,remote_address,created_at) VALUES(?,?,?,?,?,?)').run(userId,'GET','/old-1',200,null,old-2);
  db.prepare('INSERT INTO api_audit_log(user_id,method,path,status_code,remote_address,created_at) VALUES(?,?,?,?,?,?)').run(userId,'GET','/old-2',200,null,old-1);
  db.prepare('INSERT INTO api_audit_log(user_id,method,path,status_code,remote_address,created_at) VALUES(?,?,?,?,?,?)').run(userId,'GET','/recent',200,null,recent);
  assert.equal(repo.pruneApiAuditLogs({cutoff:old,limit:1}),1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM api_audit_log').get().n,2);
  assert.equal(repo.pruneApiAuditLogs({cutoff:old,limit:10}),1);
  assert.equal(db.prepare("SELECT path FROM api_audit_log").get().path,'/recent');
  assert.throws(()=>repo.pruneApiAuditLogs({cutoff:-1}));
  assert.throws(()=>repo.pruneApiAuditLogs({cutoff:old,limit:0}));
});


test('authoritative NPC talk completes MQ-01 once and persists reward, EXP audit, relationship, and idempotency',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'quest-talk',passwordHash:'hash'});
  const q={id:'MQ-01',questType:'main',npcId:'elder-rowan',objectives:[{type:'TALK_TO_NPC',targetId:'elder-rowan',requiredCount:1,currentCount:0}],expReward:100};
  assert.deepEqual(repo.startQuest(id,q),{started:true,alreadyStarted:false});
  const nextExpThreshold=(level,previous)=>level===2?175:previous+50;
  const first=repo.applyNpcTalk({userId:id,eventId:'talk-001',npcId:'elder-rowan',questDefinitions:[q],nextExpThreshold});
  assert.equal(first.duplicate,false);assert.equal(first.expAwarded,100);
  assert.deepEqual(first.completedQuests,[{questId:'MQ-01',expReward:100}]);
  const second=repo.applyNpcTalk({userId:id,eventId:'talk-001',npcId:'elder-rowan',questDefinitions:[q],nextExpThreshold});
  assert.equal(second.duplicate,true);
  const state=repo.loadState(id);
  assert.equal(state.quests[0].status,'completed');assert.equal(state.progress.level,2);assert.equal(state.progress.currentExp,0);
  assert.equal(state.npcRelationships[0].affinity,1);assert.equal(repo.expLog(id)[0].source,'quest:MQ-01');
});

test('an idempotency event ID cannot be reused for a different gameplay action',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'cross-action-replay',passwordHash:'hash'});
  repo.applyNpcTalk({userId:id,eventId:'shared-event-id',npcId:'elder-rowan',questDefinitions:[],nextExpThreshold:(level,previous)=>previous+50});
  assert.throws(()=>repo.tillPlotAndProgressQuest({userId:id,eventId:'shared-event-id',plotId:'meadow:plot:9_9',questDefinitions:[]}),/already used for another action/);
  assert.equal(repo.loadState(id).farmPlots.length,0);
});

test('NPC talk transaction rolls back quest, EXP, and affinity when receipt persistence fails',t=>{
  const {db,repo}=fixture(t);const id=repo.createUser({username:'talk-rollback',passwordHash:'hash'});
  const q={id:'MQ-01',questType:'main',npcId:'elder-rowan',objectives:[{type:'TALK_TO_NPC',targetId:'elder-rowan',requiredCount:1,currentCount:0}],expReward:100};
  repo.startQuest(id,q);
  db.exec(`CREATE TRIGGER reject_talk_receipt BEFORE INSERT ON gameplay_action_receipts
    WHEN NEW.action_type='TALK_TO_NPC' BEGIN SELECT RAISE(ABORT,'forced receipt failure'); END;`);
  assert.throws(()=>repo.applyNpcTalk({userId:id,eventId:'talk-rollback-001',npcId:'elder-rowan',questDefinitions:[q],nextExpThreshold:(level,previous)=>level===2?175:previous+50}),/forced receipt failure/);
  const state=repo.loadState(id);
  assert.equal(state.quests[0].status,'in_progress');
  assert.equal(state.quests[0].objectives[0].currentCount,0);
  assert.equal(state.progress.level,1);assert.equal(state.progress.currentExp,0);
  assert.equal(state.npcRelationships.length,0);assert.equal(repo.expLog(id).length,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gameplay_action_receipts WHERE user_id=?').get(id).n,0);
});

test('authoritative till-soil action persists plot and completes MQ-02 with official +100 EXP reward once',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'quest-till',passwordHash:'hash'});
  const q={id:'MQ-02',questType:'main',npcId:'lily',objectives:[{type:'TILL_SOIL',requiredCount:1,currentCount:0}],expReward:100};
  repo.startQuest(id,q);
  const nextExpThreshold=(level,previous)=>level===2?175:previous+50;
  const result=repo.tillPlotAndProgressQuest({userId:id,eventId:'till-001',plotId:'meadow:plot:2_3',questDefinitions:[q],nextExpThreshold});
  assert.equal(result.duplicate,false);
  assert.equal(result.expAwarded,100);
  assert.deepEqual(result.completedQuests,[{questId:'MQ-02',expReward:100}]);
  const state=repo.loadState(id);
  assert.equal(state.farmPlots[0].tilled,true);
  assert.equal(state.quests[0].status,'completed');
  assert.equal(state.progress.level,2);
  assert.equal(state.progress.currentExp,0);
  assert.equal(repo.expLog(id).length,1);
  assert.equal(repo.expLog(id)[0].source,'quest:MQ-02');
  const replay=repo.tillPlotAndProgressQuest({userId:id,eventId:'till-001',plotId:'meadow:plot:2_3',questDefinitions:[q],nextExpThreshold});
  assert.equal(replay.duplicate,true);
  assert.equal(replay.expAwarded,0);
  assert.equal(repo.expLog(id).length,1);
});


test('the same Meadow plot coordinate can be owned independently by different players',t=>{
  const {repo}=fixture(t);
  const alice=repo.createUser({username:'plot-owner-alice',passwordHash:'hash'});
  const bob=repo.createUser({username:'plot-owner-bob',passwordHash:'hash'});
  const plotId='meadow:plot:12_7';
  repo.tillPlotAndProgressQuest({userId:alice,eventId:'alice-till',plotId,questDefinitions:[]});
  repo.tillPlotAndProgressQuest({userId:bob,eventId:'bob-till',plotId,questDefinitions:[]});
  assert.deepEqual(repo.loadState(alice).farmPlots.map(plot=>plot.plotId),[plotId]);
  assert.deepEqual(repo.loadState(bob).farmPlots.map(plot=>plot.plotId),[plotId]);
});

test('migration preserves legacy plot state while allowing per-player plot ownership',t=>{
  const dir=mkdtempSync(join(tmpdir(),'dvf-plot-migration-'));
  const filename=join(dir,'game.db');
  let db=openDatabase({filename,migrationFile:join(process.cwd(),'src/persistence/migrations/001_init.sql')});
  db.prepare("INSERT INTO users(username,password_hash,created_at) VALUES('legacy-farmer','hash',1)").run();
  db.prepare('INSERT INTO player_progress(user_id,last_saved_real_at,updated_at) VALUES(1,1,1)').run();
  db.prepare("INSERT INTO farm_plots(plot_id,user_id,tilled,status) VALUES('meadow:plot:5_6',1,1,'empty')").run();
  db.close();

  db=openDatabase({filename,migrationDir:join(process.cwd(),'src/persistence/migrations')});
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  const repo=new Repository(db);
  const second=repo.createUser({username:'new-farmer',passwordHash:'hash'});
  repo.tillPlotAndProgressQuest({userId:second,eventId:'new-farmer-till',plotId:'meadow:plot:5_6',questDefinitions:[]});
  assert.equal(repo.loadState(1).farmPlots[0].tilled,true);
  assert.equal(repo.loadState(second).farmPlots[0].tilled,true);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM farm_plots WHERE plot_id=?').get('meadow:plot:5_6').count,2);
});

test('MQ-10 can complete only after the Level 10 gate and awards its explicit EXP once',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'quest-mq10',passwordHash:'hash'});
  repo.setLevel(id,10,500);
  const q={id:'MQ-10',questType:'main',npcId:'elder-rowan',objectives:[{type:'TALK_TO_NPC',targetId:'elder-rowan',requiredCount:1,currentCount:0}],expReward:150};
  repo.startQuest(id,q);
  const result=repo.applyNpcTalk({userId:id,eventId:'mq10-talk',npcId:'elder-rowan',questDefinitions:[q],nextExpThreshold:(level,previous)=>previous+50});
  assert.deepEqual(result.completedQuests,[{questId:'MQ-10',expReward:150}]);
  assert.equal(repo.loadState(id).quests[0].status,'completed');
  assert.equal(repo.expLog(id)[0].source,'quest:MQ-10');
});

test('MQ-04 talk progress is persisted but does not complete before its harvest objective',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'quest-mq04',passwordHash:'hash'});
  const q={id:'MQ-04',questType:'main',npcId:'elder-rowan',objectives:[
    {type:'HARVEST_CROP',requiredCount:1,currentCount:0},
    {type:'TALK_TO_NPC',targetId:'elder-rowan',requiredCount:1,currentCount:0}
  ],expReward:150};
  repo.startQuest(id,q);
  const result=repo.applyNpcTalk({userId:id,eventId:'mq04-talk',npcId:'elder-rowan',questDefinitions:[q],nextExpThreshold:(level,previous)=>previous+50});
  assert.equal(result.completedQuests.length,0);
  const quest=repo.loadState(id).quests[0];
  assert.equal(quest.status,'in_progress');
  assert.deepEqual(quest.objectives.map(o=>o.currentCount),[0,1]);
  assert.equal(repo.expLog(id).length,0);
});

test('authoritative gameplay actions, quest state, EXP audit, and replay receipts survive SQLite restart',t=>{
  const dir=mkdtempSync(join(tmpdir(),'dvf-gameplay-restart-'));
  const filename=join(dir,'game.db');
  let db=openDatabase({filename,migrationDir:join(process.cwd(),'src/persistence/migrations')});
  let repo=new Repository(db);
  const id=repo.createUser({username:'gameplay-restart',passwordHash:'hash'});
  const mq1={id:'MQ-01',questType:'main',npcId:'elder-rowan',objectives:[{type:'TALK_TO_NPC',targetId:'elder-rowan',requiredCount:1,currentCount:0}],expReward:100};
  const mq2={id:'MQ-02',questType:'main',npcId:'lily',objectives:[{type:'TILL_SOIL',requiredCount:1,currentCount:0}],expReward:100};
  repo.startQuest(id,mq1);repo.startQuest(id,mq2);
  const nextExpThreshold=(level,previous)=>level===2?175:previous+50;
  repo.applyNpcTalk({userId:id,eventId:'restart-talk',npcId:'elder-rowan',questDefinitions:[mq1,mq2],nextExpThreshold});
  repo.tillPlotAndProgressQuest({userId:id,eventId:'restart-till',plotId:'meadow:plot:4_7',questDefinitions:[mq1,mq2],nextExpThreshold});
  db.close();
  db=openDatabase({filename,migrationDir:join(process.cwd(),'src/persistence/migrations')});
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  repo=new Repository(db);
  const state=repo.loadState(id);
  assert.equal(state.progress.level,2);
  assert.equal(state.progress.currentExp,100);
  assert.equal(state.quests.find(q=>q.questId==='MQ-01').status,'completed');
  assert.equal(state.quests.find(q=>q.questId==='MQ-02').status,'completed');
  assert.equal(state.farmPlots.find(p=>p.plotId==='meadow:plot:4_7').tilled,true);
  assert.equal(state.npcRelationships.find(n=>n.npcId==='elder-rowan').affinity,1);
  assert.equal(repo.expLog(id).filter(e=>e.source==='quest:MQ-01').length,1);
  assert.equal(repo.expLog(id).filter(e=>e.source==='quest:MQ-02').length,1);
  assert.equal(repo.applyNpcTalk({userId:id,eventId:'restart-talk',npcId:'elder-rowan',questDefinitions:[mq1,mq2],nextExpThreshold}).duplicate,true);
  assert.equal(repo.tillPlotAndProgressQuest({userId:id,eventId:'restart-till',plotId:'meadow:plot:4_7',questDefinitions:[mq1,mq2],nextExpThreshold}).duplicate,true);
  assert.equal(repo.loadState(id).npcRelationships[0].affinity,1);
  assert.equal(repo.expLog(id).length,2);
});

test('till-soil transaction rolls back plot, quest progress, and EXP when receipt persistence fails',t=>{
  const {db,repo}=fixture(t);const id=repo.createUser({username:'till-rollback',passwordHash:'hash'});
  const quest={id:'MQ-02',questType:'main',npcId:'lily',objectives:[{type:'TILL_SOIL',requiredCount:1,currentCount:0}],expReward:100};
  repo.startQuest(id,quest);
  db.exec("CREATE TRIGGER reject_till_receipt BEFORE INSERT ON gameplay_action_receipts WHEN NEW.action_type='TILL_SOIL' BEGIN SELECT RAISE(ABORT,'forced receipt failure'); END;");
  assert.throws(()=>repo.tillPlotAndProgressQuest({userId:id,eventId:'rollback-till',plotId:'meadow:plot:8_2',questDefinitions:[quest],nextExpThreshold:(l,p)=>l===2?175:p+50}),/forced receipt failure/);
  assert.equal(repo.loadState(id).farmPlots.length,0);
  assert.equal(repo.loadState(id).quests[0].status,'in_progress');
  assert.equal(repo.loadState(id).quests[0].objectives[0].currentCount,0);
  assert.equal(repo.loadState(id).progress.level,1);
  assert.equal(repo.loadState(id).progress.currentExp,0);
  assert.equal(repo.expLog(id).length,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gameplay_action_receipts WHERE user_id=?').get(id).n,0);
});

test('savePosition persists optional currentVillage without breaking legacy position-only calls',t=>{
  const {repo}=fixture(t);const id=repo.createUser({username:'village-save',passwordHash:'hash'});
  assert.equal(repo.loadState(id).progress.currentVillage,'meadow-windmill');
  repo.savePosition(id,{posX:120,posY:240,currentVillage:'hidden-oasis',gameMinutesPerRealSecond:0});
  let progress=repo.loadState(id).progress;
  assert.equal(progress.currentVillage,'hidden-oasis');
  assert.equal(progress.posX,120);
  assert.equal(progress.posY,240);
  repo.savePosition(id,{posX:150,posY:260,gameMinutesPerRealSecond:0});
  progress=repo.loadState(id).progress;
  assert.equal(progress.currentVillage,'hidden-oasis');
  assert.equal(progress.posX,150);
});


test('full authoritative farming and delivery loop (plant, water, harvest, regrow, deliver, clear)',t=>{
  const {db,repo}=fixture(t);
  const id=repo.createUser({username:'full-farm-loop',passwordHash:'hash'});
  const crops=[
    {id:'carrot',displayName:'Carrot',village:'meadow-windmill',seedItemId:'seed-carrot',harvestItemId:'carrot',growthStages:2,stageDurationMinutes:[10,10],waterRequiredPerStage:1,witherIfNotWateredHours:24,regrowable:false},
    {id:'tomato',displayName:'Tomato',village:'meadow-windmill',seedItemId:'seed-tomato',harvestItemId:'tomato',growthStages:2,stageDurationMinutes:[10,10],waterRequiredPerStage:1,witherIfNotWateredHours:24,regrowable:true,regrowthDurationMinutes:5},
  ];
  const seeds=[
    {id:'seed-carrot',cropId:'carrot',displayName:'Carrot Seed',unlockLevel:1},
    {id:'seed-tomato',cropId:'tomato',displayName:'Tomato Seed',unlockLevel:1},
  ];
  const items=[
    {id:'seed-carrot',displayName:'Carrot Seed',kind:'seed'},
    {id:'carrot',displayName:'Carrot',kind:'crop'},
    {id:'tomato',displayName:'Tomato',kind:'crop'},
  ];
  const mq2={id:'MQ-02',questType:'main',npcId:'lily',objectives:[{type:'TILL_SOIL',requiredCount:1,currentCount:0}],expReward:100};
  const mq3={id:'MQ-03',questType:'main',npcId:'lily',objectives:[{type:'PLANT_CROP',requiredCount:1,currentCount:0},{type:'WATER_CROP',requiredCount:1,currentCount:0}],expReward:100};
  const mq5={id:'MQ-05',questType:'main',npcId:'lily',objectives:[{type:'DELIVER_ITEM',targetId:'lily',requiredCount:1,currentCount:0}],expReward:100};
  const quests=[mq2,mq3,mq5];
  const nextExpThreshold=(l,p)=>l===2?175:p+50;

  // Start MQ-02 grants 5 starter carrot seeds
  assert.equal(repo.startQuest(id,mq2,{seeds}).started,true);
  assert.equal(repo.loadState(id).inventory.find(i=>i.itemId==='seed-carrot').quantity,5);
  repo.tillPlotAndProgressQuest({userId:id,eventId:'till-1',plotId:'meadow:plot:1',questDefinitions:quests,nextExpThreshold,seedDefinitions:seeds});
  assert.equal(repo.loadState(id).quests.find(q=>q.questId==='MQ-02').status,'completed');

  // MQ-03 plant + water completes
  assert.equal(repo.startQuest(id,mq3,{seeds}).started,true);
  repo.plantCropAndProgressQuest({userId:id,eventId:'plant-1',plotId:'meadow:plot:1',seedId:'seed-carrot',crops,seeds,questDefinitions:quests,nextExpThreshold,gameMinutesPerRealSecond:0});
  assert.equal(repo.loadState(id).inventory.find(i=>i.itemId==='seed-carrot').quantity,4);
  repo.waterCropAndProgressQuest({userId:id,eventId:'water-1',plotId:'meadow:plot:1',crops,seeds,questDefinitions:quests,nextExpThreshold,gameMinutesPerRealSecond:0});
  assert.equal(repo.loadState(id).quests.find(q=>q.questId==='MQ-03').status,'completed');

  // Advance game clock enough for carrot to reach ready_to_harvest, then harvest
  db.prepare('UPDATE player_progress SET game_minute_elapsed=game_minute_elapsed+30 WHERE user_id=?').run(id);
  const harvest=repo.harvestCropAndProgressQuest({userId:id,eventId:'harvest-1',plotId:'meadow:plot:1',crops,seeds,questDefinitions:quests,nextExpThreshold,gameMinutesPerRealSecond:0});
  assert.equal(harvest.harvestedItemId,'carrot');
  assert.equal(harvest.expAwarded,10);
  assert.equal(repo.loadState(id).inventory.find(i=>i.itemId==='carrot').quantity,1);
  assert.equal(repo.loadState(id).farmPlots.find(p=>p.plotId==='meadow:plot:1').status,'empty');

  // Deliver harvested carrot to Lily for MQ-05
  assert.equal(repo.startQuest(id,mq5,{seeds}).started,true);
  const delivered=repo.deliverItemAndProgressQuest({userId:id,eventId:'deliver-1',npcId:'lily',itemId:'carrot',quantity:1,items,seeds,questDefinitions:quests,nextExpThreshold});
  assert.equal(delivered.deliveredQuantity,1);
  assert.equal(repo.loadState(id).quests.find(q=>q.questId==='MQ-05').status,'completed');
  assert.equal(repo.loadState(id).inventory.some(i=>i.itemId==='carrot'),false);

  // Regrowable tomato + withered plot clear
  repo.spawnItem(id,'seed-tomato',1);
  repo.plantCropAndProgressQuest({userId:id,eventId:'plant-2',plotId:'meadow:plot:1',seedId:'seed-tomato',crops,seeds,questDefinitions:quests,nextExpThreshold,gameMinutesPerRealSecond:0});
  repo.waterCropAndProgressQuest({userId:id,eventId:'water-2',plotId:'meadow:plot:1',crops,seeds,questDefinitions:quests,nextExpThreshold,gameMinutesPerRealSecond:0});
  db.prepare('UPDATE player_progress SET game_minute_elapsed=game_minute_elapsed+30 WHERE user_id=?').run(id);
  const regrowHarvest=repo.harvestCropAndProgressQuest({userId:id,eventId:'harvest-2',plotId:'meadow:plot:1',crops,seeds,questDefinitions:quests,nextExpThreshold,gameMinutesPerRealSecond:0});
  assert.equal(regrowHarvest.expAwarded,10);
  assert.equal(repo.loadState(id).farmPlots.find(p=>p.plotId==='meadow:plot:1').status,'growing');
  assert.equal(repo.loadState(id).farmPlots.find(p=>p.plotId==='meadow:plot:1').harvestCountSinceReplant,1);

  db.prepare("UPDATE farm_plots SET status='withered' WHERE user_id=? AND plot_id='meadow:plot:1'").run(id);
  repo.clearWitheredPlot({userId:id,eventId:'clear-1',plotId:'meadow:plot:1'});
  assert.equal(repo.loadState(id).farmPlots.find(p=>p.plotId==='meadow:plot:1').status,'empty');
});

test('planting/harvest quest rejects delivery before harvest and completes only after delivering to quest NPC',t=>{
  const {db,repo}=fixture(t);
  const id=repo.createUser({username:'harvest-then-deliver',passwordHash:'hash'});
  const crops=[{id:'carrot',displayName:'Carrot',village:'meadow-windmill',seedItemId:'seed-carrot',harvestItemId:'carrot',growthStages:2,stageDurationMinutes:[10,10],waterRequiredPerStage:1,witherIfNotWateredHours:24,regrowable:false}];
  const seeds=[{id:'seed-carrot',cropId:'carrot',displayName:'Carrot Seed',unlockLevel:1}];
  const items=[{id:'seed-carrot',displayName:'Carrot Seed',kind:'seed'},{id:'carrot',displayName:'Carrot',kind:'crop'}];
  const mq3={id:'MQ-03',questType:'main',npcId:'lily',objectives:[
    {type:'PLANT_CROP',requiredCount:1,currentCount:0},
    {type:'WATER_CROP',requiredCount:1,currentCount:0},
    {type:'HARVEST_CROP',requiredCount:1,currentCount:0},
    {type:'DELIVER_ITEM',targetId:'lily',requiredCount:1,currentCount:0},
  ],expReward:100};
  const nextExpThreshold=(l,p)=>l===2?175:p+50;

  // Give player an existing carrot in inventory to verify they cannot skip planting/harvesting MQ-03.
  repo.spawnItem(id,'carrot',1);
  repo.spawnItem(id,'seed-carrot',1);
  repo.tillPlotAndProgressQuest({userId:id,eventId:'t1',plotId:'meadow:plot:1',questDefinitions:[mq3],nextExpThreshold,seedDefinitions:seeds});
  assert.equal(repo.startQuest(id,mq3,{seeds}).started,true);
  assert.throws(()=>repo.deliverItemAndProgressQuest({userId:id,eventId:'d-early',npcId:'lily',itemId:'carrot',quantity:1,items,seeds,questDefinitions:[mq3],nextExpThreshold}),/Complete planting and harvesting/);

  repo.plantCropAndProgressQuest({userId:id,eventId:'p1',plotId:'meadow:plot:1',seedId:'seed-carrot',crops,seeds,questDefinitions:[mq3],nextExpThreshold,gameMinutesPerRealSecond:0});
  repo.waterCropAndProgressQuest({userId:id,eventId:'w1',plotId:'meadow:plot:1',crops,seeds,questDefinitions:[mq3],nextExpThreshold,gameMinutesPerRealSecond:0});
  assert.equal(repo.loadState(id).quests.find(q=>q.questId==='MQ-03').status,'in_progress');

  db.prepare('UPDATE player_progress SET game_minute_elapsed=game_minute_elapsed+30 WHERE user_id=?').run(id);
  repo.harvestCropAndProgressQuest({userId:id,eventId:'h1',plotId:'meadow:plot:1',crops,seeds,questDefinitions:[mq3],nextExpThreshold,gameMinutesPerRealSecond:0});
  // Still in_progress until delivered to Lily
  assert.equal(repo.loadState(id).quests.find(q=>q.questId==='MQ-03').status,'in_progress');

  const delivered=repo.deliverItemAndProgressQuest({userId:id,eventId:'d-ok',npcId:'lily',itemId:'carrot',quantity:1,items,seeds,questDefinitions:[mq3],nextExpThreshold});
  assert.equal(delivered.completedQuests[0].questId,'MQ-03');
  assert.equal(repo.loadState(id).quests.find(q=>q.questId==='MQ-03').status,'completed');
});
