let releaseState={automatic:true,preferenceReady:false,preferenceSaving:false,currentVersion:'',latest:null,available:false,ready:false,busy:false,error:'',checkedAt:'',downloaded:0,total:0},releaseStarted=false,releaseListening=false;
const fileSize=n=>`${(n/1024/1024).toFixed(1)} MB`;
function distributionPage(){
 const d=releaseState,desktop=window.water.desktop,latest=d.latest;
 return `<section class="card distribution-card"><div class="distribution-heading"><span class="distribution-icon">↓</span><div><h2>轻饮${desktop?'':' · Windows 客户端'}</h2><p class="muted">Windows 10 / 11 · 64 位</p></div></div><div class="release-versions">${desktop?`<div><span>当前版本</span><strong>${d.currentVersion?'v'+esc(d.currentVersion):'—'}</strong></div>`:''}<div><span>最新版本</span><strong>${latest?'v'+esc(latest.version):'—'}</strong></div>${latest?`<div><span>发布日期</span><strong class="release-date">${new Date(latest.publishedAt).toLocaleDateString('zh-CN')}</strong></div>`:''}</div>${desktop?`<div class="setting-row automatic-update-row"><label for="automatic-updates">自动更新</label><input id="automatic-updates" data-auto-update type="checkbox" ${d.automatic?'checked':''} ${!d.preferenceReady||d.preferenceSaving?'disabled':''}></div>`:''}<div class="release-actions">${desktop?(d.ready?'<button class="primary" id="install-update">重启并更新</button>':d.available&&!d.error?`<button class="primary" id="download-update" ${d.busy?'disabled':''}>${d.busy?'正在下载…':'下载更新'}</button>`:''):(latest?`<a class="primary release-link" href="${esc(latest.url)}" rel="noopener noreferrer">下载 Windows 安装包 · ${fileSize(latest.size)}</a>`:'')}<button class="secondary" id="check-update" ${d.busy?'disabled':''}>${d.busy?'正在处理…':desktop?'检查更新':'刷新版本'}</button>${desktop&&latest&&!d.available&&!d.error?'<span class="release-status">当前版本无需更新</span>':''}</div><div id="update-progress" ${d.busy&&d.available?'':'hidden'}><progress id="update-bar" ${d.total?`value="${d.downloaded}" max="${d.total}"`:''}></progress><span id="update-percent">${d.total?Math.min(100,Math.floor(d.downloaded/d.total*100))+'%':'正在下载'}</span></div>${d.error?`<p class="release-error" role="alert">${esc(d.error)}</p>`:''}${d.checkedAt?`<p class="release-checked">上次检查：${esc(d.checkedAt)}</p>`:''}</section>`;
}
function renderUpdateStatus(){
 const ready=$('update-ready');if(ready){ready.hidden=!window.water.desktop||!releaseState.ready;ready.onclick=confirmUpdate;}
 document.querySelector('nav [data-page="download"]')?.classList.toggle('has-update',!!releaseState.ready);
 document.querySelectorAll('[data-auto-update]').forEach(input=>{input.checked=releaseState.automatic;input.disabled=!releaseState.preferenceReady||releaseState.preferenceSaving;});
}
function renderRelease(){if(page==='download')render();renderUpdateStatus();}
function listenForUpdates(){
 if(releaseListening||!window.water.desktop)return;releaseListening=true;
 window.water.onUpdateProgress(d=>{releaseState.downloaded=d.downloaded;releaseState.total=d.total||0;if($('update-bar')){if(d.total){$('update-bar').max=d.total;$('update-bar').value=d.downloaded;}$('update-percent').textContent=d.total?Math.min(100,Math.floor(d.downloaded/d.total*100))+'%':fileSize(d.downloaded);}}).catch(()=>{releaseListening=false;});
}
async function checkRelease({automatic=false}={}){
 if(releaseState.busy)return false;if(releaseState.ready||$('update-dialog'))return true;
 releaseState.busy=true;releaseState.error='';renderRelease();
 try{
  if(window.water.desktop){const status=await window.water.updateStatus();releaseState.currentVersion=status.currentVersion;const result=await window.water.checkUpdate();Object.assign(releaseState,result);}
  else{const response=await fetch('/api/releases/desktop',{signal:AbortSignal.timeout(20000)});const data=await response.json();if(!response.ok)throw Error(data.error||'版本服务暂不可用');if(!/^\d+\.\d+\.\d+$/.test(data.version)||data.url!==`https://github.com/kkkcreate/water-reminder/releases/download/v${data.version}/qingyin-${data.version}-windows-x64.msi`)throw Error('安装包来源无效');releaseState.latest=data;}
  releaseState.checkedAt=new Date().toLocaleString('zh-CN');return true;
 }catch(e){releaseState.error=e.message||String(e);return false;}finally{releaseState.busy=false;renderRelease();if(window.water.desktop&&!releaseState.error&&releaseState.available)offerUpdate({automatic});}
}
let updatePromptTimer;
function updatePostponed(version){
 try{const saved=JSON.parse(localStorage.getItem('qingyin-update-postponed'));return saved?.version===version&&saved.until>Date.now();}catch{return false;}
}
function offerUpdate({automatic=false}={}){
 const d=releaseState;
 if(!window.water.desktop||!d.available||!d.latest||d.ready||d.busy||$('update-dialog'))return;
 if(automatic&&(!d.automatic||updatePostponed(d.latest.version)))return;
 // 自动检查不打断正在编辑的对话框，稍后再显示同一个版本的更新内容。
 if(document.querySelector('dialog[open]')||(automatic&&document.hidden)){
  clearTimeout(updatePromptTimer);updatePromptTimer=setTimeout(()=>offerUpdate({automatic}),5000);return;
 }
 const notes=String(d.latest.notes||'').slice(0,12000).split(/\r?\n/).map(line=>line.trim().replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)/,'').replace(/\*\*(.*?)\*\*/g,'$1')).filter(Boolean);
 const dialog=document.createElement('dialog');dialog.id='update-dialog';dialog.className='update-dialog';dialog.setAttribute('aria-labelledby','update-dialog-title');
 dialog.innerHTML=`<div class="update-dialog-heading"><img src="assets/logo.png" width="40" height="40" alt=""><div><h2 id="update-dialog-title">发现新版本</h2><p>v${esc(d.currentVersion)} → v${esc(d.latest.version)}</p></div></div><section class="update-changes" aria-label="更新内容"><h3>更新内容</h3>${notes.length?`<ul>${notes.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:'<p>此版本尚未提供更新说明。</p>'}</section><div class="dialog-actions"><button class="secondary" id="update-later" autofocus>稍后</button><button class="primary" id="update-download-confirm">下载更新</button></div>`;
 document.body.append(dialog);dialog.showModal();
 const close=()=>{dialog.close();dialog.remove();};
 const postpone=()=>{try{localStorage.setItem('qingyin-update-postponed',JSON.stringify({version:d.latest.version,until:Date.now()+24*60*60*1000}));}catch{}close();};
 $('update-later').onclick=postpone;
 dialog.addEventListener('cancel',event=>{event.preventDefault();postpone();});
 $('update-download-confirm').onclick=()=>{try{localStorage.removeItem('qingyin-update-postponed');}catch{}close();downloadRelease();};
}
async function downloadRelease(){
 if(releaseState.busy||releaseState.ready||!releaseState.available)return;
 releaseState.busy=true;releaseState.error='';releaseState.downloaded=0;releaseState.total=0;listenForUpdates();renderRelease();
 try{await window.water.downloadUpdate();releaseState.ready=true;}catch(e){releaseState.error=e.message||String(e);}finally{releaseState.busy=false;renderRelease();}
}
async function confirmUpdate(){
 if(!releaseState.ready||releaseState.busy)return;
 releaseState.busy=true;renderRelease();
 try{await window.water.installUpdate();}catch(e){releaseState.error=e.message||String(e);toast(releaseState.error);}finally{releaseState.busy=false;renderRelease();}
}
function showUpdateComplete(status){
 if(!status.updatedFrom||$('updated-dialog'))return;
 const dialog=document.createElement('dialog');dialog.id='updated-dialog';dialog.innerHTML=`<h2>更新完成</h2><p>轻饮已更新至 v${esc(status.currentVersion)}</p><div class="dialog-actions"><button class="primary" id="updated-dismiss">开始使用</button></div>`;document.body.append(dialog);dialog.showModal();
 $('updated-dismiss').onclick=async()=>{try{await window.water.acknowledgeUpdate();dialog.close();dialog.remove();}catch(e){toast(e.message||String(e));}};
 dialog.addEventListener('cancel',e=>{e.preventDefault();$('updated-dismiss').click();});
}
let autoUpdatesStarted=false,autoUpdatesInitializing,autoUpdateRunning=false,nextAutoCheck=0;
async function initializeUpdatePreferences(){
 if(releaseState.preferenceReady)return;
 autoUpdatesInitializing ||= (async()=>{
  try{const status=await window.water.updateStatus();releaseState.currentVersion=status.currentVersion;showUpdateComplete(status);releaseState.automatic=status.automatic!==false;if(status.settingsError){releaseState.error=status.settingsError;releaseState.automatic=false;}}
  catch(e){releaseState.automatic=false;releaseState.error=e.message||String(e);}
  finally{releaseState.preferenceReady=true;renderRelease();}
 })();
 await autoUpdatesInitializing;
}
async function runAutomaticUpdate(force=false){
 if(!window.water.desktop||!releaseState.preferenceReady||!releaseState.automatic||releaseState.preferenceSaving||releaseState.ready||releaseState.busy||autoUpdateRunning||(!force&&Date.now()<nextAutoCheck))return;
 autoUpdateRunning=true;releaseStarted=true;
 try{await checkRelease({automatic:true});}
 finally{autoUpdateRunning=false;nextAutoCheck=Date.now()+(releaseState.error?60*60*1000:6*60*60*1000);}
}
async function startAutomaticUpdates(){
 if(!window.water.desktop||autoUpdatesStarted)return;autoUpdatesStarted=true;listenForUpdates();await initializeUpdatePreferences();
 setTimeout(()=>runAutomaticUpdate(),15000);setInterval(()=>runAutomaticUpdate(),60000);
 window.addEventListener('online',()=>runAutomaticUpdate());
}
async function setAutomaticUpdates(enabled){
 if(releaseState.preferenceSaving)return;releaseState.preferenceSaving=true;renderUpdateStatus();
 try{releaseState.automatic=await window.water.setAutomaticUpdates(enabled);releaseState.error='';nextAutoCheck=0;}
 catch(e){releaseState.error=e.message||String(e);if(page!=='download')toast(releaseState.error);}
 finally{releaseState.preferenceSaving=false;renderRelease();}
 if(releaseState.automatic)runAutomaticUpdate(true);
}
function bindDistribution(){
 renderUpdateStatus();
 document.querySelectorAll('[data-auto-update]').forEach(input=>{input.oninput=event=>event.stopPropagation();input.onchange=event=>{event.stopPropagation();setAutomaticUpdates(input.checked);};});
 if(page!=='download')return;
 $('check-update').onclick=()=>checkRelease();
 if($('download-update'))$('download-update').onclick=()=>offerUpdate();
 if($('install-update'))$('install-update').onclick=confirmUpdate;
 listenForUpdates();
 if(!releaseStarted){releaseStarted=true;checkRelease();}
}
