self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

async function notificationRequest(path,options={}) {
 const response=await fetch(`/api${path}`,{credentials:'same-origin',cache:'no-store',...options,signal:AbortSignal.timeout(15000)});
 if(!response.ok){const error=Error(response.status===401?'登录已失效，请打开轻饮重新登录后记录':'记录未确认，请打开轻饮核对后重试');error.status=response.status;throw error;}
 return response.json();
}
async function recordNotificationWater(data,index) {
 const amount=data?.quickAmounts?.[index];
 if(data?.source!=='qingyin-water-reminder'||typeof data.id!=='string'||!/^[-a-zA-Z0-9]{1,64}$/.test(data.id)||!Number.isInteger(amount)||amount<1||amount>5000)throw Error('通知数据已失效，请打开轻饮记录');
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
 // 同一条通知共用记录编号，重复点击或网络重试也只保存一条。
 const record={id:data.id,amount,day,at:new Date().toISOString()};
 if(data.accountId===null){
  const db=await new Promise((resolve,reject)=>{const open=indexedDB.open('qingyin',1);open.onupgradeneeded=()=>open.result.createObjectStore('data');open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(Error('无法打开本机记录'));});
  try{await new Promise((resolve,reject)=>{
   const tx=db.transaction('data','readwrite'),store=tx.objectStore('data'),read=store.get('local');let failure;
   read.onsuccess=()=>{const local=read.result;if(!local?.records){failure=Error('本机记录已被清除，请打开轻饮重新记录');tx.abort();return;}if(!local.records.some(r=>r.id===record.id)){if(local.records.length>=100000){failure=Error('记录数量已达到上限');tx.abort();return;}local.records.push(record);local.revision=(local.revision||0)+1;store.put(local,'local');}};
   tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(failure||Error('本机记录保存失败'));
  });}finally{db.close();}
 }else{
  if(!Number.isInteger(data.accountId)||data.accountId<1)throw Error('通知账户无效');
  const user=await notificationRequest('/me');
  if(user.id!==data.accountId)throw Error('当前账户已变更，请打开轻饮确认后记录');
  for(let attempt=0;attempt<3;attempt++){
   const draft=await notificationRequest('/state');
   if(draft.records.some(r=>r.id===record.id))break;
   draft.records.push(record);
   try{await notificationRequest('/state',{method:'PUT',headers:{'Content-Type':'application/json','X-Qingyin-Request':'1','X-Qingyin-Account':String(data.accountId)},body:JSON.stringify(draft)});break;}
   catch(error){if(error.status!==409||attempt===2)throw error;}
  }
 }
 const channel=new BroadcastChannel('qingyin-data');channel.postMessage('notification-recorded');channel.close();
}
async function openToday() {
 const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const page=pages.find(client=>new URL(client.url).origin===self.location.origin&&!new URL(client.url).pathname.startsWith('/admin'));
 if(page){await page.focus();page.postMessage({type:'qingyin-open-today'});}else await self.clients.openWindow('/?page=today');
}
function reportReminderClosed(event){
 const data=event.notification.data;
 if(data?.source!=='qingyin-water-reminder'||!data.id||data.test)return;
 event.waitUntil((async()=>{
  const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const page of pages)page.postMessage({type:'qingyin-reminder-closed',id:data.id});
 })());
}
self.addEventListener('notificationclose',reportReminderClosed);
self.addEventListener('notificationclick',event=>{
 reportReminderClosed(event);
 event.notification.close();
 if(event.action==='dismiss')return;
 event.waitUntil((async()=>{
  if(/^quick-[01]$/.test(event.action)){
   try{await recordNotificationWater(event.notification.data,Number(event.action.at(-1)));}
   catch(error){await self.registration.showNotification('轻饮 · 记录未确认',{body:error.message,icon:'/assets/logo.png',tag:`qingyin-record-error-${event.notification.data?.id}`,silent:true,requireInteraction:true,data:{url:'/?page=today',source:'qingyin-water-reminder'}});}
  }else await openToday();
 })());
});
