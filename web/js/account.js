let authMode="login";
let rankingPeriod='day', rankingPage=1, rankingGeneration=0;
function accountPage() {
  if(state.account){
    const {user,server}=state.account;
    return `<section class="card account-card"><span class="pill">已登录 · 云端保存</span><h2>${esc(user.nickname)}</h2><p>${esc(user.email)}</p><p class="muted">${esc(server)}</p><div class="inline"><button class="primary" id="sync-now">刷新云端数据</button><button class="secondary" id="logout">退出账户</button></div><p>记录会保存到当前账户。其他设备修改后可点击刷新，页面也会定时同步。</p>${window.water.desktop?`<p>${state.account.remembered?'已开启 30 天免登录，重启软件后会自动恢复。退出账户会清除免登录状态。':'本次登录未保存，重启软件后需要重新登录。'}</p>`:''}</section><section class="card account-card"><h2>迁移旧版数据</h2><p>支持原版 JSON 备份，保留记录日期与历史目标。同一条记录重复导入不会重复计数。</p><p>首次迁移到空账户会保留旧设置；已有云端数据时，同一天的目标以云端为准。</p><div class="inline">${window.water.desktop?`<button class="primary" id="migrate-local">迁移本机 ${state.localRecords} 条记录</button>`:''}<button class="secondary" id="migrate-file">导入 JSON 备份</button><button class="secondary" id="account-export">导出当前账户</button></div><p class="muted">迁移不会删除本机原文件。排行榜会展示你的昵称和各周期饮水总量。</p></section>`;
  }
  return authPage();
}
function leaderboardPage() {
  if(!state.account)return '<section class="card empty">登录后查看所有用户的饮水排行榜。<button class="primary" data-page="account">注册 / 登录</button></section>';
  return `<section class="card"><div class="card-heading"><h2>一起坚持，按需饮水</h2><button class="text-button" id="ranking-refresh">刷新</button></div><p class="muted">按北京时间统计自然日、周一至周日、自然月和自然年。所有用户均可查看，饮水量相同则并列排名。</p><div class="tabs ranking-tabs">${[['day','今日'],['week','本周'],['month','本月'],['year','今年']].map(([k,n])=>`<button data-ranking="${k}" class="${rankingPeriod===k?'active':''}">${n}</button>`).join('')}</div><div id="ranking-result" aria-live="polite">正在加载排行榜…</div></section>`;
}
async function loadRanking() {
  if(!state.account)return;
  const generation=++rankingGeneration;
  try {
    const result=await window.water.cloud('leaderboard',{period:rankingPeriod,page:rankingPage});
    if(page!=='leaderboard'||generation!==rankingGeneration)return;
    const pages=Math.max(1,Math.ceil(result.total/result.pageSize));
    $('ranking-result').innerHTML=`<p class="muted">${esc(result.from)} 至 ${esc(result.toExclusive)}（不含结束日） · ${num(result.total)} 位用户</p><div class="table-scroll"><table class="ranking-table"><thead><tr><th>排名</th><th>用户</th><th>饮水量</th></tr></thead><tbody>${result.items.map(r=>`<tr class="${r.userId===state.account.user.id?'is-me':''}"><td>${r.rank}</td><td>${esc(r.nickname)}${r.userId===state.account.user.id?' · 我':''}</td><td>${num(r.amount)} ml</td></tr>`).join('')}</tbody></table></div><div class="ranking-pagination"><button class="secondary" id="ranking-prev" ${result.page<=1?'disabled':''}>上一页</button><span>第 ${result.page} / ${pages} 页</span><button class="secondary" id="ranking-next" ${result.page>=pages?'disabled':''}>下一页</button></div>`;
    $('ranking-prev').onclick=()=>{rankingPage--;loadRanking();};$('ranking-next').onclick=()=>{rankingPage++;loadRanking();};
  }catch(e){if(page==='leaderboard'&&generation===rankingGeneration){$('ranking-result').textContent=e.message||String(e);}}
}
function bindCloudPage() {
  if(page==='leaderboard'&&state.account){
    document.querySelectorAll('[data-ranking]').forEach(b=>b.onclick=()=>{rankingPeriod=b.dataset.ranking;rankingPage=1;render();});
    $('ranking-refresh').onclick=loadRanking;loadRanking();
  }
  if(page!=='account')return;
  bindAuth();
  if($('logout'))$('logout').onclick=()=>run(async()=>{state=await window.water.cloud('logout');render();toast('已退出账户');});
  if($('sync-now'))$('sync-now').onclick=()=>run(async()=>{state=await window.water.cloud('refresh');render();toast('云端数据已刷新');});
  if($('migrate-file'))$('migrate-file').onclick=()=>run(async()=>{if(await window.water.import()){state=await window.water.getState();render();toast('备份已合并，重复记录已跳过');}});
  if($('account-export'))$('account-export').onclick=()=>run(async()=>{if(await window.water.export())toast('备份已导出');});
  if($('migrate-local'))$('migrate-local').onclick=()=>{
    const dialog=document.createElement('dialog');
    dialog.innerHTML=`<h2>确认迁移本机记录</h2><p>将 ${state.localRecords} 条记录合并到「${esc(state.account.user.nickname)}」。</p><p>本机原文件会保留，重复记录会自动跳过。</p><div class="dialog-actions"><button type="button" class="secondary" data-cancel>取消</button><button type="button" class="primary" data-confirm>开始迁移</button></div><p class="dialog-error" role="alert"></p>`;
    document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    dialog.querySelector('[data-confirm]').onclick=async e=>{
      e.target.disabled=true;
      try{const r=await window.water.cloud('migrate_local');state=await window.water.getState();dialog.close();render();toast(`迁移完成：新增 ${r.imported} 条，跳过 ${r.skipped} 条`);}
      catch(error){dialog.querySelector('[role=alert]').textContent=error.message||String(error);e.target.disabled=false;}
    };dialog.showModal();
  }
}
let refreshingCloud=false;
setInterval(async()=>{
  if(!state?.account||document.hidden||refreshingCloud)return;
  refreshingCloud=true;
  try{await window.water.cloud('refresh');}catch{}finally{refreshingCloud=false;}
},30000);
