import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase } from './persistence/database.js';
import { Repository, advanceCropPlot } from './persistence/repository.js';
import { hashPassword, verifyPassword } from './auth/password.js';
import { createAuthRateLimiter } from './auth/rate-limit.js';

const PORT = Number(process.env.PORT || 3001);
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS || 7 * 24 * 60 * 60 * 1000);
const GAME_MINUTES_PER_REAL_SECOND = Number(process.env.GAME_MINUTES_PER_REAL_SECOND || 10);
const AUTOSAVE_INTERVAL_MS = Number(process.env.AUTOSAVE_INTERVAL_MS || 30000);
const AUTH_RATE_LIMIT_MAX = Number(process.env.AUTH_RATE_LIMIT_MAX || 10);
const AUTH_RATE_LIMIT_WINDOW_MS = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const API_AUDIT_RETENTION_DAYS = Number(process.env.API_AUDIT_RETENTION_DAYS || 90);
const API_AUDIT_PRUNE_BATCH_SIZE = Number(process.env.API_AUDIT_PRUNE_BATCH_SIZE || 5000);
const VALID_VILLAGES = new Set(['meadow-windmill', 'hidden-oasis']);
const allowedOrigins = new Set(
  (process.env.CLIENT_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);
const db = openDatabase({ filename: process.env.DATABASE_PATH || resolve('data/game.db'), migrationDir: resolve('src/persistence/migrations') });
const repo = new Repository(db);
const cropsFile = resolve('../src/data/crops/crops.json');
const itemsFile = resolve('../src/data/items/items.json');
const seedsFile = resolve('../src/data/seeds/seeds.json');
const readArray = (file) => { if (!existsSync(file)) return []; const raw=readFileSync(file,'utf8').trim(); if(!raw)return []; const parsed=JSON.parse(raw); return Array.isArray(parsed)?parsed:[]; };
const crops = readArray(cropsFile);
const items = readArray(itemsFile);
const seeds = readArray(seedsFile);
const questDefinitions = readArray(resolve('../src/data/villages/meadow-windmill/quests.json'));
// Only Meadow Windmill is an active gameplay area; Oasis remains exploration-only.
const npcDefinitions = readArray(resolve('../src/data/villages/meadow-windmill/npcs.json'));
const npcIds = new Set(npcDefinitions.map(npc=>npc.id));
const meadowDialogue = JSON.parse(readFileSync(resolve('../src/data/dialogue/meadow-windmill-map1.json'),'utf8'));
let rngState = Number(process.env.LEVEL_RNG_SEED || 0x5eed1234) >>> 0;
function randomIntInclusive(min,max){let t=(rngState+=0x6d2b79f5);t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);const unit=((t^(t>>>14))>>>0)/4294967296;return min+Math.floor(unit*(max-min+1));}
function nextExpThreshold(level, previousThreshold) { return level === 2 ? 175 : previousThreshold + randomIntInclusive(50,100); }

async function bootstrapAdmin() {
  const username=process.env.ADMIN_USERNAME, password=process.env.ADMIN_PASSWORD;
  if (!username && !password) return;
  if (!username || !password) throw new Error('ADMIN_USERNAME and ADMIN_PASSWORD must both be set');
  if (repo.userByUsername(username)) return;
  const passwordHash=await hashPassword(password);
  repo.createUser({username,passwordHash,role:'admin'});
  console.log(`Bootstrapped admin account: ${username}`);
}
function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin || !allowedOrigins.has(origin)) return { vary: 'Origin' };
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}
const send=(res,status,payload,req=null)=>{const extra=req?corsHeaders(req):{};res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra});res.end(JSON.stringify(payload));};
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
    return advanceCropPlot(plot,nextMinute,crop);
  });
  state.progress.gameMinuteElapsed=nextMinute;
  // Persist catch-up immediately so repeated loads never re-apply the same elapsed interval.
  repo.saveState(userId,state);
  return state;
}

