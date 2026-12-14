const webNotifications={started:false,busy:false,registration:null,database:null,due:0,error:''};
const reminderTag='qingyin-water-reminder';
function isWaterReminder(n){return n.tag===reminderTag||n.tag?.startsWith(reminderTag+'-');}
function browserNotificationsSupported(){return window.isSecureContext&&'Notification'in window&&'serviceWorker'in navigator&&'indexedDB'in window;}
function browserNotificationsEnabled(){try{return localStorage.getItem('qingyin-notifications')==='true';}catch{return false;}}
function browserNotificationControls(){
 if(!browserNotificationsSupported())return '<span class="muted">当前浏览器不支持通知</span>';
 const enabled=browserNotificationsEnabled()&&Notification.permission==='granted';
 return `<div class="inline"><button type="button" class="secondary" id="web-notification-toggle">${enabled?'关闭通知':Notification.permission==='denied'?'通知已被阻止':'开启通知'}</button>${enabled?'<button type="button" class="secondary" id="web-notification-test">测试通知</button>':''}</div>`;
}
async function notificationRegistration(){
 if(webNotifications.registration)return webNotifications.registration;
 const registration=await navigator.serviceWorker.register('/notification-sw.js',{scope:'/',updateViaCache:'none'});
 if(!registration.active){
  await new Promise((resolve,reject)=>{const worker=registration.installing||registration.waiting;if(!worker){reject(Error('通知服务暂不可用'));return;}const timer=setTimeout(()=>reject(Error('通知服务启动超时')),10000);const check=()=>{if(worker.state==='activated'){clearTimeout(timer);resolve();}else if(worker.state==='redundant'){clearTimeout(timer);reject(Error('通知服务启动失败'));}};worker.addEventListener('statechange',check);check();});
 }
 webNotifications.registration=registration;return registration;
}
async function showBrowserNotification(test=false){
 if(!browserNotificationsEnabled()||Notification.permission!=='granted')return;
 const registration=await notificationRegistration();
 // 旧版在标签后附加随机编号。保留未关闭的原通知，跳过本轮，不影响记录失败提示。
 if((await registration.getNotifications()).some(isWaterReminder)){
  if(test)toast('已有喝水提醒，请先关闭后再测试');
  return;
 }
 if(!browserNotificationsEnabled()||Notification.permission!=='granted')return;
 // 共用标签防止并发发送时堆叠，每次实际发出的提醒仍有独立的记水编号。
 const id=crypto.randomUUID(),quickAmounts=[...(state.settings.quickAmounts||[450,500])];
 await registration.showNotification(test?'轻饮 · 测试通知':'轻饮 · 该喝水了',{body:test?'可以直接记录一杯水。':'喝一杯水，休息一下。',icon:'/assets/logo.png',badge:'/assets/logo.png',tag:reminderTag,silent:true,requireInteraction:true,actions:quickAmounts.map((amount,index)=>({action:`quick-${index}`,title:`喝了 ${amount} ml`})),data:{url:'/?page=today',source:'qingyin-water-reminder',id,quickAmounts,accountId:state.account?.user.id??null}});
}
function reminderDatabase(){
 if(!webNotifications.database)webNotifications.database=new Promise((resolve,reject)=>{const open=indexedDB.open('qingyin-reminders',1);open.onupgradeneeded=()=>open.result.createObjectStore('schedule');open.onerror=()=>reject(Error('无法保存通知设置'));open.onsuccess=()=>resolve(open.result);}).catch(e=>{webNotifications.database=null;throw e;});
 return webNotifications.database;
}
function browserReminderPlan(data,now){
 const s=data.settings,date=new Date(now),day=key(date),minute=date.getHours()*60+date.getMinutes(),toMinute=v=>Number(v.slice(0,2))*60+Number(v.slice(3)),start=toMinute(s.start),end=toMinute(s.end);
 const active=start===end||(start<end?minute>=start&&minute<end:minute>=start||minute<end);
 const today=data.records.filter(r=>r.day===day),amount=today.reduce((n,r)=>n+r.amount,0),goalDay=Object.keys(data.goals).filter(d=>d<=day).sort().at(-1),target=goalDay?data.goals[goalDay]:s.goal,met=s.stopAtGoal&&amount>=target;
 return {active,met,enabled:s.enabled,interval:s.interval*60000,signature:JSON.stringify([data.account?.user.id||'local',day,s.interval,s.start,s.end,s.enabled,s.stopAtGoal,target,amount,today.length]),eligible:s.enabled&&active&&!met};
}
async function claimBrowserReminder(plan,now){
 const db=await reminderDatabase();
 return new Promise((resolve,reject)=>{
  // 同一浏览器的标签页共用原子事务，只有一个标签页能领取到期提醒。
  const tx=db.transaction('schedule','readwrite'),store=tx.objectStore('schedule'),read=store.get('current');let result;
  read.onsuccess=()=>{const old=read.result;const same=old?.signature===plan.signature;const due=same?old.due:now+plan.interval;const fire=plan.eligible&&same&&due<=now;result={fire,due:!plan.eligible||fire?now+plan.interval:due,signature:plan.signature};store.put(result,'current');};
  tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(Error('通知计划保存失败'));tx.onabort=()=>reject(Error('通知计划保存失败'));
 });
}
async function tickBrowserReminder(){
 if(window.water.desktop||webNotifications.busy||!state||!browserNotificationsSupported()||!browserNotificationsEnabled()||Notification.permission!=='granted')return;
 webNotifications.busy=true;
 try{const plan=browserReminderPlan(state,Date.now()),claim=await claimBrowserReminder(plan,Date.now());webNotifications.due=claim.due;if(claim.fire)await showBrowserNotification();webNotifications.error='';}catch(e){webNotifications.error=e.message||String(e);}finally{webNotifications.busy=false;}
}
function browserReminderText(){
 if(!browserNotificationsSupported())return '当前浏览器不支持通知';
 if(Notification.permission==='denied')return '浏览器通知已被阻止';
 if(!browserNotificationsEnabled()||Notification.permission!=='granted')return '浏览器通知未开启';
 if(webNotifications.error)return '浏览器通知暂不可用';
 const plan=browserReminderPlan(state,Date.now());if(!plan.enabled)return '提醒已暂停';if(!plan.active)return '非提醒时段';if(plan.met)return '今日已达标';
 const seconds=Math.max(0,Math.ceil((webNotifications.due-Date.now())/1000)),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60,rest=seconds%60;
 return '下次提醒 '+(hours?`${hours}小时${String(minutes).padStart(2,'0')}分${String(rest).padStart(2,'0')}秒`:minutes?`${minutes}分${String(rest).padStart(2,'0')}秒`:`${rest}秒`);
}
function bindBrowserNotifications(){
 const button=$('web-notification-toggle');if(!button)return;
 button.onclick=async()=>{
  button.disabled=true;
  try{
   if(browserNotificationsEnabled()&&Notification.permission==='granted'){
    localStorage.setItem('qingyin-notifications','false');const registration=await navigator.serviceWorker.getRegistration();for(const n of await registration?.getNotifications()||[])if(isWaterReminder(n)||n.data?.source===reminderTag)n.close();
   }else{
    const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
    if(permission!=='granted')throw Error('请在浏览器地址栏的网站设置中允许通知');
    await notificationRegistration();localStorage.setItem('qingyin-notifications','true');await tickBrowserReminder();
   }
   render();
  }catch(e){toast(e.message||String(e));}finally{button.disabled=false;}
 };
 if($('web-notification-test'))$('web-notification-test').onclick=()=>run(()=>showBrowserNotification(true));
}
function startBrowserNotifications(){
 if(window.water.desktop||webNotifications.started)return;webNotifications.started=true;
 tickBrowserReminder();setInterval(tickBrowserReminder,10000);
 window.water.subscribe(()=>tickBrowserReminder());
 window.addEventListener('focus',()=>{tickBrowserReminder();if(page==='settings'&&!document.querySelector('#settings-form:focus-within'))render();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)tickBrowserReminder();});
 window.addEventListener('storage',e=>{if(e.key==='qingyin-notifications'){tickBrowserReminder();if(page==='settings')render();}});
 navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='qingyin-open-today')navigatePage('today');});
}
