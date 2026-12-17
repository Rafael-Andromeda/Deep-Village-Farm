import { inTransaction } from './database.js';

const now = () => Date.now();

export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.status = 409;
  }
}

export function advanceCropPlot(plot, currentGameMinute, crop) {
  if (plot.status !== 'growing' || !plot.cropId || plot.cropId !== crop.id) return { ...plot };
  const lastWater = plot.lastWateredAtGameMinute ?? plot.plantedAtGameMinute;
  if (currentGameMinute - lastWater > crop.witherIfNotWateredHours * 60) {
    return { ...plot, status: 'withered' };
  }
  const durations = crop.regrowable && plot.harvestCountSinceReplant > 0
    ? [crop.regrowthDurationMinutes]
    : crop.stageDurationMinutes;
  const elapsed = currentGameMinute - plot.plantedAtGameMinute;
  let target = 0;
  let boundary = 0;
  for (const duration of durations) {
    boundary += duration;
    if (elapsed >= boundary) target += 1;
    else break;
  }
  if (crop.regrowable && plot.harvestCountSinceReplant > 0 && target >= 1) {
    target = crop.growthStages;
  } else {
    target = Math.min(target, crop.growthStages);
  }
  let currentStage = plot.currentStage;
  let wateredStagesCount = plot.wateredStagesCount;
  if (wateredStagesCount >= crop.waterRequiredPerStage && target > currentStage) {
    currentStage = target;
    wateredStagesCount = 0;
  }
  return {
    ...plot,
    currentStage,
    wateredStagesCount,
    status: currentStage >= crop.growthStages ? 'ready_to_harvest' : 'growing',
  };
}

