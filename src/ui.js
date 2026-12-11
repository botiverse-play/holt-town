// The only UI: one fading hint line, the clock and the weather in a corner (both are buttons), a
// three-button row at the screen edge (plus a jump button on touch screens and two more while flying),
// the row that says what is in hand, the loading veil.
import { CARRY_SLOTS, FISTS, WEAPONS } from './logic/weapons.js';

export function createUi() {
  const hint = document.getElementById('hint');
  const mountBtn = document.getElementById('btn-mount');
  const photoBtn = document.getElementById('btn-photo');
  const flourishBtn = document.getElementById('btn-flourish');
  const jumpBtn = document.getElementById('btn-jump');
  const attackBtn = document.getElementById('btn-attack');
  const aimBtn = document.getElementById('btn-aim');
  const crosshair = document.getElementById('crosshair');
  const chargeEl = document.getElementById('charge');
  const hitMarkEl = document.getElementById('hitmark');
  let chargeShown = 0;
  const buttons = document.getElementById('buttons');
  const timeBtn = document.getElementById('btn-time');
  const weatherBtn = document.getElementById('btn-weather');
  const veil = document.getElementById('veil');
  const lift = document.getElementById('lift');
  const drive = document.getElementById('drive');
  const speedo = document.getElementById('speedo');
  const speedValue = document.getElementById('speedo-value');
  const speedState = document.getElementById('speedo-state');
  let lastSpeed = -1;
  // A clicked button keeps keyboard focus, and Space / Enter would press it again in flight.
  for (const b of [mountBtn, photoBtn, flourishBtn, timeBtn, weatherBtn]) b.addEventListener('click', () => b.blur());
  let hintTimer = 0;
  let skyText = '';

  function say(text, seconds = 2.4) {
    hint.textContent = text;
    hint.classList.add('on');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('on'), seconds * 1000);
  }

  const touch = () => window.matchMedia('(pointer: coarse)').matches;
  // The jump button exists on touch screens only (or as soon as a finger lands); a keyboard has Space.
  const showTouch = () => buttons.classList.add('touch');
  if (touch()) showTouch();
  window.addEventListener('touchstart', showTouch, { once: true, passive: true });
  // Button label per kind of thing: [get in, get out].
  const WORDS = { bike: ['骑车', '下车'], car: ['上车', '下车'], heli: ['登机', '离机'] };
  // A weapon lying in reach is offered on the same button, and by the same key.
  for (const [id, weapon] of Object.entries(WEAPONS)) WORDS[id] = [`捡${weapon.label}`, ''];

  // What is in hand: a row of three places (the fists and the two weapons carried), and "put down".
  const arms = document.getElementById('arms');
  const dropBtn = document.getElementById('btn-drop');
  const places = [...arms.querySelectorAll('button[data-slot]')];
  let armsKey = '';
  function setArms(slots, held) {
    const key = `${slots.join()}|${held}`;
    if (key === armsKey) return;
    armsKey = key;
    for (let n = 0; n <= CARRY_SLOTS; n++) {
      const id = n > 0 ? slots[n - 1] : null;
      const el = places[n];
      el.lastElementChild.textContent = n === 0 ? FISTS.label : id ? WEAPONS[id].label : '空';
      el.disabled = n > 0 && !id;
      el.classList.toggle('held', n === held);
    }
    dropBtn.hidden = held === 0;
  }
  setArms(new Array(CARRY_SLOTS).fill(null), 0);
  let lastMount = '';
  /**
   * The mount button: `action` 'mount' | 'dismount' is what it reads as for a thing of `kind`
   * (null: nothing in reach), `enabled` whether pressing it would do that right now.
   */
  function setMount(action, kind = 'bike', enabled = Boolean(action)) {
    const key = action ? `${action}:${kind}:${enabled}` : '';
    if (key === lastMount) return;
    const wasOffered = lastMount.startsWith(`mount:${kind}:`);
    lastMount = key;
    mountBtn.disabled = !enabled;
    if (!action) return; // keep the last label on the greyed-out button
    const [enter, leave] = WORDS[kind] || WORDS.bike;
    mountBtn.textContent = action === 'dismount' ? leave : enter;
    if (action === 'mount' && enabled && !wasOffered) say(touch() ? `点「${enter}」` : `按 E ${enter}`, 5);
  }

  /** The two hold-to-climb / hold-to-descend buttons exist only while flying. */
  function setFlying(flying) {
    lift.classList.toggle('on', flying);
  }

  /** The handbrake button exists only while driving a car. */
  function setDriving(driving) {
    drive.classList.toggle('on', driving);
  }

  /** The speedometer: km/h while in or on a vehicle, `null` on foot (hidden). */
  function setSpeed(kmh) {
    const shown = kmh == null ? -1 : Math.round(Math.abs(kmh));
    if (shown === lastSpeed) return;
    lastSpeed = shown;
    speedo.classList.toggle('on', shown >= 0);
    if (shown >= 0) speedValue.textContent = String(shown);
  }

  /** How the vehicle the player is in is doing: 0 sound .. 4 wrecked (see src/logic/damage.js). Shown on the speedometer. */
  const STATES = ['', '轻损', '受损', '重损', '报废'];
  let lastStage = 0;
  function setCondition(stage) {
    if (stage === lastStage) return;
    lastStage = stage;
    speedo.dataset.stage = String(stage);
    speedState.textContent = STATES[stage] || '';
  }

  return {
    say,
    touch,
    setCondition,
    setMount,
    setFlying,
    setDriving,
    setSpeed,
    onMount: (fn) => mountBtn.addEventListener('click', fn),
    onPhoto: (fn) => photoBtn.addEventListener('click', fn),
    onFlourish: (fn) => flourishBtn.addEventListener('click', fn),
    /** Jump on press, not on release. */
    onJump: (fn) =>
      jumpBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!jumpBtn.disabled) fn();
      }),
    setJump(enabled) {
      if (jumpBtn.disabled === enabled) jumpBtn.disabled = !enabled;
    },
    /**
     * The 打 button (touch screens): a blow on press, like the jump button. `end` is called when it is
     * let go (held, it draws the slingshot).
     */
    onAttack: (fn, end = null) => {
      attackBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (attackBtn.disabled) return;
        try {
          attackBtn.setPointerCapture(e.pointerId);
        } catch {}
        fn();
      });
      if (end) for (const type of ['pointerup', 'pointercancel']) attackBtn.addEventListener(type, () => end());
    },
    setAttack(enabled) {
      if (attackBtn.disabled === enabled) attackBtn.disabled = !enabled;
    },
    /** The hold-to-aim button (touch screens): there only with a ranged weapon in hand, on foot. */
    setAimButton(shown) {
      if (aimBtn.hidden === shown) aimBtn.hidden = !shown;
    },
    /**
     * The crosshair at the screen centre: `on` while aiming, `onTarget` while it is on something that can
     * be struck, `blocked` while something stands between the hand and what it is on.
     */
    setCrosshair(on, onTarget = false, blocked = false) {
      if (crosshair.classList.contains('on') !== on) crosshair.classList.toggle('on', on);
      if (crosshair.classList.contains('hit') !== onTarget) crosshair.classList.toggle('hit', onTarget);
      if (crosshair.classList.contains('blocked') !== blocked) crosshair.classList.toggle('blocked', blocked);
    },
    /**
     * The ring round the crosshair that closes as the slingshot is drawn: `charge` 0..1 while the button
     * is held, or a negative number when nothing is drawn. The crosshair's ticks close in with it.
     */
    setCharge(charge) {
      const shown = charge >= 0;
      const value = shown ? Math.round(charge * 100) / 100 : 0;
      if (value !== chargeShown) {
        chargeShown = value;
        chargeEl.style.setProperty('--c', String(value));
        crosshair.style.setProperty('--c', String(value));
      }
      if (chargeEl.classList.contains('on') !== shown) chargeEl.classList.toggle('on', shown);
      const full = shown && value >= 1;
      if (chargeEl.classList.contains('full') !== full) chargeEl.classList.toggle('full', full);
    },
    /** A pellet struck something that can be struck: four strokes flash round the crosshair. */
    hitMark() {
      hitMarkEl.classList.remove('show');
      void hitMarkEl.offsetWidth; // start the animation over if it was still running
      hitMarkEl.classList.add('show');
    },
    /** `slots`: the ids of the weapons carried (null: empty); `held`: 0 the fists, n the weapon in slot n - 1. */
    setArms,
    /** The row is there on foot only. */
    showArms(shown) {
      if (arms.classList.contains('on') !== shown) arms.classList.toggle('on', shown);
    },
    /** A place tapped: fn(n), n = 0 the fists, 1 and 2 the weapons. */
    onSlot: (fn) => {
      for (const el of places) {
        el.addEventListener('click', () => {
          el.blur();
          fn(Number(el.dataset.slot));
        });
      }
    },
    onDrop: (fn) =>
      dropBtn.addEventListener('click', () => {
        dropBtn.blur();
        fn();
      }),
    onWeather: (fn) => weatherBtn.addEventListener('click', fn),
    onTime: (fn) => timeBtn.addEventListener('click', fn),
    /** The corner display: "14:30" and "晴". */
    setSky(time, weatherLabel) {
      const key = `${time}|${weatherLabel}`;
      if (key === skyText) return;
      skyText = key;
      timeBtn.textContent = time;
      weatherBtn.textContent = weatherLabel;
    },
    setFlourish(enabled) {
      if (flourishBtn.disabled === enabled) flourishBtn.disabled = !enabled;
    },
    ready() {
      veil.classList.add('gone');
      say(
        touch()
          ? '摇杆移动，推到底冲刺 ·「跳」能上矮台 · 拖动转视角 · 黄色光柱下有车和直升机 ·「打」出拳，走到发光的武器旁点「捡」· 拿着弹弓按住「瞄」瞄准，按住「打」蓄力、松开射出 · 右上角点天气、点时钟'
          : 'WASD 移动 · Shift 冲刺 · Space 跳 · 点一下画面后动鼠标转视角（Esc 释放）· 光柱下按 E 上车/直升机 · 左键或 J 出拳，地上发光的武器按 E 捡 · 拿着弹弓按住右键瞄准，按住左键蓄力、松开射出 · G 耍一套 · P 滤镜 · T 换天气 · N 快进时间',
        9,
      );
    },
  };
}
