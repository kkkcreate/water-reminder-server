function authPasswordField(name,label,toggle,current){
 const id='auth-'+name;
 const input=`<input id="${id}" name="${name}" type="password" autocomplete="${current?'current-password':'new-password'}" minlength="12" maxlength="72" ${!current&&name==='password'?'placeholder="至少 12 个字符"':''} required>`;
 return `<label for="${id}">${label}</label><div class="auth-password-field">${input}${toggle?`<button type="button" class="password-toggle" data-password-toggle="${name}" aria-controls="${id}" aria-label="显示${label}" aria-pressed="false">显示</button>`:''}</div>`;
}
function authPage() {
 const registering=authMode==='register',resetting=authMode==='reset_password';
 return `<div class="auth-shell"><section class="card account-card auth-card"><div class="auth-heading"><img src="assets/logo.png" width="44" height="44" alt="轻饮"><h2>${resetting?'找回密码':registering?'创建轻饮账户':'登录轻饮'}</h2></div>${state.runtime.authNotice?`<div class="notice" role="status">${esc(state.runtime.authNotice)}${state.runtime.authRetry?'<button type="button" class="text-button" id="retry-login">重新连接</button>':''}</div>`:''}${authMode==='login'?'<div id="github-auth"></div>':''}<form id="auth-form" class="account-form"><label>${authMode==='login'?'用户名或邮箱':'邮箱'}<input name="email" type="${authMode==='login'?'text':'email'}" autocomplete="username" maxlength="254" required></label>${authMode!=='login'?'<label>邮箱验证码<div class="inline"><input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码" required><button class="secondary" type="button" id="send-email-code">发送验证码</button></div></label>':''}${authPasswordField('password',resetting?'新密码':'密码',registering,authMode==='login')}${authMode!=='login'?authPasswordField('confirmPassword','确认密码',registering,false):''}${registering?'<label>用户名<input name="username" minlength="3" maxlength="32" pattern="[a-zA-Z0-9_][a-zA-Z0-9_.\\-]{2,31}" autocomplete="username" required></label><label>昵称<input name="nickname" maxlength="40" autocomplete="nickname" required></label>':''}${authMode==='login'?'<div class="auth-options"><label class="remember-login"><input type="checkbox" name="rememberMe" checked><span>30 天免登录</span></label><button type="button" class="text-button" data-auth-mode="reset_password">忘记密码？</button></div>':''}<p id="auth-error" role="status"></p><button type="submit" class="primary wide">${registering?'注册':resetting?'重设密码':'登录'}</button></form><div class="auth-footer">${registering||resetting?'<button type="button" class="text-button" data-auth-mode="login">返回登录</button>':'<span>还没有账户？</span><button type="button" class="text-button" data-auth-mode="register">注册</button>'}</div></section></div>`;
}

function bindAuth() {
  bindGithub();
  document.querySelectorAll('[data-auth-mode]').forEach(b=>b.onclick=()=>{authMode=b.dataset.authMode;syncPageUrl(true);render();});
  if($('retry-login'))$('retry-login').onclick=()=>run(async()=>{state=await window.water.cloud('restore');render();});
  const form=$('auth-form');if(!form)return;
  form.querySelectorAll('[data-password-toggle]').forEach(button=>button.onclick=()=>{
    const input=form.elements[button.dataset.passwordToggle],visible=input.type==='password';
    input.type=visible?'text':'password';button.textContent=visible?'隐藏':'显示';
    button.setAttribute('aria-pressed',String(visible));
    button.setAttribute('aria-label',(visible?'隐藏':'显示')+(input.name==='confirmPassword'?'确认密码':'密码'));
  });
  if($('send-email-code'))$('send-email-code').onclick=async e=>{
    const button=e.currentTarget;
    for(const name of ['email']){const input=form.elements[name];if(input&&!input.reportValidity())return;}
    const value=Object.fromEntries(new FormData(form));value.purpose=authMode==='register'?'register':'reset';
    button.disabled=true;$('auth-error').textContent='正在发送验证码…';
    try{
      const result=await window.water.cloud('send_code',value);
      $('auth-error').textContent='';let remaining=60;button.textContent=`${remaining} 秒后重发`;
      const timer=setInterval(()=>{if(!button.isConnected){clearInterval(timer);return;}remaining--;button.textContent=remaining?`${remaining} 秒后重发`:'发送验证码';if(!remaining){button.disabled=false;clearInterval(timer);}},1000);
    }catch(error){if($('auth-error'))$('auth-error').textContent=error.message||String(error);button.disabled=false;}
  };
  form.onsubmit=async e=>{
    e.preventDefault();const action=authMode,value=Object.fromEntries(new FormData(form));value.rememberMe=action==='login'&&form.elements.rememberMe.checked;
    if(new TextEncoder().encode(value.password).length>72){$('auth-error').textContent='密码最多 72 字节，中文字符会占多个字节';return;}
    if(action!=='login'&&value.password!==value.confirmPassword){$('auth-error').textContent='两次输入的密码不一致';return;}
    form.querySelector('[type=submit]').disabled=true;$('auth-error').textContent='正在处理…';
    try{
      const result=await window.water.cloud(action,value);
      if(action==='reset_password'){authMode='login';syncPageUrl(true);render();$('auth-error').textContent=result.message;}
      else{state=result;render();}
    }catch(error){if($('auth-error'))$('auth-error').textContent=error.message||String(error);}
    finally{form.querySelector('[type=submit]').disabled=false;}
  };
}
