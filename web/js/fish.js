(() => {
 const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
 class FishMotion {
  constructor(random=Math.random){this.random=random;this.x=62;this.y=93;this.vx=14;this.vy=0;this.facing=1;this.phase=0;this.time=0;this.nextTurn=0;this.nextJump=8+random()*12;this.mode='swim';this.splash=0;this.target={x:75,y:94};this.surface=62;}
  chooseTarget(surface){
   for(let i=0;i<30;i++){
    const x=20+this.random()*84,y=surface+10+this.random()*Math.max(0,104-surface);
    if(Math.hypot(x-62,y-62)<48){this.target={x,y};return;}
   }
   this.target={x:62,y:Math.min(108,surface+12)};
  }
  step(delta,surface,reduced=false){
   const dt=Math.min(.04,Math.max(0,delta));this.surface=surface;
   this.visible=surface<106;this.scale=clamp((124-surface)/42,.45,1);
   if(!this.visible)return;
   if(reduced){this.x=62;this.y=Math.max(87,surface+9);this.phase=0;this.mode='swim';return;}
   this.time+=dt;this.splash=Math.max(0,this.splash-dt);
   if(this.mode==='jump'){
    this.vy+=190*dt;this.x+=this.vx*dt;this.y+=this.vy*dt;
    if(this.y>=surface+5&&this.vy>0){this.mode='swim';this.y=surface+8;this.vy=19;this.splash=.65;this.splashX=this.x;this.nextJump=this.time+15+this.random()*22;this.nextTurn=0;}
   }else{
    if(this.time>=this.nextJump&&surface>25&&surface<82){this.mode='approach';this.target={x:53+this.random()*18,y:surface+9};this.nextJump=Infinity;}
    if(this.mode==='approach'&&(surface<=25||surface>=82)){this.mode='swim';this.nextJump=this.time+10;this.nextTurn=0;}
    if(this.mode==='swim'&&(this.time>=this.nextTurn||Math.hypot(this.target.x-this.x,this.target.y-this.y)<6)){
     this.chooseTarget(surface);this.nextTurn=this.time+1.7+this.random()*3.4;this.speed=10+this.random()*15;
    }
    const dx=this.target.x-this.x,dy=this.target.y-this.y,length=Math.hypot(dx,dy)||1;
    // 转向使用惯性转弯，速度周期性起伏，形成摆尾推进与短暂滑行。
    const speed=(this.mode==='approach'?22:this.speed||16)*(.78+.22*Math.sin(this.time*1.8));
    const blend=1-Math.exp(-dt*2.1);
    this.vx+=(dx/length*speed-this.vx)*blend;this.vy+=(dy/length*speed-this.vy)*blend;
    this.x+=this.vx*dt;this.y+=this.vy*dt;
    const radius=52-4*this.scale;
    this.y=clamp(this.y,surface+7*this.scale,62+radius);
    const edge=Math.sqrt(Math.max(0,radius*radius-(this.y-62)**2));
    const limited=clamp(this.x,62-edge,62+edge);
    if(limited!==this.x){this.x=limited;this.vx*=-.5;this.nextTurn=0;}
    if(this.mode==='approach'&&Math.hypot(this.x-this.target.x,this.y-this.target.y)<5){
     this.mode='jump';this.x=this.target.x;this.y=surface+2;this.vx=(this.random()-.5)*24;this.vy=-Math.sqrt(2*190*Math.min(19,surface-17));this.splash=.5;this.splashX=this.x;
    }
   }
   const direction=this.vx<-2?-1:this.vx>2?1:Math.sign(this.facing)||1;
   this.facing+=(direction-this.facing)*(1-Math.exp(-dt*7));
   this.phase+=dt*(7+Math.hypot(this.vx,this.vy)*.18);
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
   context.save();context.beginPath();context.arc(62,62,60,0,Math.PI*2);context.clip();
   if(fish.splash>0){const progress=1-fish.splash/.65;context.strokeStyle=`rgba(230,244,233,${(1-progress)*.8})`;context.lineWidth=1;context.beginPath();context.ellipse(fish.splashX,surface+1,3+progress*13,1+progress*2,0,0,Math.PI*2);context.stroke();}
   context.translate(fish.x,fish.y);
   const facing=fish.vx<0?-1:1,tilt=clamp(Math.atan2(fish.vy,Math.abs(fish.vx)+6),-.9,.9);
   context.rotate(tilt*facing);context.scale(fish.facing*fish.scale,fish.scale);
   const bend=Math.sin(fish.phase)*1.5,tail=Math.sin(fish.phase-.8)*3;
   context.fillStyle='#c99360';context.beginPath();context.moveTo(-7,bend);context.quadraticCurveTo(-12,tail-2,-15,tail-5);context.quadraticCurveTo(-13,tail,-15,tail+5);context.quadraticCurveTo(-10,tail+2,-7,bend);context.fill();
   const gradient=context.createLinearGradient(0,-5,0,5);gradient.addColorStop(0,'#e4b67e');gradient.addColorStop(.55,'#f3d6a5');gradient.addColorStop(1,'#d2a470');context.fillStyle=gradient;
   context.beginPath();context.moveTo(10,0);context.bezierCurveTo(7,-5,-2,-6,-9,bend);context.bezierCurveTo(-3,6,7,5,10,0);context.fill();
   context.fillStyle='#b78354aa';context.beginPath();context.moveTo(1,1);context.quadraticCurveTo(-1,6+Math.sin(fish.phase)*1.5,-5,3);context.closePath();context.fill();
   context.fillStyle='#304b38';context.beginPath();context.arc(6,-1,1.1,0,Math.PI*2);context.fill();context.restore();
  }
  frame=requestAnimationFrame(draw);
 }
 function resume(){cancelAnimationFrame(frame);previous=0;if(!document.hidden)frame=requestAnimationFrame(draw);}
 document.addEventListener('visibilitychange',resume);resume();
})();
