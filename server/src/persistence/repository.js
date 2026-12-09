import { inTransaction } from './database.js';

const now = () => Date.now();
export class Repository {
  constructor(db) { this.db = db; }
  createUser({ username, passwordHash, role = 'user' }) {
    return inTransaction(this.db, () => {
      const timestamp = now();
      const result = this.db.prepare('INSERT INTO users(username,password_hash,role,created_at) VALUES(?,?,?,?)').run(username, passwordHash, role, timestamp);
      this.db.prepare('INSERT INTO player_progress(user_id,last_saved_real_at,updated_at) VALUES(?,?,?)').run(result.lastInsertRowid, timestamp, timestamp);
      return Number(result.lastInsertRowid);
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
  savePosition(userId, { posX, posY, gameMinutesPerRealSecond }) {
    const timestamp=now();
    const row=this.db.prepare('SELECT last_saved_real_at FROM player_progress WHERE user_id=?').get(userId);
    if(!row)throw new Error('Player progress not found');
    const elapsed=Math.floor(((timestamp-row.last_saved_real_at)/1000)*gameMinutesPerRealSecond);
    this.db.prepare('UPDATE player_progress SET pos_x=?,pos_y=?,updated_at=?,game_minute_elapsed=game_minute_elapsed+?,last_saved_real_at=? WHERE user_id=?')
      .run(posX,posY,timestamp,Math.max(0,elapsed),timestamp,userId);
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
  startQuest(userId, quest) {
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
      return {started:true,alreadyStarted:false};
    });
  }
  listPlayers() { return this.db.prepare(`SELECT u.id,u.username,u.last_login_at AS lastLoginAt,p.level,p.current_exp AS currentExp,p.current_village AS currentVillage FROM users u JOIN player_progress p ON p.user_id=u.id ORDER BY u.id`).all(); }
  playerDetail(id) { const user=this.userById(id); return user?{user,...this.loadState(id),expLog:this.expLog(id)}:null; }
  spawnItem(userId,itemId,quantity) { this.db.prepare(`INSERT INTO inventory_items(user_id,item_id,quantity) VALUES(?,?,?) ON CONFLICT(user_id,item_id) DO UPDATE SET quantity=quantity+excluded.quantity`).run(userId,itemId,quantity); }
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
  setLevel(userId,level,expToNextLevel) { inTransaction(this.db,()=>{const old=this.db.prepare('SELECT level FROM player_progress WHERE user_id=?').get(userId);this.db.prepare('UPDATE player_progress SET level=?,current_exp=0,exp_to_next_level=?,updated_at=? WHERE user_id=?').run(level,expToNextLevel,now(),userId);this.recordExp(userId,{amount:0,source:'admin:set-level',previousLevel:old.level,newLevel:level});}); }
  setExp(userId,exp,level,expToNextLevel,previousLevel,amount) { inTransaction(this.db,()=>{this.db.prepare('UPDATE player_progress SET level=?,current_exp=?,exp_to_next_level=?,updated_at=? WHERE user_id=?').run(level,exp,expToNextLevel,now(),userId);this.recordExp(userId,{amount,source:'admin:set-exp',previousLevel,newLevel:level});}); }
  unlockSeed(userId,seedId) { this.db.prepare('INSERT OR IGNORE INTO unlocked_seeds(user_id,seed_id,unlocked_at) VALUES(?,?,?)').run(userId,seedId,now()); }

  applyNpcTalk({ userId, eventId, npcId, questDefinitions, nextExpThreshold }) {
    return inTransaction(this.db, () => {
      const prior = this.db.prepare('SELECT action_type FROM gameplay_action_receipts WHERE user_id=? AND event_id=?').get(userId, eventId);
      if (prior) { if (prior.action_type !== 'TALK_TO_NPC') throw new Error('Idempotency key already used for another action'); return { duplicate: true, completedQuests: [], expAwarded: 0 }; }
      const active = this.db.prepare("SELECT quest_id AS questId,quest_type AS questType,npc_id AS npcId,status,progress_data AS progressData FROM quest_progress WHERE user_id=? AND status='in_progress'").all(userId);
      let expAwarded = 0;
      const completedQuests = [];
      for (const row of active) {
        const definition = questDefinitions.find(q => q.id === row.questId);
        if (!definition) continue;
        const objectives = row.progressData ? JSON.parse(row.progressData) : [];
        let changed = false;
        for (const objective of objectives) {
          if (objective.type !== 'TALK_TO_NPC' || objective.targetId !== npcId) continue;
          if (objective.currentCount >= objective.requiredCount) continue;
          objective.currentCount += 1;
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
          const progress = this.db.prepare('SELECT level,current_exp AS currentExp,exp_to_next_level AS threshold FROM player_progress WHERE user_id=?').get(userId);
          let level = progress.level, exp = progress.currentExp + reward, threshold = progress.threshold;
          while (exp >= threshold) { exp -= threshold; level += 1; threshold = nextExpThreshold(level, threshold); }
          this.db.prepare('UPDATE player_progress SET level=?,current_exp=?,exp_to_next_level=?,updated_at=? WHERE user_id=?')
            .run(level, exp, threshold, timestamp, userId);
          this.recordExp(userId, { amount: reward, source: `quest:${row.questId}`, previousLevel: progress.level, newLevel: level });
          expAwarded += reward;
        }
        completedQuests.push({ questId: row.questId, expReward: reward });
      }
      this.db.prepare('INSERT INTO gameplay_action_receipts(user_id,event_id,action_type,created_at) VALUES(?,?,?,?)')
        .run(userId, eventId, 'TALK_TO_NPC', now());
      this.db.prepare('INSERT INTO npc_relationship(user_id,npc_id,affinity) VALUES(?,?,1) ON CONFLICT(user_id,npc_id) DO UPDATE SET affinity=affinity+1')
        .run(userId, npcId);
      return { duplicate: false, completedQuests, expAwarded };
    });
  }
  tillPlotAndProgressQuest({ userId, eventId, plotId, questDefinitions }) {
    return inTransaction(this.db, () => {
      const prior = this.db.prepare('SELECT action_type FROM gameplay_action_receipts WHERE user_id=? AND event_id=?').get(userId, eventId);
      if (prior) { if (prior.action_type !== 'TILL_SOIL') throw new Error('Idempotency key already used for another action'); return { duplicate: true, completedQuests: [] }; }
      const existing = this.db.prepare('SELECT tilled,status,crop_id FROM farm_plots WHERE user_id=? AND plot_id=?').get(userId, plotId);
      if (existing?.tilled) throw new Error('Plot is already tilled');
      if (existing && (existing.crop_id || existing.status !== 'empty')) throw new Error('Plot cannot be tilled in its current state');
      if (existing) this.db.prepare('UPDATE farm_plots SET tilled=1 WHERE user_id=? AND plot_id=?').run(userId, plotId);
      else this.db.prepare("INSERT INTO farm_plots(plot_id,user_id,tilled,status) VALUES(?,?,1,'empty')").run(plotId, userId);
      const active = this.db.prepare("SELECT quest_id AS questId,progress_data AS progressData FROM quest_progress WHERE user_id=? AND status='in_progress'").all(userId);
      const completedQuests = [];
      for (const row of active) {
        const objectives = row.progressData ? JSON.parse(row.progressData) : [];
        let changed = false;
        for (const objective of objectives) {
          if (objective.type === 'TILL_SOIL' && objective.currentCount < objective.requiredCount) {
            objective.currentCount += 1; changed = true;
          }
        }
        if (!changed) continue;
        const done = objectives.length > 0 && objectives.every(o => o.currentCount >= o.requiredCount);
        this.db.prepare(`UPDATE quest_progress SET progress_data=?${done ? ",status='completed',completed_at=?" : ""} WHERE user_id=? AND quest_id=?`)
          .run(...(done ? [JSON.stringify(objectives), now(), userId, row.questId] : [JSON.stringify(objectives), userId, row.questId]));
        if (done) completedQuests.push(row.questId);
      }
      this.db.prepare('INSERT INTO gameplay_action_receipts(user_id,event_id,action_type,created_at) VALUES(?,?,?,?)')
        .run(userId, eventId, 'TILL_SOIL', now());
      return { duplicate: false, completedQuests };
    });
  }

  resetQuest(userId,questId) {
    const result=this.db.prepare(`UPDATE quest_progress SET status='not_started',progress_data=NULL,started_at=NULL,completed_at=NULL WHERE user_id=? AND quest_id=?`).run(userId,questId);
    return result.changes===1;
  }
}
