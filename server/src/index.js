import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase } from './persistence/database.js';
import { Repository } from './persistence/repository.js';
import { hashPassword, verifyPassword } from './auth/password.js';

const PORT = Number(process.env.PORT || 3001);
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS || 7 * 24 * 60 * 60 * 1000);
const GAME_MINUTES_PER_REAL_SECOND = Number(process.env.GAME_MINUTES_PER_REAL_SECOND || 10);
const AUTOSAVE_INTERVAL_MS = Number(process.env.AUTOSAVE_INTERVAL_MS || 30000);
const AUTH_RATE_LIMIT_MAX = Number(process.env.AUTH_RATE_LIMIT_MAX || 10);
const AUTH_RATE_LIMIT_WINDOW_MS = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const API_AUDIT_RETENTION_DAYS = Number(process.env.API_AUDIT_RETENTION_DAYS || 90);
const API_AUDIT_PRUNE_BATCH_SIZE = Number(process.env.API_AUDIT_PRUNE_BATCH_SIZE || 5000);
const db = openDatabase({ filename: process.env.DATABASE_PATH || resolve('data/game.db'), migrationDir: resolve('src/persistence/migrations') });
const repo = new Repository(db);
const cropsFile = resolve('../src/data/crops/crops.json');
const itemsFile = resolve('../src/data/items/items.json');
const seedsFile = resolve('../src/data/seeds/seeds.json');
const readArray = (file) => { if (!existsSync(file)) return []; const raw=readFileSync(file,'utf8').trim(); if(!raw)return []; const parsed=JSON.parse(raw); return Array.isArray(parsed)?parsed:[]; };
const crops = readArray(cropsFile);
const items = readArray(itemsFile);
const seeds = readArray(seedsFile);
const questDefinitions = ['meadow-windmill','hidden-oasis','hot-spring-pine'].flatMap(village=>readArray(resolve(`../src/data/villages/${village}/quests.json`)));
const npcDefinitions = ['meadow-windmill','hidden-oasis','hot-spring-pine'].flatMap(village=>readArray(resolve(`../src/data/villages/${village}/npcs.json`)));
const npcIds = new Set(npcDefinitions.map(npc=>npc.id));
let rngState = Number(process.env.LEVEL_RNG_SEED || 0x5eed1234) >>> 0;
function randomIntInclusive(min,max){let t=(rngState+=0x6d2b79f5);t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);const unit=((t^(t>>>14))>>>0)/4294967296;return min+Math.floor(unit*(max-min+1));}

