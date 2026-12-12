if (window.__TAURI__) {
const invoke = async (command, args) => { try { return await window.__TAURI__.core.invoke(command,args); } catch(e) { throw new Error(String(e)); } };
window.water = {
 desktop: true,
 localRecords:operation=>invoke('local_records',{operation}),
 floatingBallStatus:()=>invoke('floating_ball_status'),setFloatingBall:enabled=>invoke('set_floating_ball',{enabled}),
 floatingBallAmount:()=>invoke('floating_ball_amount'),setFloatingBallAmount:amount=>invoke('set_floating_ball_amount',{amount}),
 watchRelease:version=>invoke('watch_release',{version}),
 updateStatus:()=>invoke('update_status'),acknowledgeUpdate:()=>invoke('acknowledge_update'),checkUpdate:()=>invoke('check_update'),downloadUpdate:()=>invoke('download_update'),installUpdate:()=>invoke('install_update'),
 setAutomaticUpdates:enabled=>invoke('set_automatic_updates',{enabled}),
 onUpdateProgress:async fn=>window.__TAURI__.event.listen('update-progress',event=>fn(event.payload)),
 cloud: (action,value={}) => invoke('cloud_action',{action,value}),
 getState: () => invoke('get_state'), add: (amount,day) => invoke('add_water',{amount,day:day||null}), remove: id => invoke('remove_water',{id}),
 saveSettings: value => invoke('save_settings',{value}), preview: placement => invoke('preview_reminder',{placement}),
 dismiss: snooze => invoke('dismiss_reminder',{snooze}), closePreview: () => invoke('close_preview'),
 export: () => invoke('export_data'), import: () => invoke('import_data'),
 subscribe: fn => { let canceled=false,unlisten; window.__TAURI__.event.listen('state-changed',event=>fn(event.payload)).then(stop=>{if(canceled)stop();else unlisten=stop;}); return ()=>{canceled=true;unlisten?.();}; }
};
window.addEventListener('DOMContentLoaded',async()=>{
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 try{
  const first=await window.water.getState();if(!first.runtime.smoke||location.pathname.includes('reminder'))return;
  await sleep(1500);
  if(!document.body.innerText.includes('今日饮水'))throw Error('主界面未加载');
  for(const amount of [450,500]){
   const before=await window.water.getState();const added=await window.water.add(amount);
   if(added.records.length!==before.records.length+1||added.records.at(-1).amount!==amount)throw Error('记录数量不正确');
   const id=added.records.at(-1).id;
   if(amount===450){
    const local=await window.water.localRecords({action:'list'});
    if(!local.records.some(r=>r.id===id))throw Error('本地列表未显示刚添加的记录');
    await window.water.localRecords({action:'remove',id,revision:local.revision});
    if((await window.water.getState()).records.length!==before.records.length)throw Error('本地删除未生效');
   }else await window.water.remove(id);
  }
  for(const page of ['calendar','stats','settings','account','sync','leaderboard']){document.querySelector(`nav [data-page="${page}"]`).click();await sleep(100);if(!document.querySelector('#content').textContent.trim())throw Error('页面为空');}
  document.querySelector('nav [data-page="account"]').click();
  for(const mode of ['login','register','reset_password']){
   const back=document.querySelector('[data-auth-mode="login"]');if(back){back.click();await sleep(50);}
   if(mode!=='login')document.querySelector(`[data-auth-mode="${mode}"]`).click();await sleep(100);
   const form=document.querySelector('#auth-form');
   if(!form?.elements.email||form.elements.server)throw Error('账户表单未使用内置服务器配置');
   if(mode==='login'&&!form.elements.rememberMe?.checked)throw Error('30 天免登录未默认勾选');
   if(mode!=='login'&&form.elements.rememberMe)throw Error('免登录选项出现在非登录表单');
  }
  const originalBall=await window.water.floatingBallStatus();
  for(const enabled of [true,false,originalBall]){await window.water.setFloatingBall(enabled);if(await window.water.floatingBallStatus()!==enabled)throw Error('悬浮球开关未保存');}
  const originalBallAmount=await window.water.floatingBallAmount();
  await window.water.setFloatingBallAmount(275);
  if(await window.water.floatingBallAmount()!==275)throw Error('悬浮球加水量未保存');
  const beforeBallAdd=await window.water.getState(),afterBallAdd=await invoke('add_floating_ball_water',{expectedAccount:null});
  if(afterBallAdd.records.length!==beforeBallAdd.records.length+1||afterBallAdd.records.at(-1).amount!==275)throw Error('悬浮球加水量未应用到实际记录');
  await window.water.remove(afterBallAdd.records.at(-1).id);await window.water.setFloatingBallAmount(originalBallAmount);
  let wrongAccountRejected=false;try{await invoke('add_floating_ball_water',{expectedAccount:999999});}catch{wrongAccountRejected=true;}
  if(!wrongAccountRejected||(await window.water.getState()).records.length!==beforeBallAdd.records.length)throw Error('悬浮球账户切换保护未生效');
  const originalUpdate=(await window.water.updateStatus()).automatic;
  await window.water.setAutomaticUpdates(false);if((await window.water.updateStatus()).automatic!==false)throw Error('关闭自动更新未保存');
  await window.water.setAutomaticUpdates(true);if((await window.water.updateStatus()).automatic!==true)throw Error('开启自动更新未保存');
  await window.water.setAutomaticUpdates(originalUpdate);
  const original=(await window.water.getState()).settings;
  document.querySelector('nav [data-page="settings"]').click();
  if(first.runtime.platform==='macos'&&(!document.querySelector('[name="autoStart"][aria-label="登录时启动"]')||!document.querySelector('[name="closeAction"]').textContent.includes('隐藏到菜单栏')))throw Error('Mac 偏好设置未正确加载');
  const updates=document.createElement('div');updates.innerHTML=distributionPage();
  const client=first.runtime.platform==='macos'?'macOS 客户端':'Windows 客户端';
  if(!updates.textContent.includes(client)||updates.querySelector('.platform-downloads,a[href]'))throw Error('客户端更新页出现了错误的下载入口');
  const quick=document.querySelector('[name="quick0"]');quick.value='320';quick.dispatchEvent(new Event('change',{bubbles:true}));
  const closing=document.querySelector('[name="closeAction"]');closing.value='exit';closing.dispatchEvent(new Event('change',{bubbles:true}));
  for(let i=0;i<40;i++){const saved=await window.water.getState();if(saved.settings.quickAmounts[0]===320&&saved.settings.closeAction==='exit')break;await sleep(100);}
  const saved=await window.water.getState();if(saved.settings.quickAmounts[0]!==320||saved.settings.closeAction!=='exit')throw Error('即时设置保存失败');
  await window.water.saveSettings(original);
  for(let i=0;i<40;i++){if((await window.water.getState()).runtime.displayMonitor==='ready')break;await sleep(250);}
  if((await window.water.getState()).runtime.displayMonitor!=='ready')throw Error('原生显示监听未就绪');
  await window.water.preview('center');await sleep(1000);await window.water.closePreview();
  await invoke('smoke_result',{ok:true,message:'桌面 WebView 界面、IPC、450/500 ml 记录删除、日历统计设置、自动更新开关持久保存、原生电源监听及提醒窗口创建通过'});
 }catch(e){await invoke('smoke_result',{ok:false,message:String(e)});}
});

}
