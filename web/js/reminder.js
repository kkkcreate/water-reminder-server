const preview=new URLSearchParams(location.search).get('preview')==='true';
const key=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
function render(s){const a=s.records.filter(r=>r.day===key()).reduce((n,r)=>n+r.amount,0);document.getElementById('summary').textContent=`今日已喝 ${a} ml · 目标 ${s.settings.goal} ml`;}
async function act(fn){try{await fn();}catch(e){document.getElementById('foot').textContent=e.message;}}
window.water.getState().then(render).catch(e=>{document.getElementById('summary').textContent=e.message;});
window.water.subscribe(render);
document.getElementById('close').onclick=()=>act(()=>preview?window.water.closePreview():window.water.dismiss(false));
document.getElementById('later').onclick=()=>act(()=>preview?window.water.closePreview():window.water.dismiss(true));
document.getElementById('drink').onclick=()=>act(()=>preview?window.water.closePreview():window.water.add(450));
document.getElementById('drink500').onclick=()=>act(()=>preview?window.water.closePreview():window.water.add(500));
if(preview){document.getElementById('foot').textContent='这是提醒预览 · 点击不会新增饮水记录';document.getElementById('foot').classList.add('preview');}