async function bootstrapAdmin() {
  const username=process.env.ADMIN_USERNAME, password=process.env.ADMIN_PASSWORD;
  if (!username && !password) return;
  if (!username || !password) throw new Error('ADMIN_USERNAME and ADMIN_PASSWORD must both be set');
  if (repo.userByUsername(username)) return;
  const passwordHash=await hashPassword(password);
  repo.createUser({username,passwordHash,role:'admin'});
  console.log(`Bootstrapped admin account: ${username}`);
}
const send=(res,status,payload)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(payload));};
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
async function body(req) {
  const declared=Number(req.headers['content-length']||0);
  if(Number.isFinite(declared)&&declared>65536)throw new HttpError(413,'Request body too large');
  let chunks=[],bytes=0;
  for await (const chunk of req) { bytes+=chunk.length; if(bytes>65536)throw new HttpError(413,'Request body too large'); chunks.push(chunk); }
  if(bytes===0)return {};
  const type=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
  if(type!=='application/json')throw new HttpError(415,'Content-Type must be application/json');
  let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new HttpError(400,'Malformed JSON body');}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new HttpError(400,'JSON body must be an object');
  return parsed;
}
function validString(v,max=80){return typeof v==='string'&&v.trim().length>0&&v.length<=max;}
function authFrom(req) { const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); if(!token)return null; const s=repo.session(token); if(!s)return null; if(s.expires_at<=Date.now()){repo.deleteSession(token);return null;} req.auditUserId=s.user_id; return {id:s.user_id,username:s.username,role:s.role,token}; }
function requireAuth(req,res){const user=authFrom(req);if(!user){send(res,401,{error:'Authentication required'});return null;}return user;}
function requireAdmin(user,res){if(user.role!=='admin'){send(res,403,{error:'Admin role required'});return false;}return true;}
function validateSave(input){
  if(!input||typeof input!=='object'||!input.progress)throw new Error('Invalid save payload');
  const p=input.progress;
  for(const [k,min] of [['level',1],['currentExp',0],['expToNextLevel',1],['gameMinuteElapsed',0]])if(!Number.isSafeInteger(p[k])||p[k]<min)throw new Error(`Invalid progress.${k}`);
  if(!validString(p.currentVillage,80)||!Number.isFinite(p.posX)||!Number.isFinite(p.posY))throw new Error('Invalid player location/progress');
  for(const key of ['inventory','farmPlots','quests','unlockedSeeds','npcRelationships'])if(input[key]!==undefined&&!Array.isArray(input[key]))throw new Error(`${key} must be an array`);
  const state={progress:{...p},inventory:input.inventory||[],farmPlots:input.farmPlots||[],quests:input.quests||[],unlockedSeeds:input.unlockedSeeds||[],npcRelationships:input.npcRelationships||[]};
  const unique=(arr,key,label)=>{const seen=new Set();for(const x of arr){if(!validString(x[key],120)||seen.has(x[key]))throw new Error(`Invalid or duplicate ${label}`);seen.add(x[key]);}};
  unique(state.inventory,'itemId','inventory item');
  for(const i of state.inventory)if(!Number.isSafeInteger(i.quantity)||i.quantity<0)throw new Error('Invalid inventory quantity');
  unique(state.farmPlots,'plotId','plot');
  unique(state.quests,'questId','quest');
  unique(state.unlockedSeeds,'seedId','seed');
  unique(state.npcRelationships,'npcId','NPC relationship');
  return state;
}
function loadWithOfflineCatchup(userId){
  const state=repo.loadState(userId);const now=Date.now();
  const elapsedGame=Math.floor(((now-state.progress.lastSavedRealAt)/1000)*GAME_MINUTES_PER_REAL_SECOND);
  if(!Number.isSafeInteger(elapsedGame)||elapsedGame<0)throw new Error('Invalid offline elapsed time');
  const nextMinute=state.progress.gameMinuteElapsed+elapsedGame;
  const cropById=new Map(crops.map(c=>[c.id,c]));
  state.farmPlots=state.farmPlots.map(plot=>{
    if(plot.status!=='growing'||!plot.cropId)return plot;
    const crop=cropById.get(plot.cropId);if(!crop)throw new Error(`Missing crop definition for planted crop: ${plot.cropId}`);
    if(!Number.isInteger(crop.growthStages)||!Array.isArray(crop.stageDurationMinutes)||crop.stageDurationMinutes.length!==crop.growthStages)throw new Error(`Invalid crop definition: ${crop.id}`);
    const lastWater=plot.lastWateredAtGameMinute??plot.plantedAtGameMinute;
    if(nextMinute-lastWater>crop.witherIfNotWateredHours*60)return {...plot,status:'withered'};
    const durations=crop.regrowable&&plot.harvestCountSinceReplant>0?[crop.regrowthDurationMinutes]:crop.stageDurationMinutes;
    let elapsed=nextMinute-plot.plantedAtGameMinute,boundary=0,target=0;
    for(const duration of durations){boundary+=duration;if(elapsed>=boundary)target++;else break;}
    if(crop.regrowable&&plot.harvestCountSinceReplant>0&&target>=1)target=crop.growthStages;else target=Math.min(target,crop.growthStages);
    let stage=plot.currentStage,watered=plot.wateredStagesCount;
    if(watered>=crop.waterRequiredPerStage&&target>stage){stage=target;watered=0;}
    return {...plot,currentStage:stage,wateredStagesCount:watered,status:stage>=crop.growthStages?'ready_to_harvest':'growing'};
  });
  state.progress.gameMinuteElapsed=nextMinute;
  // Persist catch-up immediately so repeated loads never re-apply the same elapsed interval.
  repo.saveState(userId,state);
  return state;
}

