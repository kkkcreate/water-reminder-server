let authMode=!window.__TAURI__ && ['register','reset_password'].includes(new URLSearchParams(location.search).get('auth')) ? new URLSearchParams(location.search).get('auth') : 'login';
let rankingPeriod='day',rankingPage=1,rankingGeneration=0;
function avatarMarkup(user,large=false){
 const image=typeof user.avatar==='string'&&/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(user.avatar)?user.avatar:'';
 return image?`<img class="avatar ${large?'large':''}" src="${image}" alt="${esc(user.nickname)}的头像">`:`<span class="avatar ${large?'large':''}" aria-label="默认头像">${esc(Array.from(user.nickname||'轻')[0])}</span>`;
}
function renderWebAccount(){
 const button=$('web-account');if(!button)return;
 button.hidden=window.water.desktop;
 if(window.water.desktop){button.replaceChildren();return;}
 const user=state.account?.user;
 button.setAttribute('aria-label',user?`${user.nickname||user.username||'我的'}的账户与同步`:'登录或注册');
 button.innerHTML=user?avatarMarkup(user):'<span class="avatar guest-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg></span>';
 const image=button.querySelector('img');
 if(image)image.addEventListener('error',()=>{button.innerHTML=avatarMarkup({...user,avatar:''});},{once:true});
}
function volume(n){return n>=1000?`${(n/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})} L`:`${num(n)} ml`;}
function accountPage(){
 if(!state.account)return authPage();
 const {user}=state.account,total=state.records.reduce((n,r)=>n+r.amount,0),recordDays=new Set(state.records.map(r=>r.day)).size;
 return `<div class="account-layout"><section class="card account-profile"><div class="account-profile-main"><div class="profile-heading">${avatarMarkup(user,true)}<div><h2>${esc(user.nickname)}</h2><p class="muted">@${esc(user.username||user.nickname)}</p></div></div><input hidden type="file" id="avatar-file" accept="image/jpeg,image/png"><div class="inline">${!window.water.desktop&&user.role==='admin'?'<a class="secondary admin-entry" href="/admin.html">用户管理</a>':''}<button class="secondary" id="edit-nickname">修改昵称</button><button class="secondary" id="edit-username">修改用户名</button><button class="secondary" id="upload-avatar">更换头像</button><button class="secondary" id="logout">退出登录</button></div></div><div class="account-connections"><h3>关联账户</h3>${emailConnection(user)}<div id="github-auth"></div><div class="connection-row"><span class="connection-icon" aria-hidden="true">＊</span><div class="connection-identity"><strong>登录密码</strong><span>${user.hasPassword?'已设置':'未设置'}</span></div>${user.role!=='admin'?`<div class="connection-actions"><button class="secondary" id="edit-password">${user.hasPassword?'修改':'设置'}</button></div>`:''}</div></div>${user.role!=='admin'?'<div class="account-danger"><button class="text-button" id="delete-account">注销账户</button></div>':''}</section><div class="account-columns"><section class="card account-data"><h2>数据管理</h2><div class="setting-row"><label>云端数据</label><button class="primary" id="sync-now">立即同步</button></div><div id="migration-actions"></div><div class="setting-row"><label>导入备份</label><button class="secondary" id="migrate-file">选择文件</button></div><div class="setting-row"><label>导出账户数据</label><button class="secondary" id="account-export">导出 JSON</button></div><div class="account-metrics"><div><span>累计饮水</span><strong>${volume(total)}</strong></div><div><span>饮水记录</span><strong>${num(state.records.length)}<small> 条</small></strong></div><div><span>记录天数</span><strong>${num(recordDays)}<small> 天</small></strong></div><div><span>每日目标</span><strong>${volume(state.settings.goal)}</strong></div></div></section><section class="card account-trend"><h2>近一周饮水</h2>${chart(days(7))}</section></div></div>`;
}
function leaderboardPage(){
 return `<section class="card ranking-card"><div class="card-heading"><h2>饮水排行榜</h2><button class="text-button" id="ranking-refresh">刷新</button></div><div class="tabs ranking-tabs">${[['day','今日'],['week','本周'],['month','本月'],['year','今年']].map(([k,n])=>`<button data-ranking="${k}" class="${rankingPeriod===k?'active':''}">${n}</button>`).join('')}</div><div id="ranking-result" aria-live="polite"></div></section>`;
}
async function loadRanking(){
 const generation=++rankingGeneration;
 try{
  const result=await window.water.cloud('leaderboard',{period:rankingPeriod,page:rankingPage});
  if(page!=='leaderboard'||generation!==rankingGeneration)return;
  const pages=Math.max(1,Math.ceil(result.total/result.pageSize));
  $('ranking-result').innerHTML=`<div class="table-scroll"><table class="ranking-table"><thead><tr><th>排名</th><th>用户</th><th>饮水量</th></tr></thead><tbody>${result.items.map(r=>`<tr class="${r.userId===state.account?.user.id?'is-me':''}"><td>${r.rank}</td><td><div class="ranking-user">${avatarMarkup(r)}<span>${esc(r.nickname)}${r.userId===state.account?.user.id?' · 我':''}</span></div></td><td>${volume(r.amount)}</td></tr>`).join('')}</tbody></table></div><div class="ranking-pagination"><button class="secondary" id="ranking-prev" ${result.page<=1?'disabled':''}>上一页</button><span>${result.page} / ${pages}</span><button class="secondary" id="ranking-next" ${result.page>=pages?'disabled':''}>下一页</button></div>`;
  $('ranking-prev').onclick=()=>{rankingPage--;loadRanking();};$('ranking-next').onclick=()=>{rankingPage++;loadRanking();};
 }catch(e){if(page==='leaderboard'&&generation===rankingGeneration)$('ranking-result').textContent=e.message||String(e);}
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
  container.innerHTML=next.localRecords>0?`<div class="setting-row"><label>本机待同步记录</label><button class="secondary" id="migrate-local">${window.water.desktop?'迁移':'同步'} ${next.localRecords} 条记录</button></div>`:'';
  if($('migrate-local'))$('migrate-local').onclick=()=>run(async()=>{
   const button=$('migrate-local');button.disabled=true;
   try{await window.water.cloud('migrate_local');state=await window.water.getState();render();}finally{button.disabled=false;}
  });
 }catch(e){if(container.isConnected){container.textContent=e.message||String(e);const button=document.createElement('button');button.className='secondary';button.textContent='重试';button.onclick=checkMigration;container.append(button);}}
}
function bindCloudPage(){
 if(page==='leaderboard'){document.querySelectorAll('[data-ranking]').forEach(b=>b.onclick=()=>{rankingPeriod=b.dataset.ranking;rankingPage=1;render();});$('ranking-refresh').onclick=loadRanking;loadRanking();}
 if(page!=='account')return;
 bindAuth();
 if($('logout'))$('logout').onclick=()=>run(async()=>{state=await window.water.cloud('logout');render();});
 if($('sync-now'))$('sync-now').onclick=()=>run(async()=>{state=await window.water.cloud(window.water.desktop?'refresh':'sync');render();});
 if($('migrate-file'))$('migrate-file').onclick=()=>run(async()=>{if(await window.water.import()){state=await window.water.getState();render();}});
 if($('account-export'))$('account-export').onclick=()=>run(()=>window.water.export());
 if($('upload-avatar')){
  $('upload-avatar').onclick=()=>$('avatar-file').click();
  $('avatar-file').onchange=e=>run(async()=>{const file=e.target.files[0];if(!file)return;const button=$('upload-avatar');button.disabled=true;try{const image=await prepareAvatar(file);state=await window.water.cloud('avatar',{image});render();}finally{button.disabled=false;}});
 }
 bindAccountManagement();
 checkMigration();
}
let refreshingCloud=false;
setInterval(async()=>{
 if(!state?.account||document.hidden||refreshingCloud||page==='settings')return;
 refreshingCloud=true;
 try{await window.water.cloud('refresh');}catch{}finally{refreshingCloud=false;}
},30000);
