(() => {
  const ball = document.getElementById('water-ball');
  const percentage = document.getElementById('percentage');
  const caption = document.getElementById('caption');
  const water = ball.querySelector('.water');
  const wave = ball.querySelector('.wave-front');
  const rain = document.getElementById('rain-canvas');
  const context = rain.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const cat = document.getElementById('miaomiao');
  const stage = ball.parentElement;
  // 对应第六版预览 8.71–10.96 秒的端杯段。每项为原画序号和停留毫秒数。
  const sipSequence = [
    [0,120], [1,80], [2,70], [3,70], [4,70], [5,70], [6,80], [7,110], [8,100], [9,100], [10,130],
    [11,380],
    [10,130], [9,110], [8,100], [7,70], [6,70], [5,70], [4,70], [3,70], [2,80], [1,100]
  ];
  let dragging = false, sipStep = -1, sipRequest, sipPrevious, elapsed = 0;

  // 原画为四列三行，整帧切换。低帧率时延长播放，不跨过中间姿势。
  function showSipFrame(index) {
    cat.style.backgroundPosition = `${index % 4 / 3 * 100}% ${Math.floor(index / 4) * 50}%`;
  }
  function advanceSip(now) {
    const duration = sipSequence[sipStep][1];
    if (sipPrevious !== undefined) elapsed += Math.min(now - sipPrevious, 70);
    sipPrevious = now;
    if (elapsed >= duration) {
      elapsed -= duration;
      sipStep++;
      if (sipStep === sipSequence.length) { resetSip(); return; }
      showSipFrame(sipSequence[sipStep][0]);
    }
    sipRequest = requestAnimationFrame(advanceSip);
  }
  function resetSip() {
    cancelAnimationFrame(sipRequest);
    sipPrevious = undefined; sipStep = -1; elapsed = 0;
    showSipFrame(0);
  }
  function drink() {
    if (motion.matches || document.hidden || sipStep >= 0) return;
    sipStep = 0;
    if (!dragging) sipRequest = requestAnimationFrame(advanceSip);
  }
  motion.addEventListener('change', resetSip);
  let state, displayedAmount = 0, displayedGoal = 2000, saving = false, animation, frame, rainStarted = 0, previous = 0, errorUntil = 0;
  let drops = [], splashes = [], raining = false, pointer, dragUntil = 0, stateKey, introUntil = 0, introPending = false, saveSerial = 0;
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
    caption.textContent = performance.now() < errorUntil ? '记录失败，请重试' : saving ? '正在记录' : animation ? animation.mode === 'drain' ? '水量调整中' : raining ? '雨水补给中' : '水量上升中' : ratio >= 1 ? '今日已达标' : '今日饮水';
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
    setRain(false); rain.hidden = true; introUntil = 0; drops = []; splashes = [];
    ball.dataset.draining = 'false';
    ball.classList.remove('is-filling'); ball.setAttribute('aria-busy', String(saving));
  }
  function receive(next) {
    const first = !state, oldKey = stateKey;
    state = next;
    const value = summary(next);
    stateKey = value.key;
    if (oldKey && value.key !== oldKey) {
      const fromLevel = new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100;
      const ratio = displayedGoal > 0 ? displayedAmount / displayedGoal : 0;
      introPending = false; saveSerial++; saving = false; stopEffects(); resetSip();
      // 不同账户的目标可能不同，保留画面中的比例，再过渡到新账户的后台快照。
      displayedAmount = ratio * value.goal; displayedGoal = value.goal;
      if (motion.matches || document.hidden) { paint(value.amount, value.goal); return; }
      beginFill(value, fromLevel, value.amount < displayedAmount ? 'drain' : 'sync');
      startEffects('sync'); return;
    }
    if (first && value.amount > 0 && !motion.matches) introPending = true;
    if (introPending) { if (document.hidden) paint(0, value.goal, 100); else startIntro(value); return; }
    // 原生窗口每秒广播状态；保存响应和重复广播不能让水位提前跳到终点。
    if (saving) return;
    const retarget = Boolean(animation);
    if (animation) {
      if (animation.to === value.amount && animation.goal === value.goal) return;
    }
    if (value.amount < displayedAmount || retarget) {
      const fromLevel = new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100;
      const draining = value.amount < displayedAmount;
      beginFill(value, fromLevel, draining ? 'drain' : 'sync');
      setRain(false); rain.hidden = true; startEffects('sync');
      return;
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
      const progress = motion.matches ? 1 : clamp((now - animation.start) / animation.duration, 0, 1);
      const amount = interpolate(animation.from, animation.to, animation.amountTangent, progress);
      let waterLevel = interpolate(animation.fromLevel, animation.toLevel, animation.levelTangent, progress);
      // 超额记录先减回目标，球体仍保持满水；低于目标后才连续露出水面。
      if (animation.mode === 'drain' && animation.from >= animation.goal && animation.to < animation.goal) {
        const remaining = clamp((animation.goal - amount) / (animation.goal - animation.to), 0, 1);
        waterLevel = Math.min(0, animation.fromLevel) + (animation.toLevel - Math.min(0, animation.fromLevel)) * remaining;
      }
      paint(amount, animation.goal, waterLevel);
      if (!saving) intensity *= 1 - ease(clamp((progress - .82) / .18, 0, 1));
      if (displayedAmount >= displayedGoal) { setRain(false); rain.hidden = true; }
      if (progress >= 1) {
        if (saving) { animation = undefined; }
        else { stopEffects(); const value = summary(state); paint(value.amount, value.goal); return; }
      }
    }
    if (!rain.hidden) drawRain(now, dt, intensity);
    if (saving || animation) frame = requestAnimationFrame(tick);
  }
  function startEffects(kind = 'rain') {
    cancelAnimationFrame(frame); previous = 0;
    if (kind === 'intro') introUntil = performance.now() + 8200;
    else if (kind === 'rain') { rainStarted = performance.now(); rain.hidden = motion.matches; setRain(!motion.matches); }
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
    paint(0, value.goal, 100); beginFill(value, 100); startEffects('intro');
  }
  function beginFill(target, fromLevel, mode = 'fill') {
    const now = performance.now(), old = animation, duration = mode === 'drain' ? 3600 : 8000, toLevel = level(target.amount, target.goal);
    const t = old ? clamp((now - old.start) / old.duration, 0, 1) : 0;
    const tangent = (from, to, previousFrom, previousTo, previousTangent) => {
      if (!old) return 0;
      const velocity = ((previousTo - previousFrom) * 6 * t * (1 - t) + previousTangent * (1 - t) * (1 - 3 * t)) / old.duration;
      return Math.sign(to - from) * clamp(velocity * Math.sign(to - from) * duration, 0, Math.abs(to - from) * 3);
    };
    // 追加饮水时保留当前上升速度，用单调曲线接到新终点，不倒退或重新从静止起步。
    animation = {from:displayedAmount, to:target.amount, goal:target.goal, fromLevel, toLevel, start:now + (old || mode === 'drain' ? 0 : 200), duration, mode,
      amountTangent:tangent(displayedAmount, target.amount, old?.from, old?.to, old?.amountTangent),
      levelTangent:tangent(fromLevel, toLevel, old?.fromLevel, old?.toLevel, old?.levelTangent)};
    // 水位与数字共享时钟，首次打开和双击加水都从当前显示值平缓增长。
    ball.classList.add('is-filling'); ball.setAttribute('aria-busy', 'true');
    ball.dataset.draining = String(mode === 'drain');
    paint(displayedAmount, target.goal, fromLevel);
  }
  const api = window.__TAURI__;
  if (!api) return;
  document.addEventListener('contextmenu', event => event.preventDefault());
  async function addDrink() {
    if (!state || saving || dragging || animation && animation.mode !== 'drain' && performance.now() >= introUntil || performance.now() < dragUntil) return;
    const origin = summary(state).key;
    const request = ++saveSerial;
    const alreadyFull = displayedAmount >= displayedGoal;
    const rainWasActive = raining;
    saving = true; errorUntil = 0; ball.setAttribute('aria-busy', 'true'); caption.textContent = '正在记录';
    if (!alreadyFull) startEffects();
    try {
      const next = await api.core.invoke('add_floating_ball_water', {expectedAccount:state.account?.user.id ?? null});
      if (request !== saveSerial) return;
      saving = false;
      if (summary(state).key !== origin || summary(next).key !== origin) { stopEffects(); const current = summary(state); paint(current.amount, current.goal); return; }
      state = next; const target = summary(next);
      drink();
      if (alreadyFull && target.amount >= target.goal || motion.matches || document.hidden) { stopEffects(); paint(target.amount, target.goal); return; }
      beginFill(target, new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100, target.amount < displayedAmount ? 'drain' : 'fill');
    } catch (error) {
      if (request !== saveSerial) return;
      saving = false; errorUntil = performance.now() + 3000;
      if (animation && (animation.mode === 'drain' || performance.now() < introUntil)) {
        if (!rainWasActive) { setRain(false); rain.hidden = true; drops = []; splashes = []; }
        paint(displayedAmount, displayedGoal, new DOMMatrixReadOnly(getComputedStyle(water).transform).m42 / 124 * 100);
      } else { stopEffects(); const current = summary(state); paint(current.amount, current.goal); }
      console.warn('悬浮球加水失败', error);
    }
  }
  ball.addEventListener('dblclick', event => { if (event.button === 0) { event.preventDefault(); addDrink(); } });
  function endDrag() {
    if (!dragging) return;
    dragging = false; dragUntil = performance.now() + 400;
    if (sipStep >= 0) sipRequest = requestAnimationFrame(advanceSip);
  }
  function clearPointer(event) {
    if (!pointer || (event.pointerId !== undefined && event.pointerId !== pointer.id)) return;
    const {target, id} = pointer;
    pointer = undefined;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    endDrag();
  }
  // 在开始拖动的位移阈值之前就阻止 WebKit 选字，保留双击和指针捕获。
  stage.addEventListener('selectstart', event => event.preventDefault());
  stage.addEventListener('mousedown', event => {
    if (event.button === 0) event.preventDefault();
  });
  stage.addEventListener('pointerdown', event => {
    const target = event.target.closest('#water-ball, #miaomiao');
    if (!target || dragging || event.button !== 0 || !event.isPrimary) return;
    pointer = {target, id:event.pointerId, x:event.screenX, y:event.screenY, anchor:{x:event.clientX, y:event.clientY}};
    target.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!(event.buttons & 1)) { clearPointer(event); return; }
    if (!dragging) {
      if (Math.hypot(event.screenX - pointer.x, event.screenY - pointer.y) < 5) return;
      dragging = true;
      cancelAnimationFrame(sipRequest); sipPrevious = undefined;
    }
    if (window.qingyinMacDrag) {
      // 保留按下时的抓取点，原生层使用指针所在屏幕的工作区。
      api.core.invoke('move_floating_ball', pointer.anchor).catch(error => {
        console.warn('悬浮球移动失败', error); clearPointer(event);
      });
      return;
    }
    const {target, id} = pointer;
    pointer = undefined;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    api.window.getCurrentWindow().startDragging().catch(error => console.warn('悬浮球拖动失败', error)).finally(endDrag);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, clearPointer);
  window.addEventListener('blur', clearPointer);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { resetSip(); clearPointer({}); }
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
