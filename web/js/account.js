let authMode=!window.__TAURI__ && ['register','reset_password'].includes(new URLSearchParams(location.search).get('auth')) ? new URLSearchParams(location.search).get('auth') : 'login';
let rankingPeriod='day',rankingPage=1,rankingGeneration=0;
function avatarMarkup(user,large=false){
 const image=typeof user.avatar==='string'&&/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(user.avatar)?user.avatar:'';
 return image?`<img class="avatar ${large?'large':''}" src="${image}" alt="${esc(user.nickname)}的头像">`:`<span class="avatar ${large?'large':''}" aria-label="默认头像">${esc(Array.from(user.nickname||'轻')[0])}</span>`;
}
function volume(n){return n>=1000?`${(n/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})} L`:`${num(n)} ml`;}
let profileDraft={userId:null,values:{}};
function accountPage(){
 if(!state.account)return authPage();
 const {user}=state.account;
 if(profileDraft.userId!==user.id)profileDraft={userId:user.id,values:{}};

  const field=(name,label,help)=>`<form class="profile-field-form" data-profile-field="${name}"><label for="profile-${name}">${label}</label><div class="profile-field-control"><input id="profile-${name}" name="${name}" value="${esc(profileDraft.values[name]??user[name]??'')}" ${name==='username'?'minlength="3" maxlength="32" pattern="[a-zA-Z0-9_][a-zA-Z0-9_.\\-]{2,31}" autocomplete="username"':'maxlength="40" autocomplete="nickname"'} required><button class="secondary" type="submit" id="edit-${name}">保存</button></div><p class="muted">${help}</p><p class="dialog-error" role="alert"></p></form>`;
 const profile=`<div class="profile-editor"><div class="profile-fields">${field('nickname','昵称','显示在饮水排行和个人资料中。')}${field('username','用户名','可用于登录，支持 3–32 位字母、数字、下划线、点和短横线。')}</div><div class="profile-avatar-editor"><h3>头像</h3>${avatarEditorMarkup(user)}<p class="muted">JPG 或 PNG，最大 5 MB</p><input hidden type="file" id="avatar-file" accept="image/jpeg,image/png"></div></div>`;
 const security=`<p class="muted user-settings-description">管理登录轻饮的方式。邮箱与 GitHub 至少需要保留一个。</p><div class="account-connections">${emailConnection(user)}<div id="github-auth"></div><div class="connection-row"><span class="connection-icon" aria-hidden="true">＊</span><div class="connection-identity"><strong>登录密码</strong><span>${user.hasPassword?'已设置':'未设置'}</span></div>${user.role!=='admin'?`<div class="connection-actions"><button class="secondary" id="edit-password">${user.hasPassword?'修改':'设置'}</button></div>`:''}</div></div>`;
 const management=user.role==='admin'?'<p class="muted">管理员账户不能在此注销，邮箱和密码由管理员维护。</p>':'<div class="account-danger-zone"><p class="muted">永久删除账户及饮水数据。此操作无法撤销，请先在数据同步页面导出备份。</p><button class="secondary" id="delete-account">注销账户</button></div>';
 return `<section class="user-settings account-profile"><div class="user-settings-content"><section class="user-settings-section"><h2 class="user-settings-title">个人资料</h2>${profile}</section><section class="user-settings-section"><h2 class="user-settings-title">登录方式</h2>${security}</section><section class="user-settings-section"><h2 class="user-settings-title ${user.role==='admin'?'':'account-delete-title'}">${user.role==='admin'?'账户管理':'注销账户'}</h2>${management}${!window.water.desktop&&user.role==='admin'?'<a class="secondary admin-entry" href="/admin.html">用户管理</a>':''}</section></div></section>`;
}

