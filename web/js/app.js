let state, page = pageFromUrl(), period = 7, selectedDay = key(), month = new Date(new Date().getFullYear(), new Date().getMonth(), 1), toastTimer;
const $ = id => document.getElementById(id);
function pageFromUrl(){
 if(window.__TAURI__)return 'today';
 const query=new URLSearchParams(location.search),name=query.get('page');
 if(['today','stats','calendar','leaderboard','account','sync','settings','download'].includes(name))return name;
 return query.has('account')?'account':query.has('download')?'download':'today';
}
function syncPageUrl(replace=false){
 if(window.water.desktop)return;
 const url=new URL(location.href);url.searchParams.delete('account');url.searchParams.delete('download');url.searchParams.set('page',page);url.hash='';
 if(page==='account'&&authMode!=='login')url.searchParams.set('auth',authMode);else url.searchParams.delete('auth');
 url.searchParams.delete('section');
 if(url.href!==location.href)history[replace?'replaceState':'pushState'](null,'',url);
}
function navigatePage(next){page=next;syncPageUrl();render();}
if(!window.__TAURI__)window.addEventListener('popstate',()=>{page=pageFromUrl();const mode=new URLSearchParams(location.search).get('auth');authMode=['register','reset_password'].includes(mode)?mode:'login';if(state)render();});

