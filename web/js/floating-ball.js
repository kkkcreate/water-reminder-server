(() => {
  const ball = document.getElementById('water-ball');
  const percentage = document.getElementById('percentage');
  const caption = document.getElementById('caption');
  let state;
  function render(next) {
    state = next;
    const date = new Date();
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const amount = next.records.filter(record => record.day === day).reduce((sum, record) => sum + record.amount, 0);
    const goalDay = Object.keys(next.goals).filter(key => key <= day).sort().at(-1);
    const goal = Number(next.goals[goalDay] || next.settings.goal);
    const ratio = goal > 0 ? Math.max(0, amount / goal) : 0;
    const percent = Math.floor(ratio * 100);
    // 按球体容积反求水位，使半球以上和以下的水量也符合球形容器的直觉。
    let low = 0, high = 1;
    for (let i = 0; i < 24; i++) {
      const height = (low + high) / 2;
      if (height * height * (3 - 2 * height) < Math.min(1, ratio)) low = height;
      else high = height;
    }
    ball.style.setProperty('--level', `${(1 - (low + high) / 2) * 100}%`);
    ball.dataset.empty = String(amount === 0);
    ball.dataset.full = String(ratio >= 1);
    percentage.textContent = `${percent}%`;
    caption.textContent = ratio >= 1 ? '今日已达标' : '今日饮水';
    ball.setAttribute('aria-valuenow', String(Math.min(100, percent)));
    ball.setAttribute('aria-valuetext', `${amount} / ${goal} 毫升，${percent}%`);
    ball.title = `今日 ${amount} / ${goal} ml · 按住拖动 · 在偏好设置中关闭`;
  }
  const api = window.__TAURI__;
  if (!api) return;
  ball.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    api.window.getCurrentWindow().startDragging().catch(() => { ball.title = '拖动失败，请重试'; });
  });
  async function initialize() {
    let received = false;
    await api.event.listen('state-changed', event => { received = true; render(event.payload); });
    const initial = await api.core.invoke('get_state');
    if (!received) render(initial);
  }
  initialize().catch(() => { percentage.textContent = '—'; caption.textContent = '等待同步'; });
  setInterval(() => { if (state) render(state); }, 1000);
})();