function bindUserSettings(){
 document.querySelectorAll('[data-profile-field]').forEach(form=>{
  const name=form.dataset.profileField,input=form.elements[name],expected=state.account.user.id;
  input.oninput=()=>{profileDraft.values[name]=input.value;};
  form.onsubmit=async event=>{
   event.preventDefault();const button=form.querySelector('button'),error=form.querySelector('[role=alert]');if(button.disabled)return;
   if(state.account?.user.id!==expected){error.textContent='账户已变更，请重新打开用户设置';return;}
   button.disabled=true;error.textContent='';
   try{const next=await window.water.cloud('account_action',{action:name,[name]:input.value});if(state.account?.user.id!==expected)return;delete profileDraft.values[name];state=next;render();toast('已保存'+(name==='nickname'?'昵称':'用户名'));}
   catch(e){error.textContent=e.message||String(e);}finally{button.disabled=false;}
  };
 });
}
function syncPage(){
 if(!state.account)return `<section class="card sync-login"><h2>登录后同步饮水数据</h2><p class="muted">当前记录保存在本机。登录后可同步到云端，在其他设备上查看。</p><button class="primary" data-page="account">登录账户</button></section><section class="card account-data">${localRecordsEntry()}</section>`;
 const total=state.records.reduce((n,r)=>n+r.amount,0),recordDays=new Set(state.records.map(r=>r.day)).size;
 return `<div class="account-columns">
   <div class="sync-actions">
    <section class="card account-data">
     ${localRecordsEntry()}
     <div id="migration-actions"></div>
    </section>
    <section class="card account-data"><h2>账户数据</h2>
     <div class="setting-row"><span>云端数据</span><button class="primary" id="sync-now">立即同步</button></div>
     <div class="setting-row"><span>导入备份</span><button class="secondary" id="migrate-file">选择文件</button></div>
     <div class="setting-row"><span>导出账户数据</span><button class="secondary" id="account-export">导出 JSON</button></div>
    </section>
   </div>
   <section class="card account-trend"><h2>账户概览</h2>
    <div class="account-metrics">
     <div><span>累计饮水</span><strong>${volume(total)}</strong></div>
     <div><span>饮水记录</span><strong>${num(state.records.length)}<small> 条</small></strong></div>
     <div><span>记录天数</span><strong>${num(recordDays)}<small> 天</small></strong></div>
     <div><span>每日目标</span><strong>${volume(state.settings.goal)}</strong></div>
    </div>
    <h2>近一周饮水</h2>${chart(days(7))}
   </section>
  </div>`;
}

