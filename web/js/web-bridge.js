if (!window.__TAURI__) {
  let current, account = null;
  const listeners = new Set();
  const dayKey = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
  const fresh = () => ({version:1, revision:0, settings:{goal:2000,interval:60,enabled:true,placement:'center',start:'08:00',end:'22:00',stopAtGoal:true,autoStart:false,closeAction:'tray',quickAmounts:[450,500]},goals:{[dayKey()]:2000},records:[]});
  const snapshot = () => ({...structuredClone(current || fresh()), account, localRecords:0, runtime:{packaged:false,web:true,active:false,blocked:false,met:false,displayMonitor:'web'}});
  const publish = () => { const s=snapshot(); listeners.forEach(fn=>fn(s)); return s; };
  async function request(path, method='GET', body) {
    let response;
    try { response=await fetch(`/api${path}`, {method,credentials:'same-origin',headers:{'Content-Type':'application/json','X-Qingyin-Request':'1'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)}); }
    catch { throw new Error('连接失败，操作结果尚未确认，请刷新核对后重试'); }
    const data=await response.json();
    if (!response.ok) {
      if(response.status===401){account=null;current=fresh();publish();}
      throw new Error(data.error || '请求失败');
    }
    return data;
  }
  const needAccount = () => { if(!account) throw new Error('请先在「账户与同步」页面注册或登录'); };
  async function refresh() { needAccount(); account.user=await request('/me');current=await request('/state');return publish(); }
  let busy=false;
  async function mutate(fn) {
    needAccount();
    if(busy)throw new Error('正在保存，请稍候');
    busy=true;
    try {
      const draft=structuredClone(current);fn(draft);
      current=await request('/state','PUT',draft);
      return publish();
    } catch(e) { if(account) { try { await refresh(); } catch {} } throw e; }
    finally { busy=false; }
  }
  async function importBackup() {
    needAccount();
    const file=await new Promise(resolve=>{
      const input=document.createElement('input');input.type='file';input.accept='.json,application/json';
      input.onchange=()=>resolve(input.files[0]);input.oncancel=()=>resolve(null);input.click();
    });
    if(!file)return false;
    if(file.size>16*1024*1024)throw new Error('备份不能超过 16 MiB');
    const data=JSON.parse(await file.text());
    if(!Array.isArray(data.records)||!data.settings||!data.goals)throw new Error('备份格式无效');
    if(!confirm(`将 ${data.records.length} 条记录合并到「${account.user.nickname}」。重复记录会跳过，是否继续？`))return false;
    const reply=await request('/migrations/local','POST',data);
    current=reply.data;publish();return true;
  }
  window.water={
    desktop:false,
    async getState() {
      if(!current){
        try{const user=await request('/me');account={user,server:location.origin};current=await request('/state');}
        catch(e){if(account)throw e;current=fresh();}
      }
      return snapshot();
    },
    add:(amount,day=dayKey())=>mutate(d=>{
      if(!Number.isInteger(amount)||amount<1||amount>5000||day>dayKey())throw new Error('饮水量或日期无效');
      if(day<Object.keys(d.goals).sort()[0])d.goals[day]=d.settings.goal;
      d.records.push({id:crypto.randomUUID(),amount,day,at:new Date().toISOString()});
    }),
    remove:id=>mutate(d=>{d.records=d.records.filter(r=>r.id!==id);}),
    saveSettings:value=>mutate(d=>{if(d.settings.goal!==value.goal)d.goals[dayKey()]=value.goal;d.settings={...value,autoStart:false};}),
    preview:async()=>{throw new Error('系统置顶提醒需要 Windows 客户端，网页不提供系统弹窗');},
    export:async()=>{
      needAccount();const blob=new Blob([JSON.stringify(current,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`轻饮备份-${dayKey()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return true;
    },
    import:importBackup,
    subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
    async cloud(action,value={}) {
      if(action==='login'||action==='register'){
        const {email,password,nickname='',code='',rememberMe=false}=value;
        const result=await request(`/auth/${action}`,'POST',{email,password,nickname,code,...(rememberMe?{rememberMe:true}:{})});
        account={user:result.user,server:location.origin,remembered:result.remembered};return refresh();
      }
      if(action==='send_code'){const {email,purpose}=value;return request('/auth/email-code','POST',{email,purpose});}
      if(action==='reset_password'){const {email,password,code}=value;return request('/auth/reset-password','POST',{email,password,code});}
      if(action==='logout'){
        await request('/auth/logout','POST',{});account=null;current=fresh();return publish();
      }
      if(action==='avatar'){needAccount();account.user=await request('/me/avatar','PUT',value);return publish();}
      if(action==='refresh')return refresh();
      if(action==='leaderboard'){needAccount();return request(`/leaderboard?period=${encodeURIComponent(value.period)}&page=${Number(value.page)||1}`);}
      throw new Error('操作不支持');
    }
  };
}
