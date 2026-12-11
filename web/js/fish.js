(() => {
 const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
 const bodyWidths=[1.25,2.55,3.25,3.65,3.7,3.4,2.8,2.1,1.4,.8,.45];
 const palettes=[
  {tail:'#c99360',top:'#e4b67e',middle:'#f3d6a5',bottom:'#d2a470',line:'#ba87583a',fin:'#b7835480',mouth:'#986d4a99'},
  {tail:'#689aa9',top:'#8dbbc9',middle:'#d0e6ed',bottom:'#6698ad',line:'#507f943a',fin:'#507f9480',mouth:'#496d8399'}
 ];
 const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
 const ease=value=>{const t=clamp(value,0,1);return t*t*t*(t*(t*6-15)+10);};
 class FishMotion {
  constructor(random=Math.random){
   this.random=random;this.x=62;this.y=93;this.angle=0;this.turnRate=0;this.speed=14;this.vx=14;this.vy=0;
   this.phase=0;this.time=0;this.nextTurn=0;this.nextJump=10+random()*14;this.mode='swim';this.modeTime=0;
   this.target={x:75,y:94};this.surface=62;this.scale=1;this.visible=true;this.ripples=[];this.drops=[];
   this.bend=0;this.turnIntent=0;this.waveAmplitude=.72;this.beat=8;this.raining=false;this.returnAfterRain=false;this.spine=[];this.updateSpine(0);
  }
  setRaining(value){
   if(this.raining===value)return;
   this.raining=value;
   if(value){
    this.returnAfterRain=false;
    this.nextJump=this.time+.15;
    this.target={x:62,y:Math.min(103,Math.max(25,this.surface+18))};this.nextTurn=this.time+2;
   }else{
    this.nextJump=this.time+18+this.random()*24;
    // 已经跃出时先完成入水；仍在水下准备时则自然转向深处。
    if(this.mode==='prepare'||this.mode==='burst'&&!this.noseExited)this.enter('swim');
    this.returnAfterRain=this.mode!=='swim';
    this.target={x:52+this.random()*20,y:Math.min(102,Math.max(84,this.surface+25))};this.nextTurn=this.time+3;
   }
  }
  updateSpine(dt,still=false){
   // 身体行波独立于移动路线；转向曲率提前建立，再由躯干带动尾部展开。
   let amplitude=.72,curve=-clamp(this.turnIntent*.22+this.turnRate*.28,-1.15,1.15);
   if(this.mode==='burst')amplitude=.95;
   if(this.mode==='jump'){
    const progress=clamp(this.modeTime/this.flightDuration,0,1);
    amplitude=.26;
    curve=-this.jumpDirection*.95*Math.sin(Math.PI*progress);
   }
   if(this.mode==='dive'){
    amplitude=.48;
    curve=-this.jumpDirection*.7*Math.exp(-this.modeTime*3);
   }
   const blend=1-Math.exp(-dt*10);
   this.waveAmplitude+=(amplitude-this.waveAmplitude)*blend;
   this.bend+=(curve-this.bend)*blend;
   if(still){this.waveAmplitude=0;this.bend=0;}
   const points=[{x:10,y:0,angle:0}],length=2.2;
   for(let i=1;i<=10;i++){
    const u=i/10;
    // 前躯稳定、后躯增幅；波峰向尾部传播，保持节长，避免橡皮筋式拉伸。
    const wave=Math.sin(this.phase-u*5.2)*this.waveAmplitude*Math.pow(u,1.15);
    const curl=this.bend*ease(u);
    const age=this.modeTime-u*.06;
    const recoil=!still&&this.mode==='dive'&&age>0?this.jumpDirection*.32*Math.sin(age*11)*Math.exp(-age*4):0;
    const previous=points[i-1];
    const angle=previous.angle+clamp(wave+curl+recoil-previous.angle,-.32,.32);
    points.push({x:previous.x-Math.cos(angle)*length,y:previous.y-Math.sin(angle)*length,angle});
   }
   // 以躯干中心定位，让摆尾改变轮廓，而不是把整条鱼甩离运动轨迹。
   const weights=[0,1,2,3,3,3,2,1,1,.5,.2];
   const mass=weights.reduce((sum,w)=>sum+w,0);
   const cx=points.reduce((sum,p,i)=>sum+p.x*weights[i],0)/mass;
   const cy=points.reduce((sum,p,i)=>sum+p.y*weights[i],0)/mass;
   this.spine=points.map(p=>({...p,x:p.x-cx,y:p.y-cy}));
  }
  worldPoint(point){
   const c=Math.cos(this.angle),s=Math.sin(this.angle);
   return {x:this.x+(point.x*c-point.y*s)*this.scale,y:this.y+(point.x*s+point.y*c)*this.scale};
  }
  tailTip(){
   const root=this.spine.at(-1),angle=root.angle+Math.sin(this.phase-5.2)*this.waveAmplitude*.35;
   return {x:root.x-Math.cos(angle)*4.5,y:root.y-Math.sin(angle)*4.5,angle};
  }
  contactPoints(){
   // 检查轮廓两侧及尾鳍边缘，不能只用中心点判断整条鱼是否离水。
   const points=this.spine.flatMap((point,i)=>[-1,1].map(side=>({
    x:point.x-Math.sin(point.angle)*bodyWidths[i]*side,
    y:point.y+Math.cos(point.angle)*bodyWidths[i]*side
   })));
   const tail=this.tailTip();
   for(const side of [-1,1])points.push({x:tail.x-Math.sin(tail.angle)*3.8*side,y:tail.y+Math.cos(tail.angle)*3.8*side});
   return points.map(point=>this.worldPoint(point));
  }
  beginFlight(){
   this.enter('jump');this.flightAngle=this.angle;this.nextJump=Infinity;
   const landingAngle=this.jumpDirection>0?1.12:Math.PI-1.12;
   this.flightRotation=wrap(landingAngle-this.angle);
   // 轨迹由出水动量决定，姿态用独立缓动曲线，不在最高点追着速度突然翻头。
   const distance=Math.max(0,this.surface-9*this.scale-this.y);
   this.flightDuration=(-this.vy+Math.sqrt(this.vy*this.vy+320*distance))/160;
  }
  chooseTarget(surface){
   for(let i=0;i<40;i++){
    const x=25+this.random()*74,y=surface+13+this.random()*Math.max(0,96-surface);
    if(Math.hypot(x-62,y-62)<42&&Math.hypot(x-this.x,y-this.y)>14){this.target={x,y};return;}
   }
   this.target={x:62,y:Math.min(102,surface+17)};
  }
  enter(mode){this.mode=mode;this.modeTime=0;if(mode==='burst')this.noseExited=false;}
  splash(strength,x=this.x){
   this.ripples.push({x,age:0,strength});
   for(let i=0;i<5;i++)this.drops.push({x,y:this.surface,vx:(this.random()-.5)*30*strength,vy:-(12+this.random()*18)*strength,age:0});
  }
  steer(angle,speed,dt,agility=2.8){
   const desired=clamp(wrap(angle-this.angle)*2.9,-agility,agility);
   this.turnIntent=desired;
   const cruising=this.avoid&&(this.mode==='swim'||this.mode==='prepare');
   this.turnRate+=cruising?clamp(desired-this.turnRate,-6*dt,6*dt):(desired-this.turnRate)*(1-Math.exp(-dt*5));
   this.angle=wrap(this.angle+this.turnRate*dt);
   this.speed+=cruising?clamp(speed-this.speed,-8*dt,8*dt):(speed-this.speed)*(1-Math.exp(-dt*2.8));
   this.vx=Math.cos(this.angle)*this.speed;this.vy=Math.sin(this.angle)*this.speed;
  }
  step(delta,surface,reduced=false){
   const dt=Math.min(.04,Math.max(0,delta));this.surface=surface;
   const wasVisible=this.visible;
   this.visible=surface<106;this.scale=clamp((124-surface)/48,.45,1)*(this.sizeMultiplier||1);
   if(this.raining&&this.visible&&!wasVisible)this.nextJump=this.time+.2;
   if(!this.visible){this.enter('swim');this.nextJump=this.time+12;this.ripples=[];this.drops=[];return;}
   if(reduced){this.x=62;this.y=Math.max(87,surface+9);this.angle=0;this.turnRate=0;this.turnIntent=0;this.speed=14;this.vx=14;this.vy=0;this.beat=8;this.phase=0;this.enter('swim');this.ripples=[];this.drops=[];this.updateSpine(0,true);return;}
   this.time+=dt;this.modeTime+=dt;
   this.ripples=this.ripples.filter(r=>(r.age+=dt)<.9);
   this.drops=this.drops.filter(d=>{d.age+=dt;d.x+=d.vx*dt;d.y+=d.vy*dt;d.vy+=150*dt;return d.age<.6&&d.y<surface+1;});
   const canJump=this.jumpAllowed!==false&&(this.raining?surface>32&&surface<102:surface>36&&surface<78);
   if(['prepare','burst'].includes(this.mode)&&(!canJump&&!(this.mode==='burst'&&this.noseExited)||this.modeTime>12)){
    this.enter('swim');this.nextJump=this.time+12;this.nextTurn=0;
   }
   if(this.mode==='jump'){
    this.x+=this.vx*dt;this.y+=this.vy*dt+80*dt*dt;this.vy+=160*dt;
    const pose=this.flightAngle+this.flightRotation*ease(this.modeTime/this.flightDuration);
    const rotation=clamp(wrap(pose-this.angle),-8*dt,8*dt);
    this.angle=wrap(this.angle+rotation);this.turnRate=dt?rotation/dt:0;this.speed=Math.hypot(this.vx,this.vy);
   }else if(this.mode==='dive'){
    // 鱼头接触水面后，水阻随浸入比例增加；尾巴仍在空中时不立即恢复巡游。
    const contact=this.contactPoints(),wet=contact.filter(p=>p.y>=surface).length/contact.length;
    const damping=Math.exp(-dt*(1.5+wet*3));
    const targetAngle=Math.atan2(.9,this.jumpDirection);
    this.turnRate+=(clamp(wrap(targetAngle-this.angle)*3,-2,2)-this.turnRate)*(1-Math.exp(-dt*8));
    this.angle=wrap(this.angle+this.turnRate*dt);
    this.vx=this.vx*damping+Math.cos(this.angle)*14*(1-damping);
    this.vy=this.vy*damping+Math.sin(this.angle)*14*(1-damping);
    this.speed=Math.hypot(this.vx,this.vy);this.x+=this.vx*dt;this.y+=this.vy*dt;
    if(this.modeTime>.65&&wet===1&&this.speed<23){
     this.enter('swim');this.turnIntent=0;
     // 两次跃起之间先向水下游一段，保留随机停留时间，避免连续弹跳。
     this.nextJump=this.time+(this.raining?1.1+this.random()*.8:18+this.random()*24);
     this.nextTurn=0;
     if(this.raining||this.returnAfterRain){
      this.target={x:48+this.random()*28,y:Math.min(103,Math.max(this.returnAfterRain?84:0,surface+22+this.random()*8))};
      this.nextTurn=this.time+(this.raining?1.1:3);this.returnAfterRain=false;
     }
    }
   }else{
    if(this.mode==='swim'&&this.time>=this.nextJump&&canJump){
     this.enter('prepare');this.jumpDirection=this.x>62?-1:1;
     this.target=this.raining?{x:62-this.jumpDirection*12*this.scale,y:Math.min(103,surface+20*this.scale)}:{x:62-this.jumpDirection*15,y:surface+22};
     if(this.jumpSide){this.jumpDirection=this.jumpSide;this.target={x:62+this.jumpSide*5,y:Math.min(100,surface+20*this.scale)};}
    }
    if(this.mode==='swim'&&(this.time>=this.nextTurn||Math.hypot(this.target.x-this.x,this.target.y-this.y)<8)){
     this.chooseTarget(surface);this.nextTurn=this.time+2.4+this.random()*3;this.cruiseSpeed=11+this.random()*9;
    }
    if(this.draining)this.target={x:this.x+(62-this.x)*.2,y:106};
    let desiredAngle=Math.atan2(this.target.y-this.y,this.target.x-this.x);
    let desiredSpeed=(this.cruiseSpeed||15)*(.88+.12*Math.sin(this.time*1.7));
    if(this.mode==='prepare'){
     desiredSpeed=this.raining?Math.min(32,Math.max(7,Math.hypot(this.target.x-this.x,this.target.y-this.y)*2)):15;
     if(this.raining&&Math.abs(wrap(desiredAngle-this.angle))>1)desiredSpeed=8;
     if(Math.hypot(this.target.x-this.x,this.target.y-this.y)<6){this.enter('burst');}
    }
    if(this.mode==='burst'){
     // 先在水下转向并摆尾加速，真正越过水面才切换为空中运动，不重设坐标。
     desiredAngle=Math.atan2(-1,this.jumpDirection*(this.jumpSide ? .28 : .42));
     const aligned=Math.abs(wrap(desiredAngle-this.angle))<.3;
     desiredSpeed=aligned?clamp(64+(surface-40)*.4,64,78)*(this.raining?Math.sqrt(this.scale):1):10;
    }
    if(this.mode==='swim'||this.mode==='prepare'){
     // 根据前方距离提前绕开球壁和水面，不依靠碰壁后反弹或瞬间翻面。
     const look=this.raining&&this.mode==='prepare'?6*this.scale+this.speed*.15:12*this.scale+this.speed*.6;
     const px=this.x+Math.cos(this.angle)*look,py=this.y+Math.sin(this.angle)*look;
     if(Math.hypot(px-62,py-62)>46||py<surface+8*this.scale){
      const safeY=Math.min(103,Math.max(surface+18,78));
      desiredAngle=Math.atan2(safeY-this.y,62-this.x);desiredSpeed=Math.min(desiredSpeed,this.raining?20:12);
     }
    }
    if(this.draining){desiredAngle=Math.atan2(Math.max(0,106-this.y),(62-this.x)*.2);desiredSpeed=this.y>102?5:18;}
    if(this.avoid&&(this.mode==='swim'||this.mode==='prepare'))({angle:desiredAngle,speed:desiredSpeed}=this.avoid(desiredAngle,desiredSpeed));
    this.steer(desiredAngle,desiredSpeed,dt,this.mode==='burst'?3.5:this.raining&&this.mode==='prepare'?4:2.8);
    this.x+=this.vx*dt;this.y+=this.vy*dt;
    if((this.mode==='swim'||this.mode==='prepare')&&!this.avoid){
     const radius=54-2*this.scale;
     const minimum=this.draining?Math.min(this.y,surface+5*this.scale):surface+5*this.scale;
     this.y=clamp(this.y,minimum,62+radius);
     const distance=Math.hypot(this.x-62,this.y-62);
     if(distance>radius){this.x=62+(this.x-62)*radius/distance;this.y=62+(this.y-62)*radius/distance;}
    }
   }
   if(this.mode==='dive'){
    const radius=54-2*this.scale,distance=Math.hypot(this.x-62,this.y-62);
    if(distance>radius){this.x=62+(this.x-62)*radius/distance;this.y=62+(this.y-62)*radius/distance;}
   }
   const beat=this.mode==='jump'?6:this.mode==='burst'?19:5+this.speed*.25;
   this.beat+=(beat-this.beat)*(1-Math.exp(-dt*8));this.phase+=dt*this.beat;
   this.updateSpine(dt);
   const nose=this.worldPoint(this.spine[0]);
   if(this.mode==='burst'){
    const contacts=this.contactPoints();
    if(!this.noseExited&&nose.y<surface){this.noseExited=true;this.splash(.45,nose.x);}
    if(Math.max(...contacts.map(p=>p.y))<surface&&this.vy<-15)this.beginFlight();
   }else if(this.mode==='jump'&&this.vy>0&&nose.y>=surface){
    this.enter('dive');this.splash(.9,nose.x);
   }

  }
  draw(context){
   const palette=this.palette||palettes[0];
   const surface=this.surface;
   for(const r of this.ripples){const p=r.age/.9;context.strokeStyle=`rgba(231,244,232,${(1-p)*.8})`;context.lineWidth=.8;context.beginPath();context.ellipse(r.x,surface+1,3+p*16*r.strength,1+p*2.5,0,0,Math.PI*2);context.stroke();}
   context.fillStyle='#dceee1';for(const d of this.drops){context.globalAlpha=Math.max(0,1-d.age/.6);context.beginPath();context.arc(d.x,d.y,.8,0,Math.PI*2);context.fill();}context.globalAlpha=1;
   context.save();context.translate(this.x,this.y);context.rotate(this.angle);context.scale(this.scale,this.scale);
   // 身体两侧由脊椎法线展开，头、躯干、尾柄与鱼鳍共享同一套弯曲骨架。
   const spine=this.spine,widths=bodyWidths;
   const offset=(point,side,distance)=>({x:point.x-Math.sin(point.angle)*distance*side,y:point.y+Math.cos(point.angle)*distance*side});
   const nose=spine[0];
   const headPoint=(forward,side)=>({x:nose.x+forward,y:nose.y+side});
   const outline=side=>spine.map((point,i)=>i===0?headPoint(-.9,side*widths[0]):offset(point,side,widths[i]));
   const smooth=points=>{
    for(let i=1;i<points.length-1;i++)context.quadraticCurveTo(points[i].x,points[i].y,(points[i].x+points[i+1].x)/2,(points[i].y+points[i+1].y)/2);
    const last=points.at(-1);context.lineTo(last.x,last.y);
   };
   const root=spine.at(-1),tip=FishMotion.prototype.tailTip.call(this),tailAngle=tip.angle;
   const upper=offset(tip,-1,3.8),lower=offset(tip,1,3.8);
   context.fillStyle=palette.tail;context.beginPath();context.moveTo(root.x,root.y);context.quadraticCurveTo((root.x+upper.x)/2,(root.y+upper.y)/2-1,upper.x,upper.y);context.quadraticCurveTo(tip.x+Math.cos(tailAngle)*1.6,tip.y+Math.sin(tailAngle)*1.6,lower.x,lower.y);context.closePath();context.fill();
   const gradient=context.createLinearGradient(0,-5,0,9);gradient.addColorStop(0,palette.top);gradient.addColorStop(.55,palette.middle);gradient.addColorStop(1,palette.bottom);context.fillStyle=gradient;
   const top=outline(-1),bottom=outline(1).reverse();
   context.beginPath();context.moveTo(top[0].x,top[0].y);smooth(top);context.lineTo(bottom[0].x,bottom[0].y);smooth(bottom);
   // 吻部保留宽度，以圆弧闭合上下轮廓，最前端仍与水面接触检测的鼻尖重合。
   const lipBottom=headPoint(.3,widths[0]),lipTop=headPoint(.3,-widths[0]);
   context.bezierCurveTo(lipBottom.x,lipBottom.y,lipTop.x,lipTop.y,top[0].x,top[0].y);context.closePath();context.fill();
   context.strokeStyle=palette.line;context.lineWidth=.55;context.beginPath();context.moveTo(spine[2].x,spine[2].y);smooth(spine.slice(2,9));context.stroke();
   context.fillStyle=palette.fin;for(const side of [-1,1]){
    const base=offset(spine[3],side,2.3),end=offset(spine[5],side,2.2),fin=offset(spine[4],side,5+Math.sin(this.phase-1)*.6);
    context.beginPath();context.moveTo(base.x,base.y);context.quadraticCurveTo(fin.x,fin.y,end.x,end.y);context.closePath();context.fill();
   }
   // 两眼使用相同的半径和对称间距；短唇线表现小嘴，避免尖喙和夸张表情。
   context.strokeStyle=palette.mouth;context.lineWidth=.4;context.lineCap='round';
   const mouthTop=headPoint(-.35,-.65),mouthBottom=headPoint(-.35,.65),mouthCenter=headPoint(-.05,0);
   context.beginPath();context.moveTo(mouthTop.x,mouthTop.y);context.quadraticCurveTo(mouthCenter.x,mouthCenter.y,mouthBottom.x,mouthBottom.y);context.stroke();
   context.fillStyle='#304b38';for(const side of [-1,1]){const eye=offset(spine[2],side,2);context.beginPath();context.arc(eye.x,eye.y,.8,0,Math.PI*2);context.fill();}context.restore();
  }
 }
 class FishSchool {
  constructor(random=Math.random){this.random=random;this.fish=[];this.time=0;this.owner=null;this.preferred=0;this.raining=false;}
  reset(){this.fish=[];this.owner=null;this.preferred=0;}
  radius(fish){return 17*fish.scale;}
  lowerEdge(fish,leaving=false){
   const angle=Math.PI*(.25+this.random()*.5);
   const radius=Math.max(60+this.radius(fish)+4,leaving?(fish.y-62+12)/Math.sin(angle):0);
   return {x:62+Math.cos(angle)*radius,y:62+Math.sin(angle)*radius};
  }
  hull(fish,ahead=0){
   // 以弯曲身体、尾鳍和胸鳍构成紧贴外形的凸包，允许并排靠近与首尾相随。
   const points=fish.contactPoints();
   for(const side of [-1,1]){
    const p=fish.spine[4];points.push(fish.worldPoint({x:p.x-Math.sin(p.angle)*5.6*side,y:p.y+Math.cos(p.angle)*5.6*side}));
   }
   points.sort((a,b)=>a.x-b.x||a.y-b.y);
   const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
   const half=list=>{const out=[];for(const p of list){while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();out.push(p);}return out;};
   const lower=half(points),upper=half([...points].reverse());lower.pop();upper.pop();
   return lower.concat(upper).map(p=>({x:p.x+fish.vx*ahead,y:p.y+fish.vy*ahead}));
  }
  contact(a,b,ahead=0){
   const pa=this.hull(a,ahead),pb=this.hull(b,ahead);let result={gap:-Infinity,nx:1,ny:0};
   // 分离轴同时给出轮廓间隙和最短脱离方向，替代按鱼身长度划定的大圆禁区。
   for(const polygon of [pa,pb])for(let i=0;i<polygon.length;i++){
    const p=polygon[i],q=polygon[(i+1)%polygon.length],length=Math.hypot(q.x-p.x,q.y-p.y);
    if(!length)continue;
    const nx=-(q.y-p.y)/length,ny=(q.x-p.x)/length;
    const aa=pa.map(p=>p.x*nx+p.y*ny),bb=pb.map(p=>p.x*nx+p.y*ny);
    const forward=Math.min(...bb)-Math.max(...aa),backward=Math.min(...aa)-Math.max(...bb);
    const gap=Math.max(forward,backward),sign=forward>=backward?1:-1;
    if(gap>result.gap)result={gap,nx:nx*sign,ny:ny*sign};
   }
   return result;
  }
  confine(fish,surface){
   if(fish.avoid&&['swim','prepare','burst'].includes(fish.mode)&&!fish.entry&&!fish.exit&&!fish.draining){
    // 按真实轮廓处理边界，避免长条鱼身被包围圆提前挤向球心。
    for(let pass=0;pass<3;pass++){
     let correction={x:0,y:0,length:0};
     for(const p of this.hull(fish)){
      const distance=Math.hypot(p.x-62,p.y-62),radial=distance-59,depth=fish.recovering||fish.mode==='burst'?0:surface+3-p.y;
      if(radial>correction.length)correction={x:-(p.x-62)*radial/distance,y:-(p.y-62)*radial/distance,length:radial};
      if(depth>correction.length)correction={x:0,y:depth,length:depth};
     }
     fish.x+=correction.x;fish.y+=correction.y;
     if(correction.length<.001)break;
    }
    return;
   }
   // 将整条鱼的包围圆留在水体中，为摆尾、转身和波面起伏预留空间。
   const shallow=fish.recovering||fish.mode==='prepare'||fish.mode==='burst';
   const radius=60-this.radius(fish),depth=surface+(shallow?5*fish.scale:this.radius(fish)+2);
   const minimum=Math.min(fish.draining?Math.min(fish.y,depth):depth,62+radius);
   const distance=Math.hypot(fish.x-62,fish.y-62);
   if(distance>radius){fish.x=62+(fish.x-62)*radius/distance;fish.y=62+(fish.y-62)*radius/distance;}
   fish.y=clamp(fish.y,minimum,62+radius);
   const width=Math.sqrt(Math.max(0,radius*radius-(fish.y-62)**2));
   fish.x=clamp(fish.x,62-width,62+width);
  }
  spawn(index,surface,reduced){
   const fish=new FishMotion(this.random),other=this.fish[0];
   fish.id=index;fish.palette=palettes[index];fish.sizeMultiplier=index===0 ? .8 : .9;fish.jumpSide=index===0?-1:1;fish.scale=clamp((124-surface)/48,.45,1)*fish.sizeMultiplier;
   let start,ready=false;
   for(let i=0;i<32;i++){
    start=this.lowerEdge(fish);
    fish.x=62+(start.x-62)*.6;fish.y=Math.max(87+this.random()*6,surface+this.radius(fish)+3);this.confine(fish,surface);
    const destination=other?.entry?.end||other;
    const origin=other?.entry?.start||other;
    if(!destination||Math.hypot(fish.x-destination.x,fish.y-destination.y)>24&&Math.hypot(start.x-origin.x,start.y-origin.y)>this.radius(fish)+this.radius(other)+3){ready=true;break;}
   }
   if(!ready){
    // 随机候选拥挤时从另一侧下缘进入，避免两条鱼在不可见区域互相等待。
    const side=(other?.entry?.end||other).x<62?1:-1,radius=60+this.radius(fish)+4;
    start={x:62+side*radius/Math.sqrt(2),y:62+radius/Math.sqrt(2)};
    fish.x=62+side*32;fish.y=Math.max(87,surface+this.radius(fish)+3);this.confine(fish,surface);
   }
   const end={x:fish.x,y:fish.y};
   fish.angle=Math.atan2(end.y-start.y,end.x-start.x);fish.phase=this.random()*Math.PI*2;
   fish.entry=reduced?null:{start,control:{x:(start.x+end.x)/2+(this.random()-.5)*6,y:(start.y+end.y)/2},end,age:0};
   if(fish.entry){fish.x=start.x;fish.y=start.y;}
   fish.setRaining(this.raining);fish.jumpAllowed=false;fish.readyAt=this.time+4.5;
   fish.avoid=(angle,speed)=>this.avoid(fish,angle,speed);
   this.fish.push(fish);
  }
  avoid(fish,angle,speed){
   if(fish.draining)return {angle,speed};
   if(this.time>=(fish.planAt||0)){
    const other=this.fish.find(item=>item!==fish),step=.12,steps=fish.mode==='prepare'?12:20;
    const wish=clamp(wrap(angle-fish.angle)*2.9,-2.8,2.8),cruise=clamp(speed,9,fish.mode==='prepare'?22:17);
    const peers=Array.from({length:steps},(_,i)=>other?this.forecast(other,(i+1)*step):null);
    const currentGap=other?this.clearance(fish,other):Infinity;
    let best;
    // 提前比较连续弧线路径，只改变游动朝向和推进速度，不用相斥向量临时推开鱼身。
    for(const turn of [wish,fish.planTurn??fish.turnRate,-2.8,-2,-1.2,-.6,0,.6,1.2,2,2.8])for(const pace of [cruise,Math.max(8,cruise*.8),6]){
     const pose={x:fish.x,y:fish.y,angle:fish.angle,rate:fish.turnRate,speed:fish.speed,scale:fish.scale};
     let cost=.18*(turn-wish)**2+.6*(turn-(fish.planTurn??fish.turnRate))**2+.06*(pace-cruise)**2+(other ? .05*Math.max(0,-turn) : 0);
     for(let i=0;i<steps;i++){
      this.advance(pose,turn,pace,step);
      const ends=this.capsule(pose),radius=7*pose.scale;
      let wall=Infinity;
      for(const p of ends)wall=Math.min(wall,60-Math.hypot(p.x-62,p.y-62)-radius,fish.recovering?Infinity:p.y-fish.surface-radius-2);
      cost+=this.danger(wall)/(1+i*.1);
      if(peers[i]){
       const gap=this.clearance(pose,peers[i]);
       if(gap<.4||gap<currentGap-.2)cost+=this.danger(gap)/(1+i*.1);
      }
      if(fish.mode==='prepare'&&Math.hypot(pose.x-fish.target.x,pose.y-fish.target.y)<6)break;
     }
     cost+=.2*wrap(pose.angle-angle)**2;
     if(fish.mode==='prepare')cost+=.08*((pose.x-fish.target.x)**2+(pose.y-fish.target.y)**2);
     if(!best||cost<best.cost)best={cost,turn,pace};
    }
    fish.planTurn=best.turn;fish.planSpeed=best.pace;fish.planAt=this.time+.1;
   }
   return {angle:fish.angle+fish.planTurn/2.9,speed:fish.planSpeed};
  }
  danger(gap){return gap<0?1000+gap*gap*500:Math.max(0,4.5-gap)**2*10;}
  advance(pose,turn,speed,dt){
   const steps=Math.ceil(dt/.03),step=dt/steps;
   for(let i=0;i<steps;i++){
    pose.rate+=clamp(turn-pose.rate,-6*step,6*step);pose.angle+=pose.rate*step;
    pose.speed+=clamp(speed-pose.speed,-8*step,8*step);
    pose.x+=Math.cos(pose.angle)*pose.speed*step;pose.y+=Math.sin(pose.angle)*pose.speed*step;
   }
  }
  forecast(fish,time){
   const pose={x:fish.x,y:fish.y,angle:fish.angle,rate:fish.turnRate,speed:fish.speed,scale:fish.scale};
   if(fish.entry||fish.exit){
    const route=fish.entry||fish.exit,t=clamp((route.age+time)/(fish.entry?3.2:route.duration),0,1);
    const p=fish.entry?t*t*(2-t):t,u=1-p;
    for(const key of ['x','y'])pose[key]=fish.entry?u*u*route.start[key]+2*u*p*route.control[key]+p*p*route.end[key]:u*u*u*route.start[key]+3*u*u*p*route.control[key]+(3*u*p*p+p*p*p)*route.end[key];
    pose.angle=Math.atan2(pose.y-fish.y,pose.x-fish.x);return pose;
   }
   if(fish.mode==='jump'){pose.x+=fish.vx*time;pose.y+=fish.vy*time+80*time*time;pose.angle+=fish.turnRate*time;return pose;}
   for(let t=0;t<time;t+=.12)this.advance(pose,fish.planTurn??fish.turnRate,fish.planSpeed??fish.speed,Math.min(.12,time-t));
   return pose;
  }
  capsule(pose){
   return [7,-10].map(length=>({x:pose.x+Math.cos(pose.angle)*length*pose.scale,y:pose.y+Math.sin(pose.angle)*length*pose.scale}));
  }
  clearance(a,b){
   const [a0,a1]=this.capsule(a),[b0,b1]=this.capsule(b);
   const pointDistance=(p,x,y)=>{const dx=y.x-x.x,dy=y.y-x.y,t=clamp(((p.x-x.x)*dx+(p.y-x.y)*dy)/(dx*dx+dy*dy),0,1);return Math.hypot(p.x-x.x-t*dx,p.y-x.y-t*dy);};
   const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
   const crossing=cross(a0,a1,b0)*cross(a0,a1,b1)<0&&cross(b0,b1,a0)*cross(b0,b1,a1)<0;
   const distance=crossing?0:Math.min(pointDistance(a0,b0,b1),pointDistance(a1,b0,b1),pointDistance(b0,a0,a1),pointDistance(b1,a0,a1));
   return distance-5.8*(a.scale+b.scale);
  }
  enter(fish,dt,surface){
   const entry=fish.entry,old={x:fish.x,y:fish.y},oldAngle=fish.angle;
   entry.age+=dt;
   const t=clamp(entry.age/3.2,0,1),p=t*t*(2-t);
   fish.scale=clamp((124-surface)/48,.45,1)*fish.sizeMultiplier;fish.surface=surface;
   const end={...entry.end,scale:fish.scale};this.confine(end,surface);
   fish.x=(1-p)**2*entry.start.x+2*(1-p)*p*entry.control.x+p*p*end.x;
   fish.y=(1-p)**2*entry.start.y+2*(1-p)*p*entry.control.y+p*p*end.y;
   const other=this.fish.find(item=>item!==fish);
   if(other&&this.contact(fish,other).gap<2){
    fish.x=old.x;fish.y=old.y;entry.age-=dt;
   }
   const dx=fish.x-old.x,dy=fish.y-old.y;
   if(Math.hypot(dx,dy)>.001)fish.angle=wrap(oldAngle+clamp(wrap(Math.atan2(dy,dx)-oldAngle),-2.8*dt,2.8*dt));
   fish.turnRate=dt?wrap(fish.angle-oldAngle)/dt:0;fish.turnIntent=fish.turnRate;
   fish.speed=dt?Math.hypot(dx,dy)/dt:0;fish.vx=dt?dx/dt:0;fish.vy=dt?dy/dt:0;
   fish.phase+=dt*(7+fish.speed*.18);fish.updateSpine(dt);
   if(entry.age>=3.2){fish.entry=null;fish.nextTurn=0;fish.nextJump=fish.time+1.2;fish.readyAt=this.time+1.2;}
  }
  leave(fish,dt,surface){
   const exit=fish.exit,oldAngle=fish.angle;
   exit.age+=dt;const t=clamp(exit.age/exit.duration,0,1),u=1-t;
   const point=(key)=>u*u*u*exit.start[key]+3*u*u*t*exit.control[key]+3*u*t*t*exit.end[key]+t*t*t*exit.end[key];
   const before={x:fish.x,y:fish.y};fish.x=point('x');fish.y=point('y');
   const angle=Math.atan2(fish.y-before.y,fish.x-before.x);
   fish.angle=wrap(oldAngle+clamp(wrap(angle-oldAngle),-4*dt,4*dt));
   fish.turnRate=dt?wrap(fish.angle-oldAngle)/dt:0;fish.turnIntent=fish.turnRate;
   fish.phase+=dt*14;fish.surface=surface;fish.updateSpine(dt);
  }
  separate(surface){
   if(this.fish.length<2)return;
   const [a,b]=this.fish;
   if(a.entry||b.entry)return;
   // 提前转向负责自然避让；有限次约束求解兜住低帧率和快速水位变化，禁止轮廓相交。
   for(let i=0;i<12;i++){
    const {gap,nx,ny}=this.contact(a,b);
    if(gap>=.35)break;
    const overlap=.36-gap;
    const movable=fish=>fish.exit||fish.mode==='swim'||fish.mode==='prepare'||fish.mode==='burst'&&!fish.noseExited;
    const aFree=movable(a),bFree=movable(b);
    if(!aFree&&!bFree)break;
    const share=aFree&&bFree ? .5 : 1;
    const move=(fish,dx,dy)=>{
     fish.x+=dx;fish.y+=dy;
     if(fish.exit){
      // 退场路线也参与让行，并延续修正后的曲线，避免下一帧又挤回同一位置。
      for(const point of [fish.exit.start,fish.exit.control,fish.exit.end]){point.x+=dx;point.y+=dy;}
      const end=fish.exit.end,radius=60+this.radius(fish)+4,distance=Math.hypot(end.x-62,end.y-62);
      if(distance<radius){end.x=62+(end.x-62)*radius/distance;end.y=62+(end.y-62)*radius/distance;}
     }else this.confine(fish,surface);
    };
    if(aFree)move(a,-nx*overlap*share,-ny*overlap*share);
    if(bFree)move(b,nx*overlap*share,ny*overlap*share);
   }
  }
  step(delta,surface,progress,raining=false,reduced=false,draining=false){
   const dt=clamp(delta,0,.04);this.time+=dt;this.raining=raining&&progress<1&&!reduced;
   const falling=Math.max(0,surface-(this.lastSurface??surface));this.lastSurface=surface;
   if(draining)this.owner=null;
   // 同时满足显示进度与实际水深，不能用保存后的最终饮水量提前放入鱼。
   const count=progress>=.5?2:progress>=.2?1:0;
   for(const fish of this.fish){
    if(fish.id>=count&&!fish.exit){
     // 水量不足时沿向下弯曲的路线游出下缘，最后由圆形遮罩逐段遮住身体和尾鳍。
     fish.entry=null;fish.enter('swim');
     const end=this.lowerEdge(fish,true);
     fish.exit={age:0,duration:clamp(Math.hypot(end.x-fish.x,end.y-fish.y)/65,.6,1.5),start:{x:fish.x,y:fish.y},control:{x:fish.x+(end.x-fish.x)*.45,y:fish.y+Math.max(8,(end.y-fish.y)*.4)},end};
     if(this.owner===fish)this.owner=null;
    }else if(fish.id<count&&fish.exit&&Math.hypot(fish.x-62,fish.y-62)<48){fish.exit=null;fish.readyAt=this.time+2;}
   }
   this.fish=this.fish.filter(fish=>!(fish.exit&&(reduced||fish.exit.age>=fish.exit.duration)));
   for(let id=0;id<count;id++)if(surface<=(id===0?91:63)&&!this.fish.some(fish=>fish.id===id))this.spawn(id,surface,reduced);
   if(this.owner&&this.owner.mode==='swim'){this.preferred=1-this.owner.id;this.owner=null;}
   const entering=this.fish.some(fish=>fish.entry||fish.exit);
   if(!reduced&&!draining&&!entering&&!this.owner){
    const candidates=this.fish.filter(fish=>this.time>=fish.readyAt&&fish.time>=fish.nextJump);
    this.owner=candidates.find(fish=>fish.id===this.preferred)||candidates[0]||null;
   }
   for(const fish of this.fish){
    const oldMode=fish.mode;
    if(draining&&!fish.draining){fish.enter('swim');fish.nextTurn=fish.time+4;fish.nextJump=fish.time+6;}
    fish.draining=draining;
    // 水位下降时让鱼随水体下移并主动向深处游，避免水面退下后留在空中。
    if(draining&&!fish.entry){fish.y+=falling;fish.nextJump=fish.time+6;}
    fish.setRaining(this.raining);
    fish.jumpAllowed=this.owner===fish&&!entering;
    if(fish.exit)this.leave(fish,dt,surface);
    else if(reduced){
     fish.entry=null;fish.step(dt,surface,true);fish.x=this.fish.length===1?62:fish.id===0?42:82;
     fish.y=Math.max(87,surface+18);this.confine(fish,surface);
    }else if(fish.entry)this.enter(fish,dt,surface);
    else{
     fish.step(dt,surface);
     if(fish.mode==='swim'){
      // 雨停或刚入水时先自行向下游，不能立即把中心挪到巡游水深。
      if(oldMode!=='swim')fish.recovering=true;
      if(fish.y>=surface+this.radius(fish)+2)fish.recovering=false;
      this.confine(fish,surface);
     }
    }
   }
   this.separate(surface);
  }
 }
 window.FishMotion=FishMotion;
 window.FishSchool=FishSchool;
 const canvas=document.getElementById('fish-canvas');if(!canvas)return;
 const context=canvas.getContext('2d'),school=new FishSchool(),motion=matchMedia('(prefers-reduced-motion: reduce)');
 let generation;
 const water=document.querySelector('.water'),ball=document.getElementById('water-ball');
 let previous=0,frame;
 function draw(now){
  const dt=previous?(now-previous)/1000:0;previous=now;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(124*ratio)){canvas.width=Math.round(124*ratio);canvas.height=Math.round(124*ratio);}
  context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,124,124);
  const surface=new DOMMatrixReadOnly(getComputedStyle(water).transform).m42;
  if(generation!==ball.dataset.generation){generation=ball.dataset.generation;school.reset();}
  const draining=ball.dataset.draining==='true';
  school.step(dt,surface,Number(ball.dataset.progress)||0,ball.dataset.raining==='true',motion.matches,draining);
  ball.dataset.fishCount=String(school.fish.length);
  context.save();context.beginPath();context.arc(62,62,60,0,Math.PI*2);context.clip();
  for(const fish of school.fish){
   context.save();
   if(draining||fish.exit){context.beginPath();context.rect(0,surface+6,124,124);context.clip();}
   fish.draw(context);context.restore();
  }
  context.restore();
  frame=requestAnimationFrame(draw);
 }
 function resume(){cancelAnimationFrame(frame);previous=0;if(!document.hidden)frame=requestAnimationFrame(draw);}
 document.addEventListener('visibilitychange',resume);resume();
})();
