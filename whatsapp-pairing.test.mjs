import test from 'node:test'
import assert from 'node:assert/strict'
import {mountPairing} from './whatsapp-pairing.mjs'
test('fail closed, clear code on signout and require verified status',async()=>{
 const element=()=>({append(...items){this.items=items},setAttribute(){},getContext(){return {drawImage(){}}}})
 globalThis.document={createElement:element,addEventListener(){}}
 globalThis.window={addEventListener(){}}
 globalThis.location={hash:'#system'}
 globalThis.createImageBitmap=async()=>({width:250,height:250,close(){}})
 let session='test',answer={authorized:false}
 const host=element(),refresh=mountPairing(host,()=>session,async()=>answer)
 const [panel]=host.items,[,status,button,canvas]=panel.items
 await refresh();assert.ok(panel.hidden)
 answer={authorized:true,state:'ready'};await refresh();assert.equal(button.hidden,false)
 answer={authorized:true,state:'pairing',expiresAt:Date.now()+30000,png:new Blob(['fixture'],{type:'image/png'})}
 button.onclick();await new Promise(setImmediate);assert.equal(canvas.hidden,false)
 session=null;await refresh();assert.equal(canvas.width,0);assert.ok(panel.hidden)
 session='test';answer={authorized:true,state:'connected',verified:false};await refresh();assert.ok(button.hidden);assert.doesNotMatch(status.textContent,/Connected/)
 answer.verified=true;await refresh();assert.match(status.textContent,/Connected/)
})
