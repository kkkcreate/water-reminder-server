(() => {
  const ball = document.getElementById('water-ball');
  const percentage = document.getElementById('percentage');
  const caption = document.getElementById('caption');
  const water = ball.querySelector('.water');
  const wave = ball.querySelector('.wave-front');
  const rain = document.getElementById('rain-canvas');
  const context = rain.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let state, displayedAmount = 0, displayedGoal = 2000, saving = false, animation, frame, rainStarted = 0, previous = 0, errorUntil = 0;
  let drops = [], splashes = [], raining = false, pointer, dragUntil = 0;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const ease = t => t * t * (3 - 2 * t);
  function summary(next) {
    const date = new Date();
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const goalDay = Object.keys(next.goals).filter(key => key <= day).sort().at(-1);
    return {amount:next.records.filter(record => record.day === day).reduce((sum, record) => sum + record.amount, 0), goal:Number(next.goals[goalDay] || next.settings.goal), key:`${day}:${next.account?.user.id ?? 'local'}`};
  }
  function level(amount, goal) {
    const ratio = goal > 0 ? Math.max(0, amount / goal) : 0;
    if (ratio >= 1) return -12;
    // 按球体容积反求最终水位；加水过程中在起止水位之间连续插值。
    let low = 0, high = 1;
    for (let i = 0; i < 24; i++) {
      const height = (low + high) / 2;
      if (height * height * (3 - 2 * height) < ratio) low = height;
      else high = height;
    }
    return (1 - (low + high) / 2) * 100;
  }
  function paint(amount, goal, waterLevel = level(amount, goal)) {
    displayedAmount = amount; displayedGoal = goal;
    const ratio = goal > 0 ? Math.max(0, amount / goal) : 0, percent = Math.floor(ratio * 100 + 1e-7);
    ball.style.setProperty('--level', `${waterLevel}%`);
    ball.dataset.empty = String(amount <= 0);
    ball.dataset.full = String(ratio >= 1);
    percentage.textContent = `${percent}%`;
    caption.textContent = performance.now() < errorUntil ? '记录失败，请重试' : saving ? '正在记录' : animation ? '雨水补给中' : ratio >= 1 ? '今日已达标' : '今日饮水';
    ball.setAttribute('aria-valuenow', String(Math.min(100, percent)));
    ball.setAttribute('aria-valuetext', `${Math.round(amount)} / ${goal} 毫升，${percent}%`);
  }
  function setRain(value) {
    if (raining === value) return;
    raining = value;
    window.dispatchEvent(new CustomEvent('water-rain', {detail:{raining:value}}));
  }
  function stopEffects() {
    cancelAnimationFrame(frame); frame = undefined; animation = undefined;
    setRain(false); rain.hidden = true; drops = []; splashes = [];
    ball.classList.remove('is-filling'); ball.setAttribute('aria-busy', String(saving));
  }
  function receive(next) {
    const oldKey = state && summary(state).key;
    state = next;
    const value = summary(next);
    if (oldKey && value.key !== oldKey) { stopEffects(); paint(value.amount, value.goal); return; }
    // 原生窗口每秒广播状态；保存响应和重复广播不能让水位提前跳到终点。
    if (saving) return;
    if (animation) {
      if (animation.to === value.amount && animation.goal === value.goal) return;
      stopEffects();
    }
    paint(value.amount, value.goal);
  }
  function drawRain(now, dt, intensity) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (rain.width !== Math.round(124 * ratio)) { rain.width = Math.round(124 * ratio); rain.height = Math.round(124 * ratio); }
    context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, 124, 124);
    if (motion.matches) return;
    const surface = new DOMMatrixReadOnly(getComputedStyle(water).transform).m42;
    const shift = new DOMMatrixReadOnly(getComputedStyle(wave).transform).m41;
    // 与前层 SVG 波浪使用相同的二次曲线，让雨滴和涟漪落在实时波面上。
    const waveSurface = x => {
      const local = ((x - shift) % 124 + 124) % 124, t = (local % 62) / 62;
      return clamp(surface + (local < 62 ? -24 : 24) * t * (1 - t), 8, 121);
    };
    context.lineCap = 'round'; context.lineWidth = .9;
    for (const drop of drops) {
      if (drop.wait > 0) { drop.wait -= dt; continue; }
      drop.y += drop.speed * dt;
      drop.x += drop.drift * dt;
      if (drop.y >= waveSurface(drop.x)) {
        if (intensity > .1) splashes.push({x:drop.x, age:0, size:drop.size});
        drop.x = 10 + Math.random() * 104; drop.y = -8;
        drop.wait = (1 - intensity) * .45 + Math.random() * .08;
      }
      // 尖细的上端收向饱满的下端，用弧面与浅绿色反光表现水滴厚度。
      const x = drop.x, y = drop.y, width = 1.15 * drop.size, height = 6 * drop.size;
      context.globalAlpha = intensity * drop.opacity; context.fillStyle = '#78ad90';
      context.beginPath(); context.moveTo(x, y - height);
      context.bezierCurveTo(x - width * .15, y - height * .55, x - width, y - height * .4, x - width, y - width);
      context.bezierCurveTo(x - width, y + width / 3, x + width, y + width / 3, x + width, y - width);
      context.bezierCurveTo(x + width, y - height * .4, x + width * .15, y - height * .55, x, y - height);
      context.closePath(); context.fill();
      context.strokeStyle = '#b4d6bf'; context.lineWidth = .35 * drop.size;
      context.beginPath(); context.moveTo(x - width * .15, y - height * .5);
      context.quadraticCurveTo(x - width * .65, y - height * .28, x - width * .4, y - width * .7); context.stroke();
    }
    context.globalAlpha = 1; context.lineWidth = .8;
    splashes = splashes.filter(splash => (splash.age += dt) < .42);
    for (const splash of splashes) {
      const progress = splash.age / .42;
      context.strokeStyle = `rgba(120,173,144,${(1 - progress) * intensity * .9})`;
      context.beginPath(); context.ellipse(splash.x, waveSurface(splash.x) + 1, (1 + progress * 4) * splash.size, .5 + progress, 0, 0, Math.PI * 2); context.stroke();
    }
  }
  function tick(now) {
    const dt = previous ? Math.min(.04, (now - previous) / 1000) : 0; previous = now;
    let intensity = ease(clamp((now - rainStarted) / 300, 0, 1));
    if (animation) {
      const progress = motion.matches ? 1 : clamp((now - animation.start) / animation.duration, 0, 1), eased = ease(progress);
      paint(animation.from + (animation.to - animation.from) * eased, animation.goal, animation.fromLevel + (animation.toLevel - animation.fromLevel) * eased);
      intensity *= 1 - ease(clamp((progress - .82) / .18, 0, 1));
      if (progress >= 1) { stopEffects(); const value = summary(state); paint(value.amount, value.goal); return; }
    }
    drawRain(now, dt, intensity);
    if (saving || animation) frame = requestAnimationFrame(tick);
  }
  function startEffects() {
    cancelAnimationFrame(frame); rainStarted = performance.now(); previous = 0;
    drops = Array.from({length:48}, () => {
      const size = .65 + Math.random() * .8;
      return {x:10 + Math.random() * 104, y:-8 - Math.random() * 16, size, opacity:.45 + size * .35, speed:65 + size * 55, drift:(Math.random() - .5) * 5, wait:Math.random() * .35};
    });
    splashes = []; rain.hidden = motion.matches; setRain(!motion.matches);
    frame = requestAnimationFrame(tick);
  }
  const api = window.__TAURI__;
  if (!api) return;
  async function addDrink() {
    if (!state || saving || animation || performance.now() < dragUntil) return;
    const origin = summary(state).key;
    saving = true; errorUntil = 0; ball.setAttribute('aria-busy', 'true'); caption.textContent = '正在记录'; startEffects();
    try {
      const next = await api.core.invoke('add_floating_ball_water', {expectedAccount:state.account?.user.id ?? null});
      saving = false;
      if (summary(state).key !== origin || summary(next).key !== origin) { stopEffects(); const current = summary(state); paint(current.amount, current.goal); return; }
      state = next; const target = summary(next);
      if (motion.matches || document.hidden) { stopEffects(); paint(target.amount, target.goal); return; }
      animation = {from:displayedAmount, to:target.amount, goal:target.goal, fromLevel:new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100, toLevel:level(target.amount, target.goal), start:performance.now() + 200, duration:8000};
      // 关闭原本的 CSS 过渡，用同一时钟驱动水位和数字，避免水面追赶百分比。
      ball.classList.add('is-filling');
      paint(displayedAmount, displayedGoal, animation.fromLevel);
    } catch (error) {
      saving = false; stopEffects(); errorUntil = performance.now() + 3000;
      const current = summary(state); paint(current.amount, current.goal);
      console.warn('悬浮球加水失败', error);
    }
  }
  ball.addEventListener('dblclick', event => { if (event.button === 0) { event.preventDefault(); addDrink(); } });
  ball.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    pointer = {id:event.pointerId, x:event.screenX, y:event.screenY};
    ball.setPointerCapture(event.pointerId);
  });
  ball.addEventListener('pointermove', event => {
    if (!pointer || !(event.buttons & 1) || pointer.id !== event.pointerId || Math.hypot(event.screenX - pointer.x, event.screenY - pointer.y) < 5) return;
    if (ball.hasPointerCapture(pointer.id)) ball.releasePointerCapture(pointer.id);
    pointer = undefined; dragUntil = performance.now() + 400;
    api.window.getCurrentWindow().startDragging().catch(error => console.warn('悬浮球拖动失败', error)).finally(() => { dragUntil = performance.now() + 400; });
  });
  const clearPointer = () => { if (pointer && ball.hasPointerCapture(pointer.id)) ball.releasePointerCapture(pointer.id); pointer = undefined; };
  ball.addEventListener('pointerup', clearPointer); ball.addEventListener('pointercancel', clearPointer);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && animation) { stopEffects(); const current = summary(state); paint(current.amount, current.goal); }
  });
  async function initialize() {
    let received = false;
    await api.event.listen('state-changed', event => { received = true; receive(event.payload); });
    const initial = await api.core.invoke('get_state');
    if (!received) receive(initial);
  }
  initialize().catch(() => { percentage.textContent = '—'; caption.textContent = '等待同步'; });
  setInterval(() => { if (state) receive(state); }, 1000);
})();