function key(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
const amount = day => state.records.filter(r => r.day === day).reduce((s,r) => s + r.amount, 0);
const goal = day => { const k = Object.keys(state.goals).filter(k => k <= day).sort().at(-1); return k ? state.goals[k] : null; };
const num = n => n.toLocaleString('zh-CN');
const esc = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function days(count) { return Array.from({length:count},(_,i)=>{ const d=new Date();d.setDate(d.getDate()-count+1+i);const day=key(d);return {day,amount:amount(day),goal:goal(day)}; }); }
function toast(message) { $('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3200); }
async function run(fn) { try { return await fn(); } catch(e) { toast(e.message||String(e)); } }
function uiIcon(name){
  const paths={
    sliders:'<path d="M3 6h10m4 0h4M3 12h3m4 0h11M3 18h10m4 0h4"/><circle cx="15" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="15" cy="18" r="2"/>',
    close:'<path d="M5 5l14 14M19 5 5 19"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
    trend:'<path d="m4 17 6-6 4 4 6-9m-6 0h6v6"/>',
    bell:'<path d="M6 10a6 6 0 1 1 12 0c0 3 1 5 2 7H4c1-2 2-4 2-7Zm4 10q2 2 4 0M12 2v2"/>',
    edit:'<path d="m14.5 5.5 4 4M4 20l5-1L20 8q1-1 0-2l-2-2q-1-1-2 0L5 15Z"/>',
    drop:'<path d="M12 2C10 6 4.5 10.7 4.5 15a7.5 7.5 0 0 0 15 0C19.5 10.7 14 6 12 2Z" fill="currentColor" stroke="none"/><path d="M8.5 15a4 4 0 0 0 2.4 3.2" stroke="white"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    refresh:'<path d="M20 10a8 8 0 0 0-14-3L4 9m0-5v5h5m-5 5a8 8 0 0 0 14 3l2-2m0 5v-5h-5"/>',
    glass:'<path d="M5.5 11q3-2 6.5 0t6.5 0L17 20H7Z" fill="currentColor" opacity=".2" stroke="none"/><path d="M4 3h16l-2.4 17a1.5 1.5 0 0 1-1.5 1.2H7.9A1.5 1.5 0 0 1 6.4 20ZM5.2 11q3-2 6.8 0t6.8 0"/>',
    bottle:'<path d="M7 12q2-2 5 0t5 0v9H7Z" fill="currentColor" opacity=".2" stroke="none"/><path d="M9 2h6v4H9Zm0 4L6 9v11q0 2 2 2h8q2 0 2-2V9l-3-3M6 12q3-2 6 0t6 0"/>'
  };
  return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
function recordTime(record){
  const at=new Date(record.at);
  return key(at)===record.day?at.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'补记记录';
}
function records(day) {
  const list=state.records.filter(r=>r.day===day).sort((a,b)=>b.at.localeCompare(a.at));
  if(!list.length)return '<div class="empty">暂无记录</div>';
  return `<div class="record-list">${list.map(r=>{
    const time=recordTime(r);
    return `<div class="record">
      <span class="record-icon">${uiIcon('glass')}</span>
      <div class="record-body">
        <strong>喝了一杯水</strong>
        <small><span class="record-amount">${r.amount} ml</span> ${time}</small>
      </div>
      <button type="button" class="delete" data-remove="${esc(r.id)}" title="删除此条记录" aria-label="删除 ${r.amount} ml 记录">${uiIcon('close')}</button>
    </div>`;
  }).join('')}</div>`;
}
function chart(data, {large=false,monthly=false}={}) {
  const width=680,height=large?262:224,left=73,right=32,top=35,bottom=35,plotW=width-left-right,plotH=height-top-bottom;
  // 首次设置前仅延伸每日参考线，不回填历史目标或月度合计。
  const reference=monthly?null:(data.find(d=>d.goal!=null)?.goal??state.settings.goal);
  const targets=data.map(d=>d.goal??reference);
  const max=Math.max(1000,...data.map(d=>d.amount),...targets)*1.15;
  const x=i=>left+(data.length===1?plotW/2:i*plotW/(data.length-1)),y=v=>top+plotH-v/max*plotH;
  const pts=data.map((d,i)=>`${x(i)},${y(d.amount)}`);
  const line=pts.join(' '),area=`${left},${top+plotH} ${line} ${width-right},${top+plotH}`;
  const grid=[0,.5,1].map(r=>`<line class="gridline" x1="${left}" x2="${width-right}" y1="${y(max*r)}" y2="${y(max*r)}"/><text x="0" y="${y(max*r)+3}">${Math.round(max*r)}</text>`).join('');
  const target=targets.map((value,i)=>value===null?'':`${i===0||targets[i-1]===null?'M':'L'}${x(i)} ${y(value)}`).join(' ');
  const step=Math.max(1,Math.ceil(data.length/8));
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="饮水量趋势，绿色为饮水量，虚线为目标，单位毫升"><text x="0" y="12">ml</text>${grid}<polygon class="area" points="${area}"/><path class="target" d="${target}"/><polyline class="line" points="${line}"/>${data.map((d,i)=>`<circle cx="${x(i)}" cy="${y(d.amount)}" r="${data.length>40?2:4}" fill="#5c9e7e" stroke="white" stroke-width="2"><title>${d.day}：${d.amount} ml / 目标 ${d.goal??'未设置'} ml</title></circle>${i===data.length-1||(i%step===0&&data.length-1-i>=step*.65)?`<text text-anchor="middle" x="${x(i)}" y="${height-7}">${d.label||d.day.slice(5).replace('-','/')}</text>`:''}`).join('')}</svg><div class="legend"><span><i></i>实际饮水量</span><span><i class="goal-key"></i>目标饮水量</span></div>`;
}
function reminderText() {
  const r=state.runtime,s=state.settings;
  if(r.web)return window.water.notifications.status();
  if(!s.enabled)return '提醒已暂停';
  if(r.blocked)return '提醒已暂停';
  if(r.met)return '今日已达标';
  if(!r.active)return '非提醒时段';
  const seconds=Math.max(0,Math.ceil((r.due-Date.now())/1000));
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60,rest=seconds%60;
  return '下次提醒 '+(hours?`${hours}小时${String(minutes).padStart(2,'0')}分${String(rest).padStart(2,'0')}秒`:minutes?`${minutes}分${String(rest).padStart(2,'0')}秒`:`${rest}秒`);
}
function todayPage() {
  const a=amount(key()),g=goal(key())??state.settings.goal,p=Math.round(a/g*100),remaining=Math.max(0,g-a);
  return `<div class="top-grid"><section class="card progress-card"><div class="card-heading"><h2>今日进度</h2><span class="pill">${a>=g?'今日已达标 ✓':'进行中'}</span></div><div class="progress-body"><div class="ring" style="--progress:${Math.min(100,p)}%"><div class="ring-inner"><span class="drop">${uiIcon('drop')}</span><strong>${num(a)}</strong><small>目标 ${num(g)} ml</small></div></div><div class="progress-copy"><strong>${p}<small>%</small></strong><p>${remaining?`剩余 ${num(remaining)} ml`:'已达标'}</p><button class="text-button" data-page="settings">调整每日目标${uiIcon('arrow')}</button></div></div></section><section class="card add-card"><div class="card-heading"><h2>添加饮水</h2><button class="text-button" data-page="settings">${uiIcon('edit')}编辑快捷饮水量</button></div><div class="quick-buttons">${(state.settings.quickAmounts||[450,500]).map((n,i)=>`<button data-add="${n}">${uiIcon(i?'bottle':'glass')}<span>${n} <small>ml</small></span>${uiIcon('plus')}</button>`).join('')}</div><button class="secondary wide" data-custom="${key()}">${uiIcon('plus')}自定义饮水量</button></section></div><div class="reminder-strip"><span class="reminder-icon">${uiIcon('bell')}</span><strong id="reminder-status">${reminderText()}</strong><button class="text-button" data-page="settings">提醒设置${uiIcon('arrow')}</button></div><div class="bottom-grid"><section class="card chart-card"><div class="card-heading"><h2>近一周饮水</h2><button class="text-button" data-page="stats">查看趋势${uiIcon('trend')}</button></div><div class="subtitle">过去 7 天</div>${chart(days(7))}</section><section class="card"><div class="card-heading"><h2>今日记录 <span class="subtitle">${state.records.filter(r=>r.day===key()).length} 次</span></h2><button class="text-button" data-custom="${key()}">${uiIcon('plus')}添加</button></div>${records(key())}</section></div>`;
}
let detailPage=1;
function bindDailyDetails(data) {
  const pageSize=10, pageCount=Math.ceil(data.length/pageSize);
  const card=$('daily-details'),body=card.querySelector('tbody');
  function showPage(n) {
    detailPage=n;
    const end=data.length-(n-1)*pageSize;
    const rows=data.slice(Math.max(0,end-pageSize),end).reverse();
    body.innerHTML=rows.map(d=>`<tr><td><time datetime="${d.day}"><span>${d.day.slice(0,5)}</span>${d.day.slice(5)}</time></td><td>${num(d.amount)} ml</td><td>${d.goal===null?'—':`${d.goal} ml`}</td><td>${d.goal===null?'未开始记录':d.amount>=d.goal?'✓ 已达标':`${Math.round(d.amount/d.goal*100)}% · 未达标`}</td></tr>`).join('');
    if(pageCount>1){
      $('detail-prev').disabled=n===1;
      $('detail-next').disabled=n===pageCount;
      $('detail-page').value=String(n);
    }
  }
  if(pageCount>1){
    const options=Array.from({length:pageCount},(_,i)=>`<option value="${i+1}">第 ${i+1} / ${pageCount} 页</option>`).join('');
    card.insertAdjacentHTML('beforeend',`<div class="detail-pagination" role="group" aria-label="每日明细分页">
      <button type="button" class="secondary" id="detail-prev">上一页</button>
      <select id="detail-page" aria-label="每日明细页码">${options}</select>
      <button type="button" class="secondary" id="detail-next">下一页</button>
    </div>`);
    const turnTo=n=>{
      showPage(n);
      if(card.getBoundingClientRect().top<0)card.scrollIntoView({block:'start'});
    };
    $('detail-prev').onclick=()=>turnTo(detailPage-1);
    $('detail-next').onclick=()=>turnTo(detailPage+1);
    $('detail-page').onchange=e=>turnTo(Number(e.target.value));
  }
  showPage(detailPage);
}
function statsPage(data) {
  const tracked=data.filter(d=>d.goal!==null),sum=data.reduce((s,d)=>s+d.amount,0),met=tracked.filter(d=>d.amount>=d.goal).length;
  let plotted=data;
  if (period===365) {
    const groups=new Map();
    for (const d of data) { const k=d.day.slice(0,7);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(d); }
    plotted=[...groups].map(([k,list])=>({day:k,label:`${Number(k.slice(5))}月`,amount:list.reduce((s,d)=>s+d.amount,0),goal:list.some(d=>d.goal!==null)?list.reduce((s,d)=>s+(d.goal||0),0):null}));
  }
  return `<div class="stats-head"><div><h2>饮水统计</h2><div class="subtitle">${data[0].day} — ${key()}</div></div><div class="tabs">${[[7,'近一周'],[30,'近一月'],[365,'近一年']].map(([n,t])=>`<button data-period="${n}" class="${period===n?'active':''}">${t}</button>`).join('')}</div></div><div class="metrics">${[['累计饮水',...volume(sum).split(' ')],['日均饮水',...volume(tracked.length?Math.round(sum/tracked.length):0).split(' ')],['达标天数',met,'天'],['目标达成率',`${tracked.length?Math.round(met/tracked.length*100):0}%`,'']].map(([label,value,unit])=>`<section class="card metric"><label>${label}</label><strong>${value}${unit?`<small>${unit}</small>`:''}</strong></section>`).join('')}</div><section class="card stats-chart"><div class="card-heading"><h2>${period===365?'月度饮水趋势':'每日饮水趋势'}</h2></div>${chart(plotted,{large:true,monthly:period===365})}</section><section id="daily-details" class="card"><h2>每日明细</h2><div class="table-scroll"><table class="day-table"><thead><tr><th>日期</th><th>饮水量</th><th>当日目标</th><th>完成情况</th></tr></thead><tbody></tbody></table></div></section>`;
}
function calendarPage() {
  const first=(month.getDay()+6)%7,count=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const a=amount(selectedDay),g=goal(selectedDay),future=selectedDay>key();
  return `<div class="calendar-layout"><section class="card"><div class="card-heading"><h2>${month.getFullYear()} 年 ${month.getMonth()+1} 月</h2><div class="month-controls"><button class="text-button" data-month="today">回到今天</button><button class="icon-button" data-month="-1" aria-label="上个月">‹</button><button class="icon-button" data-month="1" aria-label="下个月">›</button></div></div><div class="calendar">${['一','二','三','四','五','六','日'].map(d=>`<div class="weekday">${d}</div>`).join('')}${'<div></div>'.repeat(first)}${Array.from({length:count},(_,i)=>{const day=key(new Date(month.getFullYear(),month.getMonth(),i+1)),a=amount(day),g=goal(day),f=day>key(),met=g!==null&&a>=g;return `<button class="day ${day===selectedDay?'selected':''} ${day===key()?'today':''} ${met?'met':''} ${f?'future':''}" data-day="${day}" aria-label="${day}，${a} 毫升，目标 ${g??'未设置'}，${met?'达标':'未达标'}"><span class="day-number">${i+1}</span>${met?'<span class="check">✓</span>':''}<strong>${f?'—':`${a}<span> ml</span>`}</strong><small>${f?'待记录':g===null?'未开始':`目标 ${g}`}</small></button>`;}).join('')}</div><div class="legend"><span><i></i>已达标</span><span class="calendar-unit">单位 ml</span></div></section><section class="card calendar-detail"><h2>${selectedDay.replaceAll('-',' / ')}</h2><div class="subtitle">饮水记录</div><div class="detail-amount">${a}<span class="muted"> ml</span></div><p class="muted">目标 ${g??'未设置'}${g?' ml':''}</p><span class="status-tag">${future?'未来日期':g===null?'未开始记录':a>=g?'✓ 目标已达成':'尚未达标'}</span>${records(selectedDay)}<button class="primary wide" data-custom="${selectedDay}" ${future?'disabled':''}>${uiIcon('plus')}${selectedDay===key()?'添加记录':'补记饮水'}</button></section></div>`;
}
function settingsPage() {
 const s=state.settings,q=s.quickAmounts||[450,500];
 const mac=window.water.desktop&&downloadPlatform()==='macos';
 const startupLabel=mac?'登录时启动':'开机启动',hideLabel=mac?'隐藏到菜单栏':'最小化到托盘';
 const row=(label,control,description='')=>`<div class="setting-row"><div class="setting-name">${label}${description?`<small>${description}</small>`:''}</div>${control}</div>`;
 const ballSettings=window.water.desktop?
  row('显示桌面悬浮球','<input aria-label="显示桌面悬浮球" data-floating-ball type="checkbox" disabled>') +
  row('双击悬浮球加水量','<label class="input-unit"><input aria-label="双击悬浮球加水量" data-floating-ball-amount type="number" min="1" max="5000" step="1" value="200" required disabled>ml</label>')+
  row('悬浮球角色','<select aria-label="悬浮球角色" data-ball-character disabled><option value="miaomiao">猫娘喵喵</option><option value="kurapika">酷拉皮卡</option></select>','双击角色查看今日饮水进度')+
  row('酷拉皮卡日语配音','<input aria-label="酷拉皮卡日语配音" type="checkbox" data-ball-voice disabled>','在本机播放合成语音，关闭后仍显示中文气泡'):'';
 return '<form id="settings-form" class="settings-wrap">'+
 '<section class="card setting-card"><h2>'+uiIcon('drop')+'饮水设置</h2>'+row('每日目标','<label class="input-unit"><input aria-label="每日目标" name="goal" type="number" min="100" max="10000" value="'+s.goal+'" required>ml</label>')+
 row('快捷饮水量','<div class="inline paired-amounts">'+q.map((n,i)=>'<label class="input-unit"><input aria-label="快捷饮水量 '+(i+1)+'" name="quick'+i+'" type="number" min="1" max="5000" value="'+n+'" required>ml</label>').join('')+'</div>','首页快捷添加的两种容量')+'</section>'+
 '<section class="card setting-card"><h2>'+uiIcon('bell')+'提醒设置</h2>'+row('定时提醒','<input aria-label="定时提醒" name="enabled" type="checkbox" '+(s.enabled?'checked':'')+'>')+
 row('提醒间隔','<label class="input-unit"><input aria-label="提醒间隔" name="interval" type="number" min="1" max="240" value="'+s.interval+'" required>分钟</label>')+
 row('提醒时段','<div class="inline time-range"><input aria-label="开始时间" name="start" type="time" value="'+s.start+'" required><span>至</span><input aria-label="结束时间" name="end" type="time" value="'+s.end+'" required></div>')+
 (window.water.desktop?row('提醒位置','<div class="inline reminder-placement"><select aria-label="提醒位置" id="placement" name="placement"><option value="center" '+(s.placement==='center'?'selected':'')+'>屏幕中间</option><option value="corner" '+(s.placement==='corner'?'selected':'')+'>右下角</option></select>'+(window.water.desktop?'<button type="button" class="secondary" id="preview">预览</button>':'')+'</div>'):row('浏览器通知',window.water.notifications.controls()))+
 row('达标后暂停提醒','<input aria-label="达标后暂停提醒" name="stopAtGoal" type="checkbox" '+(s.stopAtGoal?'checked':'')+'>')+'</section>'+
 '<section class="card setting-card"><h2>'+uiIcon('sliders')+'应用设置</h2>'+(window.water.desktop?ballSettings+row('自动更新','<input aria-label="自动更新" data-auto-update type="checkbox">')+row(startupLabel,'<input aria-label="'+startupLabel+'" name="autoStart" type="checkbox" '+(s.autoStart?'checked':'')+'>')+row('关闭窗口时','<select aria-label="关闭窗口时" name="closeAction"><option value="tray" '+(s.closeAction!=='exit'?'selected':'')+'>'+hideLabel+'</option><option value="exit" '+(s.closeAction==='exit'?'selected':'')+'>直接退出</option></select>'):'')+
 row('数据备份','<div class="inline backup-actions"><button type="button" class="secondary" id="export">导出备份</button><button type="button" class="secondary" id="import">导入备份</button></div>')+'</section></form>';
}
let settingsSaveQueue=Promise.resolve();
function bindSettings() {
 const form=$('settings-form');
 form.onsubmit=e=>e.preventDefault();
 let saveTimer,lastValue='';
 const save=()=>{
  if(!form.reportValidity())return;
  const f=new FormData(form);
  const value={...state.settings,goal:Number(f.get('goal')),interval:Number(f.get('interval')),enabled:f.has('enabled'),start:f.get('start'),end:f.get('end'),placement:f.get('placement')||state.settings.placement,stopAtGoal:f.has('stopAtGoal'),autoStart:window.water.desktop?f.has('autoStart'):false,closeAction:f.get('closeAction')||state.settings.closeAction||'tray',quickAmounts:[Number(f.get('quick0')),Number(f.get('quick1'))]};
  const signature=JSON.stringify(value);if(signature===lastValue)return;lastValue=signature;
  settingsSaveQueue=settingsSaveQueue.then(async()=>{try{state=await window.water.saveSettings(value);}catch(e){lastValue='';toast(e.message||String(e));}});
 };
 const ballFields='[data-floating-ball],[data-floating-ball-amount],[data-ball-character],[data-ball-voice]';
 form.onchange=e=>{if(e.target.matches(ballFields))return;clearTimeout(saveTimer);save();};
 form.oninput=e=>{if(e.target.matches(ballFields))return;clearTimeout(saveTimer);saveTimer=setTimeout(()=>{if(form.checkValidity())save();},400);};
 const floatingBall=form.querySelector('[data-floating-ball]');
 if(floatingBall&&window.water.floatingBallStatus){
  window.water.floatingBallStatus().then(enabled=>{floatingBall.checked=enabled;floatingBall.disabled=false;}).catch(e=>toast(e.message||String(e)));
  floatingBall.onchange=async()=>{
   const enabled=floatingBall.checked;floatingBall.disabled=true;
   try{await window.water.setFloatingBall(enabled);}catch(e){floatingBall.checked=!enabled;toast(e.message||String(e));}
   finally{floatingBall.disabled=false;}
  };
 }
 const ballAmount=form.querySelector('[data-floating-ball-amount]');
 if(ballAmount&&window.water.floatingBallAmount){
  let savedAmount,timer;
  window.water.floatingBallAmount().then(amount=>{savedAmount=amount;ballAmount.value=amount;ballAmount.disabled=false;}).catch(e=>toast(e.message||String(e)));
  const saveAmount=async()=>{
   clearTimeout(timer);
   if(ballAmount.disabled||!ballAmount.reportValidity())return;
   const amount=Number(ballAmount.value);if(amount===savedAmount)return;
   ballAmount.disabled=true;
   try{await window.water.setFloatingBallAmount(amount);savedAmount=amount;}
   catch(e){ballAmount.value=savedAmount;toast(e.message||String(e));}
   finally{ballAmount.disabled=false;}
  };
  ballAmount.onchange=saveAmount;
  ballAmount.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(ballAmount.checkValidity())saveAmount();},400);};
 }
 const character=form.querySelector('[data-ball-character]'),voice=form.querySelector('[data-ball-voice]');
 if(character){
  const voiceRow=voice.closest('.setting-row');
  voiceRow.hidden=true;
  let saved;
  const renderCompanion=value=>{
   saved=value;
   character.value=value.character;
   voice.checked=value.voice;
   voiceRow.hidden=value.character!=='kurapika';
   character.disabled=voice.disabled=false;
  };
  window.water.floatingBallCompanion?.().then(renderCompanion).catch(e=>toast(e.message||String(e)));
  character.onchange=voice.onchange=async()=>{
   const next={character:character.value,voice:voice.checked};
   character.disabled=voice.disabled=true;
   try{await window.water.setFloatingBallCompanion(next);renderCompanion(next);}
   catch(e){renderCompanion(saved);toast(e.message||String(e));}
  };
 }
 window.water.notifications?.bind();
 if($('preview'))$('preview').onclick=()=>run(()=>window.water.preview($('placement').value));
 $('export').onclick=()=>run(()=>window.water.export());
 $('import').onclick=()=>run(async()=>{if(await window.water.import()){state=await window.water.getState();render();}});
}
function render() {
  const titles={download:[window.water.desktop?'软件更新':'软件下载',''],account:['用户设置','管理个人资料与登录方式。'],sync:['数据同步','管理云端数据与本机备份。'],leaderboard:['饮水排行榜','一起养成习惯，按照自身需要饮水。'],today:['今日饮水','不必一口气完成，小口慢饮就很好。'],stats:['饮水趋势','回看每一天，发现坚持带来的变化。'],calendar:['饮水日历','把认真照顾自己的日子，一一记下来。'],settings:['偏好设置','找到最适合你的补水节奏。']};
  $('page-title').textContent=titles[page][0];$('content').dataset.page=page;
  $('header-date').textContent=new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  const statsData=page==='stats'?days(period):null;
  $('content').innerHTML=({today:todayPage,stats:()=>statsPage(statsData),calendar:calendarPage,settings:settingsPage,account:accountPage,sync:syncPage,leaderboard:leaderboardPage,download:distributionPage})[page]();
  renderAccountMenu();
  if($('download-tab-label'))$('download-tab-label').textContent=window.water.desktop?'软件更新':'软件下载';
  bindCloudPage();
  bindDistribution();
  if(statsData)bindDailyDetails(statsData);
  if(page==='settings')bindSettings();
}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(e.pointerType==='touch'||matchMedia('(hover:none)').matches){
    const row=e.target.closest('.record'),open=document.querySelector('.record.show-delete');
    if(open&&open!==row)open.classList.remove('show-delete');
    if(row&&!b)row.classList.toggle('show-delete');
  }
  if(!b||b.disabled)return;
  if(b.dataset.page)navigatePage(b.dataset.page);
  if(b.dataset.add)run(async()=>{state=await window.water.add(Number(b.dataset.add));render();});
  if(b.dataset.custom){$('record-date').value=b.dataset.custom;$('record-date').max=key();$('record-amount').value=450;$('add-dialog').showModal();$('record-amount').focus();$('record-amount').select();}
  if(b.dataset.remove)run(async()=>{state=await window.water.remove(b.dataset.remove);render();});
  if(b.dataset.period){period=Number(b.dataset.period);detailPage=1;render();}
  if(b.dataset.day){selectedDay=b.dataset.day;render();}
  if(b.dataset.month){if(b.dataset.month==='today'){month=new Date(new Date().getFullYear(),new Date().getMonth(),1);selectedDay=key();}else month.setMonth(month.getMonth()+Number(b.dataset.month));render();}
});
$('cancel-add').onclick=()=>$('add-dialog').close();
$('add-form').onsubmit=e=>{e.preventDefault();run(async()=>{state=await window.water.add(Number($('record-amount').value),$('record-date').value);$('add-dialog').close();render();});};
let lastDay=key();
window.water.subscribe(next=>{
  const changed=state && (JSON.stringify(next.records)!==JSON.stringify(state.records)||JSON.stringify(next.settings)!==JSON.stringify(state.settings)||JSON.stringify(next.account)!==JSON.stringify(state.account)||next.localRecordCount!==state.localRecordCount||next.localRecords!==state.localRecords||lastDay!==key());
  state=next;lastDay=key();if(changed&&page!=='settings')render();else if($('reminder-status'))$('reminder-status').textContent=reminderText();
});
document.querySelector('.brand').addEventListener('click',event=>{event.preventDefault();navigatePage('today');});
run(async()=>{state=await window.water.getState();if(state.runtime.authNotice){page='account';syncPageUrl(true);}render();if(!state.runtime.smoke){startAutomaticUpdates();startReleaseWatch();window.water.notifications?.start();}});

setInterval(()=>{if(state&&$("reminder-status"))$("reminder-status").textContent=reminderText();},1000);
