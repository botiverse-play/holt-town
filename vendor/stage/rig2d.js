import { _ as rgbToCss, p as WHITE_RGB, r as BlendModes } from "./types-ByQrZXka.js";
import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/rig2d.ts
const TWO_PI = Math.PI * 2;
/** Shortest signed angular delta in `[-PI, PI]`. */
function wrapAngleDelta(fromRad, toRad) {
	let d = (toRad - fromRad) % TWO_PI;
	if (d > Math.PI) d -= TWO_PI;
	else if (d < -Math.PI) d += TWO_PI;
	return d;
}
function evalRigCurve(t, kind = "linear") {
	const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
	switch (kind) {
		case "step": return u < 1 ? 0 : 1;
		case "smoothstep": return u * u * (3 - 2 * u);
		case "outBack": {
			const c1 = 1.70158;
			const c3 = 2.70158;
			const m = u - 1;
			return 1 + c3 * m * m * m + c1 * m * m;
		}
		default: return u;
	}
}
/** Validate and topologically sort a 2D skeletal cutout rig definition (`parentIndex < boneIndex`). */
function defineRig2DSkeleton(def) {
	if (!def.bones.length) throw new Error(`Rig2D(${def.id}): skeleton requires at least 1 bone`);
	const rawByName = /* @__PURE__ */ new Map();
	for (const b of def.bones) {
		if (rawByName.has(b.name)) throw new Error(`Rig2D(${def.id}): duplicate bone "${b.name}"`);
		rawByName.set(b.name, b);
	}
	const ordered = [];
	const boneIndexByName = /* @__PURE__ */ new Map();
	const visiting = /* @__PURE__ */ new Set();
	const visit = (b) => {
		var _b$x, _b$y, _b$rotation, _b$scaleX, _b$scaleY, _b$length;
		const existing = boneIndexByName.get(b.name);
		if (existing !== void 0) return existing;
		if (visiting.has(b.name)) throw new Error(`Rig2D(${def.id}): cycle detected in bone hierarchy at "${b.name}"`);
		visiting.add(b.name);
		let parentIndex = -1;
		if (b.parent) {
			const p = rawByName.get(b.parent);
			if (!p) throw new Error(`Rig2D(${def.id}): bone "${b.name}" references missing parent "${b.parent}"`);
			parentIndex = visit(p);
		}
		visiting.delete(b.name);
		const idx = ordered.length;
		ordered.push({
			index: idx,
			name: b.name,
			parentIndex,
			restX: (_b$x = b.x) !== null && _b$x !== void 0 ? _b$x : 0,
			restY: (_b$y = b.y) !== null && _b$y !== void 0 ? _b$y : 0,
			restRotation: (_b$rotation = b.rotation) !== null && _b$rotation !== void 0 ? _b$rotation : 0,
			restScaleX: (_b$scaleX = b.scaleX) !== null && _b$scaleX !== void 0 ? _b$scaleX : 1,
			restScaleY: (_b$scaleY = b.scaleY) !== null && _b$scaleY !== void 0 ? _b$scaleY : 1,
			length: (_b$length = b.length) !== null && _b$length !== void 0 ? _b$length : 0
		});
		boneIndexByName.set(b.name, idx);
		return idx;
	};
	for (const b of def.bones) visit(b);
	const slots = [];
	const slotIndexByName = /* @__PURE__ */ new Map();
	for (let i = 0; i < def.slots.length; i++) {
		var _s$defaultAttachment, _s$zOrder, _s$tint, _s$alpha, _s$blendMode;
		const s = def.slots[i];
		if (slotIndexByName.has(s.name)) throw new Error(`Rig2D(${def.id}): duplicate slot "${s.name}"`);
		const bIdx = boneIndexByName.get(s.bone);
		if (bIdx === void 0) throw new Error(`Rig2D(${def.id}): slot "${s.name}" references unknown bone "${s.bone}"`);
		slots.push({
			index: i,
			name: s.name,
			boneIndex: bIdx,
			defaultAttachment: (_s$defaultAttachment = s.defaultAttachment) !== null && _s$defaultAttachment !== void 0 ? _s$defaultAttachment : null,
			zOrder: (_s$zOrder = s.zOrder) !== null && _s$zOrder !== void 0 ? _s$zOrder : i,
			restTint: (_s$tint = s.tint) !== null && _s$tint !== void 0 ? _s$tint : WHITE_RGB,
			restAlpha: (_s$alpha = s.alpha) !== null && _s$alpha !== void 0 ? _s$alpha : 1,
			blendMode: (_s$blendMode = s.blendMode) !== null && _s$blendMode !== void 0 ? _s$blendMode : BlendModes.NORMAL
		});
		slotIndexByName.set(s.name, i);
	}
	const attachments = /* @__PURE__ */ new Map();
	for (const [k, att] of Object.entries(def.attachments)) attachments.set(k, {
		...att,
		id: att.id || k
	});
	const skins = /* @__PURE__ */ new Map();
	if (def.skins) for (const [k, skin] of Object.entries(def.skins)) skins.set(k, { ...skin });
	const clips = /* @__PURE__ */ new Map();
	if (def.clips) for (const [k, clip] of Object.entries(def.clips)) {
		const sortedTracks = {};
		for (const [boneName, frames] of Object.entries(clip.tracks)) sortedTracks[boneName] = [...frames].sort((a, b) => a.timeMs - b.timeMs);
		const sortedEvents = clip.events ? [...clip.events].sort((a, b) => a.timeMs - b.timeMs) : void 0;
		clips.set(k, {
			...clip,
			name: clip.name || k,
			tracks: sortedTracks,
			events: sortedEvents
		});
	}
	return {
		id: def.id,
		bones: ordered,
		boneIndexByName,
		slots,
		slotIndexByName,
		attachments,
		skins,
		clips
	};
}
function sampleBoneTrack(frames, timeMs, out) {
	var _a$curve, _a$x, _b$x2, _a$y, _b$y2, _a$rotation, _b$rotation2, _a$scaleX, _b$scaleX2, _a$scaleY, _b$scaleY2;
	if (!frames || frames.length === 0) {
		out.dx = 0;
		out.dy = 0;
		out.drot = 0;
		out.sx = 1;
		out.sy = 1;
		return false;
	}
	if (frames.length === 1 || timeMs <= frames[0].timeMs) {
		var _f$x, _f$y, _f$rotation, _f$scaleX, _f$scaleY;
		const f = frames[0];
		out.dx = (_f$x = f.x) !== null && _f$x !== void 0 ? _f$x : 0;
		out.dy = (_f$y = f.y) !== null && _f$y !== void 0 ? _f$y : 0;
		out.drot = (_f$rotation = f.rotation) !== null && _f$rotation !== void 0 ? _f$rotation : 0;
		out.sx = (_f$scaleX = f.scaleX) !== null && _f$scaleX !== void 0 ? _f$scaleX : 1;
		out.sy = (_f$scaleY = f.scaleY) !== null && _f$scaleY !== void 0 ? _f$scaleY : 1;
		return true;
	}
	const last = frames[frames.length - 1];
	if (timeMs >= last.timeMs) {
		var _last$x, _last$y, _last$rotation, _last$scaleX, _last$scaleY;
		out.dx = (_last$x = last.x) !== null && _last$x !== void 0 ? _last$x : 0;
		out.dy = (_last$y = last.y) !== null && _last$y !== void 0 ? _last$y : 0;
		out.drot = (_last$rotation = last.rotation) !== null && _last$rotation !== void 0 ? _last$rotation : 0;
		out.sx = (_last$scaleX = last.scaleX) !== null && _last$scaleX !== void 0 ? _last$scaleX : 1;
		out.sy = (_last$scaleY = last.scaleY) !== null && _last$scaleY !== void 0 ? _last$scaleY : 1;
		return true;
	}
	let hi = 1;
	while (hi < frames.length - 1 && frames[hi].timeMs < timeMs) hi++;
	const a = frames[hi - 1];
	const b = frames[hi];
	const span = Math.max(1e-6, b.timeMs - a.timeMs);
	const u = evalRigCurve((timeMs - a.timeMs) / span, (_a$curve = a.curve) !== null && _a$curve !== void 0 ? _a$curve : "linear");
	const ax = (_a$x = a.x) !== null && _a$x !== void 0 ? _a$x : 0, bx = (_b$x2 = b.x) !== null && _b$x2 !== void 0 ? _b$x2 : ax;
	const ay = (_a$y = a.y) !== null && _a$y !== void 0 ? _a$y : 0, by = (_b$y2 = b.y) !== null && _b$y2 !== void 0 ? _b$y2 : ay;
	const ar = (_a$rotation = a.rotation) !== null && _a$rotation !== void 0 ? _a$rotation : 0, br = (_b$rotation2 = b.rotation) !== null && _b$rotation2 !== void 0 ? _b$rotation2 : ar;
	const asx = (_a$scaleX = a.scaleX) !== null && _a$scaleX !== void 0 ? _a$scaleX : 1, bsx = (_b$scaleX2 = b.scaleX) !== null && _b$scaleX2 !== void 0 ? _b$scaleX2 : asx;
	const asy = (_a$scaleY = a.scaleY) !== null && _a$scaleY !== void 0 ? _a$scaleY : 1, bsy = (_b$scaleY2 = b.scaleY) !== null && _b$scaleY2 !== void 0 ? _b$scaleY2 : asy;
	out.dx = ax + (bx - ax) * u;
	out.dy = ay + (by - ay) * u;
	out.drot = ar + wrapAngleDelta(ar, br) * u;
	out.sx = asx + (bsx - asx) * u;
	out.sy = asy + (bsy - asy) * u;
	return true;
}
/** Zero-GC runtime instance of a `Rig2DSkeleton` with FK solver, slot equipment table, and 2-layer clip mixer. */
var Rig2DInstance = class {
	constructor(skeleton) {
		_defineProperty(this, "skeleton", void 0);
		_defineProperty(this, "x", 0);
		_defineProperty(this, "y", 0);
		_defineProperty(this, "rotation", 0);
		_defineProperty(this, "scaleX", 1);
		_defineProperty(this, "scaleY", 1);
		_defineProperty(this, "flipX", false);
		_defineProperty(this, "flipY", false);
		_defineProperty(this, "boneLocalX", void 0);
		_defineProperty(this, "boneLocalY", void 0);
		_defineProperty(this, "boneLocalRot", void 0);
		_defineProperty(this, "boneLocalScaleX", void 0);
		_defineProperty(this, "boneLocalScaleY", void 0);
		_defineProperty(this, "boneManualX", void 0);
		_defineProperty(this, "boneManualY", void 0);
		_defineProperty(this, "boneManualRot", void 0);
		_defineProperty(this, "boneWorldMat", void 0);
		_defineProperty(this, "boneWorldRot", void 0);
		_defineProperty(this, "boneWorldScaleX", void 0);
		_defineProperty(this, "boneWorldScaleY", void 0);
		_defineProperty(this, "slotAttachments", void 0);
		_defineProperty(this, "slotTint", void 0);
		_defineProperty(this, "slotAlpha", void 0);
		_defineProperty(this, "slotZOrder", void 0);
		_defineProperty(this, "baseClip", null);
		_defineProperty(this, "baseTimeMs", 0);
		_defineProperty(this, "baseSpeed", 1);
		_defineProperty(this, "baseLoop", true);
		_defineProperty(this, "prevClip", null);
		_defineProperty(this, "prevTimeMs", 0);
		_defineProperty(this, "crossfadeElapsedMs", 0);
		_defineProperty(this, "crossfadeDurationMs", 0);
		_defineProperty(this, "overlayClip", null);
		_defineProperty(this, "overlayTimeMs", 0);
		_defineProperty(this, "overlaySpeed", 1);
		_defineProperty(this, "overlayLoop", false);
		_defineProperty(this, "overlayWeight", 1);
		_defineProperty(this, "overlayBlendInMs", 60);
		_defineProperty(this, "overlayBlendOutMs", 90);
		_defineProperty(this, "overlayMask", void 0);
		_defineProperty(this, "sampleA", {
			dx: 0,
			dy: 0,
			drot: 0,
			sx: 1,
			sy: 1
		});
		_defineProperty(this, "sampleB", {
			dx: 0,
			dy: 0,
			drot: 0,
			sx: 1,
			sy: 1
		});
		_defineProperty(this, "listeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "worldDirty", true);
		this.skeleton = skeleton;
		const nB = skeleton.bones.length;
		this.boneLocalX = new Float32Array(nB);
		this.boneLocalY = new Float32Array(nB);
		this.boneLocalRot = new Float32Array(nB);
		this.boneLocalScaleX = new Float32Array(nB);
		this.boneLocalScaleY = new Float32Array(nB);
		this.boneManualX = new Float32Array(nB);
		this.boneManualY = new Float32Array(nB);
		this.boneManualRot = new Float32Array(nB);
		this.boneWorldMat = new Float32Array(nB * 6);
		this.boneWorldRot = new Float32Array(nB);
		this.boneWorldScaleX = new Float32Array(nB);
		this.boneWorldScaleY = new Float32Array(nB);
		this.overlayMask = new Uint8Array(nB);
		const nS = skeleton.slots.length;
		this.slotAttachments = new Array(nS);
		this.slotTint = new Uint32Array(nS);
		this.slotAlpha = new Float32Array(nS);
		this.slotZOrder = new Int32Array(nS);
		this.resetToSetupPose();
	}
	/** Reset all bones, slots, and attachments to the skeleton's rest setup pose. */
	resetToSetupPose() {
		const bones = this.skeleton.bones;
		for (let i = 0; i < bones.length; i++) {
			const b = bones[i];
			this.boneLocalX[i] = b.restX;
			this.boneLocalY[i] = b.restY;
			this.boneLocalRot[i] = b.restRotation;
			this.boneLocalScaleX[i] = b.restScaleX;
			this.boneLocalScaleY[i] = b.restScaleY;
			this.boneManualX[i] = 0;
			this.boneManualY[i] = 0;
			this.boneManualRot[i] = 0;
		}
		const slots = this.skeleton.slots;
		for (let i = 0; i < slots.length; i++) {
			const s = slots[i];
			this.slotAttachments[i] = s.defaultAttachment;
			this.slotTint[i] = s.restTint;
			this.slotAlpha[i] = s.restAlpha;
			this.slotZOrder[i] = s.zOrder;
		}
		this.worldDirty = true;
		return this;
	}
	setPosition(x, y) {
		this.x = x;
		this.y = y;
		this.worldDirty = true;
		return this;
	}
	setScale(sx, sy = sx) {
		this.scaleX = sx;
		this.scaleY = sy;
		this.worldDirty = true;
		return this;
	}
	setFlip(flipX, flipY = this.flipY) {
		this.flipX = flipX;
		this.flipY = flipY;
		this.worldDirty = true;
		return this;
	}
	/** Swap a single slot's equipped cutout part in O(1) (`null` hides/unequips the slot). */
	setAttachment(slotName, attachmentId) {
		const sIdx = this.skeleton.slotIndexByName.get(slotName);
		if (sIdx === void 0) throw new Error(`Rig2D(${this.skeleton.id}): unknown slot "${slotName}"`);
		if (attachmentId !== null && !this.skeleton.attachments.has(attachmentId)) throw new Error(`Rig2D(${this.skeleton.id}): unknown attachment "${attachmentId}"`);
		this.slotAttachments[sIdx] = attachmentId;
		return this;
	}
	getAttachment(slotName) {
		const sIdx = this.skeleton.slotIndexByName.get(slotName);
		return sIdx === void 0 ? null : this.slotAttachments[sIdx];
	}
	getSlotAttachmentByIndex(slotIndex) {
		var _this$skeleton$attach;
		const id = this.slotAttachments[slotIndex];
		return id ? (_this$skeleton$attach = this.skeleton.attachments.get(id)) !== null && _this$skeleton$attach !== void 0 ? _this$skeleton$attach : null : null;
	}
	/** Apply a named skin from the skeleton or an explicit `{ slotName: attachmentId | null }` wardrobe map. */
	applySkin(skinNameOrMap) {
		const map = typeof skinNameOrMap === "string" ? this.skeleton.skins.get(skinNameOrMap) : skinNameOrMap;
		if (!map) throw new Error(`Rig2D(${this.skeleton.id}): unknown skin "${String(skinNameOrMap)}"`);
		for (const [slotName, attId] of Object.entries(map)) if (this.skeleton.slotIndexByName.has(slotName)) this.setAttachment(slotName, attId);
		return this;
	}
	setSlotTint(slotName, tintRgb, alpha) {
		const sIdx = this.skeleton.slotIndexByName.get(slotName);
		if (sIdx === void 0) return this;
		this.slotTint[sIdx] = tintRgb & 0xffffff;
		if (alpha !== void 0) this.slotAlpha[sIdx] = alpha;
		return this;
	}
	/** Apply an additive procedural bone offset (e.g. aiming arm or head tracking cursor). */
	setBoneManualOffset(boneName, dx = 0, dy = 0, drot = 0) {
		const bIdx = this.skeleton.boneIndexByName.get(boneName);
		if (bIdx === void 0) return this;
		this.boneManualX[bIdx] = dx;
		this.boneManualY[bIdx] = dy;
		this.boneManualRot[bIdx] = drot;
		this.worldDirty = true;
		return this;
	}
	onEvent(fn) {
		this.listeners.add(fn);
		return () => {
			this.listeners.delete(fn);
		};
	}
	get currentClipName() {
		var _this$baseClip$name, _this$baseClip;
		return (_this$baseClip$name = (_this$baseClip = this.baseClip) === null || _this$baseClip === void 0 ? void 0 : _this$baseClip.name) !== null && _this$baseClip$name !== void 0 ? _this$baseClip$name : null;
	}
	get activeOverlayClipName() {
		var _this$overlayClip$nam, _this$overlayClip;
		return (_this$overlayClip$nam = (_this$overlayClip = this.overlayClip) === null || _this$overlayClip === void 0 ? void 0 : _this$overlayClip.name) !== null && _this$overlayClip$nam !== void 0 ? _this$overlayClip$nam : null;
	}
	/** Start or crossfade to a base locomotion/idle animation clip. */
	play(clipOrName, opts = {}) {
		var _opts$crossfadeMs, _opts$speed, _opts$loop;
		const clip = typeof clipOrName === "string" ? this.skeleton.clips.get(clipOrName) : clipOrName;
		if (!clip) throw new Error(`Rig2D(${this.skeleton.id}): unknown clip "${String(clipOrName)}"`);
		if (this.baseClip === clip && !opts.restart) {
			if (opts.speed !== void 0) this.baseSpeed = opts.speed;
			if (opts.loop !== void 0) this.baseLoop = opts.loop;
			return this;
		}
		const fade = Math.max(0, (_opts$crossfadeMs = opts.crossfadeMs) !== null && _opts$crossfadeMs !== void 0 ? _opts$crossfadeMs : 0);
		if (fade > 0 && this.baseClip) {
			this.prevClip = this.baseClip;
			this.prevTimeMs = this.baseTimeMs;
			this.crossfadeElapsedMs = 0;
			this.crossfadeDurationMs = fade;
		} else {
			this.prevClip = null;
			this.crossfadeDurationMs = 0;
		}
		this.baseClip = clip;
		this.baseTimeMs = 0;
		this.baseSpeed = (_opts$speed = opts.speed) !== null && _opts$speed !== void 0 ? _opts$speed : 1;
		this.baseLoop = (_opts$loop = opts.loop) !== null && _opts$loop !== void 0 ? _opts$loop : clip.loop !== false;
		this.evaluatePose();
		return this;
	}
	/** Play an action overlay clip (e.g. axe chop, pickaxe mine, lantern raise) masked onto specific bones. */
	playOverlay(clipOrName, opts = {}) {
		var _opts$speed2, _opts$loop2, _opts$weight, _opts$blendInMs, _opts$blendOutMs;
		const clip = typeof clipOrName === "string" ? this.skeleton.clips.get(clipOrName) : clipOrName;
		if (!clip) throw new Error(`Rig2D(${this.skeleton.id}): unknown overlay clip "${String(clipOrName)}"`);
		this.overlayClip = clip;
		this.overlayTimeMs = 0;
		this.overlaySpeed = (_opts$speed2 = opts.speed) !== null && _opts$speed2 !== void 0 ? _opts$speed2 : 1;
		this.overlayLoop = (_opts$loop2 = opts.loop) !== null && _opts$loop2 !== void 0 ? _opts$loop2 : Boolean(clip.loop);
		this.overlayWeight = Math.max(0, Math.min(1, (_opts$weight = opts.weight) !== null && _opts$weight !== void 0 ? _opts$weight : 1));
		this.overlayBlendInMs = Math.max(0, (_opts$blendInMs = opts.blendInMs) !== null && _opts$blendInMs !== void 0 ? _opts$blendInMs : 50);
		this.overlayBlendOutMs = Math.max(0, (_opts$blendOutMs = opts.blendOutMs) !== null && _opts$blendOutMs !== void 0 ? _opts$blendOutMs : 80);
		this.overlayMask.fill(0);
		if (!opts.bones || opts.bones.length === 0) this.overlayMask.fill(1);
		else {
			const includeChildren = opts.includeChildren !== false;
			for (const name of opts.bones) {
				const idx = this.skeleton.boneIndexByName.get(name);
				if (idx !== void 0) this.overlayMask[idx] = 1;
			}
			if (includeChildren) {
				const bones = this.skeleton.bones;
				for (let i = 0; i < bones.length; i++) {
					const p = bones[i].parentIndex;
					if (p >= 0 && this.overlayMask[p]) this.overlayMask[i] = 1;
				}
			}
		}
		this.evaluatePose();
		return this;
	}
	clearOverlay() {
		this.overlayClip = null;
		this.evaluatePose();
		return this;
	}
	/** Deterministically advance animation tracks by `deltaMs` and fire any crossed keyframe events. */
	step(deltaMs) {
		const dt = Math.max(0, deltaMs);
		if (this.prevClip && this.crossfadeDurationMs > 0) {
			this.crossfadeElapsedMs += dt;
			this.prevTimeMs = this.advanceClipTime(this.prevClip, this.prevTimeMs, dt * this.baseSpeed, true, false);
			if (this.crossfadeElapsedMs >= this.crossfadeDurationMs) {
				this.prevClip = null;
				this.crossfadeDurationMs = 0;
			}
		}
		if (this.baseClip) this.baseTimeMs = this.advanceClipTime(this.baseClip, this.baseTimeMs, dt * this.baseSpeed, this.baseLoop, true);
		if (this.overlayClip) {
			const nextT = this.advanceClipTime(this.overlayClip, this.overlayTimeMs, dt * this.overlaySpeed, this.overlayLoop, true);
			this.overlayTimeMs = nextT;
			if (!this.overlayLoop && nextT >= this.overlayClip.durationMs) this.overlayClip = null;
		}
		this.evaluatePose();
		return this;
	}
	advanceClipTime(clip, prevTime, scaledDt, loop, fireEvents) {
		var _clip$events2;
		const dur = Math.max(.001, clip.durationMs);
		if (scaledDt <= 0) return prevTime;
		const rawNext = prevTime + scaledDt;
		if (!loop) {
			var _clip$events;
			const clamped = Math.min(dur, rawNext);
			if (fireEvents && ((_clip$events = clip.events) === null || _clip$events === void 0 ? void 0 : _clip$events.length)) this.emitEventsInRange(clip, prevTime, clamped, true);
			return clamped;
		}
		const wrapped = rawNext % dur;
		if (fireEvents && ((_clip$events2 = clip.events) === null || _clip$events2 === void 0 ? void 0 : _clip$events2.length)) {
			if (rawNext < dur) this.emitEventsInRange(clip, prevTime, rawNext, false);
			else {
				this.emitEventsInRange(clip, prevTime, dur, true);
				const fullLoops = Math.floor(rawNext / dur) - 1;
				for (let k = 0; k < Math.min(4, fullLoops); k++) this.emitEventsInRange(clip, -1, dur, true);
				this.emitEventsInRange(clip, -1, wrapped, false);
			}
		}
		return wrapped;
	}
	emitEventsInRange(clip, t0, t1, inclusiveEnd) {
		const evs = clip.events;
		if (!evs || this.listeners.size === 0) return;
		for (let i = 0; i < evs.length; i++) {
			const ev = evs[i];
			const afterStart = ev.timeMs > t0;
			const beforeEnd = inclusiveEnd ? ev.timeMs <= t1 : ev.timeMs < t1;
			if (afterStart && beforeEnd) for (const fn of this.listeners) fn(ev.name, clip.name, ev.timeMs);
		}
	}
	evaluatePose() {
		const bones = this.skeleton.bones;
		const fadeAlpha = this.prevClip && this.crossfadeDurationMs > 0 ? Math.min(1, this.crossfadeElapsedMs / this.crossfadeDurationMs) : 1;
		let overlayAlpha = 0;
		if (this.overlayClip) {
			let env = 1;
			if (this.overlayBlendInMs > 0 && this.overlayTimeMs < this.overlayBlendInMs) env = this.overlayTimeMs / this.overlayBlendInMs;
			else if (!this.overlayLoop && this.overlayBlendOutMs > 0 && this.overlayClip.durationMs - this.overlayTimeMs < this.overlayBlendOutMs) env = Math.max(0, (this.overlayClip.durationMs - this.overlayTimeMs) / this.overlayBlendOutMs);
			overlayAlpha = this.overlayWeight * env;
		}
		for (let i = 0; i < bones.length; i++) {
			const b = bones[i];
			let dx = 0, dy = 0, drot = 0, sx = 1, sy = 1;
			if (this.baseClip) {
				sampleBoneTrack(this.baseClip.tracks[b.name], this.baseTimeMs, this.sampleA);
				dx = this.sampleA.dx;
				dy = this.sampleA.dy;
				drot = this.sampleA.drot;
				sx = this.sampleA.sx;
				sy = this.sampleA.sy;
				if (this.prevClip && fadeAlpha < 1) {
					sampleBoneTrack(this.prevClip.tracks[b.name], this.prevTimeMs, this.sampleB);
					dx = this.sampleB.dx + (dx - this.sampleB.dx) * fadeAlpha;
					dy = this.sampleB.dy + (dy - this.sampleB.dy) * fadeAlpha;
					drot = this.sampleB.drot + wrapAngleDelta(this.sampleB.drot, drot) * fadeAlpha;
					sx = this.sampleB.sx + (sx - this.sampleB.sx) * fadeAlpha;
					sy = this.sampleB.sy + (sy - this.sampleB.sy) * fadeAlpha;
				}
			}
			if (this.overlayClip && overlayAlpha > 0 && this.overlayMask[i]) {
				if (sampleBoneTrack(this.overlayClip.tracks[b.name], this.overlayTimeMs, this.sampleB)) {
					dx = dx + (this.sampleB.dx - dx) * overlayAlpha;
					dy = dy + (this.sampleB.dy - dy) * overlayAlpha;
					drot = drot + wrapAngleDelta(drot, this.sampleB.drot) * overlayAlpha;
					sx = sx + (this.sampleB.sx - sx) * overlayAlpha;
					sy = sy + (this.sampleB.sy - sy) * overlayAlpha;
				}
			}
			this.boneLocalX[i] = b.restX + dx + this.boneManualX[i];
			this.boneLocalY[i] = b.restY + dy + this.boneManualY[i];
			this.boneLocalRot[i] = b.restRotation + drot + this.boneManualRot[i];
			this.boneLocalScaleX[i] = b.restScaleX * sx;
			this.boneLocalScaleY[i] = b.restScaleY * sy;
		}
		const applySlotTracks = (clip, t) => {
			if (!(clip === null || clip === void 0 ? void 0 : clip.slotTracks)) return;
			for (const [slotName, keys] of Object.entries(clip.slotTracks)) {
				const sIdx = this.skeleton.slotIndexByName.get(slotName);
				if (sIdx === void 0 || !keys.length) continue;
				let chosen;
				for (let k = 0; k < keys.length; k++) if (keys[k].timeMs <= t) chosen = keys[k].attachment;
				else break;
				if (chosen !== void 0) this.slotAttachments[sIdx] = chosen;
			}
		};
		applySlotTracks(this.baseClip, this.baseTimeMs);
		applySlotTracks(this.overlayClip, this.overlayTimeMs);
		this.worldDirty = true;
	}
	/** Solve hierarchical 2D Forward Kinematics across all bones in topological order (zero heap allocation). */
	solveWorldTransforms() {
		if (!this.worldDirty) return this;
		this.worldDirty = false;
		const rootSx = (this.flipX ? -1 : 1) * this.scaleX;
		const rootSy = (this.flipY ? -1 : 1) * this.scaleY;
		const rCos = Math.cos(this.rotation);
		const rSin = Math.sin(this.rotation);
		const ra = rCos * rootSx;
		const rb = rSin * rootSx;
		const rc = -rSin * rootSy;
		const rd = rCos * rootSy;
		const rtx = this.x;
		const rty = this.y;
		const bones = this.skeleton.bones;
		const mat = this.boneWorldMat;
		for (let i = 0; i < bones.length; i++) {
			const p = bones[i].parentIndex;
			const lx = this.boneLocalX[i];
			const ly = this.boneLocalY[i];
			const lr = this.boneLocalRot[i];
			const lsx = this.boneLocalScaleX[i];
			const lsy = this.boneLocalScaleY[i];
			const cs = Math.cos(lr);
			const sn = Math.sin(lr);
			const la = cs * lsx;
			const lb = sn * lsx;
			const lc = -sn * lsy;
			const ld = cs * lsy;
			let pa, pb, pc, pd, ptx, pty;
			if (p < 0) {
				pa = ra;
				pb = rb;
				pc = rc;
				pd = rd;
				ptx = rtx;
				pty = rty;
				this.boneWorldRot[i] = this.rotation + (this.flipX !== this.flipY ? -lr : lr);
				this.boneWorldScaleX[i] = rootSx * lsx;
				this.boneWorldScaleY[i] = rootSy * lsy;
			} else {
				const po = p * 6;
				pa = mat[po];
				pb = mat[po + 1];
				pc = mat[po + 2];
				pd = mat[po + 3];
				ptx = mat[po + 4];
				pty = mat[po + 5];
				this.boneWorldRot[i] = this.boneWorldRot[p] + (this.flipX !== this.flipY ? -lr : lr);
				this.boneWorldScaleX[i] = this.boneWorldScaleX[p] * lsx;
				this.boneWorldScaleY[i] = this.boneWorldScaleY[p] * lsy;
			}
			const o = i * 6;
			mat[o] = pa * la + pc * lb;
			mat[o + 1] = pb * la + pd * lb;
			mat[o + 2] = pa * lc + pc * ld;
			mat[o + 3] = pb * lc + pd * ld;
			mat[o + 4] = pa * lx + pc * ly + ptx;
			mat[o + 5] = pb * lx + pd * ly + pty;
		}
		return this;
	}
	/** Query a bone's solved world-space position & orientation (ideal for attaching torches, lights, particles, or hitboxes). */
	getBoneWorldTransform(boneName, localOffsetX = 0, localOffsetY = 0, out) {
		this.solveWorldTransforms();
		const idx = this.skeleton.boneIndexByName.get(boneName);
		if (idx === void 0) throw new Error(`Rig2D(${this.skeleton.id}): unknown bone "${boneName}"`);
		const o = idx * 6;
		const a = this.boneWorldMat[o];
		const b = this.boneWorldMat[o + 1];
		const c = this.boneWorldMat[o + 2];
		const d = this.boneWorldMat[o + 3];
		const tx = this.boneWorldMat[o + 4];
		const ty = this.boneWorldMat[o + 5];
		const wx = a * localOffsetX + c * localOffsetY + tx;
		const wy = b * localOffsetX + d * localOffsetY + ty;
		const target = out !== null && out !== void 0 ? out : {
			x: 0,
			y: 0,
			rotation: 0,
			scaleX: 1,
			scaleY: 1,
			a: 1,
			b: 0,
			c: 0,
			d: 1,
			tx: 0,
			ty: 0
		};
		target.x = wx;
		target.y = wy;
		target.rotation = this.boneWorldRot[idx];
		target.scaleX = this.boneWorldScaleX[idx];
		target.scaleY = this.boneWorldScaleY[idx];
		target.a = a;
		target.b = b;
		target.c = c;
		target.d = d;
		target.tx = tx;
		target.ty = ty;
		return target;
	}
};
/**
* Mount a `Rig2DInstance` onto a Stage `Scene` using nested `Container` + `ImageObject` nodes.
* Works identically across WebGL2 (single-batch when sharing a cutout atlas!), WebGPU, Canvas2D, and Node 60fps Headless.
*/
function mountRig2D(scene, instance, opts = {}) {
	var _firstAtt$textureKey;
	const root = scene.add.container(instance.x, instance.y);
	if (opts.trackId) root.trackId = opts.trackId;
	if (opts.depth !== void 0) root.setDepth(opts.depth);
	let shadow = null;
	let shadowSkewX = 0;
	if (opts.contactShadow !== false) {
		var _opts$contactShadow, _scfg$color, _scfg$alpha, _scfg$offsetY;
		const scfg = (_opts$contactShadow = opts.contactShadow) !== null && _opts$contactShadow !== void 0 ? _opts$contactShadow : {
			rx: 16,
			ry: 7,
			alpha: .28,
			color: 592656,
			offsetY: 2
		};
		shadow = scene.make.graphics({ add: false });
		shadow.zIndex = -9999;
		shadow.fillStyle((_scfg$color = scfg.color) !== null && _scfg$color !== void 0 ? _scfg$color : 592656, (_scfg$alpha = scfg.alpha) !== null && _scfg$alpha !== void 0 ? _scfg$alpha : .28);
		shadow.fillEllipse(0, (_scfg$offsetY = scfg.offsetY) !== null && _scfg$offsetY !== void 0 ? _scfg$offsetY : 2, scfg.rx * 2, scfg.ry * 2);
		root.add(shadow);
	}
	const bodyContainer = scene.make.container(0, 0);
	bodyContainer.zIndex = 0;
	root.add(bodyContainer);
	const bones = instance.skeleton.bones;
	const boneContainers = new Array(bones.length);
	for (let i = 0; i < bones.length; i++) {
		const bc = scene.make.container(bones[i].restX, bones[i].restY);
		const p = bones[i].parentIndex;
		if (p < 0) bodyContainer.add(bc);
		else boneContainers[p].add(bc);
		boneContainers[i] = bc;
	}
	for (let i = 0; i < boneContainers.length; i++) boneContainers[i].destroy();
	const slots = instance.skeleton.slots;
	const slotImages = new Array(slots.length);
	const firstAtt = instance.skeleton.attachments.values().next().value;
	const fallbackKey = (_firstAtt$textureKey = firstAtt === null || firstAtt === void 0 ? void 0 : firstAtt.textureKey) !== null && _firstAtt$textureKey !== void 0 ? _firstAtt$textureKey : "__WHITE";
	for (let i = 0; i < slots.length; i++) {
		var _att$textureKey;
		const s = slots[i];
		const att = instance.getSlotAttachmentByIndex(i);
		const img = scene.make.image(0, 0, (_att$textureKey = att === null || att === void 0 ? void 0 : att.textureKey) !== null && _att$textureKey !== void 0 ? _att$textureKey : fallbackKey, att === null || att === void 0 ? void 0 : att.frame);
		img.zIndex = s.zOrder;
		img.blendMode = s.blendMode;
		bodyContainer.add(img);
		slotImages[i] = img;
	}
	const locMat = new Float32Array(bones.length * 6);
	const locRot = new Float32Array(bones.length);
	const locSx = new Float32Array(bones.length);
	const locSy = new Float32Array(bones.length);
	const sync = () => {
		root.x = instance.x;
		root.y = instance.y;
		root.rotation = instance.rotation;
		bodyContainer.scaleX = (instance.flipX ? -1 : 1) * instance.scaleX;
		bodyContainer.scaleY = (instance.flipY ? -1 : 1) * instance.scaleY;
		if (shadow) {
			shadow.scaleX = instance.scaleX + Math.abs(shadowSkewX) * .15;
			shadow.scaleY = instance.scaleY;
		}
		for (let i = 0; i < bones.length; i++) {
			const p = bones[i].parentIndex;
			const lx = instance.boneLocalX[i];
			const ly = instance.boneLocalY[i];
			const lr = instance.boneLocalRot[i];
			const lsx = instance.boneLocalScaleX[i];
			const lsy = instance.boneLocalScaleY[i];
			const cs = Math.cos(lr);
			const sn = Math.sin(lr);
			const la = cs * lsx, lb = sn * lsx, lc = -sn * lsy, ld = cs * lsy;
			const o = i * 6;
			if (p < 0) {
				locMat[o] = la;
				locMat[o + 1] = lb;
				locMat[o + 2] = lc;
				locMat[o + 3] = ld;
				locMat[o + 4] = lx;
				locMat[o + 5] = ly;
				locRot[i] = lr;
				locSx[i] = lsx;
				locSy[i] = lsy;
			} else {
				const po = p * 6;
				const pa = locMat[po], pb = locMat[po + 1], pc = locMat[po + 2], pd = locMat[po + 3];
				locMat[o] = pa * la + pc * lb;
				locMat[o + 1] = pb * la + pd * lb;
				locMat[o + 2] = pa * lc + pc * ld;
				locMat[o + 3] = pb * lc + pd * ld;
				locMat[o + 4] = pa * lx + pc * ly + locMat[po + 4];
				locMat[o + 5] = pb * lx + pd * ly + locMat[po + 5];
				locRot[i] = locRot[p] + lr;
				locSx[i] = locSx[p] * lsx;
				locSy[i] = locSy[p] * lsy;
			}
		}
		for (let i = 0; i < slots.length; i++) {
			var _att$originX, _att$originY, _att$x, _att$y, _att$rotation, _att$scaleX, _att$scaleY, _att$tint, _att$alpha;
			const img = slotImages[i];
			const att = instance.getSlotAttachmentByIndex(i);
			if (!att || instance.slotAlpha[i] <= 0) {
				img.visible = false;
				continue;
			}
			img.visible = true;
			if (img.texture.key !== att.textureKey || att.frame !== void 0 && img.frame.name !== String(att.frame)) img.setTexture(att.textureKey, att.frame);
			img.setOrigin((_att$originX = att.originX) !== null && _att$originX !== void 0 ? _att$originX : .5, (_att$originY = att.originY) !== null && _att$originY !== void 0 ? _att$originY : .5);
			img.zIndex = instance.slotZOrder[i];
			const bIdx = slots[i].boneIndex;
			const bo = bIdx * 6;
			const ax = (_att$x = att.x) !== null && _att$x !== void 0 ? _att$x : 0;
			const ay = (_att$y = att.y) !== null && _att$y !== void 0 ? _att$y : 0;
			img.x = locMat[bo] * ax + locMat[bo + 2] * ay + locMat[bo + 4];
			img.y = locMat[bo + 1] * ax + locMat[bo + 3] * ay + locMat[bo + 5];
			img.rotation = locRot[bIdx] + ((_att$rotation = att.rotation) !== null && _att$rotation !== void 0 ? _att$rotation : 0);
			img.scaleX = locSx[bIdx] * ((_att$scaleX = att.scaleX) !== null && _att$scaleX !== void 0 ? _att$scaleX : 1);
			img.scaleY = locSy[bIdx] * ((_att$scaleY = att.scaleY) !== null && _att$scaleY !== void 0 ? _att$scaleY : 1);
			const slotTint = instance.slotTint[i];
			const attTint = (_att$tint = att.tint) !== null && _att$tint !== void 0 ? _att$tint : WHITE_RGB;
			const mergedTint = slotTint === 0xffffff ? attTint : attTint === 0xffffff ? slotTint : (slotTint >> 16 & 255) * (attTint >> 16 & 255) / 255 << 16 | (slotTint >> 8 & 255) * (attTint >> 8 & 255) / 255 << 8 | ((slotTint & 255) * (attTint & 255) / 255 | 0);
			img.setTint(mergedTint);
			img.alpha = instance.slotAlpha[i] * ((_att$alpha = att.alpha) !== null && _att$alpha !== void 0 ? _att$alpha : 1);
		}
	};
	sync();
	return {
		container: root,
		instance,
		shadow,
		slotImages,
		update(deltaMs = 0) {
			if (deltaMs > 0) instance.step(deltaMs);
			sync();
		},
		sync,
		destroy() {
			root.destroy();
		}
	};
}
/**
* Pack procedural 2D cutout parts (heads, hats, robes, axes, pickaxes, torches, shields) onto a single padded atlas canvas
* with crisp hand-drawn outlines — zero external PNG files needed!
*/
function bakeCutoutAtlas(textureKey, parts, createCanvasFn, padding = 4) {
	const makeCanvas = createCanvasFn !== null && createCanvasFn !== void 0 ? createCanvasFn : ((w, h) => {
		if (typeof document === "undefined") throw new Error("bakeCutoutAtlas: pass createCanvasFn in headless Node environments");
		const c = document.createElement("canvas");
		c.width = w;
		c.height = h;
		return c;
	});
	const maxShelfW = 512;
	let curX = padding;
	let curY = padding;
	let rowH = 0;
	let usedW = 64;
	const placements = [];
	for (const spec of parts) {
		const pw = Math.ceil(spec.width);
		const ph = Math.ceil(spec.height);
		if (curX + pw + padding > maxShelfW && curX > padding) {
			curX = padding;
			curY += rowH + padding;
			rowH = 0;
		}
		placements.push({
			spec,
			x: curX,
			y: curY
		});
		curX += pw + padding;
		if (curX > usedW) usedW = curX;
		if (ph > rowH) rowH = ph;
	}
	const atlasW = Math.max(32, usedW);
	const atlasH = Math.max(32, curY + rowH + padding);
	const canvas = makeCanvas(atlasW, atlasH);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("bakeCutoutAtlas: 2D context unavailable");
	ctx.clearRect(0, 0, atlasW, atlasH);
	ctx.lineJoin = "round";
	ctx.lineCap = "round";
	const frames = {};
	const attachments = {};
	for (const { spec, x, y } of placements) {
		var _spec$originX, _spec$originY, _spec$offsetX, _spec$offsetY, _spec$rotation;
		ctx.save();
		ctx.translate(x, y);
		for (const op of spec.shapes) {
			ctx.beginPath();
			switch (op.kind) {
				case "roundRect": {
					const r = Math.min(op.r, op.w * .5, op.h * .5);
					ctx.moveTo(op.x + r, op.y);
					ctx.arcTo(op.x + op.w, op.y, op.x + op.w, op.y + op.h, r);
					ctx.arcTo(op.x + op.w, op.y + op.h, op.x, op.y + op.h, r);
					ctx.arcTo(op.x, op.y + op.h, op.x, op.y, r);
					ctx.arcTo(op.x, op.y, op.x + op.w, op.y, r);
					ctx.closePath();
					break;
				}
				case "ellipse":
					ctx.ellipse(op.cx, op.cy, op.rx, op.ry, 0, 0, TWO_PI);
					break;
				case "circle":
					ctx.arc(op.cx, op.cy, op.r, 0, TWO_PI);
					break;
				case "poly":
					if (op.points.length > 0) {
						ctx.moveTo(op.points[0][0], op.points[0][1]);
						for (let i = 1; i < op.points.length; i++) ctx.lineTo(op.points[i][0], op.points[i][1]);
						if (op.close !== false) ctx.closePath();
					}
					break;
				case "line":
					ctx.moveTo(op.x1, op.y1);
					ctx.lineTo(op.x2, op.y2);
			}
			if ("fill" in op && op.fill !== void 0) {
				ctx.fillStyle = rgbToCss(op.fill);
				ctx.fill();
			}
			if (op.stroke !== void 0) {
				var _op$lineWidth;
				ctx.strokeStyle = rgbToCss(op.stroke);
				ctx.lineWidth = (_op$lineWidth = op.lineWidth) !== null && _op$lineWidth !== void 0 ? _op$lineWidth : 2;
				ctx.stroke();
			}
		}
		ctx.restore();
		frames[spec.id] = {
			x,
			y,
			w: spec.width,
			h: spec.height
		};
		attachments[spec.id] = {
			id: spec.id,
			textureKey,
			frame: spec.id,
			width: spec.width,
			height: spec.height,
			originX: (_spec$originX = spec.originX) !== null && _spec$originX !== void 0 ? _spec$originX : .5,
			originY: (_spec$originY = spec.originY) !== null && _spec$originY !== void 0 ? _spec$originY : .5,
			x: (_spec$offsetX = spec.offsetX) !== null && _spec$offsetX !== void 0 ? _spec$offsetX : 0,
			y: (_spec$offsetY = spec.offsetY) !== null && _spec$offsetY !== void 0 ? _spec$offsetY : 0,
			rotation: (_spec$rotation = spec.rotation) !== null && _spec$rotation !== void 0 ? _spec$rotation : 0
		};
	}
	return {
		textureKey,
		canvas,
		width: atlasW,
		height: atlasH,
		frames,
		attachments,
		registerOnScene(scene) {
			const tex = scene.textures.addImage(textureKey, canvas);
			if (!tex) return;
			for (const [frameId, rect] of Object.entries(frames)) tex.add(frameId, 0, rect.x, rect.y, rect.w, rect.h);
		}
	};
}
export { Rig2DInstance, bakeCutoutAtlas, defineRig2DSkeleton, evalRigCurve, mountRig2D, wrapAngleDelta };
