(() => {
 const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
 const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
 class FishMotion {
  constructor(random=Math.random){
   this.random=random;this.x=62;this.y=93;this.angle=0;this.turnRate=0;this.speed=14;this.vx=14;this.vy=0;
   this.phase=0;this.time=0;this.nextTurn=0;this.nextJump=10+random()*14;this.mode='swim';this.modeTime=0;
   this.target={x:75,y:94};this.surface=62;this.scale=1;this.visible=true;this.ripples=[];this.drops=[];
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
   if(reduced){this.x=62;this.y=Math.max(87,surface+9);this.angle=0;this.turnRate=0;this.phase=0;this.enter('swim');this.ripples=[];this.drops=[];return;}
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
  }
  draw(context){
   const surface=this.surface;
   for(const r of this.ripples){const p=r.age/.9;context.strokeStyle=`rgba(231,244,232,${(1-p)*.8})`;context.lineWidth=.8;context.beginPath();context.ellipse(r.x,surface+1,3+p*16*r.strength,1+p*2.5,0,0,Math.PI*2);context.stroke();}
   context.fillStyle='#dceee1';for(const d of this.drops){context.globalAlpha=Math.max(0,1-d.age/.6);context.beginPath();context.arc(d.x,d.y,.8,0,Math.PI*2);context.fill();}context.globalAlpha=1;
   context.save();context.translate(this.x,this.y);context.rotate(this.angle);context.scale(this.scale,this.scale);
   // 弯曲由头部向尾部逐渐增加，转弯时尾部滞后；空中收尾，入水后恢复摆尾。
   const amplitude=this.mode==='jump'?.35:this.mode==='burst'?2.4:1.5;
   const bend=s=>{const u=(10-s)/22;return clamp(-this.turnRate*1.3,-3.8,3.8)*u*u+Math.sin(this.phase-u*3.2)*amplitude*u*u;};
   const tail=bend(-10),tip=bend(-16);
   context.fillStyle='#c99360';context.beginPath();context.moveTo(-9,tail);context.quadraticCurveTo(-13,tip-1,-16,tip-4);context.quadraticCurveTo(-14,tip,-16,tip+4);context.quadraticCurveTo(-12,tip+1,-9,tail);context.fill();
   const gradient=context.createLinearGradient(0,-4,0,4);gradient.addColorStop(0,'#e4b67e');gradient.addColorStop(.55,'#f3d6a5');gradient.addColorStop(1,'#d2a470');context.fillStyle=gradient;
   context.beginPath();context.moveTo(10,0);context.bezierCurveTo(6,-4+bend(6),-1,-5+bend(-1),-10,tail);context.bezierCurveTo(-2,4+bend(-2),6,4+bend(6),10,0);context.fill();
   context.fillStyle='#b7835480';for(const side of [-1,1]){context.beginPath();context.moveTo(1,side);context.quadraticCurveTo(-1,side*(5+Math.sin(this.phase)*.7),-5,side*2+bend(-5));context.closePath();context.fill();}
   context.fillStyle='#304b38';context.beginPath();context.arc(6,-1.7,.85,0,Math.PI*2);context.arc(6,1.7,.65,0,Math.PI*2);context.fill();context.restore();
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
