function githubMark(){return "<svg viewBox=\"0 0 16 16\" aria-hidden=\"true\" width=\"20\" height=\"20\" fill=\"currentColor\"><path d=\"M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38v-1.49c-2.23.48-2.7-.95-2.7-.95-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.22.82 1.22.82.71 1.21 1.87.86 2.33.66.07-.52.28-.86.51-1.06-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z\"/></svg>";}
let githubProviders,githubProviderRequest,githubPending=false,githubAttempt=0;
async function bindGithub(){
 const container=$('github-auth');if(!container)return;
 if(state.account?.user.githubLogin){container.innerHTML=githubConnection(state.account.user.githubLogin);return;}
 try{
  githubProviderRequest ||= window.water.cloud('providers').finally(()=>{githubProviderRequest=null;});
  githubProviders = await githubProviderRequest;
  if(!container.isConnected)return;
  if(!githubProviders.github){container.replaceChildren();return;}
  const bind=!!state.account;
  container.innerHTML=bind?githubConnection():`<div class="github-login"><button type="button" class="github-button" id="github-login" ${githubPending?'disabled':''}>${githubMark()}<span>${githubPending?'等待浏览器授权…':bind?'绑定 GitHub':'使用 GitHub 登录'}</span></button>${githubPending?'<button type="button" class="text-button" id="github-cancel">取消</button>':''}<p id="github-error" role="status"></p></div>${bind?'':'<div class="auth-divider"><span>或使用邮箱</span></div>'}`;
  if($('github-cancel'))$('github-cancel').onclick=()=>{githubAttempt++;githubPending=false;window.water.cloud('github_cancel').catch(()=>{});bindGithub();};
  $('github-login').onclick=async()=>{
   const attempt=++githubAttempt;githubPending=true;bindGithub();
   try{
    const rememberMe=$('auth-form')?.elements.rememberMe?.checked??true;
    await window.water.cloud('github_start',{bind,rememberMe});
    if(!window.water.desktop)return;
    const end=Date.now()+600000;
    while(attempt===githubAttempt&&Date.now()<end){
     await new Promise(resolve=>setTimeout(resolve,2000));
     if(attempt!==githubAttempt)return;
     const result=await window.water.cloud('github_finish');
     if(!result.pending){githubPending=false;state=result;render();return;}
    }
    if(attempt===githubAttempt)throw Error('授权已超时，请重试');
   }catch(error){
    if(attempt!==githubAttempt)return;
    githubPending=false;await bindGithub();if($('github-error'))$('github-error').textContent=error.message||String(error);
   }
  };
 }catch{githubProviders=null;if(container.isConnected){container.innerHTML='<div class="github-login"><button type="button" class="text-button" id="github-retry">重新加载 GitHub 登录</button></div>';$('github-retry').onclick=bindGithub;}}
}
window.addEventListener('focus',()=>{if(!githubPending)bindGithub();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!githubPending)bindGithub();});
setInterval(()=>{if(!document.hidden&&!githubPending)bindGithub();},30000);
function githubConnection(login=''){
 return `<h3>关联账户</h3><div class="connection-row"><span class="connection-icon">${githubMark()}</span><div class="connection-identity"><strong>GitHub</strong><span>${login?esc(login):'未绑定'}</span></div><div class="connection-actions">${login?'<span class="connection-status">已绑定</span>':`<button type="button" class="secondary" id="github-login" ${githubPending?'disabled':''}>${githubPending?'等待授权…':'绑定'}</button>${githubPending?'<button type="button" class="text-button" id="github-cancel">取消</button>':''}`}</div></div>${login?'':'<p id="github-error" class="connection-error" role="status"></p>'}`;
}
