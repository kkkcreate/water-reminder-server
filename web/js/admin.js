'use strict';
const $=id=>document.getElementById(id);
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const amount=value=>value>=1000?`${(value/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})} L`:`${value} ml`;
const date=value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const labels={disable:'禁用账户',enable:'恢复账户',logout:'强制退出',delete:'删除账户',github_config:'修改 GitHub 登录配置'};
let user=null,view=adminViewFromUrl(),page=1,generation=0,items=[],pending=null,busy=false,providerRequest;

function adminViewFromUrl(){const name=new URLSearchParams(location.search).get('view');return ['users','audit','github'].includes(name)?name:'users';}
function selectView(next,push=true){view=next;page=1;if(push){const url=new URL(location.href);url.searchParams.set('view',view);if(url.href!==location.href)history.pushState(null,'',url);}document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));load();}
window.addEventListener('popstate',()=>selectView(adminViewFromUrl(),false));
function error(message=''){$('error').textContent=message;$('error').hidden=!message;}
function loginPanel(message=''){
 user=null;generation++;items=[];pending=null;view=adminViewFromUrl();page=1;
 document.body.classList.add('auth-mode');$('title').textContent='管理员登录';$('admin-nav').hidden=true;
 $('workspace').hidden=true;$('identity').hidden=true;$('login-panel').hidden=false;
 $('results').replaceChildren();$('summary').replaceChildren();$('admin-email').textContent='';$('github-form').reset();$('login-form').elements.password.value='';
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 loadLoginProviders();
 if($('confirm').open)$('confirm').close();error(message);
}
async function request(path,method='GET',body){
 const headers={'Content-Type':'application/json','X-Qingyin-Request':'1'};
 if(user&&!path.startsWith('/auth/login'))headers['X-Qingyin-Account']=String(user.id);
 const response=await fetch(`/api${path}`,{method,headers,credentials:'same-origin',cache:'no-store',body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const data=await response.json();
 if(!response.ok){if(response.status===401)loginPanel('登录已失效，请重新登录');const error=Error(data.error||'请求失败');error.status=response.status;throw error;}
 return data;
}
function signedIn(next){
 if(next.role!=='admin'){loginPanel('该账户没有管理员权限');return false;}
 user=next;document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));document.body.classList.remove('auth-mode');$('admin-nav').hidden=false;$('admin-github-login').hidden=true;$('login-panel').hidden=true;$('identity').hidden=false;$('workspace').hidden=false;$('admin-email').textContent=user.email;return true;
}
function avatar(item){
 return /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(item.avatar||'')?`<img class="avatar" width="36" height="36" src="${item.avatar}" alt="">`:`<span class="avatar">${escapeHTML(Array.from(item.nickname||'轻')[0])}</span>`;
}
async function load(){
 if(!user)return;
 const current=++generation;error();
 $('github-settings').hidden=view!=='github';$('admin-list').hidden=view==='github';$('summary').hidden=view!=='users';
 if(view==='github'){$('title').textContent='登录设置';try{const data=await request('/admin/github');if(current!==generation)return;const form=$('github-form');form.elements.clientId.value=data.clientId;form.elements.clientSecret.value='';form.elements.clientSecret.placeholder=data.hasSecret?'已配置，留空则保留':'';form.elements.enabled.checked=data.enabled;form.elements.callbackUrl.value=data.callbackUrl;$('github-status').textContent='';}catch(e){if(current===generation)error(e.message);}return;}
$('results').setAttribute('aria-busy','true');
 $('previous').disabled=true;$('next').disabled=true;
 try{
  const endpoint=view==='users'?`/admin/users?${new URLSearchParams({page:String(page),q:$('query').value.trim(),status:$('status').value})}`:`/admin/audit?page=${page}`;
  const data=await request(endpoint);
  if(current!==generation||!user)return;
  $('title').textContent=view==='users'?'用户管理':'操作记录';$('filters').hidden=view!=='users';$('summary').hidden=view!=='users';
  if(view==='users'){
   items=data.items;
   const pages=Math.max(1,Math.ceil(data.total/data.pageSize));
   if(page>pages){page=pages;return load();}
   $('summary').innerHTML=[['全部账户',data.summary.total],['正常账户',data.summary.active],['已禁用',data.summary.disabled]].map(([name,n])=>`<article><span>${name}</span><strong>${n}</strong></article>`).join('');
   $('results').innerHTML=`<table><thead><tr><th>用户</th><th>状态</th><th>注册时间</th><th>饮水记录</th><th>累计饮水</th><th>操作</th></tr></thead><tbody>${items.map(item=>`<tr><td><div class="user-cell">${avatar(item)}<div><strong>${escapeHTML(item.nickname)}${item.role==='admin'?'<span class="role">管理员</span>':''}</strong><small>${escapeHTML(item.email|| (item.githubLogin?"GitHub · "+item.githubLogin:`账户 #${item.id}`))}</small></div></div></td><td><span class="status ${item.disabled?'disabled':''}">${item.disabled?'已禁用':'正常'}</span></td><td>${date(item.createdAt)}</td><td>${item.records}</td><td>${amount(item.amount)}</td><td>${item.role==='admin'?'—':`<div class="row-actions"><button data-id="${item.id}" data-action="${item.disabled?'enable':'disable'}">${item.disabled?'恢复':'禁用'}</button><button data-id="${item.id}" data-action="logout">强制退出</button><button class="delete" data-id="${item.id}" data-action="delete">删除</button></div>`}</td></tr>`).join('')||'<tr><td colspan="6" class="empty-row">没有匹配的账户</td></tr>'}</tbody></table>`;
   $('next').disabled=page>=pages;$('page-number').textContent=`${page} / ${pages} · ${data.total} 个账户`;
  }else{
   $('results').innerHTML=`<table><thead><tr><th>时间</th><th>操作</th><th>目标账户</th><th>管理员编号</th></tr></thead><tbody>${data.items.map(item=>`<tr><td>${date(item.createdAt)}</td><td>${labels[item.action]||escapeHTML(item.action)}</td><td>${escapeHTML(item.email||`账户 #${item.targetId}`)}</td><td>#${item.actorId}</td></tr>`).join('')||'<tr><td colspan="4" class="empty-row">暂无操作记录</td></tr>'}</tbody></table>`;
   $('next').disabled=!data.hasMore;$('page-number').textContent=`第 ${page} 页`;
  }
  $('previous').disabled=page<=1;
 }catch(e){if(current===generation)error(e.message||'加载失败');}
 finally{if(current===generation)$('results').removeAttribute('aria-busy');}
}
$('login-form').onsubmit=async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');button.disabled=true;error();
 try{const data=await request('/auth/login','POST',{email:form.elements.email.value,password:form.elements.password.value,rememberMe:form.elements.remember.checked});form.elements.password.value='';if(signedIn(data.user)){page=1;await load();}}
 catch(e){error(e.message||'登录失败');}finally{button.disabled=false;}
};
$('logout').onclick=async()=>{try{await request('/auth/logout','POST',{});loginPanel();}catch(e){if(e.status===401)loginPanel();else error(e.message);}};
document.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{selectView(button.dataset.view);});
$('filters').onsubmit=event=>{event.preventDefault();page=1;load();};$('status').onchange=()=>{page=1;load();};$('refresh').onclick=load;
$('previous').onclick=()=>{page--;load();};$('next').onclick=()=>{page++;load();};
$('results').onclick=event=>{
 const button=event.target.closest('[data-action]');if(!button||busy)return;
 const item=items.find(x=>String(x.id)===button.dataset.id);if(!item||item.role==='admin')return;
 pending={item,action:button.dataset.action};const deleting=pending.action==='delete';
 $('confirm-hint').textContent=item.email?'输入账户邮箱':`输入账户编号 #${item.id}`;
 $('confirm-title').textContent=labels[pending.action];$('confirm-description').textContent=deleting?`删除 ${item.email||`#${item.id}`} 的账户及全部云端饮水记录、头像和登录会话。此操作不可撤销。`:`确认对 ${item.email||`#${item.id}`} 执行“${labels[pending.action]}”？`;
 $('confirm-label').hidden=!deleting;$('confirm-email').required=deleting;$('confirm-email').value='';$('action-error').textContent='';$('confirm-action').classList.toggle('danger',deleting);$('confirm-action').textContent=deleting?'删除账户':'确认';$('confirm').showModal();
};
$('cancel').onclick=()=>{if(!busy)$('confirm').close();};$('confirm').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
$('action-form').onsubmit=async event=>{
 event.preventDefault();if(!pending||busy)return;
 if(pending.action==='delete'&&$('confirm-email').value.trim().toLowerCase()!==(pending.item.email||`#${pending.item.id}`)){$('action-error').textContent='输入的账户信息不匹配';return;}
 busy=true;$('confirm-action').disabled=true;$('cancel').disabled=true;
 try{await request(`/admin/users/${pending.item.id}/${pending.action}`,'POST',{confirmation:$('confirm-email').value});$('confirm').close();pending=null;await load();}
 catch(e){$('action-error').textContent=e.message||'操作失败';}
 finally{busy=false;$('confirm-action').disabled=false;$('cancel').disabled=false;}
};
(async()=>{try{if(signedIn(await request('/me')))await load();}catch(e){loginPanel(e.status===401?'':e.message);}})();