export class Repository {
  constructor(db) { this.db = db; }
  createUser({ username, passwordHash, role = 'user' }) {
    return inTransaction(this.db, () => {
      const timestamp = now();
      const result = this.db.prepare('INSERT INTO users(username,password_hash,role,created_at) VALUES(?,?,?,?)').run(username, passwordHash, role, timestamp);
      const userId = Number(result.lastInsertRowid);
      this.db.prepare('INSERT INTO player_progress(user_id,last_saved_real_at,updated_at) VALUES(?,?,?)').run(userId, timestamp, timestamp);
      this.db.prepare('INSERT OR IGNORE INTO unlocked_seeds(user_id,seed_id,unlocked_at) VALUES(?,?,?)').run(userId, 'seed-carrot', timestamp);
      return userId;
    });
  }
  userByUsername(username) { return this.db.prepare('SELECT id,username,password_hash,role,last_login_at FROM users WHERE username=?').get(username); }
  userById(id) { return this.db.prepare('SELECT id,username,role,last_login_at FROM users WHERE id=?').get(id); }
  updateLogin(id) { this.db.prepare('UPDATE users SET last_login_at=? WHERE id=?').run(now(), id); }
  createSession(token, userId, expiresAt) { this.db.prepare('INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(token, userId, now(), expiresAt); }
  session(token) { return this.db.prepare('SELECT s.user_id,s.expires_at,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?').get(token); }
  deleteSession(token) { this.db.prepare('DELETE FROM sessions WHERE token=?').run(token); }
  checkpointActivePlayers({ timestamp = now(), gameMinutesPerRealSecond }) {
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) throw new Error('Invalid checkpoint timestamp');
    if (!Number.isFinite(gameMinutesPerRealSecond) || gameMinutesPerRealSecond < 0) throw new Error('Invalid game-time rate');
    return inTransaction(this.db, () => {
      // One progress row per player means multiple active sessions cannot double-count time.
      const result = this.db.prepare(`UPDATE player_progress
        SET game_minute_elapsed = game_minute_elapsed + CAST(MAX(0, ((? - last_saved_real_at) / 1000.0) * ?) AS INTEGER),
            last_saved_real_at = ?, updated_at = ?
        WHERE EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = player_progress.user_id AND s.expires_at > ?)
          AND last_saved_real_at <= ?`).run(timestamp, gameMinutesPerRealSecond, timestamp, timestamp, timestamp, timestamp);
      this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(timestamp);
      return result.changes;
    });
  }
  savePosition(userId, { posX, posY, currentVillage, gameMinutesPerRealSecond }) {
    const timestamp=now();
    const row=this.db.prepare('SELECT last_saved_real_at,current_village FROM player_progress WHERE user_id=?').get(userId);
    if(!row)throw new Error('Player progress not found');
    const elapsed=Math.floor(((timestamp-row.last_saved_real_at)/1000)*gameMinutesPerRealSecond);
    const nextVillage = currentVillage || row.current_village;
    this.db.prepare('UPDATE player_progress SET pos_x=?,pos_y=?,current_village=?,updated_at=?,game_minute_elapsed=game_minute_elapsed+?,last_saved_real_at=? WHERE user_id=?')
      .run(posX,posY,nextVillage,timestamp,Math.max(0,elapsed),timestamp,userId);
  }
  saveState(userId, state) {
    return inTransaction(this.db, () => {
      const timestamp = now();
      this.db.prepare(`UPDATE player_progress SET level=?,current_exp=?,exp_to_next_level=?,current_village=?,game_minute_elapsed=?,last_saved_real_at=?,pos_x=?,pos_y=?,updated_at=? WHERE user_id=?`)
        .run(state.progress.level, state.progress.currentExp, state.progress.expToNextLevel, state.progress.currentVillage, state.progress.gameMinuteElapsed, timestamp, state.progress.posX, state.progress.posY, timestamp, userId);
      this.db.prepare('DELETE FROM inventory_items WHERE user_id=?').run(userId);
      const insertItem = this.db.prepare('INSERT INTO inventory_items(user_id,item_id,quantity,slot_index) VALUES(?,?,?,?)');
      for (const item of state.inventory) insertItem.run(userId, item.itemId, item.quantity, item.slotIndex ?? null);
      this.db.prepare('DELETE FROM farm_plots WHERE user_id=?').run(userId);
      const insertPlot = this.db.prepare(`INSERT INTO farm_plots(plot_id,user_id,tilled,crop_id,planted_at_game_minute,current_stage,last_watered_at_game_minute,watered_stages_count,status,harvest_count_since_replant) VALUES(?,?,?,?,?,?,?,?,?,?)`);
      for (const p of state.farmPlots) insertPlot.run(p.plotId,userId,p.tilled?1:0,p.cropId,p.plantedAtGameMinute,p.currentStage,p.lastWateredAtGameMinute,p.wateredStagesCount,p.status,p.harvestCountSinceReplant);
      this.db.prepare('DELETE FROM quest_progress WHERE user_id=?').run(userId);
      const insertQuest = this.db.prepare('INSERT INTO quest_progress(user_id,quest_id,quest_type,npc_id,status,progress_data,started_at,completed_at) VALUES(?,?,?,?,?,?,?,?)');
      for (const q of state.quests) insertQuest.run(userId,q.questId,q.questType,q.npcId,q.status,JSON.stringify(q.objectives),q.startedAt??null,q.completedAt??null);
      this.db.prepare('DELETE FROM unlocked_seeds WHERE user_id=?').run(userId);
      const insertSeed = this.db.prepare('INSERT INTO unlocked_seeds(user_id,seed_id,unlocked_at) VALUES(?,?,?)');
      for (const seed of state.unlockedSeeds) insertSeed.run(userId,seed.seedId,timestamp);
      this.db.prepare('DELETE FROM npc_relationship WHERE user_id=?').run(userId);
      const insertNpc = this.db.prepare('INSERT INTO npc_relationship(user_id,npc_id,affinity) VALUES(?,?,?)');
      for (const n of state.npcRelationships) insertNpc.run(userId,n.npcId,n.affinity);
    });
  }
  loadState(userId) {
    const progress = this.db.prepare('SELECT * FROM player_progress WHERE user_id=?').get(userId);
    if (!progress) throw new Error('Player progress not found');
    const inventory = this.db.prepare('SELECT item_id AS itemId,quantity,slot_index AS slotIndex FROM inventory_items WHERE user_id=? ORDER BY slot_index,id').all(userId);
    const farmPlots = this.db.prepare(`SELECT plot_id AS plotId,tilled,crop_id AS cropId,planted_at_game_minute AS plantedAtGameMinute,current_stage AS currentStage,last_watered_at_game_minute AS lastWateredAtGameMinute,watered_stages_count AS wateredStagesCount,status,harvest_count_since_replant AS harvestCountSinceReplant FROM farm_plots WHERE user_id=?`).all(userId).map(p=>({...p,tilled:!!p.tilled}));
    const quests = this.db.prepare('SELECT quest_id AS questId,quest_type AS questType,npc_id AS npcId,status,progress_data AS progressData,started_at AS startedAt,completed_at AS completedAt FROM quest_progress WHERE user_id=?').all(userId).map(q=>({...q,objectives:q.progressData?JSON.parse(q.progressData):[]}));
    const unlockedSeeds = this.db.prepare('SELECT seed_id AS seedId FROM unlocked_seeds WHERE user_id=?').all(userId);
    const npcRelationships = this.db.prepare('SELECT npc_id AS npcId,affinity FROM npc_relationship WHERE user_id=?').all(userId);
    return { progress: { level:progress.level,currentExp:progress.current_exp,expToNextLevel:progress.exp_to_next_level,currentVillage:progress.current_village,gameMinuteElapsed:progress.game_minute_elapsed,lastSavedRealAt:progress.last_saved_real_at,posX:progress.pos_x,posY:progress.pos_y }, inventory,farmPlots,quests,unlockedSeeds,npcRelationships };
  }
  questProgress(userId) {
    return this.db.prepare('SELECT quest_id AS questId,quest_type AS questType,npc_id AS npcId,status,progress_data AS progressData,started_at AS startedAt,completed_at AS completedAt FROM quest_progress WHERE user_id=?').all(userId).map(q=>({...q,objectives:q.progressData?JSON.parse(q.progressData):[]}));
  }
  startQuest(userId, quest, { seeds = [] } = {}) {
    return inTransaction(this.db, () => {
      const existing=this.db.prepare('SELECT status FROM quest_progress WHERE user_id=? AND quest_id=?').get(userId,quest.id);
      if(existing?.status==='completed')return {started:false,reason:'Quest already completed'};
      if(existing?.status==='in_progress')return {started:true,alreadyStarted:true};
      if(quest.questType!=='daily'&&quest.npcId){
        const active=this.db.prepare("SELECT quest_id AS questId,quest_type AS questType FROM quest_progress WHERE user_id=? AND npc_id=? AND status='in_progress'").all(userId,quest.npcId);
        const activeMain=active.find(q=>q.questType==='main'&&q.questId!==quest.id);
        if(activeMain)return {started:false,reason:`NPC ini sedang menjalankan main quest "${activeMain.questId}". Selesaikan dulu sebelum mengambil quest lain dari NPC ini.`};
        if(quest.questType==='side'){
          const activeSide=active.find(q=>q.questType==='side'&&q.questId!==quest.id);
          if(activeSide)return {started:false,reason:`NPC ini sedang menjalankan side quest "${activeSide.questId}". Selesaikan dulu sebelum mengambil side quest lain dari NPC ini.`};
        }
      }
      const timestamp=now();
      if(existing)this.db.prepare("UPDATE quest_progress SET status='in_progress',npc_id=?,quest_type=?,progress_data=?,started_at=?,completed_at=NULL WHERE user_id=? AND quest_id=?").run(quest.npcId,quest.questType,JSON.stringify(quest.objectives),timestamp,userId,quest.id);
      else this.db.prepare("INSERT INTO quest_progress(user_id,quest_id,quest_type,npc_id,status,progress_data,started_at) VALUES(?,?,?,?, 'in_progress',?,?)").run(userId,quest.id,quest.questType,quest.npcId,JSON.stringify(quest.objectives),timestamp);
      // MQ-02 grants Lily's starter seeds when the seed definition exists and the player was not yet issued them.
      if (quest.id === 'MQ-02' && !existing && seeds.some(s => s.id === 'seed-carrot')) {
        this.unlockSeed(userId, 'seed-carrot');
        const currentSeed = this.db.prepare('SELECT quantity FROM inventory_items WHERE user_id=? AND item_id=?').get(userId, 'seed-carrot');
        if (!currentSeed) {
          this.spawnItem(userId, 'seed-carrot', 5);
        }
      }
      return {started:true,alreadyStarted:false};
    });
  }
  listPlayers() { return this.db.prepare(`SELECT u.id,u.username,u.last_login_at AS lastLoginAt,p.level,p.current_exp AS currentExp,p.current_village AS currentVillage FROM users u JOIN player_progress p ON p.user_id=u.id ORDER BY u.id`).all(); }
  playerDetail(id) { const user=this.userById(id); return user?{user,...this.loadState(id),expLog:this.expLog(id)}:null; }
  spawnItem(userId,itemId,quantity) { this.db.prepare(`INSERT INTO inventory_items(user_id,item_id,quantity) VALUES(?,?,?) ON CONFLICT(user_id,item_id) DO UPDATE SET quantity=quantity+excluded.quantity`).run(userId,itemId,quantity); }
  #consumeInventoryItem(userId, itemId, quantity) {
    const row = this.db.prepare('SELECT quantity FROM inventory_items WHERE user_id=? AND item_id=?').get(userId, itemId);
    if (!row || row.quantity < quantity) {
      throw new ConflictError(`Insufficient ${itemId} in inventory`);
    }
    const nextQty = row.quantity - quantity;
    if (nextQty <= 0) {
      this.db.prepare('DELETE FROM inventory_items WHERE user_id=? AND item_id=?').run(userId, itemId);
    } else {
      this.db.prepare('UPDATE inventory_items SET quantity=? WHERE user_id=? AND item_id=?').run(nextQty, userId, itemId);
    }
  }
  recordExp(userId,{amount,source,previousLevel,newLevel}) { this.db.prepare('INSERT INTO exp_log(user_id,amount,source,previous_level,new_level,created_at) VALUES(?,?,?,?,?,?)').run(userId,amount,source,previousLevel,newLevel,now()); }
  expLog(userId) { return this.db.prepare('SELECT amount,source,previous_level AS previousLevel,new_level AS newLevel,created_at AS createdAt FROM exp_log WHERE user_id=? ORDER BY created_at DESC,id DESC').all(userId); }
  recordApiAudit({ userId = null, method, path, statusCode, remoteAddress = null }) {
    this.db.prepare('INSERT INTO api_audit_log(user_id,method,path,status_code,remote_address,created_at) VALUES(?,?,?,?,?,?)').run(userId,method,path,statusCode,remoteAddress,now());
  }
  pruneApiAuditLogs({ cutoff, limit = 5000 }) {
    if (!Number.isSafeInteger(cutoff) || cutoff < 0) throw new Error('Invalid audit retention cutoff');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50000) throw new Error('Invalid audit retention batch size');
    return inTransaction(this.db, () => this.db.prepare(`
      DELETE FROM api_audit_log WHERE id IN (
        SELECT id FROM api_audit_log WHERE created_at < ? ORDER BY created_at ASC, id ASC LIMIT ?
      )
    `).run(cutoff, limit).changes);
  }
  #syncUnlockedSeedsForLevel(userId, level, seedDefinitions = []) {
    const unlocked = [];
    for (const seed of seedDefinitions) {
      const reqLevel = Number.isInteger(seed.unlockLevel) ? seed.unlockLevel : 1;
      if (level >= reqLevel) {
        this.unlockSeed(userId, seed.id);
        unlocked.push(seed.id);
      }
    }
    return unlocked;
  }
  setLevel(userId,level,expToNextLevel,seedDefinitions = []) { inTransaction(this.db,()=>{const old=this.db.prepare('SELECT level FROM player_progress WHERE user_id=?').get(userId);this.db.prepare('UPDATE player_progress SET level=?,current_exp=0,exp_to_next_level=?,updated_at=? WHERE user_id=?').run(level,expToNextLevel,now(),userId);this.recordExp(userId,{amount:0,source:'admin:set-level',previousLevel:old.level,newLevel:level});this.#syncUnlockedSeedsForLevel(userId, level, seedDefinitions);}); }
  setExp(userId,exp,level,expToNextLevel,previousLevel,amount,seedDefinitions = []) { inTransaction(this.db,()=>{this.db.prepare('UPDATE player_progress SET level=?,current_exp=?,exp_to_next_level=?,updated_at=? WHERE user_id=?').run(level,exp,expToNextLevel,now(),userId);this.recordExp(userId,{amount,source:'admin:set-exp',previousLevel,newLevel:level});this.#syncUnlockedSeedsForLevel(userId, level, seedDefinitions);}); }
  unlockSeed(userId,seedId) { this.db.prepare('INSERT OR IGNORE INTO unlocked_seeds(user_id,seed_id,unlocked_at) VALUES(?,?,?)').run(userId,seedId,now()); }

  #grantExp(userId, amount, source, nextExpThreshold, seedDefinitions = []) {
    if (!Number.isSafeInteger(amount) || amount <= 0) return { expAwarded: 0 };
    if (typeof nextExpThreshold !== 'function') throw new Error(`Missing nextExpThreshold for ${source}`);
    const timestamp = now();
    const progress = this.db.prepare('SELECT level,current_exp AS currentExp,exp_to_next_level AS threshold FROM player_progress WHERE user_id=?').get(userId);
    let level = progress.level, exp = progress.currentExp + amount, threshold = progress.threshold;
    while (exp >= threshold) { exp -= threshold; level += 1; threshold = nextExpThreshold(level, threshold); }
    this.db.prepare('UPDATE player_progress SET level=?,current_exp=?,exp_to_next_level=?,updated_at=? WHERE user_id=?')
      .run(level, exp, threshold, timestamp, userId);
    this.recordExp(userId, { amount, source, previousLevel: progress.level, newLevel: level });
    this.#syncUnlockedSeedsForLevel(userId, level, seedDefinitions);
    return { expAwarded: amount, previousLevel: progress.level, newLevel: level };
  }

  #advanceGameClock(userId, gameMinutesPerRealSecond = 0) {
    const timestamp = now();
    const row = this.db.prepare('SELECT game_minute_elapsed AS gameMinuteElapsed,last_saved_real_at AS lastSavedRealAt FROM player_progress WHERE user_id=?').get(userId);
    if (!row) throw new Error('Player progress not found');
    const elapsed = Math.max(0, Math.floor(((timestamp - row.lastSavedRealAt) / 1000) * gameMinutesPerRealSecond));
    const nextMinute = row.gameMinuteElapsed + elapsed;
    this.db.prepare('UPDATE player_progress SET game_minute_elapsed=?,last_saved_real_at=?,updated_at=? WHERE user_id=?')
      .run(nextMinute, timestamp, timestamp, userId);
    return nextMinute;
  }

  #checkReceipt(userId, eventId, actionType) {
    const prior = this.db.prepare('SELECT action_type FROM gameplay_action_receipts WHERE user_id=? AND event_id=?').get(userId, eventId);
    if (!prior) return false;
    if (prior.action_type !== actionType) throw new Error('Idempotency key already used for another action');
    return true;
  }

  #recordReceipt(userId, eventId, actionType) {
    this.db.prepare('INSERT INTO gameplay_action_receipts(user_id,event_id,action_type,created_at) VALUES(?,?,?,?)')
      .run(userId, eventId, actionType, now());
  }

  #progressQuestsForAction({ userId, actionType, questDefinitions, nextExpThreshold, seedDefinitions = [], stepForObjective }) {
    const active = this.db.prepare("SELECT quest_id AS questId,quest_type AS questType,npc_id AS npcId,status,progress_data AS progressData FROM quest_progress WHERE user_id=? AND status='in_progress'").all(userId);
    let expAwarded = 0;
    const completedQuests = [];
    for (const row of active) {
      const definition = questDefinitions.find(q => q.id === row.questId);
      if (!definition) continue;
      const objectives = row.progressData ? JSON.parse(row.progressData) : [];
      let changed = false;
      for (const objective of objectives) {
        if (objective.currentCount >= objective.requiredCount) continue;
        const delta = stepForObjective(objective);
        if (!Number.isSafeInteger(delta) || delta <= 0) continue;
        objective.currentCount = Math.min(objective.requiredCount, objective.currentCount + delta);
        changed = true;
      }
      if (!changed) continue;
      const done = objectives.length > 0 && objectives.every(o => o.currentCount >= o.requiredCount);
      const timestamp = now();
      if (!done) {
        this.db.prepare('UPDATE quest_progress SET progress_data=? WHERE user_id=? AND quest_id=?')
          .run(JSON.stringify(objectives), userId, row.questId);
        continue;
      }
      this.db.prepare("UPDATE quest_progress SET progress_data=?,status='completed',completed_at=? WHERE user_id=? AND quest_id=?")
        .run(JSON.stringify(objectives), timestamp, userId, row.questId);
      const reward = Number.isSafeInteger(definition.expReward) && definition.expReward > 0 ? definition.expReward : 0;
      if (reward > 0) {
        this.#grantExp(userId, reward, `quest:${row.questId}`, nextExpThreshold, seedDefinitions);
        expAwarded += reward;
      }
      completedQuests.push({ questId: row.questId, expReward: reward });
    }
    return { completedQuests, expAwarded, actionType };
  }

  applyNpcTalk({ userId, eventId, npcId, questDefinitions, nextExpThreshold, seedDefinitions = [] }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'TALK_TO_NPC')) return { duplicate: true, completedQuests: [], expAwarded: 0 };
      const { completedQuests, expAwarded } = this.#progressQuestsForAction({
        userId,
        actionType: 'TALK_TO_NPC',
        questDefinitions,
        nextExpThreshold,
        seedDefinitions,
        stepForObjective: (objective) => (objective.type === 'TALK_TO_NPC' && objective.targetId === npcId ? 1 : 0),
      });
      this.#recordReceipt(userId, eventId, 'TALK_TO_NPC');
      this.db.prepare('INSERT INTO npc_relationship(user_id,npc_id,affinity) VALUES(?,?,1) ON CONFLICT(user_id,npc_id) DO UPDATE SET affinity=affinity+1')
        .run(userId, npcId);
      return { duplicate: false, completedQuests, expAwarded };
    });
  }

  tillPlotAndProgressQuest({ userId, eventId, plotId, questDefinitions, nextExpThreshold, seedDefinitions = [] }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'TILL_SOIL')) return { duplicate: true, completedQuests: [], expAwarded: 0 };
      const existing = this.db.prepare('SELECT tilled,status,crop_id FROM farm_plots WHERE user_id=? AND plot_id=?').get(userId, plotId);
      if (existing?.tilled) throw new ConflictError('Plot is already tilled');
      if (existing && (existing.crop_id || existing.status !== 'empty')) throw new ConflictError('Plot cannot be tilled in its current state');
      if (existing) this.db.prepare('UPDATE farm_plots SET tilled=1 WHERE user_id=? AND plot_id=?').run(userId, plotId);
      else this.db.prepare("INSERT INTO farm_plots(plot_id,user_id,tilled,status) VALUES(?,?,1,'empty')").run(plotId, userId);
      const { completedQuests, expAwarded } = this.#progressQuestsForAction({
        userId,
        actionType: 'TILL_SOIL',
        questDefinitions,
        nextExpThreshold,
        seedDefinitions,
        stepForObjective: (objective) => (objective.type === 'TILL_SOIL' ? 1 : 0),
      });
      this.#recordReceipt(userId, eventId, 'TILL_SOIL');
      return { duplicate: false, completedQuests, expAwarded };
    });
  }

  plantCropAndProgressQuest({ userId, eventId, plotId, seedId, crops, seeds, questDefinitions, nextExpThreshold, gameMinutesPerRealSecond = 10 }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'PLANT_CROP')) return { duplicate: true, completedQuests: [], expAwarded: 0 };
      const seed = seeds.find(s => s.id === seedId);
      if (!seed) throw new ConflictError('Seed definition not found');
      const crop = crops.find(c => c.id === seed.cropId);
      if (!crop) throw new ConflictError('Crop definition not found for seed');
      const plot = this.db.prepare('SELECT tilled,status,crop_id FROM farm_plots WHERE user_id=? AND plot_id=?').get(userId, plotId);
      if (!plot || !plot.tilled) throw new ConflictError('Plot must be tilled before planting');
      if (plot.status !== 'empty' || plot.crop_id !== null) throw new ConflictError('Plot must be empty before planting');
      this.#consumeInventoryItem(userId, seed.id, 1);
      const currentMinute = this.#advanceGameClock(userId, gameMinutesPerRealSecond);
      this.db.prepare(`UPDATE farm_plots SET crop_id=?,planted_at_game_minute=?,current_stage=0,last_watered_at_game_minute=NULL,watered_stages_count=0,status='growing',harvest_count_since_replant=0 WHERE user_id=? AND plot_id=?`)
        .run(crop.id, currentMinute, userId, plotId);
      const { completedQuests, expAwarded } = this.#progressQuestsForAction({
        userId,
        actionType: 'PLANT_CROP',
        questDefinitions,
        nextExpThreshold,
        seedDefinitions: seeds,
        stepForObjective: (objective) => (objective.type === 'PLANT_CROP' && (!objective.targetId || objective.targetId === crop.id) ? 1 : 0),
      });
      this.#recordReceipt(userId, eventId, 'PLANT_CROP');
      return { duplicate: false, cropId: crop.id, completedQuests, expAwarded };
    });
  }

  waterCropAndProgressQuest({ userId, eventId, plotId, crops, seeds = [], questDefinitions, nextExpThreshold, gameMinutesPerRealSecond = 10 }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'WATER_CROP')) return { duplicate: true, completedQuests: [], expAwarded: 0 };
      const rawPlot = this.db.prepare(`SELECT plot_id AS plotId,tilled,crop_id AS cropId,planted_at_game_minute AS plantedAtGameMinute,current_stage AS currentStage,last_watered_at_game_minute AS lastWateredAtGameMinute,watered_stages_count AS wateredStagesCount,status,harvest_count_since_replant AS harvestCountSinceReplant FROM farm_plots WHERE user_id=? AND plot_id=?`).get(userId, plotId);
      if (!rawPlot || !rawPlot.cropId) throw new ConflictError('No planted crop on this plot');
      const crop = crops.find(c => c.id === rawPlot.cropId);
      if (!crop) throw new ConflictError(`Missing crop definition: ${rawPlot.cropId}`);
      const currentMinute = this.#advanceGameClock(userId, gameMinutesPerRealSecond);
      const syncedPlot = advanceCropPlot({ ...rawPlot, tilled: !!rawPlot.tilled }, currentMinute, crop);
      if (syncedPlot.status !== 'growing') {
        throw new ConflictError(syncedPlot.status === 'ready_to_harvest' ? 'Crop is already ready to harvest' : 'Cannot water a crop that is not growing');
      }
      const wateredPlot = {
        ...syncedPlot,
        lastWateredAtGameMinute: currentMinute,
        wateredStagesCount: syncedPlot.wateredStagesCount + 1,
      };
      const finalPlot = advanceCropPlot(wateredPlot, currentMinute, crop);
      this.db.prepare(`UPDATE farm_plots SET current_stage=?,last_watered_at_game_minute=?,watered_stages_count=?,status=? WHERE user_id=? AND plot_id=?`)
        .run(finalPlot.currentStage, finalPlot.lastWateredAtGameMinute, finalPlot.wateredStagesCount, finalPlot.status, userId, plotId);
      const { completedQuests, expAwarded } = this.#progressQuestsForAction({
        userId,
        actionType: 'WATER_CROP',
        questDefinitions,
        nextExpThreshold,
        seedDefinitions: seeds,
        stepForObjective: (objective) => (objective.type === 'WATER_CROP' && (!objective.targetId || objective.targetId === crop.id) ? 1 : 0),
      });
      this.#recordReceipt(userId, eventId, 'WATER_CROP');
      return { duplicate: false, plot: finalPlot, completedQuests, expAwarded };
    });
  }

  harvestCropAndProgressQuest({ userId, eventId, plotId, crops, seeds = [], questDefinitions, nextExpThreshold, gameMinutesPerRealSecond = 10 }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'HARVEST_CROP')) return { duplicate: true, completedQuests: [], expAwarded: 0 };
      const rawPlot = this.db.prepare(`SELECT plot_id AS plotId,tilled,crop_id AS cropId,planted_at_game_minute AS plantedAtGameMinute,current_stage AS currentStage,last_watered_at_game_minute AS lastWateredAtGameMinute,watered_stages_count AS wateredStagesCount,status,harvest_count_since_replant AS harvestCountSinceReplant FROM farm_plots WHERE user_id=? AND plot_id=?`).get(userId, plotId);
      if (!rawPlot || !rawPlot.cropId) throw new ConflictError('No planted crop on this plot');
      const crop = crops.find(c => c.id === rawPlot.cropId);
      if (!crop) throw new ConflictError(`Missing crop definition: ${rawPlot.cropId}`);
      const currentMinute = this.#advanceGameClock(userId, gameMinutesPerRealSecond);
      const syncedPlot = advanceCropPlot({ ...rawPlot, tilled: !!rawPlot.tilled }, currentMinute, crop);
      if (syncedPlot.status !== 'ready_to_harvest') throw new ConflictError('Crop is not ready to harvest yet');

      this.spawnItem(userId, crop.harvestItemId, 1);
      const harvestExp = this.#grantExp(userId, 10, `harvest:${crop.id}`, nextExpThreshold, seeds);

      if (crop.regrowable) {
        this.db.prepare(`UPDATE farm_plots SET planted_at_game_minute=?,current_stage=0,last_watered_at_game_minute=?,watered_stages_count=0,status='growing',harvest_count_since_replant=harvest_count_since_replant+1 WHERE user_id=? AND plot_id=?`)
          .run(currentMinute, currentMinute, userId, plotId);
      } else {
        this.db.prepare(`UPDATE farm_plots SET crop_id=NULL,planted_at_game_minute=NULL,current_stage=0,last_watered_at_game_minute=NULL,watered_stages_count=0,status='empty',harvest_count_since_replant=0 WHERE user_id=? AND plot_id=?`)
          .run(userId, plotId);
      }

      const { completedQuests, expAwarded: questExp } = this.#progressQuestsForAction({
        userId,
        actionType: 'HARVEST_CROP',
        questDefinitions,
        nextExpThreshold,
        seedDefinitions: seeds,
        stepForObjective: (objective) => (objective.type === 'HARVEST_CROP' && (!objective.targetId || objective.targetId === crop.id) ? 1 : 0),
      });
      this.#recordReceipt(userId, eventId, 'HARVEST_CROP');
      return {
        duplicate: false,
        harvestedItemId: crop.harvestItemId,
        quantity: 1,
        completedQuests,
        expAwarded: harvestExp.expAwarded + questExp,
      };
    });
  }

  clearWitheredPlot({ userId, eventId, plotId }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'CLEAR_PLOT')) return { duplicate: true, completedQuests: [], expAwarded: 0 };
      const plot = this.db.prepare('SELECT status FROM farm_plots WHERE user_id=? AND plot_id=?').get(userId, plotId);
      if (!plot || plot.status !== 'withered') throw new ConflictError('Only withered crops can be cleared');
      this.db.prepare(`UPDATE farm_plots SET crop_id=NULL,planted_at_game_minute=NULL,current_stage=0,last_watered_at_game_minute=NULL,watered_stages_count=0,status='empty',harvest_count_since_replant=0 WHERE user_id=? AND plot_id=?`)
        .run(userId, plotId);
      this.#recordReceipt(userId, eventId, 'CLEAR_PLOT');
      return { duplicate: false, completedQuests: [], expAwarded: 0 };
    });
  }

  deliverItemAndProgressQuest({ userId, eventId, npcId, itemId, quantity, items, seeds = [], questDefinitions, nextExpThreshold }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'DELIVER_ITEM')) return { duplicate: true, deliveredQuantity: 0, completedQuests: [], expAwarded: 0 };
      const itemDef = items.find(i => i.id === itemId && i.kind === 'crop');
      if (!itemDef) throw new ConflictError('Only defined harvested crop items can be delivered');

      const active = this.db.prepare("SELECT quest_id AS questId,progress_data AS progressData FROM quest_progress WHERE user_id=? AND status='in_progress'").all(userId);
      let maxRemaining = 0;
      let blockedByFarmingStep = false;
      for (const row of active) {
        const objectives = row.progressData ? JSON.parse(row.progressData) : [];
        const hasDelivery = objectives.some(
          obj => obj.type === 'DELIVER_ITEM' && (!obj.targetId || obj.targetId === npcId) && obj.currentCount < obj.requiredCount,
        );
        if (!hasDelivery) continue;
        if (objectives.some(obj => obj.type !== 'DELIVER_ITEM' && obj.currentCount < obj.requiredCount)) {
          blockedByFarmingStep = true;
          continue;
        }
        for (const obj of objectives) {
          if (obj.type === 'DELIVER_ITEM' && (!obj.targetId || obj.targetId === npcId)) {
            maxRemaining = Math.max(maxRemaining, Math.max(0, obj.requiredCount - obj.currentCount));
          }
        }
      }
      if (maxRemaining <= 0) {
        throw new ConflictError(
          blockedByFarmingStep
            ? 'Complete planting and harvesting objectives before delivering crops to this NPC'
            : 'No active delivery quest requires crops for this NPC',
        );
      }

      const deliverQty = Math.min(quantity, maxRemaining);
      this.#consumeInventoryItem(userId, itemId, deliverQty);

      let remainingToApply = deliverQty;
      const { completedQuests, expAwarded } = this.#progressQuestsForAction({
        userId,
        actionType: 'DELIVER_ITEM',
        questDefinitions,
        nextExpThreshold,
        seedDefinitions: seeds,
        stepForObjective: (objective) => {
          if (objective.type !== 'DELIVER_ITEM') return 0;
          if (objective.targetId && objective.targetId !== npcId) return 0;
          const needed = Math.max(0, objective.requiredCount - objective.currentCount);
          const take = Math.min(needed, remainingToApply);
          remainingToApply -= take;
          return take;
        },
      });
      this.#recordReceipt(userId, eventId, 'DELIVER_ITEM');
      return { duplicate: false, deliveredQuantity: deliverQty, itemId, completedQuests, expAwarded };
    });
  }

  restockUnlockedSeed({ userId, eventId, seedId, quantity, seeds }) {
    return inTransaction(this.db, () => {
      if (this.#checkReceipt(userId, eventId, 'RESTOCK_SEED')) return { duplicate: true, quantity: 0 };
      const seed = seeds.find(s => s.id === seedId);
      if (!seed) throw new ConflictError('Seed definition not found');
      const progress = this.db.prepare('SELECT level FROM player_progress WHERE user_id=?').get(userId);
      const unlockedRow = this.db.prepare('SELECT 1 FROM unlocked_seeds WHERE user_id=? AND seed_id=?').get(userId, seedId);
      const reqLevel = Number.isInteger(seed.unlockLevel) ? seed.unlockLevel : 1;
      if (!unlockedRow && progress.level < reqLevel) {
        throw new ConflictError(`Seed ${seed.displayName} unlocks at level ${reqLevel}`);
      }
      this.unlockSeed(userId, seedId);
      this.spawnItem(userId, seedId, quantity);
      this.#recordReceipt(userId, eventId, 'RESTOCK_SEED');
      return { duplicate: false, seedId, quantity };
    });
  }

  resetQuest(userId,questId) {
    const result=this.db.prepare(`UPDATE quest_progress SET status='not_started',progress_data=NULL,started_at=NULL,completed_at=NULL WHERE user_id=? AND quest_id=?`).run(userId,questId);
    return result.changes===1;
  }
}
