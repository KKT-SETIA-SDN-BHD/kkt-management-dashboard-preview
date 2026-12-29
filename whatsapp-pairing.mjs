// Optional authenticated pairing service. No QR material in URLs, DOM attributes or storage.
export function mountPairing(host, token, service) {
 const panel=document.createElement('section')
 const heading=document.createElement('h3'), status=document.createElement('p')
 const button=document.createElement('button'), canvas=document.createElement('canvas')
 heading.textContent='WhatsApp · Linked device'
 status.setAttribute('role','status')
 button.type='button';button.className='quiet'
 canvas.setAttribute('aria-label','WhatsApp device pairing code')
 panel.append(heading,status,button,canvas);host.append(panel)
 let epoch=0, timer, expiry, controller
 function reset(){
  epoch++;clearTimeout(timer);clearTimeout(expiry);controller?.abort()
  canvas.width=canvas.height=0;canvas.hidden=true;button.hidden=true;panel.hidden=true
  status.textContent=''
 }
 function visible(){return !!token()&&location.hash==='#system'&&!document.hidden}
 async function run(start=false,watch=false){
  if(!visible()){reset();return}
  if(!watch)reset()
  if(!service)return
  const id=epoch
  controller=new AbortController()
  try{
   const answer=await service(start?'start':'status',token(),AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]))
   if(id!==epoch||!visible())return
   if(answer?.authorized!==true){reset();return}
   panel.hidden=false
   if(answer.state==='connected'&&answer.verified===true){
    reset();panel.hidden=false;status.textContent='Connected · Session verified';return
   }
   if(start&&answer.state==='pairing'){
    const until=answer.expiresAt
    if(!Number.isSafeInteger(until)||until<=Date.now()||until>Date.now()+120000||
      answer.png?.type!=='image/png'||answer.png.size>262144)throw Error()
    const image=await createImageBitmap(answer.png)
    try{
     if(id!==epoch||!visible())return
     if(until<=Date.now()||image.width!==image.height||image.width>2048)throw Error()
     canvas.width=canvas.height=264
     canvas.getContext('2d').drawImage(image,0,0,264,264);canvas.hidden=false
    }finally{image.close()}
    status.textContent='On your phone, open WhatsApp → Linked devices → Link a device.'
    expiry=setTimeout(()=>{reset();void run()},until-Date.now())
   }else if(!watch||answer.state!=='pairing'){
    reset();panel.hidden=false
    const ready=answer.state==='ready'
    status.textContent=ready?'Ready to link a device.':'Pairing unavailable. Check the cloud service.'
    button.hidden=!ready;button.textContent='Connect WhatsApp';return
   }
   timer=setTimeout(()=>void run(false,true),2500)
  }catch{
   if(id!==epoch)return
   reset()
  }
 }
 button.onclick=()=>{if(!button.hidden)void run(true)}
 window.addEventListener('pagehide',reset)
 for(const event of ['hashchange','pageshow'])window.addEventListener(event,()=>void run())
 document.addEventListener('visibilitychange',()=>void run())
 reset();return ()=>void run()
}
