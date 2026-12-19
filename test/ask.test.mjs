import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../server.js',import.meta.url),'utf8');
const start=source.indexOf('app.post("/ask",');
const end=source.indexOf('app.post("/subscription/update",',start);
assert.ok(start>=0&&end>start);
const route=source.slice(start,end);
async function run({mode='short', question='Quel jour ?', reply='Une réponse.', fail=false, used=4, limit=50, auth=true}={}) {
 let handler, body, increments=0, code=200, payload;
 const res={status(n){code=n;return this;},json(v){payload=v;return this;}};
 vm.runInNewContext(route,{
  app:{post(path,fn){assert.equal(path,'/ask');handler=fn;}}, pool:{},
  requireAppSecret(){if(!auth)res.status(401).json({error:'Unauthorized'});return auth;},
  cleanUserId:x=>x,cleanQuestion:x=>x,getOrCreateUser:async()=>({plan:'free',used_count:used}),
  normalizePlan:x=>x,limitForPlan:()=>limit,checkUserBurstLimit:async()=>true,
  checkFreeIpMonthlyGuard:async()=>({allowed:true}),OPENAI_API_KEY:'fixture',
  console:{error(){}},incrementUsage:async()=>({used_count:used+(++increments),usage_month:'2026-12'}),
  fetch:async(url,opts)=>{assert.equal(url,'https://api.openai.com/v1/chat/completions');
   body=JSON.parse(opts.body);return {ok:!fail,json:async()=>fail?{error:'simulated'}:{choices:[{message:{content:reply}}]}};
  }
 });
 await handler({body:{question,mode,userId:'synthetic-user'}},res);
 return {body,increments,code,payload};
}
test('Réponse courte française, contrat de réponse et quota',async()=>{
 const r=await run(); assert.equal(r.body.model,'gpt-6-luna');assert.equal(r.body.reasoning_effort,'none');
 assert.equal(r.body.max_completion_tokens,220);assert.ok(!('max_tokens' in r.body));assert.ok(!('temperature' in r.body));
 assert.match(r.body.messages[0].content,/concise/);assert.equal(r.code,200);assert.equal(r.payload.answer,'Une réponse.');
 assert.equal(r.payload.remaining,45);assert.equal(r.increments,1);
});
test('Réponse guidée, plafond distinct',async()=>{
 const r=await run({mode:'step',reply:'1. Ouvrir. 2. Vérifier.'});assert.equal(r.body.max_completion_tokens,520);
 assert.match(r.body.messages[0].content,/short numbered steps/);assert.match(r.payload.answer,/2. Vérifier/);
});
test('Question et réponse hébraïques conservées',async()=>{
 const r=await run({question:'מה השעה?',reply:'שלום'});assert.equal(r.body.messages[1].content,'מה השעה?');assert.equal(r.payload.answer,'שלום');
});
test('Erreur fournisseur 502 et aucun débit de quota',async()=>{
 const r=await run({fail:true});assert.equal(r.code,502);assert.equal(r.increments,0);
});
test('Quota épuisé sans requête fournisseur',async()=>{
 const r=await run({used:50});assert.equal(r.code,402);assert.equal(r.body,undefined);assert.equal(r.increments,0);
});
test('Auth refusée sans requête fournisseur',async()=>{
 const r=await run({auth:false});assert.equal(r.code,401);assert.equal(r.body,undefined);assert.equal(r.increments,0);
});