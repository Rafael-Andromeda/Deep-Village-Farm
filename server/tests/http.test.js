import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('HTTP auth, persistence, and admin role isolation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dvf-http-'));
  const port=32000+Math.floor(Math.random()*10000);
  const child=spawn(process.execPath,['src/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),DATABASE_PATH:join(dir,'game.db'),ADMIN_USERNAME:'rootadmin',ADMIN_PASSWORD:'admin-password-123',AUTOSAVE_INTERVAL_MS:'1000',GAME_MINUTES_PER_REAL_SECOND:'10'}});
  let logs='';let exited=false;child.once('exit',()=>{exited=true;});child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>logs+=d);
  t.after(async()=>{if(!exited){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}rmSync(dir,{recursive:true,force:true});});
  let ready=false;
  for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${port}/health`);if(r.ok){ready=true;break;}}catch{}await delay(100);}
  assert.equal(ready,true,`server did not start: ${logs}`);
  let r;
  // Request parsing rejects malformed, non-JSON, and oversized payloads with explicit HTTP status codes.
  r=await fetch(`http://127.0.0.1:${port}/auth/register`,{method:'POST',headers:{'content-type':'application/json'},body:'{bad json'});assert.equal(r.status,400);
  r=await fetch(`http://127.0.0.1:${port}/auth/register`,{method:'POST',headers:{'content-type':'text/plain'},body:'{}'});assert.equal(r.status,415);
  r=await fetch(`http://127.0.0.1:${port}/auth/register`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({payload:'x'.repeat(70000)})});assert.equal(r.status,413);
  const post=async(path,data,token)=>fetch(`http://127.0.0.1:${port}${path}`,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(data)});
  r=await post('/auth/register',{username:'player1',password:'player-password-123',role:'admin'});assert.equal(r.status,201);
  r=await post('/auth/login',{username:'player1',password:'player-password-123',role:'admin'});assert.equal(r.status,200);const playerToken=(await r.json()).token;
  // The process timer must checkpoint active-player game time without a client save request.
  await delay(2200);
  const autosaveDb=new DatabaseSync(join(dir,'game.db'),{readOnly:true});
  const autosaved=autosaveDb.prepare('SELECT game_minute_elapsed AS minutes FROM player_progress WHERE user_id=2').get();
  assert.ok(autosaved.minutes>=10,`expected server autosave to advance game time, got ${autosaved.minutes}`);
  autosaveDb.close();
  r=await fetch(`http://127.0.0.1:${port}/admin/players`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,403);
  r=await fetch(`http://127.0.0.1:${port}/player/dialogue`);assert.equal(r.status,401);
  r=await fetch(`http://127.0.0.1:${port}/player/dialogue?questId=MQ-01`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);
  const dialogue=(await r.json()).dialogues;assert.equal(dialogue.length,1);
  assert.ok(dialogue[0].script.includes('Elder Rowan [Tersenyum hangat]: “Ah, akhirnya kau tiba! Selamat datang di Meadow Windmill Village.”'));
  assert.ok(dialogue[0].script.includes('Opsi A: “Saya sudah tidak sabar mulai berkebun!”'));
  r=await fetch(`http://127.0.0.1:${port}/player/dialogue?npcId=amara`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).dialogues.length,0);
  r=await post('/player/quest/start',{questId:'MQ-10'},playerToken);assert.equal(r.status,409);
  r=await post('/player/quest/start',{questId:'MQ-02'},playerToken);assert.equal(r.status,409);
  r=await post('/player/quest/start',{questId:'MQ-01'},playerToken);assert.equal(r.status,201);
  r=await post('/player/quest/start',{questId:'MQ-02'},playerToken);assert.equal(r.status,409);
  r=await post('/player/npc/talk',{npcId:'amara',eventId:'http-oasis-talk-001'},playerToken);assert.equal(r.status,404);
  r=await post('/player/npc/talk',{npcId:'elder-rowan',eventId:'http-talk-001'},playerToken);assert.equal(r.status,200);const talkResult=await r.json();assert.deepEqual(talkResult.completedQuests,[{questId:'MQ-01',expReward:100}]);assert.equal(talkResult.expAwarded,100);
  r=await post('/player/npc/talk',{npcId:'elder-rowan',eventId:'http-talk-001'},playerToken);assert.equal((await r.json()).duplicate,true);
  r=await post('/player/quest/start',{questId:'MQ-02'},playerToken);assert.equal(r.status,201);
  r=await post('/player/quest/start',{questId:'MQ-03'},playerToken);assert.equal(r.status,409);
  r=await post('/player/actions/till-soil',{plotId:'meadow:plot:1_2',eventId:'http-till-001'},playerToken);assert.equal(r.status,200);const tillResult=await r.json();assert.deepEqual(tillResult.completedQuests,[{questId:'MQ-02',expReward:100}]);assert.equal(tillResult.expAwarded,100);
  r=await post('/player/actions/till-soil',{plotId:'meadow:plot:1_2',eventId:'http-till-001'},playerToken);assert.equal(r.status,200);assert.equal((await r.json()).duplicate,true);
  r=await post('/player/actions/plant-crop',{plotId:'meadow:plot:1_2',seedId:'unknown'},playerToken);assert.equal(r.status,409);
  r=await fetch(`http://127.0.0.1:${port}/player/quests`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).progress.length,2);
  r=await fetch(`http://127.0.0.1:${port}/player/load`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);const loadedAfterTill=(await r.json()).state;assert.equal(loadedAfterTill.progress.level,2);assert.equal(loadedAfterTill.progress.currentExp,100);
  r=await post('/auth/login',{username:'rootadmin',password:'admin-password-123'});assert.equal(r.status,200);const adminToken=(await r.json()).token;
  // Every admin surface must reject ordinary users, not only the player-list route.
  const adminPaths=[
    ['GET','/admin/players'],['GET','/admin/players/2'],['GET','/admin/items'],
    ['POST','/admin/players/2/spawn-item'],['POST','/admin/players/2/set-level'],
    ['POST','/admin/players/2/set-exp'],['POST','/admin/players/2/unlock-seed'],
    ['POST','/admin/players/2/reset-quest'],
  ];
  for(const [verb,path] of adminPaths){
    const response=verb==='GET'?await fetch(`http://127.0.0.1:${port}${path}`,{headers:{authorization:`Bearer ${playerToken}`}}):await post(path,{},playerToken);
    assert.equal(response.status,403,`${verb} ${path} must reject user role`);
  }
  r=await fetch(`http://127.0.0.1:${port}/admin/players`,{headers:{authorization:`Bearer ${adminToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).players.length,2);
  r=await post('/admin/players/2/spawn-item',{itemId:'unknown-item',quantity:1},adminToken);assert.equal(r.status,409);
  // Admin mutation inputs are validated before touching player state.
  r=await post('/admin/players/2/spawn-item',{itemId:'seed-carrot',quantity:0},adminToken);assert.equal(r.status,400);
  r=await post('/admin/players/2/set-level',{level:0},adminToken);assert.equal(r.status,400);
  r=await post('/admin/players/2/set-exp',{exp:-1},adminToken);assert.equal(r.status,400);
  r=await post('/admin/players/2/unlock-seed',{seedId:''},adminToken);assert.equal(r.status,400);
  r=await post('/admin/players/999/set-level',{level:3},adminToken);assert.equal(r.status,404);
  r=await post('/admin/players/2/set-level',{level:4},adminToken);assert.equal(r.status,200);
  r=await post('/admin/players/2/reset-quest',{questId:'missing-quest'},adminToken);assert.equal(r.status,404);
  r=await post('/admin/players/2/reset-quest',{questId:'MQ-02'},adminToken);assert.equal(r.status,200);
  r=await fetch(`http://127.0.0.1:${port}/player/quests`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);
  const resetProgress=(await r.json()).progress.find(q=>q.questId==='MQ-02');assert.equal(resetProgress.status,'not_started');
  r=await post('/admin/players/2/set-exp',{exp:250},adminToken);assert.equal(r.status,200);
  r=await fetch(`http://127.0.0.1:${port}/admin/players/2`,{headers:{authorization:`Bearer ${adminToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).expLog.length,4);
  r=await post('/player/save',{posX:4,posY:8,currentVillage:'invalid-area'},playerToken);assert.equal(r.status,400);
  r=await post('/player/save',{posX:4,posY:8,currentVillage:'hidden-oasis'},playerToken);assert.equal(r.status,409);
  r=await post('/admin/players/2/set-level',{level:10},adminToken);assert.equal(r.status,200);
  r=await post('/player/save',{posX:4,posY:8,currentVillage:'hidden-oasis',level:99,inventory:[{itemId:'seed-x',quantity:999}]},playerToken);assert.equal(r.status,200);
  r=await fetch(`http://127.0.0.1:${port}/player/load`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);const loaded=(await r.json()).state;assert.ok(!loaded.inventory.some(i=>i.itemId==='seed-x'));assert.equal(loaded.inventory.find(i=>i.itemId==='seed-carrot')?.quantity,5);assert.equal(loaded.progress.level,10);assert.equal(loaded.progress.currentExp,0);assert.equal(loaded.progress.posX,4);assert.equal(loaded.progress.currentVillage,'hidden-oasis');
  // Logout persists the final position while refusing to accept client-owned progression.
  r=await post('/auth/logout',{posX:17,posY:23,currentVillage:'meadow-windmill',level:999,inventory:[{itemId:'forged',quantity:500}]},playerToken);assert.equal(r.status,200);
  const persistedDb=new DatabaseSync(join(dir,'game.db'),{readOnly:true});
  const finalProgress=persistedDb.prepare('SELECT pos_x AS x,pos_y AS y,level,current_village AS village FROM player_progress WHERE user_id=2').get();
  assert.deepEqual({...finalProgress},{x:17,y:23,level:10,village:'meadow-windmill'});persistedDb.close();
  r=await fetch(`http://127.0.0.1:${port}/player/load`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,401);
  // Login is rate-limited per remote address and endpoint; rejected attempts expose Retry-After.
  let rateLimited;
  for(let i=0;i<9;i++) rateLimited=await post('/auth/login',{username:'missing-user',password:'wrong-password'});
  assert.equal(rateLimited.status,429);
  assert.ok(Number(rateLimited.headers.get('retry-after'))>=1);
  // The response can reach fetch before the server's finish listener commits its audit row.
  await delay(25);
  // Audit records capture route/status/actor but never request bodies or credentials.
  const auditDb=new DatabaseSync(join(dir,'game.db'),{readOnly:true});
  const auditRows=auditDb.prepare('SELECT method,path,status_code AS statusCode,user_id AS userId FROM api_audit_log ORDER BY id').all();
  assert.ok(auditRows.some(x=>x.path==='/auth/register'&&x.statusCode===413));
  assert.ok(auditRows.some(x=>x.path==='/auth/login'&&x.statusCode===429));
  assert.ok(auditRows.some(x=>x.path==='/admin/players'&&x.statusCode===403&&x.userId===2));
  assert.ok(auditRows.every(x=>!Object.hasOwn(x,'password')&&!Object.hasOwn(x,'token')));
  auditDb.close();
  const beforeShutdownDb=new DatabaseSync(join(dir,'game.db'),{readOnly:true});
  const beforeShutdown=beforeShutdownDb.prepare('SELECT last_saved_real_at AS savedAt FROM player_progress WHERE user_id=2').get().savedAt;
  beforeShutdownDb.close();
  child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));
  const afterShutdownDb=new DatabaseSync(join(dir,'game.db'),{readOnly:true});
  const afterShutdown=afterShutdownDb.prepare('SELECT last_saved_real_at AS savedAt FROM player_progress WHERE user_id=2').get().savedAt;
  assert.ok(afterShutdown>=beforeShutdown, 'graceful shutdown must persist a final active-player checkpoint');
  afterShutdownDb.close();
});

test('CORS allowlist handles localhost/127.0.0.1 Vite origins, CLIENT_ORIGINS, and rejects unlisted origins',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dvf-cors-'));
  const port=32000+Math.floor(Math.random()*10000);
  const child=spawn(process.execPath,['src/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),DATABASE_PATH:join(dir,'game.db'),CLIENT_ORIGINS:'http://localhost:5173,http://127.0.0.1:5173'}});
  let logs='';let exited=false;child.once('exit',()=>{exited=true;});child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>logs+=d);
  t.after(async()=>{if(!exited){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}rmSync(dir,{recursive:true,force:true});});
  let ready=false;
  for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${port}/health`);if(r.ok){ready=true;break;}}catch{}await delay(100);}
  assert.equal(ready,true,`server did not start: ${logs}`);

  const preflight=await fetch(`http://127.0.0.1:${port}/auth/login`,{method:'OPTIONS',headers:{origin:'http://localhost:5173','access-control-request-method':'POST'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),'http://localhost:5173');
  assert.match(preflight.headers.get('access-control-allow-headers')||'',/authorization/i);

  const allowed=await fetch(`http://127.0.0.1:${port}/health`,{headers:{origin:'http://127.0.0.1:5173'}});
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get('access-control-allow-origin'),'http://127.0.0.1:5173');

  const disallowed=await fetch(`http://127.0.0.1:${port}/health`,{headers:{origin:'https://evil.example'}});
  assert.equal(disallowed.status,200);
  assert.equal(disallowed.headers.get('access-control-allow-origin'),null);
});
