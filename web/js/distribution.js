let releaseState={currentVersion:'',latest:null,available:false,ready:false,busy:false,error:'',checkedAt:'',downloaded:0,total:0},releaseStarted=false,releaseListening=false;
const fileSize=n=>`${(n/1024/1024).toFixed(1)} MB`;
function distributionPage(){
 const d=releaseState,desktop=window.water.desktop,latest=d.latest;
 return `<section class="card distribution-card"><div class="distribution-heading"><span class="distribution-icon">↓</span><div><h2>轻饮${desktop?'':' · Windows 客户端'}</h2><p class="muted">Windows 10 / 11 · 64 位</p></div></div><div class="release-versions">${desktop?`<div><span>当前版本</span><strong>${d.currentVersion?'v'+esc(d.currentVersion):'—'}</strong></div>`:''}<div><span>最新版本</span><strong>${latest?'v'+esc(latest.version):'—'}</strong></div>${latest?`<div><span>发布日期</span><strong class="release-date">${new Date(latest.publishedAt).toLocaleDateString('zh-CN')}</strong></div>`:''}</div><div class="release-actions">${desktop?(d.ready?'<button class="primary" id="install-update">重启并安装</button>':d.available&&!d.error?`<button class="primary" id="download-update" ${d.busy?'disabled':''}>${d.busy?'正在下载…':'下载更新'}</button>`:''):(latest?`<a class="primary release-link" href="${esc(latest.url)}" rel="noopener noreferrer">下载 Windows 安装包 · ${fileSize(latest.size)}</a>`:'')}<button class="secondary" id="check-update" ${d.busy?'disabled':''}>${d.busy?'正在处理…':desktop?'检查更新':'刷新版本'}</button>${desktop&&latest&&!d.available&&!d.error?'<span class="release-status">当前版本无需更新</span>':''}</div><div id="update-progress" ${d.busy&&d.available?'':'hidden'}><progress id="update-bar" ${d.total?`value="${d.downloaded}" max="${d.total}"`:''}></progress><span id="update-percent">${d.total?Math.min(100,Math.floor(d.downloaded/d.total*100))+'%':'正在下载'}</span></div>${d.error?`<p class="release-error" role="alert">${esc(d.error)}</p>`:''}${d.checkedAt?`<p class="release-checked">上次检查：${esc(d.checkedAt)}</p>`:''}${latest?`<div class="release-notes"><h2>更新内容</h2><pre>${esc(latest.notes||'此版本暂无更新说明。')}</pre></div>`:''}</section>`;
}
function renderRelease(){if(page==='download')render();}
async function checkRelease(){
 if(releaseState.busy)return;releaseState.busy=true;releaseState.error='';renderRelease();
 try{
  if(window.water.desktop){const status=await window.water.updateStatus();releaseState.currentVersion=status.currentVersion;const result=await window.water.checkUpdate();Object.assign(releaseState,result);}
  else{const response=await fetch('/api/releases/desktop',{signal:AbortSignal.timeout(20000)});const data=await response.json();if(!response.ok)throw Error(data.error||'版本服务暂不可用');if(!/^\d+\.\d+\.\d+$/.test(data.version)||data.url!==`https://github.com/kkkcreate/water-reminder/releases/download/v${data.version}/qingyin-${data.version}-windows-x64.msi`)throw Error('安装包来源无效');releaseState.latest=data;}
  releaseState.checkedAt=new Date().toLocaleString('zh-CN');
 }catch(e){releaseState.error=e.message||String(e);}finally{releaseState.busy=false;renderRelease();}
}
function bindDistribution(){
 if(page!=='download')return;
 $('check-update').onclick=checkRelease;
 if($('download-update'))$('download-update').onclick=async()=>{
  if(releaseState.busy)return;releaseState.busy=true;releaseState.error='';releaseState.downloaded=0;releaseState.total=0;renderRelease();
  try{await window.water.downloadUpdate();releaseState.ready=true;}catch(e){releaseState.error=e.message||String(e);}finally{releaseState.busy=false;renderRelease();}
 };
 if($('install-update'))$('install-update').onclick=()=>{
  if($('update-dialog'))$('update-dialog').remove();
  const dialog=document.createElement('dialog');dialog.id='update-dialog';dialog.innerHTML='<h2>安装更新</h2><p>轻饮将关闭并启动安装程序，完成后重新打开。饮水记录和账户数据会保留。</p><p id="install-error" class="dialog-error"></p><div class="dialog-actions"><button class="secondary" id="cancel-update">稍后</button><button class="primary" id="confirm-update">重启并安装</button></div>';document.body.append(dialog);dialog.showModal();
  $('cancel-update').onclick=()=>dialog.close();$('confirm-update').onclick=async()=>{const b=$('confirm-update');b.disabled=true;try{await window.water.installUpdate();}catch(e){$('install-error').textContent=e.message||String(e);b.disabled=false;}};
 };
 if(!releaseListening&&window.water.desktop){releaseListening=true;window.water.onUpdateProgress(d=>{releaseState.downloaded=d.downloaded;releaseState.total=d.total||0;if($('update-bar')){if(d.total){$('update-bar').max=d.total;$('update-bar').value=d.downloaded;}$('update-percent').textContent=d.total?Math.min(100,Math.floor(d.downloaded/d.total*100))+'%':fileSize(d.downloaded);}}).catch(()=>{});}
 if(!releaseStarted){releaseStarted=true;checkRelease();}
}
