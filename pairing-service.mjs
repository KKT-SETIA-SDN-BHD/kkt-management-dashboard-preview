// Only the existing KKT origin may receive session credentials. The pairing
// gateway must independently authorize every request, including polling.
export function pairingService(base) {
 const root = new URL(base)
 if(root.href!=='https://pejlmgmpgihbhoqxmdrp.supabase.co/functions/v1/kkt-dashboard-readonly/')throw Error('Unexpected gateway')
 return async (action,token,signal)=>{
  if(!token||!['start','status'].includes(action))return {authorized:false}
  const request=(url,method='GET')=>fetch(new URL(url,root),{
   method,signal,headers:{Authorization:'Bearer '+token},cache:'no-store',
   credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
  })
  const gate=await request('director-status')
  if(!gate.ok)return {authorized:false}
  const access=await gate.json()
  if(access.director!==true||access.pairingAvailable!==true)return {authorized:false}
  const start=action==='start'
  const r=await request('../kkt-whatsapp-pairing/'+action,start?'POST':'GET')
  if(!r.ok||!r.headers.get('cache-control')?.split(',').some(v=>v.trim().toLowerCase()==='no-store'))return {authorized:false}
  if(!start){
   const data=await r.json()
   if(data.authorized!==true||!['ready','pairing','restoring','connected','unavailable'].includes(data.state))return {authorized:false}
   return {authorized:true,state:data.state==='restoring'?'pairing':data.state,verified:data.verified===true}
  }
  const expiresAt=Number(r.headers.get('x-qr-expires-at'))
  const remaining=expiresAt-Date.now()
  if(!Number.isSafeInteger(expiresAt)||remaining<=0||remaining>120000||
     r.headers.get('content-type')!=='image/png'||!r.body)throw Error('Invalid pairing response')
  const reader=r.body.getReader(),chunks=[]
  let size=0
  while(true){
   const {value,done}=await reader.read()
   if(done)break
   size+=value.byteLength
   if(size>262144){await reader.cancel();throw Error('Oversize QR')}
   chunks.push(value)
  }
  if(!size||Date.now()>=expiresAt)throw Error('Invalid QR')
  return {authorized:true,state:'pairing',expiresAt,png:new Blob(chunks,{type:'image/png'})}
 }
}
