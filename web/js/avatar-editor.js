let avatarSaving=false;
function avatarEditorMarkup(user){
 return `<div class="avatar-edit-wrap">${avatarMarkup(user,true)}<button class="secondary avatar-edit-button" id="edit-avatar" aria-label="编辑头像" aria-haspopup="menu" aria-expanded="false" aria-controls="avatar-edit-menu" ${avatarSaving?'disabled':''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 3.5 4 4M3 17l4.5-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L3 17Z"/></svg>编辑</button><div class="account-menu avatar-edit-menu" id="avatar-edit-menu" role="menu" aria-label="编辑头像" hidden><button role="menuitem" id="upload-avatar">更换头像</button><button role="menuitem" id="remove-avatar" ${user.avatar?'':'disabled'}>删除头像</button></div></div>`;
}
function closeAvatarEditor(focus=false){
 const menu=document.getElementById('avatar-edit-menu'),button=document.getElementById('edit-avatar');
 if(!menu||!button)return;
 menu.hidden=true;button.setAttribute('aria-expanded','false');if(focus)button.focus();
}
function bindAvatarEditor(){
 const button=$('edit-avatar'),menu=$('avatar-edit-menu'),fileInput=$('avatar-file'),expected=state.account.user.id;
 if(!button||!menu)return;
 const items=()=>[...menu.querySelectorAll('[role=menuitem]:not(:disabled)')];
 const open=(last=false)=>{if(avatarSaving)return;menu.hidden=false;button.setAttribute('aria-expanded','true');const list=items();(last?list.at(-1):list[0])?.focus();};
 button.onclick=()=>menu.hidden?open():closeAvatarEditor(true);
 button.onkeydown=event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();open(event.key==='ArrowUp');}};
 menu.onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();closeAvatarEditor(true);}
  else if(event.key==='Tab')closeAvatarEditor(true);
  else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
   event.preventDefault();const list=items(),index=list.indexOf(document.activeElement);
   list[event.key==='Home'?0:event.key==='End'?list.length-1:(index+(event.key==='ArrowDown'?1:-1)+list.length)%list.length]?.focus();
  }
 };
 const save=async file=>{
  if(avatarSaving||state.account?.user.id!==expected)return;
  avatarSaving=true;button.disabled=true;closeAvatarEditor();
  try{
   const image=file?await prepareAvatar(file):'';
   if(state.account?.user.id!==expected)return;
   const next=await window.water.cloud('avatar',{image});
   if(state.account?.user.id!==expected)return;
   state=next;render();toast(file?'头像已更新':'头像已删除');
  }catch(error){toast(error.message||String(error));}
  finally{avatarSaving=false;const current=$('edit-avatar');if(current)current.disabled=false;fileInput.value='';}
 };
 $('upload-avatar').onclick=()=>{closeAvatarEditor(true);fileInput.click();};
 $('remove-avatar').onclick=()=>save(null);
 fileInput.onchange=()=>{const file=fileInput.files[0];if(file)save(file);};
}
document.addEventListener('pointerdown',event=>{if(!event.target.closest('.avatar-edit-wrap'))closeAvatarEditor();});
document.addEventListener('focusin',event=>{if(!event.target.closest('.avatar-edit-wrap'))closeAvatarEditor();});
