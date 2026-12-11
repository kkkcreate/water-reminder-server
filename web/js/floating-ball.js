(() => {
  const ball = document.getElementById('water-ball');
  const percentage = document.getElementById('percentage');
  const caption = document.getElementById('caption');
  const water = ball.querySelector('.water');
  const wave = ball.querySelector('.wave-front');
  const rain = document.getElementById('rain-canvas');
  const context = rain.getContext('2d');
  const pour = document.getElementById('pour-canvas'), pourContext = pour.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let state, displayedAmount = 0, displayedGoal = 2000, saving = false, animation, frame, rainStarted = 0, previous = 0, errorUntil = 0;
  let drops = [], splashes = [], raining = false, pointer, dragUntil = 0, stateKey, pourStarted = 0, pourUntil = 0, introPending = false;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const ease = t => t * t * (3 - 2 * t);
  const interpolate = (from, to, tangent, t) => from + (to - from) * ease(t) + tangent * t * (1 - t) ** 2;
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
    ball.dataset.progress = String(ratio);
    percentage.textContent = `${percent}%`;
    caption.textContent = performance.now() < errorUntil ? '记录失败，请重试' : saving ? '正在记录' : animation ? !pour.hidden ? !rain.hidden ? '注水补给中' : '正在注水' : '雨水补给中' : ratio >= 1 ? '今日已达标' : '今日饮水';
    ball.setAttribute('aria-valuenow', String(Math.min(100, percent)));
    ball.setAttribute('aria-valuetext', `${Math.round(amount)} / ${goal} 毫升，${percent}%`);
  }
  function setRain(value) {
    if (raining === value) return;
    raining = value;
    ball.dataset.raining = String(value);
    window.dispatchEvent(new CustomEvent('water-rain', {detail:{raining:value}}));
  }
  function stopEffects() {
    cancelAnimationFrame(frame); frame = undefined; animation = undefined;
    setRain(false); rain.hidden = true; pour.hidden = true; drops = []; splashes = [];
    ball.classList.remove('is-filling'); ball.setAttribute('aria-busy', String(saving));
  }
  function receive(next) {
    const first = !state, oldKey = stateKey;
    state = next;
    const value = summary(next);
    stateKey = value.key;
    if (oldKey && value.key !== oldKey) { introPending = false; stopEffects(); ball.dataset.generation = value.key; paint(value.amount, value.goal); return; }
    if (first && value.amount > 0 && !motion.matches) introPending = true;
    if (introPending) { if (document.hidden) paint(0, value.goal, 100); else startIntro(value); return; }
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
  function drawPour(now, intensity) {
    const ratio = Math.min(2, window.devicePixelRatio || 1), ctx = pourContext;
    if (pour.width !== Math.round(124 * ratio)) { pour.width = Math.round(124 * ratio); pour.height = Math.round(124 * ratio); }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, 124, 124);
    if (motion.matches || pour.hidden) return;
    const surface = new DOMMatrixReadOnly(getComputedStyle(water).transform).m42;
    const time = (now - pourStarted) / 1000, x = 64 + Math.sin(time * 1.4) * 2, y = clamp(surface + 2, 0, 124);
    const width = Math.min(24, Math.sqrt(Math.max(0, 60 ** 2 - (y - 62) ** 2)) * .75);
    ctx.globalAlpha = intensity; ctx.lineCap = 'round';
    // 连续水柱从侧上方倾入；入水位置随水面上升，不使用离散雨滴。
    const stream = ctx.createLinearGradient(0, 0, 0, Math.max(1, y));
    stream.addColorStop(0, '#8ab89c90'); stream.addColorStop(1, '#78ad90');
    ctx.fillStyle = stream; ctx.beginPath(); ctx.moveTo(85, -8);
    ctx.bezierCurveTo(90, y * .22, x + 6, y * .68, x + 3, y);
    ctx.quadraticCurveTo(x, y + 3, x - 3, y);
    ctx.bezierCurveTo(x + 2, y * .68, 85, y * .22, 81, -8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#c5dfcd9c'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(83, -8); ctx.bezierCurveTo(87, y * .22, x + 3, y * .68, x, y); ctx.stroke();
    // 扁椭圆的旋涡由外向内收拢并下沉，随时间转动，模拟倾倒水流带出的回旋。
    if (width > 1) {
      const funnel = ctx.createRadialGradient(x, y + 3, 1, x, y + 3, width);
      funnel.addColorStop(0, '#237b6370'); funnel.addColorStop(1, '#237b6300');
      ctx.fillStyle = funnel; ctx.beginPath(); ctx.ellipse(x, y + 3, width, width * .27 + 1, 0, 0, Math.PI * 2); ctx.fill();
      for (let arm = 0; arm < 2; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const t = i / 80, radius = width * (1 - t) + 1, angle = time * 3.6 + arm * Math.PI + t * Math.PI * 3;
          const px = x + Math.cos(angle) * radius, py = y + 1 + Math.sin(angle) * radius * .25 + t * 4;
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.strokeStyle = arm ? '#9bc7a9b3' : '#d1e7d7b3'; ctx.lineWidth = arm ? .85 : 1.1; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  function tick(now) {
    const dt = previous ? Math.min(.04, (now - previous) / 1000) : 0; previous = now;
    let intensity = ease(clamp((now - rainStarted) / 300, 0, 1));
    if (animation) {
      const progress = motion.matches ? 1 : clamp((now - animation.start) / animation.duration, 0, 1);
      paint(interpolate(animation.from, animation.to, animation.amountTangent, progress), animation.goal, interpolate(animation.fromLevel, animation.toLevel, animation.levelTangent, progress));
      if (!saving) intensity *= 1 - ease(clamp((progress - .82) / .18, 0, 1));
      if (displayedAmount >= displayedGoal) { setRain(false); rain.hidden = true; pour.hidden = true; }
      if (progress >= 1) {
        if (saving) { animation = undefined; }
        else { stopEffects(); const value = summary(state); paint(value.amount, value.goal); return; }
      }
    }
    if (now >= pourUntil) pour.hidden = true;
    if (!pour.hidden) drawPour(now, ease(clamp((now - pourStarted) / 300, 0, 1)) * ease(clamp((pourUntil - now) / 1300, 0, 1)));
    if (!rain.hidden) drawRain(now, dt, intensity);
    if (saving || animation) frame = requestAnimationFrame(tick);
  }
  function startEffects(kind = 'rain') {
    cancelAnimationFrame(frame); previous = 0;
    if (kind === 'pour') { pourStarted = performance.now(); pourUntil = pourStarted + 8200; pour.hidden = motion.matches; }
    else { rainStarted = performance.now(); rain.hidden = motion.matches; setRain(!motion.matches); }
    drops = Array.from({length:48}, () => {
      const size = .65 + Math.random() * .8;
      return {x:10 + Math.random() * 104, y:-8 - Math.random() * 16, size, opacity:.45 + size * .35, speed:65 + size * 55, drift:(Math.random() - .5) * 5, wait:Math.random() * .35};
    });
    splashes = [];
    frame = requestAnimationFrame(tick);
  }
  function startIntro(value) {
    introPending = false;
    if (value.amount <= 0 || motion.matches) { paint(value.amount, value.goal); return; }
    paint(0, value.goal, 100); beginFill(value, 100); startEffects('pour');
  }
  function beginFill(target, fromLevel) {
    const now = performance.now(), old = animation, duration = 8000, toLevel = level(target.amount, target.goal);
    const t = old ? clamp((now - old.start) / old.duration, 0, 1) : 0;
    const tangent = (from, to, previousFrom, previousTo, previousTangent) => {
      if (!old) return 0;
      const velocity = ((previousTo - previousFrom) * 6 * t * (1 - t) + previousTangent * (1 - t) * (1 - 3 * t)) / old.duration;
      return Math.sign(to - from) * clamp(velocity * Math.sign(to - from) * duration, 0, Math.abs(to - from) * 3);
    };
    // 追加饮水时保留当前上升速度，用单调曲线接到新终点，不倒退或重新从静止起步。
    animation = {from:displayedAmount, to:target.amount, goal:target.goal, fromLevel, toLevel, start:now + (old ? 0 : 200), duration,
      amountTangent:tangent(displayedAmount, target.amount, old?.from, old?.to, old?.amountTangent),
      levelTangent:tangent(fromLevel, toLevel, old?.fromLevel, old?.toLevel, old?.levelTangent)};
    // 水位与数字共享时钟，首次打开和双击加水都从当前显示值平缓增长。
    ball.classList.add('is-filling'); ball.setAttribute('aria-busy', 'true');
    paint(displayedAmount, target.goal, fromLevel);
  }
  const api = window.__TAURI__;
  if (!api) return;
  async function addDrink() {
    if (!state || saving || animation && pour.hidden || performance.now() < dragUntil) return;
    const origin = summary(state).key;
    const alreadyFull = displayedAmount >= displayedGoal;
    const rainWasActive = raining;
    saving = true; errorUntil = 0; ball.setAttribute('aria-busy', 'true'); caption.textContent = '正在记录';
    if (!alreadyFull) startEffects();
    try {
      const next = await api.core.invoke('add_floating_ball_water', {expectedAccount:state.account?.user.id ?? null});
      saving = false;
      if (summary(state).key !== origin || summary(next).key !== origin) { stopEffects(); const current = summary(state); paint(current.amount, current.goal); return; }
      state = next; const target = summary(next);
      if (alreadyFull || motion.matches || document.hidden) { stopEffects(); paint(target.amount, target.goal); return; }
      beginFill(target, new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100);
    } catch (error) {
      saving = false; errorUntil = performance.now() + 3000;
      if (animation && !pour.hidden) {
        if (!rainWasActive) { setRain(false); rain.hidden = true; drops = []; splashes = []; }
        paint(displayedAmount, displayedGoal, new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100);
      } else { stopEffects(); const current = summary(state); paint(current.amount, current.goal); }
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
    else if (!document.hidden && introPending && state) startIntro(summary(state));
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
