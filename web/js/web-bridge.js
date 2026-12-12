if (!window.__TAURI__) {
  const defaults=()=>({goal:2000,interval:60,enabled:true,placement:'center',start:'08:00',end:'22:00',stopAtGoal:true,autoStart:false,closeAction:'tray',quickAmounts:[450,500]});
  const dayKey=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const fresh=()=>({version:1,revision:0,settings:defaults(),goals:{[dayKey()]:2000},records:[]});
  const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
  const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s&&s<=dayKey();
  function validate(data){
    if(!data||data.version!==1||!data.settings||!data.goals||!Array.isArray(data.records))throw Error('数据格式无效');
    const s={...defaults(),...data.settings};
    if(!integer(s.goal,100,10000)||!integer(s.interval,1,240)||!['center','corner'].includes(s.placement)||!['tray','exit'].includes(s.closeAction)||!Array.isArray(s.quickAmounts)||s.quickAmounts.length!==2||s.quickAmounts.some(n=>!integer(n,1,5000))||[s.start,s.end].some(v=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))||[s.enabled,s.stopAtGoal,s.autoStart].some(v=>typeof v!=='boolean'))throw Error('设置格式无效');
    const goals=Object.entries(data.goals);
    if(!goals.length||goals.length>20000||goals.some(([day,n])=>!validDay(day)||!integer(n,100,10000))||data.records.length>100000)throw Error('数据超出范围');
    const ids=new Set();
    for(const r of data.records){
      if(!r||typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(r.id)||ids.has(r.id)||!integer(r.amount,1,5000)||!validDay(r.day)||typeof r.at!=='string'||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(r.at)||!Number.isFinite(Date.parse(r.at)))throw Error('饮水记录格式无效');
      ids.add(r.id);
    }
    return {...data,settings:s};
  }
  let dbPromise,current,local,account=null,initialized,queue=Promise.resolve(),authNotice="";
  const listeners=new Set();
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('qingyin-data'):null;
  const pending=()=>{const ids=new Set((current?.records||[]).map(r=>r.id));return (local?.records||[]).filter(r=>!ids.has(r.id));};
  const snapshot=()=>({...structuredClone(current||fresh()),account:structuredClone(account),localRecordCount:local?.records.length||0,localRecords:account?pending().length:0,runtime:{authNotice,packaged:false,web:true,active:false,blocked:false,met:false,displayMonitor:'web'}});
  const publish=()=>{const next=snapshot();listeners.forEach(fn=>fn(next));return next;};
  function database(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      if(!window.indexedDB){reject(Error('浏览器不支持本地存储，请更换浏览器'));return;}
      const open=indexedDB.open('qingyin',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('data');
      open.onerror=()=>reject(Error('无法打开本地数据，请检查浏览器存储权限'));
      open.onblocked=()=>reject(Error('请关闭其他轻饮标签页后重试'));
      open.onsuccess=()=>{const db=open.result;db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);};
    }).catch(e=>{dbPromise=null;throw e;});
    return dbPromise;
  }
  // 在同一个读写事务内读取并修改，避免多标签页相互覆盖本机记录。
  async function localTransaction(change){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('data',change?'readwrite':'readonly'),store=tx.objectStore('data');
      let result,failure;
      const request=store.get('local');
      request.onsuccess=()=>{
        try{result=validate(request.result||fresh());if(change){change(result);result=validate(result);store.put(result,'local');}}
        catch(e){failure=e;tx.abort();}
      };
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(failure||Error('本机数据保存失败，请检查浏览器存储空间或权限'));
      tx.onerror=()=>{};
    });
  }
  async function useLocal(){local=await localTransaction();account=null;current=structuredClone(local);}
  async function request(path,method='GET',body,timeout=30000){
    let response;
    const headers={'Content-Type':'application/json','X-Qingyin-Request':'1'};
    if(account&&method!=='GET'&&(!path.startsWith('/auth/')||path==='/auth/logout'||path==='/auth/github/start'))headers['X-Qingyin-Account']=String(account.user.id);
    try{response=await fetch(`/api${path}`,{method,credentials:'same-origin',cache:'no-store',headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});}
    catch{throw Error('连接失败，请刷新核对后重试；本机记录仍然保留');}
    let data;try{data=await response.json();}catch{throw Error('服务器返回无效，请稍后重试');}
    if(!response.ok){
      if(response.status===401&&account){await useLocal();publish();}
      throw Error(data.error||'请求失败');
    }
    return data;
  }
  async function restore(){
    try{
      const user=await request('/me','GET',undefined,4000);
      const data=validate(await request('/state','GET',undefined,4000));
      account={user,server:location.origin};current=data;
    }catch{await useLocal();}
  }
  async function initialize(){
    if(!initialized)initialized=(async()=>{await useLocal();const query=new URLSearchParams(location.search),flow=query.get("githubFlow");if(flow){query.delete("githubFlow");history.replaceState(null,"",location.pathname+"?"+query.toString());try{const result=await request("/auth/github/finish","POST",{flow});if(result.pending)authNotice="GitHub 授权尚未完成，请重试";else channel?.postMessage("session");}catch(e){authNotice=e.message;}}await restore();if(flow&&sessionStorage.getItem('qingyin-admin-login')===flow){sessionStorage.removeItem('qingyin-admin-login');if(!authNotice&&account)location.replace('/admin.html');}})().catch(e=>{initialized=null;throw e;});
    return initialized;
  }
  function serial(task){const result=queue.then(async()=>{await initialize();return task();});queue=result.catch(()=>{});return result;}
  const needAccount=()=>{if(!account)throw Error('请先登录以同步云端数据');};
  async function refresh(){needAccount();const user=await request('/me');const data=validate(await request('/state'));account.user=user;current=data;local=await localTransaction();return publish();}
  async function mutate(change){
    if(!account){
      local=await localTransaction(d=>{change(d);d.revision=(d.revision||0)+1;});current=structuredClone(local);channel?.postMessage('local');return publish();
    }
    const draft=structuredClone(current);change(draft);validate(draft);
    try{current=validate(await request('/state','PUT',draft));return publish();}
    catch(e){if(account){try{await refresh();}catch{}}throw e;}
  }
  async function manageLocalRecords({action,id,count,revision}){
    if(action==='list'){
      const data=await localTransaction();
      return {records:data.records,revision:data.revision||0};
    }
    // 在同一事务里校验并写入，只修改本机副本，不经过账户保存逻辑。
    local=await localTransaction(data=>{
      const changed='本地记录已变化，请重新查看后再操作';
      if((data.revision||0)!==revision)throw Error(changed);
      if(action==='remove'){
        const index=data.records.findIndex(r=>r.id===id);
        if(index<0)throw Error(changed);
        data.records.splice(index,1);
      }else if(action==='clear'&&count===data.records.length&&count>0){
        data.records=[];
      }else throw Error(changed);
      data.revision=revision+1;
    });
    if(!account)current=structuredClone(local);
    channel?.postMessage('local');
    publish();
  }
  async function syncLocal(){
    needAccount();const expected=account.user.id;await refresh();
    if(account.user.id!==expected)throw Error('登录账户已变更，请确认账户后重新同步');
    const data=structuredClone(local);data.records=pending();
    const result=await request('/migrations/local','POST',data);
    current=validate(result.data);publish();return result;
  }
  function merge(target,source){
    const ids=new Map(target.records.map(r=>[r.id,r]));
    for(const r of source.records){const old=ids.get(r.id);if(old){if(old.amount!==r.amount||old.day!==r.day||old.at!==r.at)throw Error('备份中存在同 ID 但内容不同的记录');}else target.records.push(r);}
    if(target.revision===0&&ids.size===0){target.settings=source.settings;target.goals=source.goals;}
    else for(const [day,n] of Object.entries(source.goals)){if(!Object.hasOwn(target.goals,day))target.goals[day]=n;}
  }
  async function importBackup(){
    const file=await new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.onchange=()=>resolve(input.files[0]);input.oncancel=()=>resolve(null);input.click();});
    if(!file)return false;
    if(file.size>16*1024*1024)throw Error('备份不能超过 16 MiB');
    const data=validate(JSON.parse(await file.text()));
    return serial(async()=>{
      if(account){const result=await request('/migrations/local','POST',data);current=validate(result.data);publish();}
      else await mutate(d=>merge(d,data));
      return true;
    });
  }
  window.water={
    desktop:false,
    localRecords:operation=>serial(()=>manageLocalRecords(operation)),
    getState:async()=>{await initialize();return snapshot();},
    add:(amount,day=dayKey())=>serial(()=>mutate(d=>{
      if(!integer(amount,1,5000)||!validDay(day))throw Error('饮水量或日期无效');
      if(day<Object.keys(d.goals).sort()[0])d.goals[day]=d.settings.goal;
      d.records.push({id:crypto.randomUUID(),amount,day,at:new Date().toISOString()});
    })),
    remove:id=>serial(()=>mutate(d=>{d.records=d.records.filter(r=>r.id!==id);})),
    saveSettings:value=>serial(()=>mutate(d=>{if(d.settings.goal!==value.goal)d.goals[dayKey()]=value.goal;d.settings={...value,autoStart:false};})),
    preview:async()=>{throw Error('网页不支持系统置顶提醒');},
    export:()=>serial(async()=>{
      if(!account){local=await localTransaction();current=structuredClone(local);}
      const blob=new Blob([JSON.stringify(current,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=`轻饮备份-${dayKey()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return true;
    }),
    import:importBackup,
    subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
    cloud:(action,value={})=>serial(async()=>{
      if(action==='providers')return request('/auth/providers');
      if(action==='github_start'){const result=await request('/auth/github/start','POST',{desktop:false,rememberMe:value.rememberMe!==false,bind:value.bind===true,verify:value.verify===true});const url=new URL(result.url);if(url.origin!=='https://github.com'||url.pathname!=='/login/oauth/authorize')throw Error('登录地址无效');location.assign(url.href);return {pending:true};}
      if(action==='login'||action==='register'){
        authNotice='';
        const {email,password,username='',nickname='',code='',rememberMe=false}=value;
        const result=await request(`/auth/${action}`,'POST',{email,password,username,nickname,code,...(rememberMe?{rememberMe:true}:{})});
        const data=validate(await request('/state'));
        local=await localTransaction();account={user:result.user,server:location.origin,remembered:result.remembered};current=data;channel?.postMessage('session');return publish();
      }
      if(action==='send_code'){const {email,purpose}=value;return request('/auth/email-code','POST',{email,purpose});}
      if(action==='reset_password'){const {email,password,code}=value;return request('/auth/reset-password','POST',{email,password,code});}
      if(action==='logout'){await request('/auth/logout','POST',{});await useLocal();channel?.postMessage('session');return publish();}
      if(action==='restore'){await restore();return publish();}
      if(action==='account_code'||action==='account_verify'){needAccount();return request(action==='account_code'?'/me/email-code':'/me/verify','POST',value);}
      if(action==='account_action'){needAccount();const result=await request('/me/account','POST',value);if(result.deleted){local=await localTransaction(d=>Object.assign(d,fresh()));await useLocal();sessionStorage.removeItem('qingyin-account-action');channel?.postMessage('session');}else{account.user=result;channel?.postMessage('session');}return publish();}
      if(action==='avatar'){needAccount();account.user=await request('/me/avatar','PUT',value);return publish();}
      if(action==='refresh'||action==='migration_preview')return refresh();
      if(action==='sync'){await syncLocal();return snapshot();}
      if(action==='migrate_local')return syncLocal();
      if(action==='leaderboard')return request(`/leaderboard?period=${encodeURIComponent(value.period)}&page=${Number(value.page)||1}`);
      throw Error('操作不支持');
    })
  };
  if(channel)channel.onmessage=event=>{serial(async()=>{if(event.data==='session')await restore();else if(event.data==='notification-recorded'&&account)await refresh();else{local=await localTransaction();if(!account)current=structuredClone(local);}publish();}).catch(()=>{});};
}
