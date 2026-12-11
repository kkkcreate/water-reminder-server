(() => {
 const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
 const bodyWidths=[1.25,2.55,3.25,3.65,3.7,3.4,2.8,2.1,1.4,.8,.45];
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
   this.turnRate+=(desired-this.turnRate)*(1-Math.exp(-dt*5));
   this.angle=wrap(this.angle+this.turnRate*dt);
   this.speed+=(speed-this.speed)*(1-Math.exp(-dt*2.8));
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
    if(this.avoid&&this.mode==='swim')({angle:desiredAngle,speed:desiredSpeed}=this.avoid(desiredAngle,desiredSpeed));
    this.steer(desiredAngle,desiredSpeed,dt,this.mode==='burst'?3.5:this.raining&&this.mode==='prepare'?4:2.8);
    this.x+=this.vx*dt;this.y+=this.vy*dt;
    if(this.mode==='swim'||this.mode==='prepare'){
     const radius=54-2*this.scale;
     const minimum=surface+5*this.scale;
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
   context.fillStyle='#c99360';context.beginPath();context.moveTo(root.x,root.y);context.quadraticCurveTo((root.x+upper.x)/2,(root.y+upper.y)/2-1,upper.x,upper.y);context.quadraticCurveTo(tip.x+Math.cos(tailAngle)*1.6,tip.y+Math.sin(tailAngle)*1.6,lower.x,lower.y);context.closePath();context.fill();
   const gradient=context.createLinearGradient(0,-5,0,9);gradient.addColorStop(0,'#e4b67e');gradient.addColorStop(.55,'#f3d6a5');gradient.addColorStop(1,'#d2a470');context.fillStyle=gradient;
   const top=outline(-1),bottom=outline(1).reverse();
   context.beginPath();context.moveTo(top[0].x,top[0].y);smooth(top);context.lineTo(bottom[0].x,bottom[0].y);smooth(bottom);
   // 吻部保留宽度，以圆弧闭合上下轮廓，最前端仍与水面接触检测的鼻尖重合。
   const lipBottom=headPoint(.3,widths[0]),lipTop=headPoint(.3,-widths[0]);
   context.bezierCurveTo(lipBottom.x,lipBottom.y,lipTop.x,lipTop.y,top[0].x,top[0].y);context.closePath();context.fill();
   context.strokeStyle='#ba87583a';context.lineWidth=.55;context.beginPath();context.moveTo(spine[2].x,spine[2].y);smooth(spine.slice(2,9));context.stroke();
   context.fillStyle='#b7835480';for(const side of [-1,1]){
    const base=offset(spine[3],side,2.3),end=offset(spine[5],side,2.2),fin=offset(spine[4],side,5+Math.sin(this.phase-1)*.6);
    context.beginPath();context.moveTo(base.x,base.y);context.quadraticCurveTo(fin.x,fin.y,end.x,end.y);context.closePath();context.fill();
   }
   // 两眼使用相同的半径和对称间距；短唇线表现小嘴，避免尖喙和夸张表情。
   context.strokeStyle='#986d4a99';context.lineWidth=.4;context.lineCap='round';
   const mouthTop=headPoint(-.35,-.65),mouthBottom=headPoint(-.35,.65),mouthCenter=headPoint(-.05,0);
   context.beginPath();context.moveTo(mouthTop.x,mouthTop.y);context.quadraticCurveTo(mouthCenter.x,mouthCenter.y,mouthBottom.x,mouthBottom.y);context.stroke();
   context.fillStyle='#304b38';for(const side of [-1,1]){const eye=offset(spine[2],side,2);context.beginPath();context.arc(eye.x,eye.y,.8,0,Math.PI*2);context.fill();}context.restore();
  }
 }
 class FishSchool {
  constructor(random=Math.random){this.random=random;this.fish=[];this.time=0;this.owner=null;this.preferred=0;this.raining=false;}
  reset(){this.fish=[];this.owner=null;this.preferred=0;}
  radius(fish){return 17*fish.scale;}
  confine(fish,surface){
   // 将整条鱼的包围圆留在水体中，为摆尾、转身和波面起伏预留空间。
   const radius=60-this.radius(fish),minimum=Math.min(surface+(fish.recovering?5*fish.scale:this.radius(fish)+2),62+radius);
   const distance=Math.hypot(fish.x-62,fish.y-62);
   if(distance>radius){fish.x=62+(fish.x-62)*radius/distance;fish.y=62+(fish.y-62)*radius/distance;}
   fish.y=clamp(fish.y,minimum,62+radius);
   const width=Math.sqrt(Math.max(0,radius*radius-(fish.y-62)**2));
   fish.x=clamp(fish.x,62-width,62+width);
  }
  spawn(index,surface,reduced){
   const fish=new FishMotion(this.random),other=this.fish[0];
   const side=other?(other.x<62?1:-1):-1;
   fish.id=index;fish.sizeMultiplier=.8;fish.jumpSide=index===0?-1:1;fish.scale=clamp((124-surface)/48,.45,1)*fish.sizeMultiplier;
   fish.x=62+side*20;fish.y=Math.max(87,surface+18);this.confine(fish,surface);
   const end={x:fish.x,y:fish.y};
   fish.angle=side>0?Math.PI:0;fish.phase=this.random()*Math.PI*2;
   fish.entry=reduced?null:{side,startX:side>0?145:-21,end,age:0};
   if(fish.entry)fish.x=fish.entry.startX;
   fish.setRaining(this.raining);fish.jumpAllowed=false;fish.readyAt=this.time+4.5;
   fish.avoid=(angle,speed)=>this.avoid(fish,angle,speed);
   this.fish.push(fish);
  }
  avoid(fish,angle,speed){
   const other=this.fish.find(item=>item!==fish);
   if(!other)return {angle,speed};
   if(this.owner===other){
    // 跃水者保留中央起落空间，另一条鱼先游向侧下方，避免穿过落点。
    const side=other.jumpDirection|| (other.x>62?-1:1);
    const x=62-side*31,y=Math.min(101,Math.max(87,fish.surface+30));
    angle=Math.atan2(y-fish.y,x-fish.x);speed=Math.min(speed,12);
   }
   const dx=fish.x-other.x,dy=fish.y-other.y,distance=Math.hypot(dx,dy)||.01;
   const px=dx+(fish.vx-other.vx)*.65,py=dy+(fish.vy-other.vy)*.65;
   const clearance=this.radius(fish)+this.radius(other)+8;
   const threat=Math.max(clamp((clearance+14-distance)/22,0,1),clamp((clearance-Math.hypot(px,py))/18,0,1));
   if(threat>0){
    angle=Math.atan2(Math.sin(angle)+dy/distance*threat*3,Math.cos(angle)+dx/distance*threat*3);
    speed*=1-threat*.65;
   }
   return {angle,speed};
  }
  enter(fish,dt,surface){
   const entry=fish.entry,old={x:fish.x,y:fish.y},oldAngle=fish.angle;
   entry.age+=dt;
   const t=clamp(entry.age/3.2,0,1),p=ease(t);
   fish.scale=clamp((124-surface)/48,.45,1)*fish.sizeMultiplier;fish.surface=surface;
   const end={...entry.end,scale:fish.scale};this.confine(end,surface);
   fish.x=entry.startX+(end.x-entry.startX)*p;
   fish.y=end.y+Math.sin(Math.PI*t)*3;
   const other=this.fish.find(item=>item!==fish);
   if(other&&Math.hypot(fish.x-other.x,fish.y-other.y)<this.radius(fish)+this.radius(other)+3){
    fish.x=old.x;fish.y=old.y;entry.age-=dt;
   }
   const dx=fish.x-old.x,dy=fish.y-old.y;
   if(Math.hypot(dx,dy)>.001)fish.angle=wrap(oldAngle+clamp(wrap(Math.atan2(dy,dx)-oldAngle),-2.8*dt,2.8*dt));
   fish.turnRate=dt?wrap(fish.angle-oldAngle)/dt:0;fish.turnIntent=fish.turnRate;
   fish.speed=dt?Math.hypot(dx,dy)/dt:0;fish.vx=dt?dx/dt:0;fish.vy=dt?dy/dt:0;
   fish.phase+=dt*(7+fish.speed*.18);fish.updateSpine(dt);
   if(entry.age>=3.2){fish.entry=null;fish.nextTurn=0;fish.nextJump=fish.time+1.2;fish.readyAt=this.time+1.2;}
  }
  separate(surface){
   if(this.fish.length<2)return;
   const [a,b]=this.fish;
   if(a.entry||b.entry)return;
   // 提前转向负责自然避让；有限次约束求解兜住低帧率和快速水位变化，禁止轮廓相交。
   for(let i=0;i<12;i++){
    const dx=b.x-a.x,dy=b.y-a.y,distance=Math.hypot(dx,dy),minimum=this.radius(a)+this.radius(b)+1;
    if(distance>=minimum-.0001)break;
    const nx=distance?dx/distance:1,ny=distance?dy/distance:0,overlap=minimum-distance;
    const aFree=a.mode==='swim',bFree=b.mode==='swim';
    if(!aFree&&!bFree)break;
    const share=aFree&&bFree ? .5 : 1;
    if(aFree){a.x-=nx*overlap*share;a.y-=ny*overlap*share;this.confine(a,surface);}
    if(bFree){b.x+=nx*overlap*share;b.y+=ny*overlap*share;this.confine(b,surface);}
   }
  }
  step(delta,surface,progress,raining=false,reduced=false){
   const dt=clamp(delta,0,.04);this.time+=dt;this.raining=raining&&progress<1&&!reduced;
   // 同时满足显示进度与实际水深，不能用保存后的最终饮水量提前放入鱼。
   const count=progress>=.5&&surface<=63?2:progress>=.2&&surface<=91?1:0;
   if(this.fish.length>count){this.fish.length=count;if(!this.fish.includes(this.owner))this.owner=null;}
   if(this.fish.length<count)this.spawn(this.fish.length,surface,reduced);
   if(this.owner&&this.owner.mode==='swim'){this.preferred=1-this.owner.id;this.owner=null;}
   const entering=this.fish.some(fish=>fish.entry);
   if(!reduced&&!entering&&!this.owner){
    const candidates=this.fish.filter(fish=>this.time>=fish.readyAt&&fish.time>=fish.nextJump);
    this.owner=candidates.find(fish=>fish.id===this.preferred)||candidates[0]||null;
   }
   for(const fish of this.fish){
    const oldMode=fish.mode;
    fish.setRaining(this.raining);
    fish.jumpAllowed=this.owner===fish&&!entering;
    if(reduced){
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
 const entryCanvas=document.getElementById('fish-entry-canvas'),entryContext=entryCanvas.getContext('2d');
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
  school.step(dt,surface,Number(ball.dataset.progress)||0,ball.dataset.raining==='true',motion.matches);
  ball.dataset.fishCount=String(school.fish.length);
  context.save();context.beginPath();context.arc(62,62,60,0,Math.PI*2);context.clip();
  for(const fish of school.fish)fish.draw(context);
  context.restore();
  if(entryCanvas.width!==Math.round(144*ratio)){entryCanvas.width=Math.round(144*ratio);entryCanvas.height=Math.round(144*ratio);}
  entryContext.setTransform(ratio,0,0,ratio,0,0);entryContext.clearRect(0,0,144,144);
  // 独立透明层只绘制球外的入场部分，保留球内读数层级与窗口拖拽命中区域。
  entryContext.save();entryContext.beginPath();entryContext.rect(0,0,144,144);
  entryContext.moveTo(132,72);entryContext.arc(72,72,60,0,Math.PI*2);entryContext.clip('evenodd');entryContext.translate(10,10);
  for(const fish of school.fish)if(fish.entry)fish.draw(entryContext);
  entryContext.restore();
  frame=requestAnimationFrame(draw);
 }
 function resume(){cancelAnimationFrame(frame);previous=0;if(!document.hidden)frame=requestAnimationFrame(draw);}
 document.addEventListener('visibilitychange',resume);resume();
})();