function applyGithubConfig(data){
 const form=$('github-form');form.elements.clientId.value=data.clientId;form.elements.clientSecret.value='';form.elements.clientSecret.placeholder=data.hasSecret?'已配置，留空则保留':'';form.elements.enabled.checked=data.enabled;form.elements.callbackUrl.value=data.callbackUrl;
}
$('github-form').onsubmit=async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button'),current=generation;button.disabled=true;$('github-status').textContent='';
 try{
  const expected={clientId:form.elements.clientId.value.trim(),enabled:form.elements.enabled.checked};
  await request('/admin/github','PUT',{...expected,clientSecret:form.elements.clientSecret.value.trim()});
  const saved=await request('/admin/github');const providers=await request('/auth/providers');
  if(current!==generation||!user)return;
  applyGithubConfig(saved);
  if(saved.clientId!==expected.clientId||saved.enabled!==expected.enabled||providers.github!==expected.enabled)throw Error('配置校验未通过，请重新保存');
  $('github-status').textContent=saved.enabled?'GitHub 登录已启用':'GitHub 登录已关闭';
 }catch(e){if(current===generation)$('github-status').textContent=e.message;}finally{button.disabled=false;}
};
async function loadLoginProviders(){
 if(user)return;
 try{
  providerRequest ||= request('/auth/providers').finally(()=>{providerRequest=null;});
  const providers=await providerRequest;if(user)return;
  $('admin-github-login').hidden=!providers.github;$('admin-github-error').textContent='';
 }catch{if(!user){$('admin-github-login').hidden=false;$('admin-github-error').textContent='GitHub 登录暂不可用，请稍后重试';}}
}
$('admin-github-start').onclick=async()=>{
 const button=$('admin-github-start');button.disabled=true;$('admin-github-error').textContent='';
 try{
  const result=await request('/auth/github/start','POST',{desktop:false,rememberMe:$('login-form').elements.remember.checked,bind:false});
  const url=new URL(result.url);if(url.origin!=='https://github.com'||url.pathname!=='/login/oauth/authorize')throw Error('登录地址无效');
  sessionStorage.setItem('qingyin-admin-login',result.flow);location.assign(url.href);
 }catch(e){$('admin-github-error').textContent=e.message;button.disabled=false;}
};
window.addEventListener('focus',loadLoginProviders);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadLoginProviders();});
setInterval(()=>{if(!document.hidden)loadLoginProviders();},30000);
