import {pairingService} from './pairing-service.mjs'
import assert from 'node:assert/strict'
const service=pairingService('https://pejlmgmpgihbhoqxmdrp.supabase.co/functions/v1/kkt-dashboard-readonly/')
assert.throws(()=>pairingService('https://example.org'))
let calls=0,allow=false,ttl=30000,size=8
globalThis.fetch=async(url,init)=>{
 calls++
 assert.equal(init.cache,'no-store')
 assert.equal(init.redirect,'error')
 if(url.pathname.endsWith('/director-status'))return Response.json({director:allow,pairingAvailable:allow})
 if(url.pathname.endsWith('/status'))return Response.json({authorized:true,state:'connected',verified:true},{headers:{'cache-control':'no-store'}})
 assert.equal(init.method,'POST')
 return new Response(new Uint8Array(size),{headers:{'cache-control':'no-store','content-type':'image/png','x-qr-expires-at':String(Date.now()+ttl)}})
}
assert.equal((await service('start','fixture')).authorized,false)
assert.equal(calls,1)
allow=true
assert.equal((await service('status','fixture')).verified,true)
assert.equal((await service('start','fixture')).png.size,8)
ttl=-1
await assert.rejects(service('start','fixture'))
ttl=30000;size=262145
await assert.rejects(service('start','fixture'))