const authRateLimiter = createAuthRateLimiter({
  max: AUTH_RATE_LIMIT_MAX,
  windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
  maxBuckets: 10000,
});
function enforceAuthRateLimit(req, res, path, timestamp = Date.now()) {
  const result = authRateLimiter.check(req, path, timestamp);
  if (result.allowed) return true;
  res.setHeader('retry-after', String(result.retryAfter));
  send(res, result.status, { error: result.error });
  return false;
}
function pruneAuditLogs() {
  if (!Number.isSafeInteger(API_AUDIT_RETENTION_DAYS) || API_AUDIT_RETENTION_DAYS <= 0) return 0;
  return repo.pruneApiAuditLogs({ cutoff: Date.now() - API_AUDIT_RETENTION_DAYS * 86400000, limit: API_AUDIT_PRUNE_BATCH_SIZE });
}

const server=createServer(async(req,res)=>{
  const respond=(status,payload)=>send(res,status,payload,req);
  res.once('finish',()=>{try{repo.recordApiAudit({userId:req.auditUserId??null,method:req.method||'GET',path:new URL(req.url,'http://localhost').pathname,statusCode:res.statusCode,remoteAddress:req.socket.remoteAddress||null});}catch(error){console.error('API audit write failed:',error.message);}});
  try{
    const url=new URL(req.url,'http://localhost');const path=url.pathname;const method=req.method||'GET';
    if(method==='OPTIONS'){res.writeHead(204,{'cache-control':'no-store','x-content-type-options':'nosniff',...corsHeaders(req)});return res.end();}
    if (!enforceAuthRateLimit(req, res, path)) return;
    if(method==='GET'&&path==='/health')return respond(200,{ok:true,database:'sqlite',cropDefinitions:crops.length,itemDefinitions:items.length,seedDefinitions:seeds.length,questDefinitions:questDefinitions.length,npcDefinitions:npcDefinitions.length});
    if(method==='POST'&&path==='/auth/register'){
      const b=await body(req);if(!validString(b.username,32)||!/^[a-zA-Z0-9_-]+$/.test(b.username)||typeof b.password!=='string'||b.password.length<8||b.password.length>128)return respond(400,{error:'Username/password format invalid (password 8-128 chars)'});
      if(repo.userByUsername(b.username))return respond(409,{error:'Username already exists'});
      const id=repo.createUser({username:b.username,passwordHash:await hashPassword(b.password),role:'user'});return respond(201,{user:repo.userById(id)});
    }
    if(method==='POST'&&path==='/auth/login'){
      const b=await body(req);if(!validString(b.username,32)||typeof b.password!=='string')return respond(400,{error:'Username and password required'});
      const row=repo.userByUsername(b.username);if(!row||!(await verifyPassword(b.password,row.password_hash)))return respond(401,{error:'Invalid username or password'});
      const token=randomBytes(32).toString('hex');repo.createSession(token,row.id,Date.now()+SESSION_TTL_MS);repo.updateLogin(row.id);return respond(200,{token,expiresAt:Date.now()+SESSION_TTL_MS,user:repo.userById(row.id)});
    }
    if(method==='POST'&&path==='/auth/logout'){
      const user=requireAuth(req,res);if(!user)return;
      // Logout may carry the final client position and area, but never accepts client-owned
      // inventory, EXP, quest, crop, or unlock state. Empty bodies remain valid.
      const b=await body(req);
      let currentVillage;
      if(Object.hasOwn(b,'currentVillage')){if(typeof b.currentVillage!=='string'||!VALID_VILLAGES.has(b.currentVillage))return respond(400,{error:'Invalid currentVillage'});if(b.currentVillage==='hidden-oasis'&&repo.loadState(user.id).progress.level<10)return respond(409,{error:'Hidden Oasis requires player level 10'});currentVillage=b.currentVillage;}
      if(Object.hasOwn(b,'posX')||Object.hasOwn(b,'posY')){
        if(!Number.isFinite(b.posX)||!Number.isFinite(b.posY))return respond(400,{error:'posX and posY must both be finite numbers'});
        repo.savePosition(user.id,{posX:b.posX,posY:b.posY,currentVillage,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});
      }
      repo.deleteSession(user.token);return respond(200,{ok:true,savedAt:Date.now()});
    }
    if(method==='GET'&&path==='/player/dialogue'){
      const user=requireAuth(req,res);if(!user)return;
      const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);
      const questId=url.searchParams.get('questId');
      const npcId=url.searchParams.get('npcId');
      let dialogues=meadowDialogue.dialogues;
      if(questId)dialogues=dialogues.filter(d=>d.questId.split('/').includes(questId));
      if(npcId)dialogues=dialogues.filter(d=>d.npcIds.includes(npcId));
      return respond(200,{source:meadowDialogue.source,map:meadowDialogue.map,village:'meadow-windmill',dialogues});
    }
    if(method==='POST'&&path==='/player/npc/talk'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.npcId,100)||!validString(b.eventId,120))return respond(400,{error:'npcId and eventId are required'});
      if(!npcIds.has(b.npcId))return respond(404,{error:'NPC is not part of Meadow Windmill gameplay'});
      const result=repo.applyNpcTalk({userId:user.id,eventId:b.eventId,npcId:b.npcId,questDefinitions,nextExpThreshold,seedDefinitions:seeds});
      return respond(200,{ok:true,...result});
    }
    if(method==='POST'&&path==='/player/actions/till-soil'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.plotId,120)||!validString(b.eventId,120))return respond(400,{error:'plotId and eventId are required'});
      if(!b.plotId.startsWith('meadow:'))return respond(400,{error:'Only Meadow Windmill farm plots are supported'});
      const result=repo.tillPlotAndProgressQuest({userId:user.id,eventId:b.eventId,plotId:b.plotId,questDefinitions,nextExpThreshold,seedDefinitions:seeds});
      return respond(200,{ok:true,...result});
    }
    if(method==='POST'&&path==='/player/actions/plant-crop'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.plotId,120)||!validString(b.seedId,100))return respond(400,{error:'plotId and seedId are required'});
      if(!b.plotId.startsWith('meadow:'))return respond(400,{error:'Only Meadow Windmill farm plots are supported'});
      if(!seeds.some(s=>s.id===b.seedId))return respond(409,{error:'Seed definition not found'});
      if(!validString(b.eventId,120))return respond(400,{error:'eventId is required'});
      const result=repo.plantCropAndProgressQuest({userId:user.id,eventId:b.eventId,plotId:b.plotId,seedId:b.seedId,crops,seeds,questDefinitions,nextExpThreshold,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});
      return respond(200,{ok:true,...result});
    }
    if(method==='POST'&&path==='/player/actions/water-crop'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.plotId,120)||!validString(b.eventId,120))return respond(400,{error:'plotId and eventId are required'});
      if(!b.plotId.startsWith('meadow:'))return respond(400,{error:'Only Meadow Windmill farm plots are supported'});
      const result=repo.waterCropAndProgressQuest({userId:user.id,eventId:b.eventId,plotId:b.plotId,crops,seeds,questDefinitions,nextExpThreshold,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});
      return respond(200,{ok:true,...result});
    }
    if(method==='POST'&&path==='/player/actions/harvest-crop'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.plotId,120)||!validString(b.eventId,120))return respond(400,{error:'plotId and eventId are required'});
      if(!b.plotId.startsWith('meadow:'))return respond(400,{error:'Only Meadow Windmill farm plots are supported'});
      const result=repo.harvestCropAndProgressQuest({userId:user.id,eventId:b.eventId,plotId:b.plotId,crops,seeds,questDefinitions,nextExpThreshold,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});
      return respond(200,{ok:true,...result});
    }
    if(method==='POST'&&path==='/player/actions/clear-plot'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.plotId,120)||!validString(b.eventId,120))return respond(400,{error:'plotId and eventId are required'});
      if(!b.plotId.startsWith('meadow:'))return respond(400,{error:'Only Meadow Windmill farm plots are supported'});
      const result=repo.clearWitheredPlot({userId:user.id,eventId:b.eventId,plotId:b.plotId});
      return respond(200,{ok:true,...result});
    }
    if(method==='POST'&&path==='/player/actions/deliver-item'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.npcId,100)||!validString(b.itemId,100)||!validString(b.eventId,120))return respond(400,{error:'npcId, itemId, and eventId are required'});
      if(!npcIds.has(b.npcId))return respond(404,{error:'NPC is not part of Meadow Windmill gameplay'});
      const quantity=b.quantity===undefined?1:b.quantity;
      if(!Number.isSafeInteger(quantity)||quantity<1)return respond(400,{error:'quantity must be a positive integer'});
      const result=repo.deliverItemAndProgressQuest({userId:user.id,eventId:b.eventId,npcId:b.npcId,itemId:b.itemId,quantity,items,seeds,questDefinitions,nextExpThreshold});
      return respond(200,{ok:true,...result});
    }
    if(method==='GET'&&path==='/player/catalog'){
      const user=requireAuth(req,res);if(!user)return;
      return respond(200,{crops,seeds,items});
    }
    if(method==='POST'&&path==='/player/seeds/restock'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.seedId,100)||!validString(b.eventId,120))return respond(400,{error:'seedId and eventId are required'});
      const quantity=b.quantity===undefined?5:b.quantity;
      if(!Number.isSafeInteger(quantity)||quantity<1||quantity>20)return respond(400,{error:'quantity must be between 1 and 20'});
      const result=repo.restockUnlockedSeed({userId:user.id,eventId:b.eventId,seedId:b.seedId,quantity,seeds});
      return respond(200,{ok:true,...result});
    }
    if(method==='GET'&&path==='/player/quests'){
      const user=requireAuth(req,res);if(!user)return;
      return respond(200,{definitions:questDefinitions,progress:repo.questProgress(user.id)});
    }
    if(method==='POST'&&path==='/player/quest/start'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      if(!validString(b.questId,100))return respond(400,{error:'questId required'});
      const quest=questDefinitions.find(q=>q.id===b.questId);if(!quest)return respond(404,{error:'Quest definition not found'});
      if(!npcIds.has(quest.npcId)&&quest.npcId!==null)return respond(409,{error:'Quest references an unknown NPC'});
      const stateSnapshot=repo.loadState(user.id);
      const activeQuest=stateSnapshot.quests.find(q=>q.status==='in_progress'&&q.questId!==quest.id);
      if(activeQuest)return respond(409,{error:`Selesaikan quest aktif "${activeQuest.questId}" terlebih dahulu sebelum mengambil quest lain.`});
      const mqMatch=/^MQ-(\d+)$/.exec(quest.id);
      if(mqMatch&&Number(mqMatch[1])>1){
        const prevId=`MQ-${String(Number(mqMatch[1])-1).padStart(2,'0')}`;
        if(stateSnapshot.quests.find(q=>q.questId===prevId)?.status!=='completed'){
          return respond(409,{error:`Harus menyelesaikan ${prevId} terlebih dahulu sebelum mengambil ${quest.id}.`});
        }
      }
      if(quest.id==='MQ-10'&&stateSnapshot.progress.level<10)return respond(409,{error:'MQ-10 requires player level 10'});
      const result=repo.startQuest(user.id,quest,{seeds});
      if(!result.started)return respond(409,{error:result.reason});
      return respond(result.alreadyStarted?200:201,{ok:true,questId:quest.id,alreadyStarted:result.alreadyStarted});
    }
    if(method==='GET'&&path==='/player/load'){
      const user=requireAuth(req,res);if(!user)return;return respond(200,{state:loadWithOfflineCatchup(user.id)});
    }
    if(method==='POST'&&path==='/player/save'){
      const user=requireAuth(req,res);if(!user)return;const b=await body(req);
      let currentVillage;
      if(Object.hasOwn(b,'currentVillage')){if(typeof b.currentVillage!=='string'||!VALID_VILLAGES.has(b.currentVillage))return respond(400,{error:'Invalid currentVillage'});if(b.currentVillage==='hidden-oasis'&&repo.loadState(user.id).progress.level<10)return respond(409,{error:'Hidden Oasis requires player level 10'});currentVillage=b.currentVillage;}
      if(!Number.isFinite(b.posX)||!Number.isFinite(b.posY))return respond(400,{error:'posX and posY must be finite numbers'});
      repo.savePosition(user.id,{posX:b.posX,posY:b.posY,currentVillage,gameMinutesPerRealSecond:GAME_MINUTES_PER_REAL_SECOND});return respond(200,{ok:true,savedAt:Date.now()});
    }
    if(path.startsWith('/admin/')){
      const user=requireAuth(req,res);if(!user)return;if(!requireAdmin(user,res))return;
      if(method==='GET'&&path==='/admin/players')return respond(200,{players:repo.listPlayers()});
      let m=path.match(/^\/admin\/players\/(\d+)$/);if(method==='GET'&&m){const detail=repo.playerDetail(Number(m[1]));return detail?respond(200,detail):respond(404,{error:'Player not found'});}
      m=path.match(/^\/admin\/players\/(\d+)\/(spawn-item|set-level|set-exp|unlock-seed|reset-quest)$/);
      if(method==='POST'&&m){const id=Number(m[1]);if(!repo.userById(id))return respond(404,{error:'Player not found'});const b=await body(req);const action=m[2];
        if(action==='spawn-item'){if(!validString(b.itemId,100)||!Number.isSafeInteger(b.quantity)||b.quantity<1)return respond(400,{error:'Invalid itemId/quantity'});if(!items.some(i=>i.id===b.itemId))return respond(409,{error:'Item definitions are empty or itemId is not defined; refusing to spawn unknown item'});repo.spawnItem(id,b.itemId,b.quantity);}
        if(action==='set-level'){if(!Number.isSafeInteger(b.level)||b.level<1)return respond(400,{error:'level must be >= 1'});const expToNext=b.level===1?100:b.level===2?175:175+Array.from({length:b.level-2},()=>randomIntInclusive(50,100)).reduce((a,n)=>a+n,0);repo.setLevel(id,b.level,expToNext,seeds);}
        if(action==='set-exp'){if(!Number.isSafeInteger(b.exp)||b.exp<0)return respond(400,{error:'exp must be >= 0'});const current=repo.loadState(id).progress;let level=current.level,exp=b.exp,threshold=current.expToNextLevel;while(exp>=threshold){exp-=threshold;level++;threshold=level===2?175:threshold+randomIntInclusive(50,100);}repo.setExp(id,exp,level,threshold,current.level,b.exp-current.currentExp,seeds);}
        if(action==='unlock-seed'){if(!validString(b.seedId,100))return respond(400,{error:'seedId required'});if(!seeds.some(seed=>seed.id===b.seedId))return respond(409,{error:'Seed definitions are empty or seedId is not defined; refusing to unlock unknown seed'});repo.unlockSeed(id,b.seedId);}
        if(action==='reset-quest'){if(!validString(b.questId,100))return respond(400,{error:'questId required'});if(!repo.resetQuest(id,b.questId))return respond(404,{error:'Quest progress not found'});}
        return respond(200,{ok:true});
      }
      if(method==='GET'&&path==='/admin/items')return respond(200,{items});
      return respond(404,{error:'Admin route not found'});
    }
    return respond(404,{error:'Route not found'});
  }catch(error){if(error.status>=500)console.error(error);return respond(error.status||400,{error:error.message||'Request failed'});}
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
