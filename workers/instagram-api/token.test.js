import test from 'node:test';
import assert from 'node:assert/strict';
import { getInstagramToken, refreshInstagramToken, TOKEN_KEY } from './token.js';
function fixture() {
 const values = new Map();
 return {INSTAGRAM_ACCESS_TOKEN:'seed-for-test', INSTAGRAM_AUTH:{async get(key){return values.has(key)? JSON.parse(values.get(key)):null},async put(key,value){values.set(key,value)} }};
}
test('initializes and waits 24 hours, serves saved token, detects a replaced Secret',async()=>{
 const env=fixture(); assert.equal(await getInstagramToken(env),'seed-for-test');
 const state=await env.INSTAGRAM_AUTH.get(TOKEN_KEY);
 assert.ok(state.nextRefreshAt > Date.now()+23*3600000);
 assert.equal((await refreshInstagramToken(env)).status,'not-due');
 await env.INSTAGRAM_AUTH.put(TOKEN_KEY,JSON.stringify({...state,accessToken:'rotated'}));
 assert.equal(await getInstagramToken(env),'rotated');
 env.INSTAGRAM_ACCESS_TOKEN='new-seed';assert.equal(await getInstagramToken(env),'new-seed');
});
test('refresh saves returned token/expiry, throttles refresh, and keeps working on failed refresh',async()=>{
 const env=fixture(); await getInstagramToken(env);
 let state=await env.INSTAGRAM_AUTH.get(TOKEN_KEY);
 await env.INSTAGRAM_AUTH.put(TOKEN_KEY,JSON.stringify({...state,nextRefreshAt:0}));
 const originalFetch=globalThis.fetch;
 try {
  globalThis.fetch=async(url)=>{assert.equal(url.origin,'https://graph.instagram.com');assert.equal(url.searchParams.get('access_token'),'seed-for-test');return Response.json({access_token:'rotated',expires_in:5184000})};
  assert.equal((await refreshInstagramToken(env)).status,'refreshed');
  state=await env.INSTAGRAM_AUTH.get(TOKEN_KEY);
  assert.equal(state.accessToken,'rotated');assert.ok(state.expiresAt>state.refreshedAt);
  assert.equal((await refreshInstagramToken(env)).status,'not-due');
  await env.INSTAGRAM_AUTH.put(TOKEN_KEY,JSON.stringify({...state,nextRefreshAt:0}));
  const before=await env.INSTAGRAM_AUTH.get(TOKEN_KEY);
  globalThis.fetch=async()=>Response.json({error:{code:190,message:'sensitive'}},{status:400});
  await assert.rejects(refreshInstagramToken(env),/HTTP 400, code 190/);
  assert.deepEqual(await env.INSTAGRAM_AUTH.get(TOKEN_KEY),before);
  globalThis.fetch=async()=>{throw Error('sensitive URL')};
  await assert.rejects(refreshInstagramToken(env),/network or invalid response/);
  assert.deepEqual(await env.INSTAGRAM_AUTH.get(TOKEN_KEY),before);
 }finally{globalThis.fetch=originalFetch}
});
