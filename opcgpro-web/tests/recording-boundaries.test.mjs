import fs from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'
import {test} from 'node:test'
import assert from 'node:assert/strict'
for(const mode of ['old','new','fail','clear','normal'])test('本地回放隔离与故障恢复 '+mode, async()=>{
 let rows=[],meta=[],deletes=[],errors=0;
 const modules={'./matchHistoryDB':{
 appendSnapshotChunk:async(id,i,snapshots)=>{if(mode==='fail'&&i===0)throw Error('本地模拟写失败');rows.push([id,...snapshots.map(s=>[s.roomId,s.tick])])},
 deleteMatch:async id=>{deletes.push(id);rows=rows.filter(r=>r[0]!==id)},saveMatchMeta:async m=>meta.push(m)}}
 function load(f){if(f in modules)return modules[f];const exports={};const code=ts.transpileModule(fs.readFileSync('src/data/'+f+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;vm.runInNewContext(code,{exports,require:load,console:{warn(){errors++}}});return modules[f]=exports}
 const {matchRecorder:r}=load('./matchRecorder')
 const snap=(roomId,tick,isGameOver=false)=>r.onSnapshot({roomId,tick,isGameOver,viewerKind:'player',my:{name:'my'},opponent:{name:roomId},cinematic:{matchId:roomId}})
 for(let i=1;i<=18;i++)snap('A',i);
 if(mode==='old'){await new Promise(r=>setImmediate(r));snap('A',9);snap('A',19,true)}
 if(mode==='new'){snap('B',19);snap('B',20,true)}
 if(mode==='fail'||mode==='normal'){snap('A',19,true)}
 if(mode==='clear'){snap('A',19,true);snap('B',25);snap('B',26,true)}
 assert.equal(await r.settled("无关房间"),null)
 const room = mode==="new" || mode==="clear" ? "B" : "A"
 const saved=await r.settled(room)
 assert.equal(saved,mode==="fail" ? null : meta.find(m=>m.opponentName===room).id)
 await new Promise(r=>setImmediate(r))
 const written=rows.reduce((n,r)=>n+r.length-1,0)
 if(mode==='fail'){assert.equal(meta.length,0);assert.equal(written,0);assert.equal(errors,1);return}
 assert.equal(meta.length,mode==='clear'?2:1)
 assert.equal(written,mode==='clear'?21:mode==='new'?2:19)
 for(const m of meta){
   const frames=rows.filter(row=>row[0]===m.id).flatMap(row=>row.slice(1))
   assert.equal(frames.length,m.snapshotCount)
   assert.ok(frames.every(([room])=>room===m.opponentName))
 }
})
