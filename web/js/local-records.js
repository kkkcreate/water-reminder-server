function localRecordsEntry(){
  const count=state.localRecordCount??(state.account?state.localRecords:state.records.length);
  return `<div class="setting-row local-entry"><div><h2>本地记录</h2><p>${window.water.desktop?'这台电脑':'当前浏览器'} · ${num(count||0)} 条</p></div>
    <button type="button" class="secondary" id="view-local-records" aria-label="查看本地记录">查看记录</button></div>`;
}

async function openLocalRecords(){
  if($('local-records-dialog'))return;
  const dialog=document.createElement('dialog');
  dialog.id='local-records-dialog';
  dialog.setAttribute('aria-labelledby','local-title');
  dialog.className='local-dialog';
  const pageSize=5,accountId=state.account?.user.id;
  let list=[],revision,index=0,pending=0,busy=false;
  dialog.onclose=()=>dialog.remove();
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  document.body.append(dialog);

  async function load(){
    const result=await window.water.localRecords({action:'list'});
    revision=result.revision;
    const ids=new Set(state.account?state.records.map(r=>r.id):[]);
    list=result.records.map(r=>({...r,synced:ids.has(r.id)}))
      .sort((a,b)=>b.day.localeCompare(a.day)||Date.parse(b.at)-Date.parse(a.at));
    pending=list.filter(r=>!r.synced).length;
  }
  function heading(title){
    return `<div class="card-heading"><h2 id="local-title">${title}</h2><button class="icon-button" id="local-close" aria-label="关闭">${uiIcon('close')}</button></div>`;
  }
  function draw(){
    const pages=Math.max(1,Math.ceil(list.length/pageSize));
    index=Math.min(index,pages-1);
    const entries=list.slice(index*pageSize,(index+1)*pageSize);
    const summary=state.account?`共 ${num(list.length)} 条，${num(pending)} 条待同步`:`共 ${num(list.length)} 条`;
    dialog.innerHTML=heading('本地记录')+`
      <p class="local-caption">${summary}。删除本地记录不会影响云端。</p>
      <div class="local-list">${entries.map((r,i)=>{
        const time=recordTime(r);
        return `<div class="record"><div class="record-body"><strong>${esc(r.day)}</strong><small><span class="record-amount">${r.amount} ml</span> ${time}</small></div>
          ${state.account?`<span class="local-status${r.synced?' synced':''}">${r.synced?'已同步':'待同步'}</span>`:''}
          <button class="delete" data-remove-local="${i}" title="删除本地记录" aria-label="删除 ${esc(r.day)} 的 ${r.amount} ml 本地记录">${uiIcon('close')}</button></div>`;
      }).join('')||'<p class="local-empty">暂无本地饮水记录</p>'}</div>
      ${pages>1?`<div class="detail-pagination"><button class="secondary" id="local-prev" ${index===0?'disabled':''}>上一页</button>
        <label><input id="local-page" type="number" aria-label="本地记录页码" min="1" max="${pages}" value="${index+1}"> / ${pages}</label>
        <button class="secondary" id="local-next" ${index===pages-1?'disabled':''}>下一页</button></div>`:''}
      <div class="dialog-actions"><button class="secondary danger-outline" id="clear-local-records" ${list.length?'':'disabled'}>清空本地记录</button>
        <button class="secondary" id="local-done">完成</button></div>`;
    $('local-close').onclick=$('local-done').onclick=()=>dialog.close();
    if(pages>1){
      $('local-prev').onclick=()=>{index--;draw();};
      $('local-next').onclick=()=>{index++;draw();};
      $('local-page').onchange=e=>{
        const value=e.target.valueAsNumber;
        if(Number.isInteger(value)&&value>=1&&value<=pages){index=value-1;draw();}
        else e.target.value=index+1;
      };
    }
    dialog.querySelectorAll('[data-remove-local]').forEach(button=>{
      button.onclick=()=>confirmRemoval(entries[Number(button.dataset.removeLocal)]);
    });
    $('clear-local-records').onclick=()=>confirmRemoval(null);
    dialog.scrollTop=0;
  }
  function confirmRemoval(record){
    const scope=window.water.desktop?'这台电脑':'当前浏览器';
    const detail=record?`${esc(record.day)} ${recordTime(record)} 的 ${record.amount} ml 本地记录`:`${scope}中的全部 ${num(list.length)} 条本地饮水记录`;
    const missing=record?Number(!record.synced):pending;
    const warning=state.account&&missing?(record?'这条记录尚未同步。':`其中 ${num(missing)} 条尚未同步。`):'';
    dialog.innerHTML=heading(record?'删除这条本地记录？':'清空本地记录？')+`
      <p class="local-warning">将删除${detail}。${warning}删除后无法撤销。</p>
      <p class="local-caption">云端记录、每日目标和偏好设置都会保留。</p>
      <div role="alert" class="local-error"></div>
      <div class="dialog-actions"><button class="secondary" id="local-cancel">取消</button>
      <button class="primary danger-button" id="local-confirm">${record?'确认删除':'确认清空'}</button></div>`;
    $('local-close').onclick=$('local-cancel').onclick=()=>{draw();$('local-close').focus();};
    $('local-cancel').focus();
    $('local-confirm').onclick=async()=>{
      if(busy)return;
      busy=true;
      dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{
        if(accountId!==state.account?.user.id)throw Error('账户已切换，请重新查看本地记录');
        await window.water.localRecords(record?{action:'remove',id:record.id,revision}:{action:'clear',count:list.length,revision});
        await load();
        draw();
        $('local-done').focus();
      }catch(e){
        dialog.querySelector('.local-error').textContent=e.message||String(e);
        $('local-close').disabled=$('local-cancel').disabled=false;
        $('local-close').onclick=$('local-cancel').onclick=()=>dialog.close();
        $('local-cancel').textContent='关闭';
      }finally{busy=false;}
    };
  }
  try{
    await load();
    if(page!=='sync'||state.account?.user.id!==accountId){dialog.remove();return;}
    draw();
    dialog.showModal();
  }catch(e){dialog.remove();throw e;}
}
