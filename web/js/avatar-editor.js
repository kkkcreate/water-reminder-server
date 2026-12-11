let avatarSaving=false;
function avatarEditorMarkup(user){
 return `<div class="avatar-edit-wrap">${avatarMarkup(user,true)}<button class="secondary avatar-edit-button" id="edit-avatar" aria-label="编辑头像" ${avatarSaving?'disabled':''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 3.5 4 4M3 17l4.5-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L3 17Z"/></svg>编辑</button></div>`;
}
function bindAvatarEditor(){
 const button=$('edit-avatar'),fileInput=$('avatar-file'),expected=state.account.user.id;
 if(!button||!fileInput)return;
 button.onclick=()=>{if(!avatarSaving)fileInput.click();};
 const save=async file=>{
  if(avatarSaving||state.account?.user.id!==expected)return;
  avatarSaving=true;button.disabled=true;
  try{
   const image=await prepareAvatar(file);
   if(state.account?.user.id!==expected)return;
   const next=await window.water.cloud('avatar',{image});
   if(state.account?.user.id!==expected)return;
   state=next;render();toast('头像已更新');
  }catch(error){toast(error.message||String(error));}
  finally{avatarSaving=false;const current=$('edit-avatar');if(current)current.disabled=false;fileInput.value='';}
 };
 fileInput.onchange=()=>{const file=fileInput.files[0];if(file)save(file);};
}
