// The only UI: one fading hint line, a three-button row at the screen edge, the loading veil.
export function createUi() {
  const hint = document.getElementById('hint');
  const mountBtn = document.getElementById('btn-mount');
  const photoBtn = document.getElementById('btn-photo');
  const flourishBtn = document.getElementById('btn-flourish');
  const veil = document.getElementById('veil');
  let hintTimer = 0;

  function say(text, seconds = 2.4) {
    hint.textContent = text;
    hint.classList.add('on');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('on'), seconds * 1000);
  }

  const touch = () => window.matchMedia('(pointer: coarse)').matches;
  let lastMount = '';
  function setMount(action) {
    const key = action || '';
    if (key === lastMount) return;
    lastMount = key;
    mountBtn.disabled = !action;
    mountBtn.textContent = action === 'dismount' ? '下车' : '骑车';
    if (action === 'mount') say(touch() ? '点「骑车」上车' : '按 E 骑车', 5);
  }

  return {
    say,
    setMount,
    onMount: (fn) => mountBtn.addEventListener('click', fn),
    onPhoto: (fn) => photoBtn.addEventListener('click', fn),
    onFlourish: (fn) => flourishBtn.addEventListener('click', fn),
    setFlourish(enabled) {
      if (flourishBtn.disabled === enabled) flourishBtn.disabled = !enabled;
    },
    ready() {
      veil.classList.add('gone');
      const touch = window.matchMedia('(pointer: coarse)').matches;
      say(touch ? '摇杆移动 · 拖动转视角 · 黄色箭头下是自行车' : 'WASD 移动 · 拖动转视角 · 走到黄色箭头下按 E 骑车 · G 耍一套 · P 滤镜', 9);
    },
  };
}
