let accountMenuBusy=false;
function closeAccountMenu(restoreFocus=false){
 const menu=document.getElementById('account-menu'),button=document.getElementById('web-account');if(!menu||!button)return;
 menu.hidden=true;button.setAttribute('aria-expanded','false');
 if(restoreFocus)button.focus();
}
function openAccountMenu(last=false){
 if(accountMenuBusy)return;
 const menu=$('account-menu');if(!menu)return;
 menu.hidden=false;$('web-account').setAttribute('aria-expanded','true');
 const items=menu.querySelectorAll('[role=menuitem]');(last?items[items.length-1]:items[0])?.focus();
}
async function accountMenuAction(action){
 if(accountMenuBusy)return;
 closeAccountMenu();
 if(action==='settings'){navigatePage('account');return;}
 if(action==='login'||action==='register'){authMode=action==='register'?'register':'login';navigatePage('account');return;}
 if(!['switch','logout'].includes(action))return;
 accountMenuBusy=true;$('web-account').disabled=true;
 try{
  state=await window.water.cloud('logout');
  authMode='login';profileDraft={userId:null,values:{}};$('account-dialog')?.remove();
  navigatePage(action==='switch'?'account':'today');
  if(action==='switch')document.querySelector('#auth-form [name=email]')?.focus();
 }catch(error){toast(error.message||String(error));}
 finally{accountMenuBusy=false;$('web-account').disabled=false;}
}
function renderAccountMenu(){
 const button=$('web-account'),menu=$('account-menu');if(!button||!menu)return;
 const user=state.account?.user;
 closeAccountMenu();button.hidden=false;button.disabled=accountMenuBusy;
 button.setAttribute('aria-label',user?`${user.nickname||user.username||'我的'}的账户菜单`:'访客账户菜单');
 button.innerHTML=user?avatarMarkup(user):'<span class="avatar guest-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg></span>';
 const image=button.querySelector('img');
 if(image)image.addEventListener('error',()=>{if(image.isConnected)button.innerHTML=avatarMarkup({...user,avatar:''});},{once:true});
 menu.innerHTML=user?`<div class="account-menu-identity" role="presentation"><strong>${esc(user.nickname||user.username||'我的账户')}</strong><span>${esc(user.username?'@'+user.username:user.email||user.githubLogin||'')}</span></div><button type="button" role="menuitem" data-account-action="settings">用户设置</button><button type="button" role="menuitem" data-account-action="switch">切换账号</button><div class="account-menu-divider" role="separator"></div><button type="button" role="menuitem" data-account-action="logout">退出登录</button>`:'<div class="account-menu-identity" role="presentation"><strong>尚未登录</strong><span>当前饮水记录保存在本机</span></div><button type="button" role="menuitem" data-account-action="login">登录</button><button type="button" role="menuitem" data-account-action="register">注册</button>';
 button.onclick=()=>menu.hidden?openAccountMenu():closeAccountMenu(true);
 button.onkeydown=event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();openAccountMenu(event.key==='ArrowUp');}};
 menu.querySelectorAll('[role=menuitem]').forEach(item=>item.onclick=()=>accountMenuAction(item.dataset.accountAction));
 menu.onkeydown=event=>{
  const items=[...menu.querySelectorAll('[role=menuitem]')],index=items.indexOf(document.activeElement);
  if(event.key==='Escape'){event.preventDefault();closeAccountMenu(true);}
  else if(event.key==='Tab')closeAccountMenu(true);
  else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
   event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next]?.focus();
  }
 };
}
document.addEventListener('pointerdown',event=>{if(!event.target.closest('.account-menu-wrap'))closeAccountMenu();});
document.addEventListener('focusin',event=>{if(!event.target.closest('.account-menu-wrap'))closeAccountMenu();});
