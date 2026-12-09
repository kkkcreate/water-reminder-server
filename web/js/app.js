let state, page = 'today', period = 7, selectedDay = key(), month = new Date(new Date().getFullYear(), new Date().getMonth(), 1), toastTimer;
const $ = id => document.getElementById(id);
function key(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
const amount = day => state.records.filter(r => r.day === day).reduce((s,r) => s + r.amount, 0);
const goal = day => { const k = Object.keys(state.goals).filter(k => k <= day).sort().at(-1); return k ? state.goals[k] : null; };
const num = n => n.toLocaleString('zh-CN');
const esc = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function days(count) { return Array.from({length:count},(_,i)=>{ const d=new Date();d.setDate(d.getDate()-count+1+i);const day=key(d);return {day,amount:amount(day),goal:goal(day)}; }); }
function toast(message) { $('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3200); }
async function run(fn) { try { return await fn(); } catch(e) { toast(e.message||String(e)); } }
function records(day) {
  const list=state.records.filter(r=>r.day===day).sort((a,b)=>b.at.localeCompare(a.at));
  return list.length ? `<div class="record-list">${list.map(r=>`<div class="record"><span class="record-icon">♧</span><div><strong>喝了一杯水</strong><small>${key(new Date(r.at))===r.day ? new Date(r.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}) : '补记记录'}</small></div><span>${r.amount} ml</span><button class="delete" data-remove="${esc(r.id)}" title="删除此条记录" aria-label="删除 ${r.amount} ml 记录">×</button></div>`).join('')}</div>` : '<div class="empty"><span>♧</span>第一杯水，从现在开始<small>喝完后记一笔，让习惯看得见</small></div>';
}
function chart(data, large=false) {
  const width=680,height=large?250:210,left=42,right=15,top=20,bottom=32,plotW=width-left-right,plotH=height-top-bottom;
  const max=Math.max(1000,...data.map(d=>Math.max(d.amount,d.goal||0)))*1.15;
  const x=i=>left+(data.length===1?plotW/2:i*plotW/(data.length-1)),y=v=>top+plotH-v/max*plotH;
  const pts=data.map((d,i)=>`${x(i)},${y(d.amount)}`);
  const line=pts.join(' '),area=`${left},${top+plotH} ${line} ${width-right},${top+plotH}`;
  const grid=[0,.5,1].map(r=>`<line class="gridline" x1="${left}" x2="${width-right}" y1="${y(max*r)}" y2="${y(max*r)}"/><text x="0" y="${y(max*r)+3}">${Math.round(max*r)}</text>`).join('');
  const target=data.map((d,i)=>d.goal===null?'':`${i===0||data[i-1].goal===null?'M':'L'}${x(i)} ${y(d.goal)}`).join(' ');
  const step=Math.max(1,Math.ceil(data.length/8));
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="饮水量趋势，绿色为饮水量，虚线为目标，单位毫升"><text x="0" y="9">ml</text>${grid}<polygon class="area" points="${area}"/><path class="target" d="${target}"/><polyline class="line" points="${line}"/>${data.map((d,i)=>`<circle cx="${x(i)}" cy="${y(d.amount)}" r="${data.length>40?2:4}" fill="#5c9e7e" stroke="white" stroke-width="2"><title>${d.day}：${d.amount} ml / 目标 ${d.goal??'未设置'} ml</title></circle>${i%step===0||i===data.length-1?`<text text-anchor="middle" x="${x(i)}" y="${height-7}">${d.label||d.day.slice(5).replace('-','/')}</text>`:''}`).join('')}</svg><div class="legend"><span><i></i>实际饮水量</span><span><i class="goal-key"></i>目标饮水量</span></div>`;
}
function reminderText() {
  const r=state.runtime,s=state.settings;
  if (r.web) return '网页端用于记录与统计 · 系统置顶提醒请使用 Windows 客户端';
  if (!s.enabled) return '提醒已暂停';
  if (r.blocked) return '屏幕不可用 · 暂停提醒';
  if (r.met) return '今日已达标 · 明天继续提醒';
  if (!r.active) return `安静时间 · 提醒时段 ${s.start}–${s.end}`;
  return `下次提醒约在 ${new Date(r.due).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}（${Math.max(0,Math.ceil((r.due-Date.now())/1000))} 秒后）`;
}
function todayPage() {
  const a=amount(key()),g=goal(key()),p=Math.round(a/g*100),remaining=Math.max(0,g-a);
  return `<div class="top-grid"><section class="card progress-card"><div class="card-heading"><h2>今天，也要好好喝水</h2><span class="pill">${a>=g?'今日已达标 ✓':'慢慢来，持续就好'}</span></div><div class="progress-body"><div class="ring" style="--progress:${Math.min(100,p)}%"><div class="ring-inner"><span class="drop">◒</span><strong>${num(a)}</strong><small>/ ${g} ml 每日目标</small></div></div><div class="progress-copy"><strong>${p}<small>%</small></strong><p>已完成今日目标<br>${remaining?`再喝 ${num(remaining)} ml，今天就达标啦`:'目标完成，保持自己的节奏'}</p><button class="text-button" data-page="settings">调整每日目标 →</button></div></div></section><section class="card add-card"><h2>给身体补一点水</h2><p>刚刚喝了多少？轻点一下记下来。</p><div class="quick-buttons">${[450,500].map(n=>`<button data-add="${n}"><span>♧</span>${n} ml</button>`).join('')}</div><button class="primary wide" data-custom="${key()}">＋ 自定义饮水量</button></section></div><div class="reminder-strip"><span class="reminder-icon">◷</span><strong id="reminder-status">${reminderText()}</strong><span>· ${state.settings.placement==='center'?'屏幕居中':'右下角'}提醒 · 无声</span><button class="text-button" data-page="settings">提醒设置 →</button></div><div class="bottom-grid"><section class="card chart-card"><div class="card-heading"><h2>这一周的小坚持</h2><button class="text-button" data-page="stats">查看趋势 ↗</button></div><div class="subtitle">过去 7 天 · 每一杯都算数</div>${chart(days(7))}</section><section class="card"><div class="card-heading"><h2>今日记录 <span class="subtitle">${state.records.filter(r=>r.day===key()).length} 次</span></h2><button class="text-button" data-custom="${key()}">＋ 添加</button></div>${records(key())}</section></div>${state.runtime.recovered?'<div class="notice warning">数据文件异常，已从最近的自动备份恢复。原文件已保留在数据目录中。</div>':''}`;
}
function statsPage() {
  const data=days(period),tracked=data.filter(d=>d.goal!==null),sum=data.reduce((s,d)=>s+d.amount,0),met=tracked.filter(d=>d.amount>=d.goal).length;
  let plotted=data;
  if (period===365) {
    const groups=new Map();
    for (const d of data) { const k=d.day.slice(0,7);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(d); }
    plotted=[...groups].map(([k,list])=>({day:k,label:`${Number(k.slice(5))}月`,amount:list.reduce((s,d)=>s+d.amount,0),goal:list.some(d=>d.goal!==null)?list.reduce((s,d)=>s+(d.goal||0),0):null}));
  }
  return `<div class="stats-head"><div><h2>把习惯，变成看得见的变化</h2><div class="subtitle">${data[0].day} — ${key()}${period===365?' · 图表按自然月汇总，首尾月仅计算范围内日期':''}</div></div><div class="tabs">${[[7,'近一周'],[30,'近一月'],[365,'近一年']].map(([n,t])=>`<button data-period="${n}" class="${period===n?'active':''}">${t}</button>`).join('')}</div></div><div class="metrics">${[['累计饮水',num(sum),'ml'],['日均饮水',num(tracked.length?Math.round(sum/tracked.length):0),'ml · 从开始记录日起计算'],['达标天数',met,'天'],['目标达成率',`${tracked.length?Math.round(met/tracked.length*100):0}%`,`${tracked.length} 个有目标的日期，含今天`]].map(([label,value,unit])=>`<section class="card metric"><label>${label}</label><strong>${value}</strong><small>${unit}</small></section>`).join('')}</div><section class="card stats-chart"><div class="card-heading"><h2>${period===365?'月度饮水趋势':'每日饮水趋势'}</h2><span class="subtitle">将鼠标移至数据点查看数值</span></div>${chart(plotted,true)}</section><section class="card"><h2>每日明细</h2><div class="table-scroll"><table class="day-table"><thead><tr><th>日期</th><th>饮水量</th><th>当日目标</th><th>完成情况</th></tr></thead><tbody>${data.slice().reverse().map(d=>`<tr><td>${d.day}</td><td>${num(d.amount)} ml</td><td>${d.goal===null?'—':`${d.goal} ml`}</td><td>${d.goal===null?'未开始记录':d.amount>=d.goal?'✓ 已达标':`${Math.round(d.amount/d.goal*100)}% · 未达标`}</td></tr>`).join('')}</tbody></table></div></section>`;
}
function calendarPage() {
  const first=(month.getDay()+6)%7,count=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const a=amount(selectedDay),g=goal(selectedDay),future=selectedDay>key();
  return `<div class="calendar-layout"><section class="card"><div class="card-heading"><h2>${month.getFullYear()} 年 ${month.getMonth()+1} 月</h2><div class="month-controls"><button class="text-button" data-month="today">回到今天</button><button class="icon-button" data-month="-1" aria-label="上个月">‹</button><button class="icon-button" data-month="1" aria-label="下个月">›</button></div></div><div class="calendar">${['一','二','三','四','五','六','日'].map(d=>`<div class="weekday">${d}</div>`).join('')}${'<div></div>'.repeat(first)}${Array.from({length:count},(_,i)=>{const day=key(new Date(month.getFullYear(),month.getMonth(),i+1)),a=amount(day),g=goal(day),f=day>key(),met=g!==null&&a>=g;return `<button class="day ${day===selectedDay?'selected':''} ${day===key()?'today':''} ${met?'met':''} ${f?'future':''}" data-day="${day}" aria-label="${day}，${a} 毫升，目标 ${g??'未设置'}，${met?'达标':'未达标'}"><span class="day-number">${i+1}</span>${met?'<span class="check">✓</span>':''}<strong>${f?'—':`${a} ml`}</strong><small>${f?'待记录':g===null?'未开始':`目标 ${g}`}</small></button>`;}).join('')}</div><div class="legend"><span><i></i>浅绿底色表示已达标</span><span>点击日期查看记录或补记</span></div></section><section class="card calendar-detail"><h2>${selectedDay.replaceAll('-',' / ')}</h2><div class="subtitle">${selectedDay===key()?'今天的每一小口':'这一天的饮水记录'}</div><div class="detail-amount">${a}<span class="muted"> ml</span></div><p class="muted">目标 ${g??'未设置'}${g?' ml':''}</p><span class="status-tag">${future?'未来日期':g===null?'未开始记录':a>=g?'✓ 目标已达成':'尚未达标'}</span>${records(selectedDay)}<button class="primary wide" data-custom="${selectedDay}" ${future?'disabled':''}>＋ ${selectedDay===key()?'添加记录':'补记饮水'}</button></section></div>`;
}
function settingsPage() {
  const s=state.settings;
  return `<form id="settings-form" class="settings-wrap"><section class="card setting-card"><h2>饮水目标</h2><div class="setting-row"><div><label for="goal">每日目标</label><p>根据自己的需要调整。修改对今天及之后生效，历史目标保留。</p></div><div class="input-unit"><input id="goal" name="goal" type="number" min="100" max="10000" step="1" value="${s.goal}" required>ml / 天</div></div></section><section class="card setting-card"><h2>提醒偏好</h2><div class="setting-row"><div><label for="enabled">定时提醒</label><p>每次记录饮水后，重新开始计算提醒间隔。</p></div><input id="enabled" name="enabled" type="checkbox" ${s.enabled?'checked':''}></div><div class="setting-row"><div><label for="interval">提醒间隔</label><p>让补水自然地融入你的日常节奏。</p></div><div class="input-unit"><input id="interval" name="interval" type="number" min="1" max="240" value="${s.interval}" required>分钟</div></div><div class="setting-row"><div><label for="start">提醒时段</label><p>时段外保持安静；支持跨午夜，相同时间代表全天。</p></div><div class="inline"><input id="start" name="start" type="time" value="${s.start}" required><span class="muted">至</span><input aria-label="结束时间" name="end" type="time" value="${s.end}" required></div></div><div class="setting-row"><div><label for="placement">提醒位置</label><p>无声提醒主动弹到最上层，持续显示直到你处理。</p></div><div class="inline"><select id="placement" name="placement"><option value="center" ${s.placement==='center'?'selected':''}>屏幕中间（默认）</option><option value="corner" ${s.placement==='corner'?'selected':''}>右下角弹窗</option></select><button type="button" class="secondary" id="preview">预览</button></div></div><div class="setting-row"><div><label for="stopAtGoal">达标后暂停当日提醒</label><p>新的一天会自动恢复。</p></div><input id="stopAtGoal" name="stopAtGoal" type="checkbox" ${s.stopAtGoal?'checked':''}></div></section><section class="card setting-card"><h2>系统与数据</h2><div class="setting-row"><div><label for="autoStart">开机启动</label><p>${state.runtime.packaged?'登录 Windows 后在托盘静默运行。':'安装版支持此选项；开发模式下不可启用。'}</p></div><input id="autoStart" name="autoStart" type="checkbox" ${s.autoStart?'checked':''} ${state.runtime.packaged?'':'disabled'}></div><div class="setting-row"><div><label>数据备份</label><p>${state.account?'当前使用云端账户，导入会合并记录并去重。':'本地模式：可导出 JSON 备份并在需要时恢复。'}</p></div><div class="inline"><button type="button" class="secondary" id="export">导出备份</button><button type="button" class="secondary" id="import">恢复备份</button></div></div><div class="notice ${state.runtime.displayMonitor==='unavailable'?'warning':''}">息屏、锁屏、休眠时暂停提醒，恢复后重新计时，不补弹过期提醒。<br>显示状态监听：${state.runtime.displayMonitor==='ready'?'已连接 Windows':state.runtime.displayMonitor==='starting'?'正在连接…':'部分 Windows 电源监听不可用，请重启软件'} · 主窗口关闭后继续在托盘运行，可在托盘菜单彻底退出。</div></section><div class="settings-actions"><span class="muted">调整完成后，点击保存使设置生效。</span><button class="primary" type="submit">保存设置</button></div></form>`;
}
function render() {
  const titles={account:['账户与同步','登录账户，记录每一杯水。'],leaderboard:['饮水排行榜','一起养成习惯，按照自身需要饮水。'],today:['今日饮水','不必一口气完成，小口慢饮就很好。'],stats:['饮水趋势','回看每一天，发现坚持带来的变化。'],calendar:['饮水日历','把认真照顾自己的日子，一一记下来。'],settings:['偏好设置','找到最适合你的补水节奏。']};
  $('page-title').textContent=titles[page][0];$('page-subtitle').textContent=titles[page][1];
  $('header-date').textContent=new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  $('content').innerHTML=({today:todayPage,stats:statsPage,calendar:calendarPage,settings:settingsPage,account:accountPage,leaderboard:leaderboardPage})[page]();
  $('storage-badge').textContent=state.account?'云端账户 · '+state.account.user.nickname:window.water.desktop?'数据保存在此设备':'未登录';
  document.querySelector('footer span').textContent=window.water.desktop?'关闭窗口后，轻饮会在系统托盘继续提醒':'网页端不提供系统置顶提醒，请使用 Windows 客户端';
  bindCloudPage();
  if(page==='settings'){
    if(!window.water.desktop){$('preview').disabled=true;const notice=document.querySelector('.setting-card .notice');if(notice)notice.textContent='网页用于记录与统计；以上提醒偏好会在 Windows 客户端登录后生效，网页不提供系统置顶提醒。';}
    $('settings-form').onsubmit=e=>{e.preventDefault();run(async()=>{const f=new FormData(e.target);state=await window.water.saveSettings({goal:Number(f.get('goal')),interval:Number(f.get('interval')),enabled:f.has('enabled'),start:f.get('start'),end:f.get('end'),placement:f.get('placement'),stopAtGoal:f.has('stopAtGoal'),autoStart:state.runtime.packaged?f.has('autoStart'):state.settings.autoStart});render();toast('设置已保存');});};
    $('preview').onclick=()=>run(()=>window.water.preview($('placement').value));
    $('export').onclick=()=>run(async()=>{if(await window.water.export())toast('备份已导出');});
    $('import').onclick=()=>run(async()=>{if(await window.water.import()){state=await window.water.getState();render();toast('备份已恢复');}});
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.page){page=b.dataset.page;render();}
  if(b.dataset.add)run(async()=>{state=await window.water.add(Number(b.dataset.add));render();toast(`已记录 ${b.dataset.add} ml，做得不错`);});
  if(b.dataset.custom){$('record-date').value=b.dataset.custom;$('record-date').max=key();$('record-amount').value=450;$('add-dialog').showModal();$('record-amount').focus();$('record-amount').select();}
  if(b.dataset.remove)run(async()=>{state=await window.water.remove(b.dataset.remove);render();toast('记录已删除');});
  if(b.dataset.period){period=Number(b.dataset.period);render();}
  if(b.dataset.day){selectedDay=b.dataset.day;render();}
  if(b.dataset.month){if(b.dataset.month==='today'){month=new Date(new Date().getFullYear(),new Date().getMonth(),1);selectedDay=key();}else month.setMonth(month.getMonth()+Number(b.dataset.month));render();}
});
$('cancel-add').onclick=()=>$('add-dialog').close();
$('add-form').onsubmit=e=>{e.preventDefault();run(async()=>{state=await window.water.add(Number($('record-amount').value),$('record-date').value);$('add-dialog').close();render();toast('饮水记录已保存');});};
let lastDay=key();
window.water.subscribe(next=>{
  const changed=state && (JSON.stringify(next.records)!==JSON.stringify(state.records)||JSON.stringify(next.settings)!==JSON.stringify(state.settings)||JSON.stringify(next.account)!==JSON.stringify(state.account)||lastDay!==key());
  state=next;lastDay=key();if(changed&&page!=='settings')render();else if($('reminder-status'))$('reminder-status').textContent=reminderText();
});
run(async()=>{state=await window.water.getState();if((!window.water.desktop&&!state.account)||state.runtime.authNotice)page='account';render();});
