(() => {
 const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
 const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
 class FishMotion {
  constructor(random=Math.random){
   this.random=random;this.x=62;this.y=93;this.angle=0;this.turnRate=0;this.speed=14;this.vx=14;this.vy=0;
   this.phase=0;this.time=0;this.nextTurn=0;this.nextJump=10+random()*14;this.mode='swim';this.modeTime=0;
   this.target={x:75,y:94};this.surface=62;this.scale=1;this.visible=true;this.ripples=[];this.drops=[];
   this.heading=0;this.previousAngle=0;this.bodyLag=.3;this.angleTrail=[{time:-1,angle:0},{time:0,angle:0}];this.spine=[];this.updateSpine(0);
  }
  updateSpine(dt,still=false){
   // 记录鱼头的连续朝向，让各节脊椎依次跟随过去的姿态，而不是一起旋转轮廓。
   if(still){this.heading=this.angle;this.previousAngle=this.angle;this.angleTrail=[{time:this.time-1,angle:this.angle},{time:this.time,angle:this.angle}];}
   this.heading+=wrap(this.angle-this.previousAngle);this.previousAngle=this.angle;
   if(this.angleTrail.at(-1).time===this.time)this.angleTrail.at(-1).angle=this.heading;
   else this.angleTrail.push({time:this.time,angle:this.heading});
   while(this.angleTrail.length>2&&this.angleTrail[1].time<this.time-.8)this.angleTrail.shift();
   const wantedLag=this.mode==='jump'||this.mode==='dive'?.34:.3;
   this.bodyLag+=(wantedLag-this.bodyLag)*(1-Math.exp(-dt*5));
   const sample=time=>{
    for(let i=1;i<this.angleTrail.length;i++){
     const a=this.angleTrail[i-1],b=this.angleTrail[i];
     if(b.time>=time)return a.angle+(b.angle-a.angle)*clamp((time-a.time)/(b.time-a.time||1),0,1);
    }
    return this.heading;
   };
   const amplitude=still?0:this.mode==='jump'?.035:this.mode==='burst'?.27:.17;
   const points=[{x:10,y:0,angle:0}],length=2.2;
   for(let i=1;i<=10;i++){
    const u=i/10,delay=this.bodyLag*Math.pow(u,.85);
    const lag=sample(this.time-delay)-this.heading;
    // 摆尾波从前躯向尾部传播；入水时的短暂弯曲也按节延迟传递。
    const wave=Math.sin(this.phase-u*4.5)*amplitude*u;
    const age=this.modeTime-u*.055;
    const entry=!still&&this.mode==='dive'&&age>0?Math.sin(age*12)*Math.exp(-age*5)*.2*u:0;
    const previous=points[i-1];
    const angle=previous.angle+clamp(lag+wave+entry-previous.angle,-.24,.24);
    points.push({x:previous.x-Math.cos(angle)*length,y:previous.y-Math.sin(angle)*length,angle});
   }
   this.spine=points;
  }
  chooseTarget(surface){
   for(let i=0;i<40;i++){
    const x=25+this.random()*74,y=surface+13+this.random()*Math.max(0,96-surface);
    if(Math.hypot(x-62,y-62)<42&&Math.hypot(x-this.x,y-this.y)>14){this.target={x,y};return;}
   }
   this.target={x:62,y:Math.min(102,surface+17)};
  }
  enter(mode){this.mode=mode;this.modeTime=0;}
  splash(strength){
   this.ripples.push({x:this.x,age:0,strength});
   for(let i=0;i<5;i++)this.drops.push({x:this.x,y:this.surface,vx:(this.random()-.5)*30*strength,vy:-(12+this.random()*18)*strength,age:0});
  }
  steer(angle,speed,dt,agility=2.8){
   const desired=clamp(wrap(angle-this.angle)*2.9,-agility,agility);
   this.turnRate+=(desired-this.turnRate)*(1-Math.exp(-dt*7));
   this.angle=wrap(this.angle+this.turnRate*dt);
   this.speed+=(speed-this.speed)*(1-Math.exp(-dt*2.8));
   this.vx=Math.cos(this.angle)*this.speed;this.vy=Math.sin(this.angle)*this.speed;
  }
  step(delta,surface,reduced=false){
   const dt=Math.min(.04,Math.max(0,delta));this.surface=surface;
   this.visible=surface<106;this.scale=clamp((124-surface)/48,.45,1);
   if(!this.visible){this.enter('swim');this.nextJump=this.time+12;this.ripples=[];this.drops=[];return;}
   if(reduced){this.x=62;this.y=Math.max(87,surface+9);this.angle=0;this.turnRate=0;this.phase=0;this.enter('swim');this.ripples=[];this.drops=[];this.updateSpine(0,true);return;}
   this.time+=dt;this.modeTime+=dt;
   this.ripples=this.ripples.filter(r=>(r.age+=dt)<.9);
   this.drops=this.drops.filter(d=>{d.age+=dt;d.x+=d.vx*dt;d.y+=d.vy*dt;d.vy+=150*dt;return d.age<.6&&d.y<surface+1;});
   const canJump=surface>36&&surface<78;
   if(['prepare','burst'].includes(this.mode)&&(!canJump||this.modeTime>12)){
    this.enter('swim');this.nextJump=this.time+12;this.nextTurn=0;
   }
   if(this.mode==='jump'){
    // 离水后沿同一条抛物线运动，保留出水动量；身体逐渐顺着速度转向入水方向。
    this.x+=this.vx*dt;this.y+=this.vy*dt+80*dt*dt;this.vy+=160*dt;
    const rotation=clamp(wrap(Math.atan2(this.vy,this.vx)-this.angle),-6*dt,6*dt);
    this.angle=wrap(this.angle+rotation);this.turnRate=dt?rotation/dt:0;this.speed=Math.hypot(this.vx,this.vy);
    if(this.y>=surface+1&&this.vy>0){this.enter('dive');this.splash(1);}
   }else{
    if(this.mode==='swim'&&this.time>=this.nextJump&&canJump){
     this.enter('prepare');this.jumpDirection=this.x>62?-1:1;
     this.target={x:62-this.jumpDirection*15,y:surface+22};
    }
    if(this.mode==='swim'&&(this.time>=this.nextTurn||Math.hypot(this.target.x-this.x,this.target.y-this.y)<8)){
     this.chooseTarget(surface);this.nextTurn=this.time+2.4+this.random()*3;this.cruiseSpeed=11+this.random()*9;
    }
    let desiredAngle=Math.atan2(this.target.y-this.y,this.target.x-this.x);
    let desiredSpeed=(this.cruiseSpeed||15)*(.88+.12*Math.sin(this.time*1.7));
    if(this.mode==='prepare'){
     desiredSpeed=15;
     if(Math.hypot(this.target.x-this.x,this.target.y-this.y)<6){this.enter('burst');}
    }
    if(this.mode==='burst'){
     // 先在水下转向并摆尾加速，真正越过水面才切换为空中运动，不重设坐标。
     desiredAngle=Math.atan2(-1,this.jumpDirection*.75);
     const aligned=Math.abs(wrap(desiredAngle-this.angle))<.3;
     desiredSpeed=aligned?66:14;
    }
    if(this.mode==='dive'){
     // 入水后水阻逐步消耗速度，继续向下潜一小段，再缓慢恢复巡游。
     desiredAngle=Math.atan2(.65,this.vx<0?-1:1);desiredSpeed=13;
     if(this.modeTime>.85&&this.speed<22){this.enter('swim');this.nextJump=this.time+18+this.random()*24;this.nextTurn=0;}
    }
    if(this.mode==='swim'||this.mode==='prepare'){
     // 根据前方距离提前绕开球壁和水面，不依靠碰壁后反弹或瞬间翻面。
     const look=12*this.scale+this.speed*.6;
     const px=this.x+Math.cos(this.angle)*look,py=this.y+Math.sin(this.angle)*look;
     if(Math.hypot(px-62,py-62)>46||py<surface+8*this.scale){
      const safeY=Math.min(103,Math.max(surface+18,78));
      desiredAngle=Math.atan2(safeY-this.y,62-this.x);desiredSpeed=Math.min(desiredSpeed,12);
     }
    }
    this.steer(desiredAngle,desiredSpeed,dt,this.mode==='burst'?3.5:2.8);
    this.x+=this.vx*dt;this.y+=this.vy*dt;
    if(this.mode==='burst'&&this.y<=surface+1&&this.vy<-15){
     this.enter('jump');this.splash(.55);this.nextJump=Infinity;
    }
    if(this.mode!=='jump'){
     const radius=53-4*this.scale;
     const minimum=surface+(['burst','dive'].includes(this.mode)?0:5*this.scale);
     this.y=clamp(this.y,minimum,62+radius);
     const edge=Math.sqrt(Math.max(0,radius*radius-(this.y-62)**2));
     this.x=clamp(this.x,62-edge,62+edge);
    }
   }
   const beat=this.mode==='jump'?2:this.mode==='burst'?17:5+this.speed*.28;
   this.phase+=dt*beat;
   this.updateSpine(dt);
  }
  draw(context){
   const surface=this.surface;
   for(const r of this.ripples){const p=r.age/.9;context.strokeStyle=`rgba(231,244,232,${(1-p)*.8})`;context.lineWidth=.8;context.beginPath();context.ellipse(r.x,surface+1,3+p*16*r.strength,1+p*2.5,0,0,Math.PI*2);context.stroke();}
   context.fillStyle='#dceee1';for(const d of this.drops){context.globalAlpha=Math.max(0,1-d.age/.6);context.beginPath();context.arc(d.x,d.y,.8,0,Math.PI*2);context.fill();}context.globalAlpha=1;
   context.save();context.translate(this.x,this.y);context.rotate(this.angle);context.scale(this.scale,this.scale);
   // 身体两侧由脊椎法线展开，头、躯干、尾柄与鱼鳍共享同一套弯曲骨架。
   const spine=this.spine,widths=[0,1.5,2.9,3.6,3.7,3.4,2.8,2.1,1.4,.8,.45];
   const offset=(point,side,distance)=>({x:point.x-Math.sin(point.angle)*distance*side,y:point.y+Math.cos(point.angle)*distance*side});
   const outline=side=>spine.map((point,i)=>offset(point,side,widths[i]));
   const smooth=points=>{
    for(let i=1;i<points.length-1;i++)context.quadraticCurveTo(points[i].x,points[i].y,(points[i].x+points[i+1].x)/2,(points[i].y+points[i+1].y)/2);
    const last=points.at(-1);context.lineTo(last.x,last.y);
   };
   const root=spine.at(-1),tailAngle=root.angle+Math.sin(this.phase-4.7)*(this.mode==='jump'?.06:.2);
   const tip={x:root.x-Math.cos(tailAngle)*4.5,y:root.y-Math.sin(tailAngle)*4.5,angle:tailAngle};
   const upper=offset(tip,-1,3.8),lower=offset(tip,1,3.8);
   context.fillStyle='#c99360';context.beginPath();context.moveTo(root.x,root.y);context.quadraticCurveTo((root.x+upper.x)/2,(root.y+upper.y)/2-1,upper.x,upper.y);context.quadraticCurveTo(tip.x+Math.cos(tailAngle)*1.6,tip.y+Math.sin(tailAngle)*1.6,lower.x,lower.y);context.closePath();context.fill();
   const gradient=context.createLinearGradient(0,-5,0,9);gradient.addColorStop(0,'#e4b67e');gradient.addColorStop(.55,'#f3d6a5');gradient.addColorStop(1,'#d2a470');context.fillStyle=gradient;
   const top=outline(-1),bottom=outline(1).reverse();
   context.beginPath();context.moveTo(top[0].x,top[0].y);smooth(top);context.lineTo(bottom[0].x,bottom[0].y);smooth(bottom);context.closePath();context.fill();
   context.strokeStyle='#ba87583a';context.lineWidth=.55;context.beginPath();context.moveTo(spine[2].x,spine[2].y);smooth(spine.slice(2,9));context.stroke();
   context.fillStyle='#b7835480';for(const side of [-1,1]){
    const base=offset(spine[3],side,2.3),end=offset(spine[5],side,2.2),fin=offset(spine[4],side,5+Math.sin(this.phase-1)*.6);
    context.beginPath();context.moveTo(base.x,base.y);context.quadraticCurveTo(fin.x,fin.y,end.x,end.y);context.closePath();context.fill();
   }
   context.fillStyle='#304b38';for(const side of [-1,1]){const eye=offset(spine[2],side,1.7);context.beginPath();context.arc(eye.x,eye.y,side<0?.85:.65,0,Math.PI*2);context.fill();}context.restore();
  }
 }
 window.FishMotion=FishMotion;
 const canvas=document.getElementById('fish-canvas');if(!canvas)return;
 const context=canvas.getContext('2d'),fish=new FishMotion(),motion=matchMedia('(prefers-reduced-motion: reduce)');
 const water=document.querySelector('.water'),ball=document.getElementById('water-ball');
 let previous=0,frame;
 function draw(now){
  const dt=previous?(now-previous)/1000:0;previous=now;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(124*ratio)){canvas.width=Math.round(124*ratio);canvas.height=Math.round(124*ratio);}
  context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,124,124);
  const surface=new DOMMatrixReadOnly(getComputedStyle(water).transform).m42;
  fish.step(dt,surface,motion.matches);
  if(fish.visible&&ball.dataset.empty!=='true'){
   context.save();context.beginPath();context.arc(62,62,60,0,Math.PI*2);context.clip();fish.draw(context);context.restore();
  }
  frame=requestAnimationFrame(draw);
 }
 function resume(){cancelAnimationFrame(frame);previous=0;if(!document.hidden)frame=requestAnimationFrame(draw);}
 document.addEventListener('visibilitychange',resume);resume();
})();
