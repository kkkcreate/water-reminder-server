let releaseWatchStarted=false,notifiedRelease='',releaseNotificationTimer;
const validReleaseVersion=value=>typeof value==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value);
function newerRelease(next,current){
 if(!validReleaseVersion(next)||!validReleaseVersion(current))return false;
 const a=next.split('.').map(Number),b=current.split('.').map(Number);
 for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i];}return false;
}
function renderReleaseNotification(){
 if(!notifiedRelease)return;
 const button=$('update-ready');if(!button)return;
 button.hidden=false;
 if(window.water.desktop){
  // 自动更新只在安装包准备好后提示，检查、下载和重试均留在后台。
  if(releaseState.automatic&&!releaseState.ready){button.hidden=true;document.querySelector('nav [data-page="download"]')?.classList.remove('has-update');return;}
  button.textContent=releaseState.ready?'重启并更新':releaseState.busy?'正在准备更新…':`发现新版本 v${notifiedRelease}`;
  button.onclick=releaseState.ready?confirmUpdate:()=>document.querySelector('nav [data-page="download"]').click();
  document.querySelector('nav [data-page="download"]')?.classList.add('has-update');
 }else{
  button.textContent=`发现新版本 v${notifiedRelease}，刷新更新`;
  button.onclick=()=>location.reload();
 }
}
async function processReleaseNotification(){
 clearTimeout(releaseNotificationTimer);
 if(!window.water.desktop||!notifiedRelease||(releaseState.ready&&!newerRelease(notifiedRelease,releaseState.latest?.version)))return;
 // 手动检查、下载或设置保存结束后再处理通知，避免并发更新相互覆盖。
 if(!releaseState.preferenceReady||releaseState.busy||releaseState.preferenceSaving||autoUpdateRunning||installUpdateRunning){releaseNotificationTimer=setTimeout(processReleaseNotification,1000);return;}
 if(releaseState.automatic){await runAutomaticUpdate(true);if(releaseState.error)releaseNotificationTimer=setTimeout(processReleaseNotification,60000);}
 renderReleaseNotification();
}
async function startReleaseWatch(){
 if(releaseWatchStarted)return;releaseWatchStarted=true;
 const desktop=window.water.desktop;
 if(desktop)await initializeUpdatePreferences();
 const installed=desktop?releaseState.currentVersion:document.querySelector('meta[name="qingyin-version"]')?.content;
 if(!validReleaseVersion(installed))return;
 let known=installed,failures=0,stopped=false,controller,wake;
 const reconnect=()=>{controller?.abort();wake?.();};
 window.addEventListener('online',reconnect);
 const visible=()=>{if(!document.hidden)reconnect();};
 const hide=event=>{if(!event.persisted)stopped=true;reconnect();};
 const show=event=>{if(event.persisted)reconnect();};
 document.addEventListener('visibilitychange',visible);
 window.addEventListener('pagehide',hide);
 window.addEventListener('pageshow',show);
 while(!stopped){
  try{
   let version;
   if(desktop)version=await window.water.watchRelease(known);
   else{
    controller=new AbortController();const timer=setTimeout(()=>controller.abort(),28000);
    try{
     const response=await fetch(`/api/releases/watch?platform=web&version=${encodeURIComponent(known)}`,{cache:'no-store',signal:controller.signal});
     if(response.status!==204){if(!response.ok)throw Error('版本通知连接中断');version=(await response.json()).version;}
    }finally{clearTimeout(timer);controller=undefined;}
   }
   if(stopped)break;
   if(version!=null){
    if(!validReleaseVersion(version))throw Error('版本通知格式无效');
    known=version;
    // 回滚部署不提示降级；同一个版本的重复通知也不重复检查或下载。
    if(newerRelease(version,notifiedRelease||installed)){notifiedRelease=version;if(desktop&&newerRelease(version,releaseState.latest?.version))releaseState.ready=false;if(desktop)renderRelease();else renderReleaseNotification();processReleaseNotification();}
   }
   failures=0;
  }catch{failures++;}
  if(stopped)break;
  // 空响应也留出短暂间隔，防止代理异常提前返回时形成忙循环。
  await new Promise(resolve=>{const timer=setTimeout(done,failures?Math.min(60000,5000*2**Math.min(failures-1,4)):1000);function done(){clearTimeout(timer);wake=undefined;resolve();}wake=done;});
 }
 window.removeEventListener('online',reconnect);
 document.removeEventListener('visibilitychange',visible);
 window.removeEventListener('pagehide',hide);
 window.removeEventListener('pageshow',show);
}
