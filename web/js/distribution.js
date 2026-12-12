let releaseState={automatic:true,preferenceReady:false,preferenceSaving:false,currentVersion:'',latest:null,available:false,ready:false,readyVersion:'',busy:false,operation:'',foreground:false,errorVisible:false,manualCheck:false,error:'',checkedAt:'',downloaded:0,total:0},releaseStarted=false,releaseListening=false,releasePageVisible=false;
const fileSize=n=>`${(n/1024/1024).toFixed(1)} MB`;
function downloadPlatform(){
 if(window.water.desktop&&state?.runtime?.platform)return state.runtime.platform;
 const platform=navigator.userAgentData?.platform||navigator.platform||navigator.userAgent;
 // iPad 桌面模式也报告 MacIntel，不能把触屏 iPad 推荐为 Mac。
 if(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||(/Mac/i.test(platform)&&navigator.maxTouchPoints>1))return 'other';
 return /Win/i.test(platform)?'windows':/Mac/i.test(platform)?'macos':'other';
}
function validatedDownloads(data){
 // 兼容只提供顶层 MSI 字段的旧服务。两个系统各自校验版本和正式附件。
 const candidates={windows:data.downloads?.windows||(data.url?data:null),macos:data.downloads?.macos};
 const downloads={};
 for(const [platform,asset] of Object.entries(candidates)){
  if(!asset)continue;
  const {version,publishedAt,url,size}=asset,mac=platform==='macos';
  const tag=(mac?'macos-v':'v')+version,suffix=mac?'macos-arm64.dmg':'windows-x64.msi';
  const expected=`https://github.com/kkkcreate/water-reminder/releases/download/${tag}/qingyin-${version}-${suffix}`;
  if(!validReleaseVersion(version)||(asset.platform&&asset.platform!==platform)||url!==expected||!Number.isSafeInteger(size)||size<=0){
   downloads[platform]={invalid:true};
   continue;
  }
  downloads[platform]={version,publishedAt,url,size};
 }
 if(!Object.keys(downloads).length)throw Error('版本信息无效');
 return downloads;
}
function platformDownloads(latest,refresh){
 const platform=downloadPlatform(),downloads=latest?.downloads||{};
 const order=platform==='macos'?['macos','windows']:['windows','macos'];
 const detected={windows:'已识别 Windows，推荐下载 Windows 版。',macos:'可在苹果菜单的「关于本机」中查看芯片型号。',other:'请选择电脑对应的版本，手机和平板可继续使用网页版。'};
 const missing=latest&&platform!=='other'&&!downloads[platform];
 const hint=missing?`${platform==='macos'?'Mac':'Windows'} 版暂未发布，可继续使用网页版。`:detected[platform];
 return `<section class="platform-downloads" aria-label="选择操作系统"><div class="download-intro"><div><h3>选择操作系统</h3><p class="muted">${hint}</p></div>${refresh}</div><div class="download-platform-row">${order.map(os=>{
  const asset=downloads[os],recommended=os===platform&&!!asset?.url,name=os==='windows'?'Windows':'macOS';
  const icon=os==='windows'?'<path d="M3 5l8-1v7H3zm10-1l8-1v8h-8zM3 13h8v7l-8-1zm10 0h8v8l-8-1z"/>':'<path d="M17.1 12.5c0-2 1.6-3 1.7-3.1-1-1.5-2.6-1.7-3.2-1.7-1.4-.2-2.7.8-3.4.8-.7 0-1.8-.8-3-.7-1.6 0-3.1.9-3.9 2.3-1.6 2.8-.4 6.9 1.1 9.2.8 1.1 1.6 2.3 2.8 2.2 1.1 0 1.5-.7 2.9-.7s1.8.7 3 .7 2-1.1 2.7-2.2c.9-1.3 1.3-2.5 1.3-2.6-.1 0-2-1-2-3.2zM14.8 6.2c.6-.8 1.1-1.9 1-3-.9 0-2 .6-2.7 1.4-.6.7-1.2 1.8-1 2.9 1 .1 2-.5 2.7-1.3z"/>';
  const published=asset?.publishedAt&&Number.isFinite(Date.parse(asset.publishedAt))?new Date(asset.publishedAt).toLocaleDateString('zh-CN'):'';
  const unavailable=asset?.invalid?'安装包来源无效':releaseState.busy&&!latest?'正在获取版本…':latest?'暂未发布':'暂不可用';
  return `<article class="platform-download ${recommended?'recommended':''}" data-platform="${os}">
   <div class="platform-title"><span class="platform-mark"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></span><h3>${name}</h3>${recommended?`<span class="download-recommendation">${os==='macos'?'arm64':'适合此设备'}</span>`:''}</div>
   <p class="platform-requirements">${os==='windows'?'Windows 10 / 11 · x64':'macOS 12 及以上 · 仅支持 Apple 芯片'}</p>
   <div class="platform-version">${asset?.url?`<strong>v${esc(asset.version)}</strong><span>${published?published+' 发布':''}</span>`:''}</div>
   ${asset?.url?`<a class="${recommended?'primary':'secondary'} release-link" href="${esc(asset.url)}" rel="noopener noreferrer">${uiIcon('download')}下载 ${name} 版</a>
    <p class="download-detail">${os==='windows'?'MSI 安装包':'DMG 安装包'} · ${fileSize(asset.size)}</p>`:
    `<button class="secondary" disabled>${unavailable}</button><p class="download-detail">${latest&&!asset?'安装包发布后即可下载':'请刷新版本后重试'}</p>`}
  </article>`;
 }).join('')}</div></section>`;
}
function latestReleaseVersion(){
 const checked=releaseState.latest?.version;
 return window.water.desktop&&newerRelease(notifiedRelease,checked||releaseState.currentVersion)?notifiedRelease:checked;
}
function isUpdateReady(){
 return releaseState.ready&&!!releaseState.readyVersion&&releaseState.readyVersion===latestReleaseVersion();
}
function distributionPage(){
 const d=releaseState,desktop=window.water.desktop,latest=d.latest,visibleBusy=d.busy&&d.foreground,visibleError=d.errorVisible&&d.error;
 const latestVersion=latestReleaseVersion();
 const metadataCurrent=latest&&latest.version===latestVersion;
 const latestLabel=latestVersion?'v'+esc(latestVersion):desktop&&d.unpublished?'暂未发布':'—';
 const refresh=`<button class="secondary" id="check-update" ${visibleBusy?'disabled':''}>${uiIcon('refresh')}${visibleBusy?'正在处理…':desktop?'检查更新':'刷新版本'}</button>`;
 const platformName=downloadPlatform()==='macos'?'macOS':'Windows';
 const heading=`<div class="distribution-heading">
   <div><h2>${desktop?'轻饮':'轻饮桌面版'}</h2><p>${desktop?platformName+' 客户端':'每一杯水，都有准时提醒。'}</p></div>
   <img src="assets/desktop.svg" alt="" width="360" height="176">
 </div>`;
 const info=`${visibleError?`<p class="release-error" role="alert">${esc(d.error)}</p>`:''}${d.checkedAt?`<p class="release-checked">上次检查：${esc(d.checkedAt)}</p>`:''}`;
 if(!desktop)return `<section class="distribution-card web-download">${heading}${platformDownloads(latest,refresh)}${info}</section>`;
 let action='';
 if(isUpdateReady())action=`<button class="primary" id="install-update" ${d.busy?'disabled':''}>${uiIcon('refresh')}重启并更新</button>`;
 else if(d.available&&!visibleError&&(!d.automatic||d.manualCheck))action=`<button class="primary" id="download-update" ${d.busy?'disabled':''}>${uiIcon('download')}${visibleBusy&&d.operation==='download'?'正在下载…':'下载更新'}</button>`;
 return `<section class="distribution-card desktop-updates">${heading}
   <div class="card update-details">
     <div class="release-versions">
       <div><span>当前版本</span><strong>${d.currentVersion?'v'+esc(d.currentVersion):'—'}</strong></div>
       <div><span>最新版本</span><strong>${latestLabel}</strong></div>
       ${metadataCurrent?`<div><span>发布日期</span><strong class="release-date">${new Date(latest.publishedAt).toLocaleDateString('zh-CN')}</strong></div>`:''}
     </div>
     <div class="setting-row automatic-update-row"><label for="automatic-updates">自动更新</label><input id="automatic-updates" data-auto-update type="checkbox" ${d.automatic?'checked':''} ${!d.preferenceReady||d.preferenceSaving?'disabled':''}></div>
     <div class="release-actions">${action}${refresh}${d.manualCheck&&metadataCurrent&&!d.available&&!visibleError?'<span class="release-status">当前版本无需更新</span>':''}</div>
     <div id="update-progress" ${visibleBusy&&d.operation==='download'?'':'hidden'}><progress id="update-bar" ${d.total?`value="${d.downloaded}" max="${d.total}"`:''}></progress><span id="update-percent">${d.total?Math.min(100,Math.floor(d.downloaded/d.total*100))+'%':'正在下载'}</span></div>
     ${info}
   </div></section>`;
}
function renderUpdateStatus(){
 const ready=$('update-ready');if(ready){ready.hidden=!window.water.desktop||!isUpdateReady();ready.textContent='重启并更新';ready.onclick=confirmUpdate;}
 document.querySelector('nav [data-page="download"]')?.classList.toggle('has-update',isUpdateReady());
 document.querySelectorAll('[data-auto-update]').forEach(input=>{input.checked=releaseState.automatic;input.disabled=!releaseState.preferenceReady||releaseState.preferenceSaving;});
 if(typeof renderReleaseNotification==='function')renderReleaseNotification();
}
function renderRelease(){if(page==='download')render();renderUpdateStatus();}
function listenForUpdates(){
 if(releaseListening||!window.water.desktop)return;releaseListening=true;
 window.water.onUpdateProgress(d=>{releaseState.downloaded=d.downloaded;releaseState.total=d.total||0;if($('update-bar')){if(d.total){$('update-bar').max=d.total;$('update-bar').value=d.downloaded;}$('update-percent').textContent=d.total?Math.min(100,Math.floor(d.downloaded/d.total*100))+'%':fileSize(d.downloaded);}}).catch(()=>{releaseListening=false;});
}
async function followUpdateTask(task){
 // 手动操作接管后台任务的反馈，共用同一次检查和下载。
 manualUpdateRequested=autoUpdateRunning;releaseState.foreground=true;releaseState.errorVisible=true;releaseState.manualCheck=true;renderRelease();
 await task;
 return !releaseState.error;
}
let releaseCheckTask;
function checkRelease(silent=false){
 if(releaseState.busy){
  if(!silent&&autoUpdateRunning)return followUpdateTask(automaticUpdateTask);
  if(!silent&&releaseCheckTask)return followUpdateTask(releaseCheckTask);
  return Promise.resolve(false);
 }
 releaseCheckTask=performReleaseCheck(silent);
 return releaseCheckTask;
}
async function performReleaseCheck(silent){
 silent=silent&&!manualUpdateRequested;
 releaseState.busy=true;releaseState.operation='check';releaseState.foreground=!silent;releaseState.errorVisible=!silent;releaseState.error='';if(!silent)releaseState.manualCheck=true;renderRelease();
 try{
  if(window.water.desktop){const status=await window.water.updateStatus();releaseState.currentVersion=status.currentVersion;const result=await window.water.checkUpdate();Object.assign(releaseState,result);releaseState.unpublished=!result.latest;releaseState.readyVersion=result.ready?result.latest?.version||'':'';if(notifiedRelease&&newerRelease(notifiedRelease,result.latest?.version)){releaseState.ready=false;throw Error('新版信息正在同步，请稍后重试');}}
  else{const response=await fetch('/api/releases/desktop',{signal:AbortSignal.timeout(20000)});const data=await response.json();if(!response.ok)throw Error(data.error||'版本服务暂不可用');data.downloads=validatedDownloads(data);releaseState.latest=data;}
  if(releaseState.errorVisible)releaseState.checkedAt=new Date().toLocaleString('zh-CN');return true;
 }catch(e){releaseState.error=e.message||String(e);return false;}finally{releaseState.busy=false;releaseState.operation='';releaseState.foreground=false;renderRelease();}
}
async function downloadRelease(checked=false,silent=false){
 if(releaseState.busy)return !silent&&autoUpdateRunning?followUpdateTask(automaticUpdateTask):false;
 silent=silent&&!manualUpdateRequested;
 if(checked!==true&&!await checkRelease(silent))return;
 if(isUpdateReady()||!releaseState.available)return;
 const targetVersion=releaseState.latest?.version;
 releaseState.busy=true;releaseState.operation='download';releaseState.foreground=!silent;releaseState.errorVisible=!silent;releaseState.error='';releaseState.downloaded=0;releaseState.total=0;listenForUpdates();renderRelease();
 try{await window.water.downloadUpdate();releaseState.readyVersion=targetVersion;releaseState.ready=targetVersion===latestReleaseVersion();}catch(e){releaseState.error=e.message||String(e);}finally{releaseState.busy=false;releaseState.operation='';releaseState.foreground=false;renderRelease();}
}
let installUpdateRunning=false;
async function confirmUpdate(){
 if(!isUpdateReady()||releaseState.busy||installUpdateRunning)return;
 installUpdateRunning=true;
 try{
  if(!await checkRelease())return;
  // 安装前再次核对；下载期间有新发布时继续替换，只安装最终版本。
  while(releaseState.available&&!isUpdateReady()){
   await downloadRelease(true);
   if(releaseState.error||!await checkRelease())return;
  }
  if(!isUpdateReady())return;
  releaseState.busy=true;releaseState.operation='install';releaseState.foreground=true;renderRelease();await window.water.installUpdate();
 }catch(e){releaseState.error=e.message||String(e);releaseState.errorVisible=true;toast(releaseState.error);}
 finally{installUpdateRunning=false;releaseState.busy=false;releaseState.operation='';releaseState.foreground=false;renderRelease();}
}
function showUpdateComplete(status){
 if(!status.updatedFrom||$('updated-dialog'))return;
 const notes=Array.isArray(status.releaseNotes)?status.releaseNotes.filter(note=>typeof note==='string'&&note.trim()):[];
 const dialog=document.createElement('dialog');dialog.id='updated-dialog';dialog.className='update-dialog';dialog.setAttribute('aria-labelledby','updated-title');dialog.innerHTML=`<div class="update-dialog-heading"><img src="assets/logo.png" width="40" height="40" alt=""><div><h2 id="updated-title">更新完成</h2><p>轻饮已更新至 v${esc(status.currentVersion)}</p></div></div>${notes.length?`<section class="update-changes" aria-label="更新内容"><h3>本次更新</h3><ul>${notes.map(note=>`<li>${esc(note)}</li>`).join('')}</ul></section>`:''}<div class="dialog-actions"><button class="primary" id="updated-dismiss" autofocus>开始使用</button></div>`;document.body.append(dialog);dialog.showModal();
 $('updated-dismiss').onclick=async()=>{try{await window.water.acknowledgeUpdate();dialog.close();dialog.remove();}catch(e){toast(e.message||String(e));}};
 dialog.addEventListener('cancel',e=>{e.preventDefault();$('updated-dismiss').click();});
}
let autoUpdatesStarted=false,autoUpdatesInitializing,autoUpdateRunning=false,nextAutoCheck=0,automaticUpdateTask,manualUpdateRequested=false;
async function initializeUpdatePreferences(){
 if(releaseState.preferenceReady)return;
 autoUpdatesInitializing ||= (async()=>{
  try{const status=await window.water.updateStatus();releaseState.currentVersion=status.currentVersion;showUpdateComplete(status);releaseState.automatic=status.automatic!==false;if(status.settingsError){releaseState.errorVisible=false;releaseState.error=status.settingsError;releaseState.automatic=false;}}
  catch(e){releaseState.automatic=false;releaseState.errorVisible=false;releaseState.error=e.message||String(e);}
  finally{releaseState.preferenceReady=true;renderRelease();}
 })();
 await autoUpdatesInitializing;
}
function runAutomaticUpdate(force=false){
 if(!window.water.desktop||!releaseState.preferenceReady||!releaseState.automatic||releaseState.preferenceSaving||releaseState.busy||autoUpdateRunning||installUpdateRunning||(!force&&Date.now()<nextAutoCheck))return;
 autoUpdateRunning=true;releaseStarted=true;manualUpdateRequested=false;
 automaticUpdateTask=(async()=>{
  try{if(await checkRelease(true)){if(releaseState.automatic&&releaseState.available)await downloadRelease(true,true);}}
  finally{autoUpdateRunning=false;manualUpdateRequested=false;nextAutoCheck=Date.now()+(releaseState.error?60*60*1000:6*60*60*1000);}
 })();
 return automaticUpdateTask;
}
async function startAutomaticUpdates(){
 if(!window.water.desktop||autoUpdatesStarted)return;autoUpdatesStarted=true;listenForUpdates();await initializeUpdatePreferences();
 setTimeout(()=>runAutomaticUpdate(),15000);setInterval(()=>runAutomaticUpdate(),60000);
 window.addEventListener('online',()=>runAutomaticUpdate());
}
async function setAutomaticUpdates(enabled){
 if(releaseState.preferenceSaving)return;releaseState.preferenceSaving=true;renderUpdateStatus();
 try{releaseState.automatic=await window.water.setAutomaticUpdates(enabled);releaseState.error='';nextAutoCheck=0;}
 catch(e){releaseState.error=e.message||String(e);releaseState.errorVisible=true;if(page!=='download')toast(releaseState.error);}
 finally{releaseState.preferenceSaving=false;renderRelease();}
 if(releaseState.automatic)runAutomaticUpdate(true);
}
function bindDistribution(){
 renderUpdateStatus();
 document.querySelectorAll('[data-auto-update]').forEach(input=>{input.oninput=event=>event.stopPropagation();input.onchange=event=>{event.stopPropagation();setAutomaticUpdates(input.checked);};});
 if(page!=='download'){releasePageVisible=false;return;}
 const entering=!releasePageVisible;releasePageVisible=true;
 $('check-update').onclick=()=>checkRelease();
 if($('download-update'))$('download-update').onclick=()=>downloadRelease();
 if($('install-update'))$('install-update').onclick=confirmUpdate;
 listenForUpdates();
 if(!releaseStarted||entering){releaseStarted=true;checkRelease(true);}
}