const authRateBuckets = new Map();
function enforceAuthRateLimit(req, res, path, timestamp = Date.now()) {
  if (req.method !== 'POST' || !['/auth/login', '/auth/register'].includes(path)) return true;
  if (!Number.isSafeInteger(AUTH_RATE_LIMIT_MAX) || AUTH_RATE_LIMIT_MAX < 1 || !Number.isSafeInteger(AUTH_RATE_LIMIT_WINDOW_MS) || AUTH_RATE_LIMIT_WINDOW_MS < 1000) return true;
  const address = req.socket.remoteAddress || 'unknown';
  const key = `${address}:${path}`;
  let bucket = authRateBuckets.get(key);
  if (!bucket || timestamp - bucket.windowStartedAt >= AUTH_RATE_LIMIT_WINDOW_MS) {
    bucket = { windowStartedAt: timestamp, count: 0 };
    authRateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  // Bound memory under high-cardinality remote addresses; expired buckets are cheap to discard.
  if (authRateBuckets.size > 10000) {
    for (const [bucketKey, value] of authRateBuckets) {
      if (timestamp - value.windowStartedAt >= AUTH_RATE_LIMIT_WINDOW_MS) authRateBuckets.delete(bucketKey);
    }
  }
  if (bucket.count <= AUTH_RATE_LIMIT_MAX) return true;
  const retryAfter = Math.max(1, Math.ceil((bucket.windowStartedAt + AUTH_RATE_LIMIT_WINDOW_MS - timestamp) / 1000));
  res.setHeader('retry-after', String(retryAfter));
  send(res, 429, { error: 'Too many authentication requests; try again later' });
  return false;
}
function pruneAuditLogs() {
  if (!Number.isSafeInteger(API_AUDIT_RETENTION_DAYS) || API_AUDIT_RETENTION_DAYS <= 0) return 0;
  return repo.pruneApiAuditLogs({ cutoff: Date.now() - API_AUDIT_RETENTION_DAYS * 86400000, limit: API_AUDIT_PRUNE_BATCH_SIZE });
}

const server=createServer(async(req,res)=>{
  res.once('finish',()=>{try{repo.recordApiAudit({userId:req.auditUserId??null,method:req.method||'GET',path:new URL(req.url,'http://localhost').pathname,statusCode:res.statusCode,remoteAddress:req.socket.remoteAddress||null});}catch(error){console.error('API audit write failed:',error.message);}});
  try{
    const url=new URL(req.url,'http://localhost');const path=url.pathname;const method=req.method||'GET';
    if (!enforceAuthRateLimit(req, res, path)) return;
    if(method==='GET'&&path==='/health')return send(res,200,{ok:true,database:'sqlite',cropDefinitions:crops.length,itemDefinitions:items.length,seedDefinitions:seeds.length,questDefinitions:questDefinitions.length,npcDefinitions:npcDefinitions.length});
    if(method==='POST'&&path==='/auth/register'){
      const b=await body(req);if(!validString(b.username,32)||!/^[a-zA-Z0-9_-]+$/.test(b.username)||typeof b.password!=='string'||b.password.length<8||b.password.length>128)return send(res,400,{error:'Username/password format invalid (password 8-128 chars)'});
      if(repo.userByUsername(b.username))return send(res,409,{error:'Username already exists'});
      const id=repo.createUser({username:b.username,passwordHash:await hashPassword(b.password),role:'user'});return send(res,201,{user:repo.userById(id)});
    }
    if(method==='POST'&&path==='/auth/login'){
      const b=await body(req);if(!validString(b.username,32)||typeof b.password!=='string')return send(res,400,{error:'Username and password required'});
      const row=repo.userByUsername(b.username);if(!row||!(await verifyPassword(b.password,row.password_hash)))return send(res,401,{error:'Invalid username or password'});
      const token=randomBytes(32).toString('hex');repo.createSession(token,row.id,Date.now()+SESSION_TTL_MS);repo.updateLogin(row.id);return send(res,200,{token,expiresAt:Date.now()+SESSION_TTL_MS,user:repo.userById(row.id)});
    }
    if(method==='POST'&&path==='/auth/logout'){
      const user=requireAuth(req,res);if(!user)return;
      // Logout may carry the final client position, but never accepts client-owned
      // inventory, EXP, quest, crop, or unlock state. Empty bodies remain valid.
      const b=await body(req);
      if(Object.hasOwn(b,'posX')||Object.hasOwn(b,'posY')){
        if(!Number.isFinite(b.posX)||!Number.isFinite(b.posY))return send(res,400,{error:'posX and posY must both be finite numbers'});
        repo.savePosition(user.id,{posX:b.posX,posY:b.posY,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});
      }
      repo.deleteSession(user.token);return send(res,200,{ok:true,savedAt:Date.now()});
    }
    if(method==='GET'&&path==='/player/quests'){
      const user=requireAuth(req,res);if(!user)return;
      return send(res,200,{definitions:questDefinitions,progress:repo.questProgress(user.id)});
    }
    if(method==='POST'&&path==='/player/quest/start'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.questId,100))return send(res,400,{error:'questId required'});
      const quest=questDefinitions.find(q=>q.id===b.questId);if(!quest)return send(res,404,{error:'Quest definition not found'});
      if(!npcIds.has(quest.npcId)&&quest.npcId!==null)return send(res,409,{error:'Quest references an unknown NPC'});
      const result=repo.startQuest(user.id,quest);
      if(!result.started)return send(res,409,{error:result.reason});
      return send(res,result.alreadyStarted?200:201,{ok:true,questId:quest.id,alreadyStarted:result.alreadyStarted});
    }
    if(method==='GET'&&path==='/player/load'){
      const user=requireAuth(req,res);if(!user)return;return send(res,200,{state:loadWithOfflineCatchup(user.id)});
    }
    if(method==='POST'&&path==='/player/save'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);if(!Number.isFinite(b.posX)||!Number.isFinite(b.posY))return send(res,400,{error:'posX and posY must be finite numbers'});repo.savePosition(user.id,{posX:b.posX,posY:b.posY,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});return send(res,200,{ok:true,savedAt:Date.now()});
    }
    if(path.startsWith('/admin/')){
      const user=requireAuth(req,res);if(!user)return;if(!requireAdmin(user,res))return;
      if(method==='GET'&&path==='/admin/players')return send(res,200,{players:repo.listPlayers()});
      let m=path.match(/^\/admin\/players\/(\d+)$/);if(method==='GET'&&m){const detail=repo.playerDetail(Number(m[1]));return detail?send(res,200,detail):send(res,404,{error:'Player not found'});}
      m=path.match(/^\/admin\/players\/(\d+)\/(spawn-item|set-level|set-exp|unlock-seed|reset-quest)$/);
      if(method==='POST'&&m){const id=Number(m[1]);if(!repo.userById(id))return send(res,404,{error:'Player not found'});const b=await body(req);const action=m[2];
        if(action==='spawn-item'){if(!validString(b.itemId,100)||!Number.isSafeInteger(b.quantity)||b.quantity<1)return send(res,400,{error:'Invalid itemId/quantity'});if(!items.some(i=>i.id===b.itemId))return send(res,409,{error:'Item definitions are empty or itemId is not defined; refusing to spawn unknown item'});repo.spawnItem(id,b.itemId,b.quantity);}
        if(action==='set-level'){if(!Number.isSafeInteger(b.level)||b.level<1)return send(res,400,{error:'level must be >= 1'});const expToNext=b.level===1?100:b.level===2?175:175+Array.from({length:b.level-2},()=>randomIntInclusive(50,100)).reduce((a,n)=>a+n,0);repo.setLevel(id,b.level,expToNext);}
        if(action==='set-exp'){if(!Number.isSafeInteger(b.exp)||b.exp<0)return send(res,400,{error:'exp must be >= 0'});const current=repo.loadState(id).progress;let level=current.level,exp=b.exp,threshold=current.expToNextLevel;while(exp>=threshold){exp-=threshold;level++;threshold=level===2?175:threshold+randomIntInclusive(50,100);}repo.setExp(id,exp,level,threshold,current.level,b.exp-current.currentExp);}
        if(action==='unlock-seed'){if(!validString(b.seedId,100))return send(res,400,{error:'seedId required'});if(!seeds.some(seed=>seed.id===b.seedId))return send(res,409,{error:'Seed definitions are empty or seedId is not defined; refusing to unlock unknown seed'});repo.unlockSeed(id,b.seedId);}
        if(action==='reset-quest'){if(!validString(b.questId,100))return send(res,400,{error:'questId required'});if(!repo.resetQuest(id,b.questId))return send(res,404,{error:'Quest progress not found'});}
        return send(res,200,{ok:true});
      }
      if(method==='GET'&&path==='/admin/items')return send(res,200,{items});
      return send(res,404,{error:'Admin route not found'});
    }
    return send(res,404,{error:'Route not found'});
  }catch(error){if(error.status>=500)console.error(error);return send(res,error.status||400,{error:error.message||'Request failed'});}
});
await bootstrapAdmin();
try { pruneAuditLogs(); } catch (error) { console.error('Initial API audit retention failed:', error); }
server.listen(PORT,()=>console.log(`Deep Village Farm backend listening on :${PORT}`));
let autosaveTimer = null;
if (Number.isSafeInteger(AUTOSAVE_INTERVAL_MS) && AUTOSAVE_INTERVAL_MS > 0) {
  autosaveTimer = setInterval(() => {
    try {
      const savedPlayers = repo.checkpointActivePlayers({ gameMinutesPerRealSecond: GAME_MINUTES_PER_REAL_SECOND });
      if (savedPlayers > 0) console.log(`Autosaved game time for ${savedPlayers} active player(s)`);
      const prunedAuditRows = pruneAuditLogs();
      if (prunedAuditRows > 0) console.log(`Pruned ${prunedAuditRows} expired API audit row(s)`);
    } catch (error) {
      console.error('Periodic player autosave failed:', error);
    }
  }, AUTOSAVE_INTERVAL_MS);
  autosaveTimer.unref();
}
function shutdown() {
  if (autosaveTimer) clearInterval(autosaveTimer);
  try { repo.checkpointActivePlayers({ gameMinutesPerRealSecond: GAME_MINUTES_PER_REAL_SECOND }); }
  catch (error) { console.error('Final player checkpoint failed during shutdown:', error); }
  server.close(() => { db.close(); process.exit(0); });
}
process.once('SIGINT',shutdown);
process.once('SIGTERM',shutdown);
