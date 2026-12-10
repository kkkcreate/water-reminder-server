function emailConnection(user){
 return `<div class="connection-row"><span class="connection-icon" aria-hidden="true">@</span><div class="connection-identity"><strong>邮箱</strong><span>${user.email?esc(user.email):'未绑定'}</span></div><div class="connection-actions">${user.role==='admin'?'<span class="connection-status">已绑定</span>':`<button class="secondary" id="edit-email">${user.email?'更换':'绑定'}</button>${user.email?'<button class="text-button" id="unlink-email">解绑</button>':''}`}</div></div>`;
}
function bindAccountManagement(){
 if(!state.account)return;
 for(const [id,action] of [['edit-nickname','nickname'],['edit-username','username'],['edit-email','email'],['unlink-email','unlink_email'],['edit-password','password'],['delete-account','delete']])if($(id))$(id).onclick=()=>openAccountAction(action);
 if(!window.water.desktop){
  let saved;try{saved=JSON.parse(sessionStorage.getItem('qingyin-account-action'));}catch{}
  if(saved){sessionStorage.removeItem('qingyin-account-action');if(saved.userId===state.account.user.id)queueMicrotask(()=>openAccountAction(saved.action,!state.runtime.authNotice));}
 }
}
function openAccountAction(action,verified=false){
 if(!state.account)return;
 const user=state.account.user;
 if(user.role==='admin'&&['email','unlink_email','password','delete'].includes(action))return;
 if((action==='unlink_email'&&!user.githubLogin)||(action==='unlink_github'&&!user.email)){toast('邮箱和 GitHub 至少需要保留一个');return;}
 $('account-dialog')?.remove();
 const dialog=document.createElement('dialog');dialog.id='account-dialog';dialog.className='account-dialog';document.body.append(dialog);
 const titles={nickname:'修改昵称',username:'修改用户名',email:user.email?'更换邮箱':'绑定邮箱',password:user.hasPassword?'修改密码':'设置密码',unlink_email:'解绑邮箱',unlink_github:'解绑 GitHub',github:user.githubLogin?'更换 GitHub':'绑定 GitHub',delete:'注销账户'};
 if(!titles[action]){dialog.remove();return;}
 const needsVerification=!['username','nickname'].includes(action)&&!verified;
 let method=user.hasPassword?'password':user.email?'code':'github';
 function draw(){
  let fields='';
  if(needsVerification){
   fields=`<p class="muted">验证当前账户身份</p>${method==='password'?'<label>当前密码<input name="password" type="password" autocomplete="current-password" required></label>':method==='code'?`<label>绑定邮箱<input value="${esc(user.email)}" readonly></label><label>验证码<div class="inline"><input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required><button type="button" class="secondary" id="account-send-code">发送验证码</button></div></label>`:''}<div class="verification-methods">${user.hasPassword&&method!=='password'?'<button type="button" class="text-button" data-verify-method="password">使用密码验证</button>':''}${user.email&&method!=='code'?'<button type="button" class="text-button" data-verify-method="code">使用邮箱验证</button>':''}${user.githubLogin?'<button type="button" class="github-button" id="account-github-verify">'+githubMark()+'使用 GitHub 验证</button>':''}</div>`;
  }else if(action==='nickname')fields=`<label>昵称<input name="nickname" value="${esc(user.nickname)}" maxlength="40" autocomplete="nickname" required></label>`;
  else if(action==='username')fields=`<label>用户名<input name="username" value="${esc(user.username||'')}" minlength="3" maxlength="32" autocomplete="username" required></label>`;
  else if(action==='email')fields='<label>新邮箱<input name="email" type="email" autocomplete="email" maxlength="254" required></label><label>邮箱验证码<div class="inline"><input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required><button type="button" class="secondary" id="account-send-code">发送验证码</button></div></label>';
  else if(action==='password')fields='<label>新密码<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required></label><label>确认密码<input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="72" required></label>';
  else if(action==='delete')fields='<p class="delete-warning">账户、饮水记录、目标、头像和绑定信息将永久删除，其他设备的登录也会失效。此设备的本地记录会一并清空。</p><label>输入“注销”确认<input name="confirmation" autocomplete="off" required></label>';
  else if(action==='github')fields='<p>在浏览器中选择要绑定的 GitHub 账号。</p>';
  else fields=`<p>确认解绑 ${esc(action==='unlink_email'?user.email:user.githubLogin)}？</p>`;
  dialog.innerHTML=`<form class="account-form" id="account-action-form"><h2>${needsVerification?'验证身份':titles[action]}</h2>${fields}<p id="account-action-error" class="dialog-error" role="alert"></p><div class="dialog-actions"><button type="button" class="secondary" id="account-cancel">取消</button>${!needsVerification||method!=='github'?`<button type="submit" class="primary ${action==='delete'&&!needsVerification?'danger-button':''}">${needsVerification?'继续':action==='delete'?'永久注销':action==='github'?'前往 GitHub':'确认'}</button>`:''}</div></form>`;
  const form=$('account-action-form');$('account-cancel').onclick=()=>dialog.close();
  dialog.querySelectorAll('[data-verify-method]').forEach(button=>button.onclick=()=>{method=button.dataset.verifyMethod;draw();});
  if($('account-send-code'))$('account-send-code').onclick=async e=>{
   const button=e.currentTarget;if(form.elements.email&&!form.elements.email.reportValidity())return;button.disabled=true;
   try{await window.water.cloud('account_code',{purpose:needsVerification?'security':'bind',email:form.elements.email?.value||''});let seconds=60;button.textContent=`${seconds} 秒后重发`;const timer=setInterval(()=>{if(!button.isConnected){clearInterval(timer);return;}seconds--;button.textContent=seconds?`${seconds} 秒后重发`:'发送验证码';if(!seconds){button.disabled=false;clearInterval(timer);}},1000);}catch(e){$('account-action-error').textContent=e.message||String(e);button.disabled=false;}
  };
  if($('account-github-verify'))$('account-github-verify').onclick=()=>githubForAccount(action,true,dialog);
  form.onsubmit=async e=>{
   e.preventDefault();const data=Object.fromEntries(new FormData(form)),button=form.querySelector('[type=submit]');button.disabled=true;$('account-action-error').textContent='';
   try{
    if(needsVerification){await window.water.cloud('account_verify',data);openAccountAction(action,true);return;}
    if(action==='password'&&data.password!==data.confirmPassword)throw Error('两次密码不一致');
    if(action==='github'){await githubForAccount(action,false,dialog);return;}
    delete data.confirmPassword;state=await window.water.cloud('account_action',{action,...data});dialog.close();render();
   }catch(e){if($('account-action-error'))$('account-action-error').textContent=e.message||String(e);}finally{button.disabled=false;}
  };
 }
 draw();dialog.showModal();
}
async function githubForAccount(action,verify,dialog){
 const expected=state.account?.user.id;
 dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{
  if(!window.water.desktop&&verify)sessionStorage.setItem('qingyin-account-action',JSON.stringify({action,userId:expected}));
  await window.water.cloud('github_start',{bind:true,verify});
  if(!window.water.desktop)return;
  const end=Date.now()+600000;
  while(dialog.open&&Date.now()<end){await new Promise(resolve=>setTimeout(resolve,2000));if(state.account?.user.id!==expected)throw Error('账户已变更，请重试');const result=await window.water.cloud('github_finish');if(result.pending)continue;if(verify){if(!result.verified)throw Error('身份验证未完成');openAccountAction(action,true);}else{state=result;dialog.close();render();}return;}
  throw Error('授权已取消或超时');
 }catch(e){sessionStorage.removeItem('qingyin-account-action');if(dialog.open&&$('account-action-error'))$('account-action-error').textContent=e.message||String(e);dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
