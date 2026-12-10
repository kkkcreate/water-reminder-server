let githubProviders,githubPending=false,githubAttempt=0;
async function bindGithub(){
 const container=$('github-auth');if(!container)return;
 if(state.account?.user.githubLogin){container.innerHTML=`<div class="github-linked">GitHub <strong>${esc(state.account.user.githubLogin)}</strong><span>已绑定</span></div>`;return;}
 try{
  githubProviders ||= await window.water.cloud('providers');
  if(!container.isConnected||!githubProviders.github)return;
  const bind=!!state.account;
  container.innerHTML=`<div class="github-login"><button type="button" class="secondary" id="github-login" ${githubPending?'disabled':''}>${githubPending?'等待浏览器授权…':bind?'绑定 GitHub':'使用 GitHub 登录'}</button>${githubPending?'<button type="button" class="text-button" id="github-cancel">取消</button>':''}<p id="github-error" role="status"></p></div>`;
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
 }catch{githubProviders=null;}
}
