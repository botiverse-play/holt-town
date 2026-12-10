// The only UI: one fading hint line, a two-button row at the screen edge, the loading veil.
export function createUi() {
  const hint = document.getElementById('hint');
  const mountBtn = document.getElementById('btn-mount');
  const photoBtn = document.getElementById('btn-photo');
  const veil = document.getElementById('veil');
  let hintTimer = 0;

  function say(text, seconds = 2.4) {
    hint.textContent = text;
    hint.classList.add('on');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('on'), seconds * 1000);
  }

  let lastMount = '';
  function setMount(action) {
    const key = action || '';
    if (key === lastMount) return;
    lastMount = key;
    mountBtn.disabled = !action;
    mountBtn.textContent = action === 'dismount' ? '下车' : '骑车';
  }

  return {
    say,
    setMount,
    onMount: (fn) => mountBtn.addEventListener('click', fn),
    onPhoto: (fn) => photoBtn.addEventListener('click', fn),
    ready() {
      veil.classList.add('gone');
      const touch = window.matchMedia('(pointer: coarse)').matches;
      say(touch ? '摇杆移动 · 拖动转视角' : 'WASD 移动 · 拖动转视角 · E 骑车 · P 滤镜', 7);
    },
    fail(message) {
      veil.textContent = message;
      veil.classList.add('error');
    },
  };
}