function leaderboardPage(){
 return `<section class="card ranking-card"><div class="card-heading"><h2>饮水排行榜</h2><button class="text-button" id="ranking-refresh" aria-live="polite">刷新</button></div><div class="tabs ranking-tabs">${[['day','今日'],['week','本周'],['month','本月'],['year','今年']].map(([k,n])=>`<button data-ranking="${k}" class="${rankingPeriod===k?'active':''}">${n}</button>`).join('')}</div><div id="ranking-result" aria-live="polite"></div></section>`;
}
function rankingTable(rows,loading=false){
 return `<div class="table-scroll"><table class="ranking-table"${loading?' aria-hidden="true"':''}><thead><tr><th>排名</th><th>用户</th><th>饮水量</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function rankingSkeleton(){
 const row='<tr><td><i></i></td><td><div class="ranking-user"><i class="avatar"></i><i></i></div></td><td><i></i></td></tr>';
 return rankingTable(row.repeat(6),true);
}
async function loadRanking(){
 const generation=++rankingGeneration,container=$('ranking-result'),refresh=$('ranking-refresh');
 const current=()=>container.isConnected&&generation===rankingGeneration;
 const refreshing=Number(container.dataset.page)===rankingPage;
 container.setAttribute('aria-busy','true');
 refresh.disabled=true;
 const buttons=container.querySelectorAll('button:enabled');
 buttons.forEach(b=>b.disabled=true);
 // 快速响应直接呈现结果，避免占位动画一闪而过。
 const timer=setTimeout(()=>{
  if(!current())return;
  refresh.textContent=refreshing?'刷新中…':'加载中…';
  if(!refreshing)container.innerHTML=rankingSkeleton();
 },180);
 try{
  const result=await window.water.cloud('leaderboard',{period:rankingPeriod,page:rankingPage});
  if(!current())return;
  const pages=Math.max(1,Math.ceil(result.total/result.pageSize));
  const rows=result.items.map(r=>`<tr class="${r.userId===state.account?.user.id?'is-me':''}"><td>${r.rank}</td><td><div class="ranking-user">${avatarMarkup(r)}<span>${esc(r.nickname)}${r.userId===state.account?.user.id?' · 我':''}</span></div></td><td>${volume(r.amount)}</td></tr>`).join('');
  container.innerHTML=rankingTable(rows)+`<div class="ranking-pagination"><button class="secondary" id="ranking-prev" ${result.page<=1?'disabled':''}>上一页</button><span>${result.page} / ${pages}</span><button class="secondary" id="ranking-next" ${result.page>=pages?'disabled':''}>下一页</button></div>`;
  container.dataset.page=result.page;
  $('ranking-prev').onclick=()=>{rankingPage--;loadRanking();};$('ranking-next').onclick=()=>{rankingPage++;loadRanking();};
 }catch(e){
  if(!current())return;
  if(refreshing)toast('刷新失败，已保留原榜单。'+(e.message||String(e)));
  else{
   delete container.dataset.page;
   container.innerHTML=`<div class="ranking-error"><span>排行榜加载失败，${esc(e.message||String(e))}</span><button class="secondary" id="ranking-retry">重试</button></div>`;
   $('ranking-retry').onclick=loadRanking;
  }
 }finally{
  clearTimeout(timer);
  if(current()){
   container.setAttribute('aria-busy','false');
   refresh.textContent='刷新';
   refresh.disabled=false;
   buttons.forEach(b=>b.disabled=false);
  }
 }
}
async function prepareAvatar(file){
 if(!['image/jpeg','image/png'].includes(file.type)||file.size>5*1024*1024)throw Error('请选择不超过 5 MB 的 JPG 或 PNG 图片');
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,128,128);
  const size=Math.min(image.width,image.height);
  ctx.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,128,128);
  return canvas.toDataURL('image/jpeg',.85);
 }finally{image.close();}
}
async function checkMigration(){
 const container=$('migration-actions');if(!container)return;
 try{
  const next=await window.water.cloud('migration_preview');
  if(!container.isConnected)return;
  state=next;
  container.innerHTML=next.localRecords>0?`<div class="setting-row"><span>待同步到当前账户</span><button class="secondary" id="migrate-local">${window.water.desktop?'迁移':'同步'} ${next.localRecords} 条记录</button></div>`:'';
  if($('migrate-local'))$('migrate-local').onclick=()=>run(async()=>{
   const button=$('migrate-local');button.disabled=true;
   try{await window.water.cloud('migrate_local');state=await window.water.getState();render();}finally{button.disabled=false;}
  });
 }catch(e){if(container.isConnected){container.textContent=e.message||String(e);const button=document.createElement('button');button.className='secondary';button.textContent='重试';button.onclick=checkMigration;container.append(button);}}
}
function bindCloudPage(){
 if(page==='leaderboard'){document.querySelectorAll('[data-ranking]').forEach(b=>b.onclick=()=>{if(rankingPeriod===b.dataset.ranking&&rankingPage===1)return;rankingPeriod=b.dataset.ranking;rankingPage=1;render();});$('ranking-refresh').onclick=loadRanking;loadRanking();}
 if(page==='account'){bindAuth();bindAccountManagement();if(state.account)bindUserSettings();}
 if(!['account','sync'].includes(page))return;
 if($('sync-now'))$('sync-now').onclick=()=>run(async()=>{state=await window.water.cloud(window.water.desktop?'refresh':'sync');render();});
 if($('migrate-file'))$('migrate-file').onclick=()=>run(async()=>{if(await window.water.import()){state=await window.water.getState();render();}});
 if($('account-export'))$('account-export').onclick=()=>run(()=>window.water.export());
 if(page==='account'&&state.account)bindAvatarEditor();
 if(page==='sync'){
  $('view-local-records').onclick=()=>run(openLocalRecords);
  if(state.account)checkMigration();
 }
}
let refreshingCloud=false;
setInterval(async()=>{
 if(!state?.account||document.hidden||refreshingCloud||page==='settings')return;
 refreshingCloud=true;
 try{await window.water.cloud('refresh');}catch{}finally{refreshingCloud=false;}
},30000);
