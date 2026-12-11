import { renderVoices } from "./audio.js";
// src/audio-output.ts
const GESTURES = [
	"pointerdown",
	"pointerup",
	"mousedown",
	"touchend",
	"keydown",
	"click"
];
const EMPTY_CLIP = {
	channels: [],
	sampleRate: 44100,
	duration: 0
};
const noop = () => {};
/** Make the loudspeaker. Costs nothing until a sound is played and the page has been touched. */
function createAudioOutput(options = {}) {
	var _g$document, _g$AudioContext, _options$sampleRate;
	const g = globalThis;
	const win = options.window !== void 0 ? options.window : typeof g.addEventListener === "function" ? g : null;
	const doc = options.document !== void 0 ? options.document : (_g$document = g.document) !== null && _g$document !== void 0 ? _g$document : null;
	const NativeContext = (_g$AudioContext = g.AudioContext) !== null && _g$AudioContext !== void 0 ? _g$AudioContext : g.webkitAudioContext;
	const makeContext = options.createContext !== void 0 ? options.createContext : NativeContext ? () => new NativeContext() : null;
	const baseRate = (_options$sampleRate = options.sampleRate) !== null && _options$sampleRate !== void 0 ? _options$sampleRate : 44100;
	const holdHidden = options.pauseWhenHidden !== false;
	let ctx = null;
	let everRan = false;
	let wasRunning = false;
	let paused = false;
	let disposed = false;
	let ticking = false;
	let unlocking = 0;
	let dropped = 0;
	let lastState = null;
	let offline = null;
	let nowPlaying = null;
	const buses = /* @__PURE__ */ new Map();
	const voices = /* @__PURE__ */ new Set();
	const follows = /* @__PURE__ */ new Set();
	const positional = /* @__PURE__ */ new Map();
	const clips = /* @__PURE__ */ new WeakMap();
	const buffers = /* @__PURE__ */ new WeakMap();
	const files = /* @__PURE__ */ new Map();
	const lastStartOf = {
		text: /* @__PURE__ */ new Map(),
		other: /* @__PURE__ */ new WeakMap()
	};
	const warned = /* @__PURE__ */ new Set();
	const warnOnce = (key, text) => {
		var _g$console, _g$console$warn;
		if (warned.has(key)) return;
		warned.add(key);
		(_g$console = g.console) === null || _g$console === void 0 || (_g$console$warn = _g$console.warn) === null || _g$console$warn === void 0 || _g$console$warn.call(_g$console, `[stage audio-output] ${text}`);
	};
	const quiet = (p) => {
		if (p && typeof p.then === "function") p.then(noop, noop);
	};
	const clockMs = () => {
		var _g$performance$now, _g$performance, _g$performance$now2;
		return (_g$performance$now = (_g$performance = g.performance) === null || _g$performance === void 0 || (_g$performance$now2 = _g$performance.now) === null || _g$performance$now2 === void 0 ? void 0 : _g$performance$now2.call(_g$performance)) !== null && _g$performance$now !== void 0 ? _g$performance$now : Date.now();
	};
	const hidden = () => holdHidden && (doc === null || doc === void 0 ? void 0 : doc.visibilityState) === "hidden";
	const running = () => ctx !== null && ctx.state === "running";
	function state() {
		if (!makeContext || disposed) return "silent";
		if (running()) return "running";
		return everRan ? "suspended" : "locked";
	}
	function snapshot() {
		const volume = {};
		const muted = {};
		for (const b of buses.values()) {
			volume[b.name] = b.volume;
			muted[b.name] = b.muted;
		}
		return {
			volume,
			muted
		};
	}
	function settingsChanged() {
		var _options$onSettingsCh;
		const s = snapshot();
		if (options.storageKey) try {
			var _g$localStorage;
			(_g$localStorage = g.localStorage) === null || _g$localStorage === void 0 || _g$localStorage.setItem(options.storageKey, JSON.stringify(s));
		} catch {}
		(_options$onSettingsCh = options.onSettingsChange) === null || _options$onSettingsCh === void 0 || _options$onSettingsCh.call(options, s);
	}
	/** Drop what was scheduled for a parameter and keep it where it is now (also in the middle of a ramp). */
	function hold(param) {
		const t = ctx.currentTime;
		if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(t);
		else {
			param.cancelScheduledValues(t);
			param.setValueAtTime(param.value, t);
		}
		return t;
	}
	/** Move a parameter to `value` without a click. */
	function glide(param, value, seconds = .015) {
		param.setTargetAtTime(value, hold(param), seconds);
	}
	function busRec(name) {
		let b = buses.get(name);
		if (!b) {
			b = {
				name,
				volume: 1,
				muted: false,
				node: null
			};
			buses.set(name, b);
		}
		if (!b.node && ctx) {
			b.node = ctx.createGain();
			b.node.gain.value = b.muted ? 0 : b.volume;
			b.node.connect(name === "master" ? ctx.destination : busRec("master").node);
		}
		return b;
	}
	function applyBus(b) {
		if (b.node && ctx) glide(b.node.gain, b.muted ? 0 : b.volume);
		settingsChanged();
	}
	function bus(name) {
		const b = busRec(name);
		return {
			name,
			get volume() {
				return b.volume;
			},
			set volume(v) {
				b.volume = Math.max(0, Number(v) || 0);
				applyBus(b);
			},
			get muted() {
				return b.muted;
			},
			set muted(m) {
				b.muted = Boolean(m);
				applyBus(b);
			}
		};
	}
	{
		var _kept$volume, _kept$muted;
		let kept = options.settings;
		if (!kept && options.storageKey) try {
			var _g$localStorage$getIt, _g$localStorage2;
			kept = JSON.parse((_g$localStorage$getIt = (_g$localStorage2 = g.localStorage) === null || _g$localStorage2 === void 0 ? void 0 : _g$localStorage2.getItem(options.storageKey)) !== null && _g$localStorage$getIt !== void 0 ? _g$localStorage$getIt : "null");
		} catch {}
		for (const name of [
			"master",
			"music",
			"sfx"
		]) busRec(name);
		for (const name in (_kept$volume = kept === null || kept === void 0 ? void 0 : kept.volume) !== null && _kept$volume !== void 0 ? _kept$volume : {}) {
			const v = Number(kept.volume[name]);
			if (v >= 0) busRec(name).volume = v;
		}
		for (const name in (_kept$muted = kept === null || kept === void 0 ? void 0 : kept.muted) !== null && _kept$muted !== void 0 ? _kept$muted : {}) busRec(name).muted = kept.muted[name] === true;
	}
	function notify() {
		var _options$onStateChang;
		const s = state();
		if (s === lastState) return;
		lastState = s;
		(_options$onStateChang = options.onStateChange) === null || _options$onStateChang === void 0 || _options$onStateChang.call(options, s);
	}
	/** The context is gone (closed, or replaced): loops wait for the next one, everything else is over. */
	function forget() {
		for (const b of buses.values()) b.node = null;
		for (const v of [...voices]) {
			v.node = v.gain = v.balance = null;
			if (!v.o.loop || v.stopping) finish(v);
		}
		positional.clear();
		wasRunning = false;
	}
	function open() {
		if (disposed || !makeContext) return false;
		if (ctx && ctx.state !== "closed") return true;
		if (ctx) forget();
		try {
			ctx = makeContext();
		} catch {
			ctx = null;
		}
		if (!ctx) return false;
		const mine = ctx;
		const onChange = () => {
			if (ctx === mine) stateChanged();
		};
		if (typeof ctx.addEventListener === "function") ctx.addEventListener("statechange", onChange);
		else ctx.onstatechange = onChange;
		for (const b of buses.values()) busRec(b.name);
		return true;
	}
	/** Hold the device or let it go on, by what is wanted now. */
	function settle() {
		if (ctx && ctx.state === "closed" && everRan) open();
		if (!ctx || ctx.state === "closed") return;
		try {
			if (paused || hidden()) {
				if (ctx.state === "running") quiet(ctx.suspend());
			} else if (everRan && ctx.state !== "running") quiet(Promise.resolve(ctx.resume()).then(stateChanged));
		} catch {}
	}
	function stateChanged() {
		if (!ctx || disposed) return;
		const s = ctx.state;
		if (s === "running") {
			if (!wasRunning) {
				wasRunning = true;
				everRan = true;
				if (paused || hidden()) settle();
				else soundIsOn();
			}
		} else if (wasRunning) {
			wasRunning = false;
			if (s === "closed") {
				if (open()) settle();
			} else if (!paused && !hidden()) settle();
		}
		notify();
	}
	function soundIsOn() {
		eachSource((src) => {
			if (src.playing && !src.loop && !positional.has(src)) {
				src.playing = false;
				dropped++;
			}
		});
		for (const v of [...voices]) if (!v.node) start(v);
		kick();
	}
	function unlock() {
		if (!open()) return Promise.resolve(false);
		if (running()) {
			stateChanged();
			return Promise.resolve(running());
		}
		let asked;
		try {
			asked = ctx.resume();
		} catch {
			return Promise.resolve(false);
		}
		unlocking++;
		return new Promise((resolve) => {
			let waiting = true;
			const answer = () => {
				if (!waiting) return;
				waiting = false;
				clearTimeout(timer);
				unlocking--;
				stateChanged();
				if (!running() && !unlocking) {
					for (const v of [...voices]) if (!v.node && v.clip && !v.o.loop) drop(v);
				}
				resolve(running());
			};
			const timer = setTimeout(answer, 400);
			Promise.resolve(asked).then(answer, answer);
		});
	}
	/** A page that was touched before this was made (a start button) needs no new press. */
	const touched = () => {
		var _g$navigator;
		return everRan || ((_g$navigator = g.navigator) === null || _g$navigator === void 0 || (_g$navigator = _g$navigator.userActivation) === null || _g$navigator === void 0 ? void 0 : _g$navigator.hasBeenActive) === true;
	};
	const onGesture = (e) => {
		if (running() || e && e.isTrusted === false) return;
		if (everRan && (paused || hidden())) return;
		quiet(unlock());
	};
	const onVisibility = () => {
		settle();
		notify();
	};
	if (makeContext) {
		var _win$addEventListener, _doc$addEventListener, _win$addEventListener2;
		for (const type of GESTURES) win === null || win === void 0 || (_win$addEventListener = win.addEventListener) === null || _win$addEventListener === void 0 || _win$addEventListener.call(win, type, onGesture, {
			capture: true,
			passive: true
		});
		doc === null || doc === void 0 || (_doc$addEventListener = doc.addEventListener) === null || _doc$addEventListener === void 0 || _doc$addEventListener.call(doc, "visibilitychange", onVisibility);
		win === null || win === void 0 || (_win$addEventListener2 = win.addEventListener) === null || _win$addEventListener2 === void 0 || _win$addEventListener2.call(win, "pageshow", onVisibility);
		if (touched()) quiet(unlock());
	}
	function makeClip(channels, sampleRate = baseRate) {
		const list = channels instanceof Float32Array ? [channels] : [...channels];
		return {
			channels: list,
			sampleRate,
			duration: list.length ? list[0].length / sampleRate : 0
		};
	}
	/** The clip of a sound that needs no loading. */
	function clipOf(sound) {
		if (!(sound instanceof Float32Array) && !Array.isArray(sound)) return sound;
		let c = clips.get(sound);
		if (!c) {
			c = makeClip(sound instanceof Float32Array ? sound : renderVoices(sound, baseRate), baseRate);
			clips.set(sound, c);
		}
		return c;
	}
	function bufferOf(clip) {
		var _b;
		let b = buffers.get(clip);
		if (!b && clip.duration > 0) try {
			b = ctx.createBuffer(clip.channels.length, clip.channels[0].length, clip.sampleRate);
			clip.channels.forEach((samples, i) => b.getChannelData(i).set(samples));
			buffers.set(clip, b);
		} catch {
			warnOnce("buffer", `a clip of ${clip.channels.length} channel(s) at ${clip.sampleRate} Hz cannot be played here`);
			b = null;
		}
		return (_b = b) !== null && _b !== void 0 ? _b : null;
	}
	function decode(bytes) {
		let decoder = ctx && ctx.state !== "closed" ? ctx : offline;
		if (!decoder) {
			var _g$OfflineAudioContex;
			const Offline = (_g$OfflineAudioContex = g.OfflineAudioContext) !== null && _g$OfflineAudioContex !== void 0 ? _g$OfflineAudioContex : g.webkitOfflineAudioContext;
			if (Offline && options.createContext === void 0) decoder = offline = new Offline(1, 1, 44100);
			else if (open()) decoder = ctx;
		}
		if (!decoder) return Promise.resolve(EMPTY_CLIP);
		return new Promise((resolve, reject) => {
			const p = decoder.decodeAudioData(bytes, resolve, reject);
			if (p && typeof p.then === "function") p.then(resolve, reject);
		}).then((buffer) => {
			const channels = [];
			for (let i = 0; i < buffer.numberOfChannels; i++) channels.push(buffer.getChannelData(i));
			const clip = makeClip(channels, buffer.sampleRate);
			buffers.set(clip, buffer);
			return clip;
		});
	}
	function load(source) {
		if (!makeContext || disposed) return Promise.resolve(EMPTY_CLIP);
		if (typeof source !== "string") return decode(source instanceof ArrayBuffer ? source.slice(0) : new Uint8Array(source).buffer);
		let p = files.get(source);
		if (!p) {
			p = Promise.resolve().then(() => g.fetch(source)).then((res) => {
				if (!res.ok) throw new Error(`${source}: HTTP ${res.status}`);
				return res.arrayBuffer();
			}).then(decode);
			files.set(source, p);
			p.catch(() => files.delete(source));
		}
		return p;
	}
	function finish(v) {
		var _v$o$onEnd, _v$o;
		if (v.done) return;
		v.done = true;
		voices.delete(v);
		const node = v.node;
		v.node = null;
		if (node) {
			node.onended = null;
			try {
				node.stop();
			} catch {}
			try {
				var _v$balance;
				((_v$balance = v.balance) !== null && _v$balance !== void 0 ? _v$balance : v.gain).disconnect();
			} catch {}
		}
		(_v$o$onEnd = (_v$o = v.o).onEnd) === null || _v$o$onEnd === void 0 || _v$o$onEnd.call(_v$o);
	}
	function drop(v) {
		dropped++;
		finish(v);
	}
	/** `-1` .. `+1` as a balance: the centre keeps both sides at full level. */
	function setBalance(v, immediate) {
		const p = Math.max(-1, Math.min(1, v.pan));
		const left = p <= 0 ? 1 : Math.cos(p * Math.PI / 2);
		const right = p >= 0 ? 1 : Math.cos(p * Math.PI / 2);
		if (!v.balance) {
			var _v$o$bus;
			if (p === 0) return;
			const split = ctx.createChannelSplitter(2);
			const l = ctx.createGain();
			const r = ctx.createGain();
			const merge = ctx.createChannelMerger(2);
			v.gain.disconnect();
			v.gain.connect(split);
			split.connect(l, 0);
			split.connect(r, 1);
			l.connect(merge, 0, 0);
			r.connect(merge, 0, 1);
			merge.connect(busRec((_v$o$bus = v.o.bus) !== null && _v$o$bus !== void 0 ? _v$o$bus : "sfx").node);
			v.balance = merge;
			v.balance.l = l.gain;
			v.balance.r = r.gain;
			immediate = true;
		}
		if (immediate) {
			v.balance.l.value = left;
			v.balance.r.value = right;
		} else {
			glide(v.balance.l, left);
			glide(v.balance.r, right);
		}
	}
	function start(v) {
		var _o$bus, _o$offset;
		if (v.done || v.node || !v.clip) return;
		if (!running()) {
			if (!v.o.loop && !unlocking) drop(v);
			return;
		}
		const buffer = bufferOf(v.clip);
		if (!buffer) {
			drop(v);
			return;
		}
		const o = v.o;
		const t = ctx.currentTime;
		const node = ctx.createBufferSource();
		node.buffer = buffer;
		node.loop = Boolean(o.loop);
		node.playbackRate.value = v.rate;
		let tail = node;
		if (o.lowPassHz) {
			const lp = ctx.createBiquadFilter();
			lp.type = "lowpass";
			lp.Q.value = 0;
			lp.frequency.value = Math.min(o.lowPassHz, ctx.sampleRate / 2);
			tail.connect(lp);
			tail = lp;
		}
		const gain = ctx.createGain();
		gain.channelCount = 2;
		gain.channelCountMode = "explicit";
		if (o.fadeIn && o.fadeIn > 0) {
			gain.gain.setValueAtTime(0, t);
			gain.gain.linearRampToValueAtTime(v.vol, t + o.fadeIn);
		} else gain.gain.value = v.vol;
		tail.connect(gain);
		gain.connect(busRec((_o$bus = o.bus) !== null && _o$bus !== void 0 ? _o$bus : "sfx").node);
		v.node = node;
		v.gain = gain;
		v.balance = null;
		setBalance(v, true);
		node.onended = () => {
			if (v.node === node) finish(v);
		};
		const offset = Math.max(0, (_o$offset = o.offset) !== null && _o$offset !== void 0 ? _o$offset : 0);
		node.start(t, o.loop ? offset % v.clip.duration : Math.min(offset, v.clip.duration));
	}
	function play(sound, o = {}) {
		var _o$volume, _o$pan, _o$rate;
		const v = {
			sound,
			clip: null,
			o,
			vol: Math.max(0, (_o$volume = o.volume) !== null && _o$volume !== void 0 ? _o$volume : 1),
			pan: (_o$pan = o.pan) !== null && _o$pan !== void 0 ? _o$pan : 0,
			rate: Math.max(.01, (_o$rate = o.rate) !== null && _o$rate !== void 0 ? _o$rate : 1),
			node: null,
			gain: null,
			balance: null,
			stopping: false,
			done: false
		};
		const handle = {
			get playing() {
				return !v.done;
			},
			get volume() {
				return v.vol;
			},
			set volume(x) {
				v.vol = Math.max(0, Number(x) || 0);
				if (v.gain && !v.stopping) glide(v.gain.gain, v.vol);
			},
			get pan() {
				return v.pan;
			},
			set pan(x) {
				v.pan = Number(x) || 0;
				if (v.gain) setBalance(v, false);
			},
			get rate() {
				return v.rate;
			},
			set rate(x) {
				v.rate = Math.max(.01, Number(x) || 1);
				if (v.node) glide(v.node.playbackRate, v.rate);
			},
			fade(volume, seconds) {
				v.vol = Math.max(0, Number(volume) || 0);
				if (v.gain && !v.stopping) v.gain.gain.linearRampToValueAtTime(v.vol, hold(v.gain.gain) + Math.max(.001, seconds));
				return handle;
			},
			stop(fadeSeconds = 0) {
				if (v.done || v.stopping) return;
				if (!v.node || !(fadeSeconds > 0) || ctx.state === "closed") {
					finish(v);
					return;
				}
				v.stopping = true;
				const t = hold(v.gain.gain);
				v.gain.gain.linearRampToValueAtTime(0, t + fadeSeconds);
				v.node.stop(t + fadeSeconds);
			}
		};
		try {
			if (!makeContext || disposed || sound == null) {
				finish(v);
				return handle;
			}
			if (o.minGap && o.minGap > 0) {
				var _last$get;
				const now = clockMs();
				const last = typeof sound === "string" ? lastStartOf.text : lastStartOf.other;
				if (now - ((_last$get = last.get(sound)) !== null && _last$get !== void 0 ? _last$get : -1e400) < o.minGap * 1e3) {
					drop(v);
					return handle;
				}
				last.set(sound, now);
			}
			voices.add(v);
			if (!running() && touched() && (!ctx || ctx.state === "closed")) quiet(unlock());
			if (typeof sound === "string") load(sound).then((clip) => {
				v.clip = clip;
				if (!clip.duration) finish(v);
				else start(v);
			}, (err) => {
				var _err$message;
				warnOnce(sound, `could not load ${sound}: ${(_err$message = err === null || err === void 0 ? void 0 : err.message) !== null && _err$message !== void 0 ? _err$message : err}`);
				drop(v);
			});
			else {
				v.clip = clipOf(sound);
				if (!v.clip.duration) finish(v);
				else start(v);
			}
		} catch (err) {
			var _message;
			warnOnce("play", `a sound could not be played: ${(_message = err === null || err === void 0 ? void 0 : err.message) !== null && _message !== void 0 ? _message : err}`);
			drop(v);
		}
		return handle;
	}
	function music(sound, o = {}) {
		var _o$fade;
		if (nowPlaying && nowPlaying.sound === sound && nowPlaying.voice.playing) return nowPlaying.voice;
		const fade = Math.max(0, (_o$fade = o.fade) !== null && _o$fade !== void 0 ? _o$fade : 1);
		nowPlaying === null || nowPlaying === void 0 || nowPlaying.voice.stop(fade);
		nowPlaying = null;
		if (sound == null) return null;
		const voice = play(sound, {
			bus: "music",
			loop: true,
			fadeIn: fade,
			...o
		});
		nowPlaying = {
			sound,
			voice
		};
		return voice;
	}
	function eachSource(fn) {
		for (const target of follows) {
			var _target$activeScene, _scene$componentsMana;
			const scene = (_target$activeScene = target.activeScene) !== null && _target$activeScene !== void 0 ? _target$activeScene : target;
			scene === null || scene === void 0 || (_scene$componentsMana = scene.componentsManager) === null || _scene$componentsMana === void 0 || (_scene$componentsMana = _scene$componentsMana.audioSources) === null || _scene$componentsMana === void 0 || _scene$componentsMana.forEach(fn);
		}
	}
	function silence(rec) {
		const node = rec.node;
		rec.node = null;
		if (!node) return;
		node.onended = null;
		try {
			node.stop();
			rec.nodes[rec.nodes.length - 1].disconnect();
		} catch {}
	}
	function stepSource(src) {
		var _src$restartCount;
		const clip = src.clip;
		const epoch = (_src$restartCount = src.restartCount) !== null && _src$restartCount !== void 0 ? _src$restartCount : 0;
		let rec = positional.get(src);
		if (rec && (rec.epoch !== epoch || rec.clip !== clip)) {
			silence(rec);
			positional.delete(src);
			rec = void 0;
		}
		if (!src.playing || !clip || clip.length === 0) {
			if (rec && !rec.held) {
				rec.held = true;
				for (const p of [rec.nodes[1].gain, rec.nodes[2].gain]) glide(p, 0);
				rec.node.playbackRate.setValueAtTime(0, hold(rec.node.playbackRate) + .06);
			}
			return;
		}
		const ev = src.evaluateSpatial();
		const cutoff = Math.min(ev.lowPassCutoffHz, ctx.sampleRate / 2);
		const delayLeft = Math.max(0, ev.itdSignedSec);
		const delayRight = Math.max(0, -ev.itdSignedSec);
		if (!rec) {
			const buffer = bufferOf(clipOf(clip));
			if (!buffer) return;
			const node = ctx.createBufferSource();
			const lp = ctx.createBiquadFilter();
			const gl = ctx.createGain();
			const gr = ctx.createGain();
			const dl = ctx.createDelay(.01);
			const dr = ctx.createDelay(.01);
			const merge = ctx.createChannelMerger(2);
			node.buffer = buffer;
			node.loop = Boolean(src.loop);
			node.playbackRate.value = ev.dopplerPitch;
			lp.type = "lowpass";
			lp.Q.value = 0;
			lp.frequency.value = cutoff;
			gl.gain.value = ev.gainLeft;
			gr.gain.value = ev.gainRight;
			dl.delayTime.value = delayLeft;
			dr.delayTime.value = delayRight;
			node.connect(lp);
			lp.connect(gl);
			lp.connect(gr);
			gl.connect(dl);
			gr.connect(dr);
			dl.connect(merge, 0, 0);
			dr.connect(merge, 0, 1);
			merge.connect(busRec("sfx").node);
			const made = {
				epoch,
				clip,
				node,
				nodes: [
					lp,
					gl,
					gr,
					dl,
					dr,
					merge
				],
				held: false
			};
			node.onended = () => {
				var _src$restartCount2;
				if (made.node !== node) return;
				silence(made);
				if (positional.get(src) === made) positional.delete(src);
				if (((_src$restartCount2 = src.restartCount) !== null && _src$restartCount2 !== void 0 ? _src$restartCount2 : 0) === epoch) src.playing = false;
			};
			node.start();
			positional.set(src, made);
			return;
		}
		const [lp, gl, gr, dl, dr] = rec.nodes;
		rec.held = false;
		rec.node.loop = Boolean(src.loop);
		glide(rec.node.playbackRate, ev.dopplerPitch, .02);
		glide(lp.frequency, cutoff, .02);
		glide(gl.gain, ev.gainLeft, .02);
		glide(gr.gain, ev.gainRight, .02);
		glide(dl.delayTime, delayLeft, .02);
		glide(dr.delayTime, delayRight, .02);
	}
	function update() {
		if (!running()) return;
		const live = /* @__PURE__ */ new Set();
		eachSource((src) => {
			live.add(src);
			try {
				stepSource(src);
			} catch (err) {
				var _message2;
				warnOnce("positional", `a positional source could not be played: ${(_message2 = err === null || err === void 0 ? void 0 : err.message) !== null && _message2 !== void 0 ? _message2 : err}`);
			}
		});
		prune(live);
	}
	/** Silence the voices of sources that are not there any more (removed, disabled, destroyed, no longer followed). */
	function prune(live) {
		for (const [src, rec] of positional) {
			if (live.has(src)) continue;
			silence(rec);
			positional.delete(src);
		}
	}
	function kick() {
		var _setTimeout, _unref;
		if (ticking || disposed || !follows.size || !running()) return;
		ticking = true;
		const tick = () => {
			ticking = false;
			update();
			kick();
		};
		if (typeof g.requestAnimationFrame === "function") g.requestAnimationFrame(tick);
		else (_setTimeout = setTimeout(tick, 33)) === null || _setTimeout === void 0 || (_unref = _setTimeout.unref) === null || _unref === void 0 || _unref.call(_setTimeout);
	}
	function follow(target) {
		follows.add(target);
		kick();
		return () => {
			follows.delete(target);
			const live = /* @__PURE__ */ new Set();
			eachSource((src) => live.add(src));
			prune(live);
		};
	}
	function dispose() {
		var _win$removeEventListe, _doc$removeEventListe, _win$removeEventListe2;
		if (disposed) return;
		for (const v of [...voices]) finish(v);
		for (const rec of positional.values()) silence(rec);
		positional.clear();
		follows.clear();
		for (const type of GESTURES) win === null || win === void 0 || (_win$removeEventListe = win.removeEventListener) === null || _win$removeEventListe === void 0 || _win$removeEventListe.call(win, type, onGesture, { capture: true });
		doc === null || doc === void 0 || (_doc$removeEventListe = doc.removeEventListener) === null || _doc$removeEventListe === void 0 || _doc$removeEventListe.call(doc, "visibilitychange", onVisibility);
		win === null || win === void 0 || (_win$removeEventListe2 = win.removeEventListener) === null || _win$removeEventListe2 === void 0 || _win$removeEventListe2.call(win, "pageshow", onVisibility);
		disposed = true;
		try {
			if (ctx && ctx.state !== "closed") quiet(ctx.close());
		} catch {}
		ctx = null;
		notify();
	}
	lastState = state();
	return {
		get state() {
			return state();
		},
		get context() {
			return ctx;
		},
		get output() {
			return ctx ? busRec("master").node : null;
		},
		get paused() {
			return paused;
		},
		set paused(p) {
			paused = Boolean(p);
			settle();
			notify();
		},
		get settings() {
			return snapshot();
		},
		get stats() {
			let n = 0;
			for (const rec of positional.values()) if (rec.node && !rec.held) n++;
			return {
				voices: voices.size,
				positionalVoices: n,
				dropped
			};
		},
		play,
		music,
		load,
		clip: makeClip,
		bus,
		toggleMute(name = "master") {
			const b = bus(name);
			b.muted = !b.muted;
			return b.muted;
		},
		follow,
		update,
		unlock,
		dispose
	};
}
export { createAudioOutput };
