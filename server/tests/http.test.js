import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('HTTP auth, persistence, and admin role isolation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dvf-http-'));
  const port=32000+Math.floor(Math.random()*10000);
  const child=spawn(process.execPath,['src/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),DATABASE_PATH:join(dir,'game.db'),ADMIN_USERNAME:'rootadmin',ADMIN_PASSWORD:'admin-password-123'}});
  let logs='';child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>logs+=d);
  t.after(async()=>{child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));rmSync(dir,{recursive:true,force:true});});
  let ready=false;
  for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${port}/health`);if(r.ok){ready=true;break;}}catch{}await delay(100);}
  assert.equal(ready,true,`server did not start: ${logs}`);
  const post=async(path,data,token)=>fetch(`http://127.0.0.1:${port}${path}`,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(data)});
  let r=await post('/auth/register',{username:'player1',password:'player-password-123',role:'admin'});assert.equal(r.status,201);
  r=await post('/auth/login',{username:'player1',password:'player-password-123',role:'admin'});assert.equal(r.status,200);const playerToken=(await r.json()).token;
  r=await fetch(`http://127.0.0.1:${port}/admin/players`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,403);
  r=await post('/player/quest/start',{questId:'MQ-01'},playerToken);assert.equal(r.status,201);
  r=await post('/player/quest/start',{questId:'MQ-02'},playerToken);assert.equal(r.status,201);
  r=await post('/player/quest/start',{questId:'MQ-03'},playerToken);assert.equal(r.status,409);
  r=await fetch(`http://127.0.0.1:${port}/player/quests`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).progress.length,2);
  r=await fetch(`http://127.0.0.1:${port}/player/load`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).state.progress.level,1);
  r=await post('/auth/login',{username:'rootadmin',password:'admin-password-123'});assert.equal(r.status,200);const adminToken=(await r.json()).token;
  r=await fetch(`http://127.0.0.1:${port}/admin/players`,{headers:{authorization:`Bearer ${adminToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).players.length,2);
  r=await post('/admin/players/2/spawn-item',{itemId:'unknown-item',quantity:1},adminToken);assert.equal(r.status,409);
  r=await post('/admin/players/2/set-level',{level:4},adminToken);assert.equal(r.status,200);
  r=await fetch(`http://127.0.0.1:${port}/admin/players/2`,{headers:{authorization:`Bearer ${adminToken}`}});assert.equal(r.status,200);assert.equal((await r.json()).expLog.length,1);
  r=await post('/player/save',{posX:4,posY:8,level:99,inventory:[{itemId:'seed-x',quantity:999}]},playerToken);assert.equal(r.status,200);
  r=await fetch(`http://127.0.0.1:${port}/player/load`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,200);const loaded=(await r.json()).state;assert.equal(loaded.inventory.length,0);assert.equal(loaded.progress.level,4);assert.equal(loaded.progress.posX,4);
  r=await post('/auth/logout',{},playerToken);assert.equal(r.status,200);
  r=await fetch(`http://127.0.0.1:${port}/player/load`,{headers:{authorization:`Bearer ${playerToken}`}});assert.equal(r.status,401);
});
