function emailConnection(user){
 return `<div class="connection-row"><span class="connection-icon" aria-hidden="true">@</span><div class="connection-identity"><strong>邮箱</strong><span>${user.email?esc(user.email):'未绑定'}</span></div><div class="connection-actions">${user.role==='admin'?'<span class="connection-status">已绑定</span>':`<button class="secondary" id="edit-email">${user.email?'更换':'绑定'}</button>${user.email?'<button class="secondary unlink-button" id="unlink-email">解绑</button>':''}`}</div></div>`;
}
function bindAccountManagement(){
 if(!state.account)return;
 for(const [id,action] of [['edit-nickname','nickname'],['edit-username','username'],['edit-email','email'],['unlink-email','unlink_email'],['edit-password','password'],['delete-account','delete']])if($(id)&&!$(id).closest('[data-profile-field]'))$(id).onclick=()=>openAccountAction(action);
 if(!window.water.desktop){
  let saved;try{saved=JSON.parse(sessionStorage.getItem('qingyin-account-action'));}catch{}
  if(saved){sessionStorage.removeItem('qingyin-account-action');if(saved.userId===state.account.user.id)queueMicrotask(()=>openAccountAction(saved.action,!state.runtime.authNotice));}
 }
}
function openAccountAction(action,verified=false){
 if(!state.account)return;
 const user=state.account.user,expectedAccount=user.id;
 const destructive=['delete','unlink_email','unlink_github'].includes(action);
 const accountName=user.username||user.email||user.githubLogin||String(user.id);
 const target=action==='unlink_email'?user.email:user.githubLogin;
 const warning=action==='delete'?'账户、饮水记录、目标、头像和绑定信息将永久删除，其他设备的登录也会失效。此设备的本地记录会一并清空，注销后无法恢复。':action==='unlink_email'?'解绑后，此邮箱将无法用于登录、接收验证码或找回密码。你仍可使用已绑定的 GitHub 登录。':'解绑后，此 GitHub 账号将无法用于登录轻饮。你仍可使用已绑定的邮箱登录。';
 if(user.role==='admin'&&['email','unlink_email','password','delete'].includes(action))return;
 if((action==='unlink_email'&&!user.githubLogin)||(action==='unlink_github'&&!user.email)){toast('邮箱和 GitHub 至少需要保留一个');return;}
 $('account-dialog')?.remove();
 const dialog=document.createElement('dialog');dialog.id='account-dialog';dialog.className='account-dialog';dialog.setAttribute('aria-labelledby','account-action-title');document.body.append(dialog);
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
  else if(action==='delete')fields=`<label class="account-confirm-name"><span>请输入账户名 <strong>${esc(accountName)}</strong> 确认注销</span><input name="confirmation" autocomplete="off" spellcheck="false" required aria-describedby="account-action-warning"></label>`;
  else if(action==='github')fields='<p>在浏览器中选择要绑定的 GitHub 账号。</p>';
  else fields=`<label class="account-confirm-check"><input name="confirmUnlink" type="checkbox" required><span>我确认解绑 ${esc(target)}，已了解解绑后的影响</span></label>`;
  dialog.innerHTML=`<form class="account-form" id="account-action-form"><h2 id="account-action-title">${needsVerification?(destructive?titles[action]+' · 验证身份':'验证身份'):titles[action]}</h2>${destructive?`<div id="account-action-warning" class="account-action-warning"><strong>${action==='delete'?'即将注销账户 '+esc(accountName):'即将解绑 '+esc(target)}</strong><p>${warning}</p>${needsVerification?'<p>身份验证通过后，还需要你再次确认，才会执行此操作。</p>':''}</div>`:''}${fields}<p id="account-action-error" class="dialog-error" role="alert"></p><div class="dialog-actions"><button type="button" class="secondary" id="account-cancel">取消</button>${!needsVerification||method!=='github'?`<button type="submit" class="primary ${destructive&&!needsVerification?'danger-button':''}">${needsVerification?'继续':action==='delete'?'永久注销账户':action==='unlink_email'?'确认解绑邮箱':action==='unlink_github'?'确认解绑 GitHub':action==='github'?'前往 GitHub':'确认'}</button>`:''}</div></form>`;
  const form=$('account-action-form');let submitting=false;
  const confirmed=()=>!destructive||needsVerification||(action==='delete'?form.elements.confirmation.value===accountName:form.elements.confirmUnlink.checked);
  const updateConfirmation=()=>{const button=form.querySelector('[type=submit]');if(button)button.disabled=submitting||!confirmed();};
  form.addEventListener('input',updateConfirmation);updateConfirmation();
  $('account-cancel').onclick=()=>dialog.close();
  dialog.querySelectorAll('[data-verify-method]').forEach(button=>button.onclick=()=>{method=button.dataset.verifyMethod;draw();});
  if($('account-send-code'))$('account-send-code').onclick=async e=>{
   const button=e.currentTarget;if(form.elements.email&&!form.elements.email.reportValidity())return;button.disabled=true;
   try{await window.water.cloud('account_code',{purpose:needsVerification?'security':'bind',email:form.elements.email?.value||''});let seconds=60;button.textContent=`${seconds} 秒后重发`;const timer=setInterval(()=>{if(!button.isConnected){clearInterval(timer);return;}seconds--;button.textContent=seconds?`${seconds} 秒后重发`:'发送验证码';if(!seconds){button.disabled=false;clearInterval(timer);}},1000);}catch(e){$('account-action-error').textContent=e.message||String(e);button.disabled=false;}
  };
  if($('account-github-verify'))$('account-github-verify').onclick=()=>githubForAccount(action,true,dialog);
  form.onsubmit=async e=>{
   e.preventDefault();if(submitting||!dialog.open)return;
   const error=dialog.querySelector('#account-action-error');
   if(state.account?.user.id!==expectedAccount){error.textContent='账户已变更，请关闭后重试';return;}
   if(!confirmed()){error.textContent=action==='delete'?'请输入完整账户名确认注销':'请先勾选解绑确认';return;}
   const data=Object.fromEntries(new FormData(form));submitting=true;updateConfirmation();error.textContent='';
   try{
    if(needsVerification){await window.water.cloud('account_verify',data);if(dialog.open&&state.account?.user.id===expectedAccount)openAccountAction(action,true);return;}
    if(action==='password'&&data.password!==data.confirmPassword)throw Error('两次密码不一致');
    if(action==='github'){await githubForAccount(action,false,dialog);return;}
    // 账户名只用于本次确认，服务端继续校验已有的注销确认字段。
    if(action==='delete')data.confirmation='注销';
    delete data.confirmUnlink;delete data.confirmPassword;
    state=await window.water.cloud('account_action',{action,...data});dialog.close();render();
   }catch(e){error.textContent=e.message||String(e);}finally{submitting=false;updateConfirmation();}
  };
 }
 draw();dialog.showModal();if(destructive)dialog.querySelector('#account-cancel').focus();
}
async function githubForAccount(action,verify,dialog){
 const expected=state.account?.user.id;
 dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{
  if(!window.water.desktop&&verify)sessionStorage.setItem('qingyin-account-action',JSON.stringify({action,userId:expected}));
  await window.water.cloud('github_start',{bind:true,verify});
  if(!window.water.desktop)return;
  const end=Date.now()+600000;
  while(dialog.open&&Date.now()<end){await new Promise(resolve=>setTimeout(resolve,2000));if(state.account?.user.id!==expected)throw Error('账户已变更，请重试');const result=await window.water.cloud('github_finish');if(!dialog.open)return;if(state.account?.user.id!==expected)throw Error('账户已变更，请重试');if(result.pending)continue;if(verify){if(!result.verified)throw Error('身份验证未完成');openAccountAction(action,true);}else{state=result;dialog.close();render();}return;}
  throw Error('授权已取消或超时');
 }catch(e){sessionStorage.removeItem('qingyin-account-action');if(dialog.open&&$('account-action-error'))$('account-action-error').textContent=e.message||String(e);dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
