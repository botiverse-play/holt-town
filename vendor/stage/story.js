import { defineSaveCodec, formatDataSheet, parseDataSheet } from "./save.js";
import { computeSubtitleCues } from "./subtitles.js";
import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/story.ts
function tokenizeCondition(expr) {
	const tokens = [];
	let i = 0;
	const n = expr.length;
	while (i < n) {
		const ch = expr[i];
		if (ch <= " ") {
			i++;
			continue;
		}
		if (ch === "(") {
			tokens.push({ kind: "lparen" });
			i++;
			continue;
		}
		if (ch === ")") {
			tokens.push({ kind: "rparen" });
			i++;
			continue;
		}
		const two = expr.slice(i, i + 2);
		if (two === "&&" || two === "||" || two === "==" || two === "!=" || two === ">=" || two === "<=") {
			tokens.push({
				kind: "op",
				value: two
			});
			i += 2;
			continue;
		}
		if (ch === "!" || ch === ">" || ch === "<" || ch === "+" || ch === "-") {
			if ((ch === "-" || ch === "+") && i + 1 < n && expr[i + 1] >= "0" && expr[i + 1] <= "9") {
				const prev = tokens[tokens.length - 1];
				if (!prev || prev.kind === "op" || prev.kind === "lparen") {
					let end = i + 1;
					while (end < n && (expr[end] >= "0" && expr[end] <= "9" || expr[end] === ".")) end++;
					tokens.push({
						kind: "num",
						value: Number(expr.slice(i, end))
					});
					i = end;
					continue;
				}
			}
			tokens.push({
				kind: "op",
				value: ch
			});
			i++;
			continue;
		}
		if (ch === "\"" || ch === "'") {
			const quote = ch;
			i++;
			let s = "";
			while (i < n && expr[i] !== quote) {
				if (expr[i] === "\\" && i + 1 < n) {
					i++;
					s += expr[i];
				} else s += expr[i];
				i++;
			}
			if (i < n && expr[i] === quote) i++;
			tokens.push({
				kind: "str",
				value: s
			});
			continue;
		}
		if (ch >= "0" && ch <= "9") {
			let end = i;
			while (end < n && (expr[end] >= "0" && expr[end] <= "9" || expr[end] === ".")) end++;
			tokens.push({
				kind: "num",
				value: Number(expr.slice(i, end))
			});
			i = end;
			continue;
		}
		if (ch >= "a" && ch <= "z" || ch >= "A" && ch <= "Z" || ch === "_" || ch === "$") {
			let end = i;
			while (end < n && (expr[end] >= "a" && expr[end] <= "z" || expr[end] >= "A" && expr[end] <= "Z" || expr[end] >= "0" && expr[end] <= "9" || expr[end] === "_" || expr[end] === "$" || expr[end] === "." || expr[end] === ":")) end++;
			const raw = expr.slice(i, end);
			if (raw === "true") tokens.push({
				kind: "bool",
				value: true
			});
			else if (raw === "false") tokens.push({
				kind: "bool",
				value: false
			});
			else if (raw === "and") tokens.push({
				kind: "op",
				value: "&&"
			});
			else if (raw === "or") tokens.push({
				kind: "op",
				value: "||"
			});
			else if (raw === "not") tokens.push({
				kind: "op",
				value: "!"
			});
			else tokens.push({
				kind: "id",
				value: raw
			});
			i = end;
			continue;
		}
		throw new Error(`Story condition syntax error near "${expr.slice(i, i + 16)}"`);
	}
	return tokens;
}
function resolveIdentifierValue(path, ctx) {
	if (path.startsWith("vars.")) {
		var _ctx$vars$k;
		const k = path.slice(5);
		return (_ctx$vars$k = ctx.vars[k]) !== null && _ctx$vars$k !== void 0 ? _ctx$vars$k : false;
	}
	if (path.startsWith("visited.")) {
		const nodeId = path.slice(8);
		return ctx.visited.has(nodeId);
	}
	if (path.startsWith("quest.") && ctx.journal) {
		var _parts$, _parts$2, _qs$currentStageId;
		const parts = path.split(".");
		const qId = (_parts$ = parts[1]) !== null && _parts$ !== void 0 ? _parts$ : "";
		const field = (_parts$2 = parts[2]) !== null && _parts$2 !== void 0 ? _parts$2 : "status";
		const qs = ctx.journal.getQuestState(qId);
		if (!qs) return field === "status" ? "not_started" : false;
		if (field === "status") return qs.status;
		if (field === "stage") return (_qs$currentStageId = qs.currentStageId) !== null && _qs$currentStageId !== void 0 ? _qs$currentStageId : "";
		if (field === "completed") return qs.status === "completed";
		if (field === "active") return qs.status === "active";
		if (field === "failed") return qs.status === "failed";
		if (field === "objective" && parts[3]) {
			var _qs$objectives$parts$, _qs$objectives$parts$2;
			return (_qs$objectives$parts$ = (_qs$objectives$parts$2 = qs.objectives[parts[3]]) === null || _qs$objectives$parts$2 === void 0 ? void 0 : _qs$objectives$parts$2.current) !== null && _qs$objectives$parts$ !== void 0 ? _qs$objectives$parts$ : 0;
		}
	}
	return Object.prototype.hasOwnProperty.call(ctx.vars, path) ? ctx.vars[path] : false;
}
function toTruthy(v) {
	if (typeof v === "boolean") return v;
	if (typeof v === "number") return v !== 0 && !Number.isNaN(v);
	return v.length > 0;
}
/**
* Safely evaluate a deterministic boolean story condition expression without `eval` or `Function`.
*
* Examples:
* - `"trust >= 3 && hasKeycard"`
* - `"visited.bridge_intro && quest.restore_power.status == 'completed'"`
* - `"!(alarmTriggered || suspicion > 5)"`
*/
function evaluateStoryCondition(expression, ctx) {
	if (!expression || expression.trim().length === 0) return true;
	const tokens = tokenizeCondition(expression);
	if (tokens.length === 0) return true;
	let pos = 0;
	const peek = () => tokens[pos];
	const consume = () => tokens[pos++];
	const parsePrimary = () => {
		const tok = peek();
		if (!tok) throw new Error(`Unexpected end of story condition: "${expression}"`);
		if (tok.kind === "lparen") {
			var _peek;
			consume();
			const val = parseOr();
			if (((_peek = peek()) === null || _peek === void 0 ? void 0 : _peek.kind) === "rparen") consume();
			return val;
		}
		if (tok.kind === "op" && tok.value === "!") {
			consume();
			return !toTruthy(parsePrimary());
		}
		if (tok.kind === "num" || tok.kind === "str" || tok.kind === "bool") {
			consume();
			return tok.value;
		}
		if (tok.kind === "id") {
			consume();
			return resolveIdentifierValue(tok.value, ctx);
		}
		throw new Error(`Unexpected token in story condition: "${expression}"`);
	};
	const parseAdditive = () => {
		let left = parsePrimary();
		while (true) {
			const tok = peek();
			if ((tok === null || tok === void 0 ? void 0 : tok.kind) === "op" && (tok.value === "+" || tok.value === "-")) {
				consume();
				const right = parsePrimary();
				if (tok.value === "+") {
					if (typeof left === "string" || typeof right === "string") left = `${left}${right}`;
					else left = Number(left) + Number(right);
				} else left = Number(left) - Number(right);
			} else break;
		}
		return left;
	};
	const parseComparison = () => {
		let left = parseAdditive();
		const tok = peek();
		if ((tok === null || tok === void 0 ? void 0 : tok.kind) === "op" && (tok.value === "==" || tok.value === "!=" || tok.value === ">=" || tok.value === "<=" || tok.value === ">" || tok.value === "<")) {
			consume();
			const right = parseAdditive();
			if (tok.value === "==") return left === right;
			if (tok.value === "!=") return left !== right;
			const ln = Number(left);
			const rn = Number(right);
			if (tok.value === ">=") return ln >= rn;
			if (tok.value === "<=") return ln <= rn;
			if (tok.value === ">") return ln > rn;
			return ln < rn;
		}
		return left;
	};
	const parseAnd = () => {
		var _peek2;
		let left = parseComparison();
		while (((_peek2 = peek()) === null || _peek2 === void 0 ? void 0 : _peek2.kind) === "op" && peek().value === "&&") {
			consume();
			const right = parseComparison();
			left = toTruthy(left) && toTruthy(right);
		}
		return left;
	};
	const parseOr = () => {
		var _peek3;
		let left = parseAnd();
		while (((_peek3 = peek()) === null || _peek3 === void 0 ? void 0 : _peek3.kind) === "op" && peek().value === "||") {
			consume();
			const right = parseAnd();
			left = toTruthy(left) || toTruthy(right);
		}
		return left;
	};
	return toTruthy(parseOr());
}
function applyStatementMutation(stmt, vars) {
	const s = stmt.trim();
	if (!s) return;
	if (s.startsWith("!") && !s.includes("=")) {
		var _vars$key;
		const key = s.slice(1).trim();
		if (key) vars[key] = !toTruthy((_vars$key = vars[key]) !== null && _vars$key !== void 0 ? _vars$key : false);
		return;
	}
	const addMatch = /^([A-Za-z_$][\w$]*)\s*\+=\s*(.+)$/.exec(s);
	if (addMatch) {
		const key = addMatch[1];
		const delta = Number(addMatch[2].trim());
		if (Number.isFinite(delta)) {
			var _vars$key2;
			vars[key] = Number((_vars$key2 = vars[key]) !== null && _vars$key2 !== void 0 ? _vars$key2 : 0) + delta;
		}
		return;
	}
	const subMatch = /^([A-Za-z_$][\w$]*)\s*-=\s*(.+)$/.exec(s);
	if (subMatch) {
		const key = subMatch[1];
		const delta = Number(subMatch[2].trim());
		if (Number.isFinite(delta)) {
			var _vars$key3;
			vars[key] = Number((_vars$key3 = vars[key]) !== null && _vars$key3 !== void 0 ? _vars$key3 : 0) - delta;
		}
		return;
	}
	const eqMatch = /^([A-Za-z_$][\w$]*)\s*=\s*(.+)$/.exec(s);
	if (eqMatch) {
		const key = eqMatch[1];
		const rhs = eqMatch[2].trim();
		if (rhs === "true") vars[key] = true;
		else if (rhs === "false") vars[key] = false;
		else if (rhs.startsWith("\"") && rhs.endsWith("\"") || rhs.startsWith("'") && rhs.endsWith("'")) vars[key] = rhs.slice(1, -1);
		else if (rhs.length > 0 && Number.isFinite(Number(rhs))) vars[key] = Number(rhs);
		else vars[key] = rhs;
	}
}
/** Interpolate `{varName}` placeholders using `vars`. */
function interpolateStoryText(template, vars) {
	return template.replace(/\{([A-Za-z_$][\w$]*)\}/g, (_full, key) => {
		return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : `{${key}}`;
	});
}
/**
* Parse `{var}` placeholders and `@{word:cue}` (or `@{:cue}` instant) stage directions,
* returning clean display text, single-row `SubtitleCue[]`, and timed `StoryWordCue[]`.
*/
function buildStoryLineTimeline(rawTemplate, vars, options = {}) {
	var _options$charsPerSec, _options$maxSubtitleU;
	const interpolated = interpolateStoryText(rawTemplate, vars);
	const rawCues = [];
	let cleanText = "";
	const pattern = /@\{([^}]*)\}/g;
	let lastIndex = 0;
	let match;
	while ((match = pattern.exec(interpolated)) !== null) {
		cleanText += interpolated.slice(lastIndex, match.index);
		const inner = match[1];
		const colonIdx = inner.indexOf(":");
		let word = "";
		let cue = inner.trim();
		if (colonIdx >= 0) {
			word = inner.slice(0, colonIdx);
			cue = inner.slice(colonIdx + 1).trim();
		}
		const charOffset = cleanText.length;
		cleanText += word;
		if (cue.length > 0) rawCues.push({
			word,
			cue,
			charOffset
		});
		lastIndex = pattern.lastIndex;
	}
	cleanText += interpolated.slice(lastIndex);
	const cps = Math.max(2, (_options$charsPerSec = options.charsPerSec) !== null && _options$charsPerSec !== void 0 ? _options$charsPerSec : 14);
	const estDuration = options.durationSec !== void 0 && options.durationSec > 0 ? options.durationSec : Math.max(1, cleanText.trim().length / cps);
	const subtitleCues = cleanText.trim().length > 0 ? computeSubtitleCues([{
		text: cleanText,
		startSec: 0,
		durationSec: estDuration
	}], { maxUnits: (_options$maxSubtitleU = options.maxSubtitleUnits) !== null && _options$maxSubtitleU !== void 0 ? _options$maxSubtitleU : 16.5 }) : [];
	const totalChars = Math.max(1, cleanText.length);
	const wordCues = rawCues.map((rc) => {
		const norm = Math.max(0, Math.min(1, rc.charOffset / totalChars));
		return {
			word: rc.word,
			cue: rc.cue,
			charOffset: rc.charOffset,
			normalizedProgress: norm,
			triggerSec: Number((norm * estDuration).toFixed(4))
		};
	});
	return {
		cleanText,
		durationSec: estDuration,
		subtitleCues,
		wordCues
	};
}
var QuestJournal = class {
	constructor(quests = []) {
		_defineProperty(this, "_specs", /* @__PURE__ */ new Map());
		_defineProperty(this, "_states", /* @__PURE__ */ new Map());
		_defineProperty(this, "_listeners", /* @__PURE__ */ new Set());
		this.registerQuests(quests);
	}
	registerQuest(spec) {
		if (!spec.id || spec.stages.length === 0) throw new Error(`QuestJournal.registerQuest: quest "${spec.id}" must declare at least one stage.`);
		this._specs.set(spec.id, spec);
		if (!this._states.has(spec.id)) this._states.set(spec.id, {
			status: "not_started",
			currentStageId: null,
			objectiveCounts: {},
			completedStages: []
		});
		return this;
	}
	registerQuests(specs) {
		for (let i = 0; i < specs.length; i++) this.registerQuest(specs[i]);
		return this;
	}
	onChange(listener) {
		this._listeners.add(listener);
		return () => {
			this._listeners.delete(listener);
		};
	}
	_emit(questId, reason) {
		const state = this.getQuestState(questId);
		if (!state) return;
		const ev = {
			questId,
			reason,
			state
		};
		for (const fn of Array.from(this._listeners)) fn(ev);
	}
	startQuest(questId, stageId) {
		var _ref, _stage$objectives;
		const spec = this._specs.get(questId);
		if (!spec) throw new Error(`QuestJournal.startQuest: unknown quest "${questId}".`);
		const targetStageId = (_ref = stageId !== null && stageId !== void 0 ? stageId : spec.initialStageId) !== null && _ref !== void 0 ? _ref : spec.stages[0].id;
		const stage = spec.stages.find((s) => s.id === targetStageId);
		if (!stage) throw new Error(`QuestJournal.startQuest: unknown stage "${targetStageId}" in quest "${questId}".`);
		const counts = {};
		for (const obj of (_stage$objectives = stage.objectives) !== null && _stage$objectives !== void 0 ? _stage$objectives : []) counts[obj.id] = 0;
		this._states.set(questId, {
			status: "active",
			currentStageId: stage.id,
			objectiveCounts: counts,
			completedStages: []
		});
		this._emit(questId, "started");
		return this.getQuestState(questId);
	}
	setStage(questId, stageId) {
		var _stage$objectives2;
		const spec = this._specs.get(questId);
		if (!spec) throw new Error(`QuestJournal.setStage: unknown quest "${questId}".`);
		const stage = spec.stages.find((s) => s.id === stageId);
		if (!stage) throw new Error(`QuestJournal.setStage: unknown stage "${stageId}" in quest "${questId}".`);
		let rt = this._states.get(questId);
		if (!rt || rt.status === "not_started") return this.startQuest(questId, stageId);
		if (rt.currentStageId && !rt.completedStages.includes(rt.currentStageId)) rt.completedStages.push(rt.currentStageId);
		rt.status = "active";
		rt.currentStageId = stage.id;
		rt.objectiveCounts = {};
		for (const obj of (_stage$objectives2 = stage.objectives) !== null && _stage$objectives2 !== void 0 ? _stage$objectives2 : []) rt.objectiveCounts[obj.id] = 0;
		this._emit(questId, "stage");
		return this.getQuestState(questId);
	}
	advanceObjective(questId, objectiveId, delta = 1) {
		var _stage$objectives3;
		const spec = this._specs.get(questId);
		if (!spec) throw new Error(`QuestJournal.advanceObjective: unknown quest "${questId}".`);
		let rt = this._states.get(questId);
		if (!rt || rt.status === "not_started") {
			this.startQuest(questId);
			rt = this._states.get(questId);
		}
		if (rt.status !== "active" || !rt.currentStageId) return this.getQuestState(questId);
		const stage = spec.stages.find((s) => s.id === rt.currentStageId);
		if (!stage) return this.getQuestState(questId);
		const objs = (_stage$objectives3 = stage.objectives) !== null && _stage$objectives3 !== void 0 ? _stage$objectives3 : [];
		const targetObj = objectiveId ? objs.find((o) => o.id === objectiveId) : objs[0];
		if (targetObj) {
			var _targetObj$target, _rt$objectiveCounts$t;
			const req = Math.max(1, (_targetObj$target = targetObj.target) !== null && _targetObj$target !== void 0 ? _targetObj$target : 1);
			const prev = (_rt$objectiveCounts$t = rt.objectiveCounts[targetObj.id]) !== null && _rt$objectiveCounts$t !== void 0 ? _rt$objectiveCounts$t : 0;
			rt.objectiveCounts[targetObj.id] = Math.max(0, Math.min(req, prev + delta));
			this._emit(questId, "objective");
		}
		const requiredObjs = objs.filter((o) => !o.optional);
		if (requiredObjs.length > 0 && requiredObjs.every((o) => {
			var _objectiveCounts$o$id, _o$target;
			return ((_objectiveCounts$o$id = rt.objectiveCounts[o.id]) !== null && _objectiveCounts$o$id !== void 0 ? _objectiveCounts$o$id : 0) >= Math.max(1, (_o$target = o.target) !== null && _o$target !== void 0 ? _o$target : 1);
		})) {
			if (stage.nextStageId) return this.setStage(questId, stage.nextStageId);
			if (stage.completeQuestOnFinish !== false) return this.completeQuest(questId);
		}
		return this.getQuestState(questId);
	}
	completeQuest(questId) {
		if (!this._specs.get(questId)) throw new Error(`QuestJournal.completeQuest: unknown quest "${questId}".`);
		let rt = this._states.get(questId);
		if (!rt) {
			rt = {
				status: "completed",
				currentStageId: null,
				objectiveCounts: {},
				completedStages: []
			};
			this._states.set(questId, rt);
		} else {
			if (rt.currentStageId && !rt.completedStages.includes(rt.currentStageId)) rt.completedStages.push(rt.currentStageId);
			rt.status = "completed";
		}
		this._emit(questId, "completed");
		return this.getQuestState(questId);
	}
	failQuest(questId) {
		if (!this._specs.get(questId)) throw new Error(`QuestJournal.failQuest: unknown quest "${questId}".`);
		let rt = this._states.get(questId);
		if (!rt) {
			rt = {
				status: "failed",
				currentStageId: null,
				objectiveCounts: {},
				completedStages: []
			};
			this._states.set(questId, rt);
		} else rt.status = "failed";
		this._emit(questId, "failed");
		return this.getQuestState(questId);
	}
	applyAction(action) {
		if (action.action === "start") return this.startQuest(action.id, action.stageId);
		if (action.action === "setStage") {
			if (!action.stageId) throw new Error(`Quest action 'setStage' on "${action.id}" requires stageId.`);
			return this.setStage(action.id, action.stageId);
		}
		if (action.action === "advance") {
			var _action$delta;
			return this.advanceObjective(action.id, action.objectiveId, (_action$delta = action.delta) !== null && _action$delta !== void 0 ? _action$delta : 1);
		}
		if (action.action === "complete") return this.completeQuest(action.id);
		return this.failQuest(action.id);
	}
	getQuestState(questId) {
		var _spec$stages$find, _stage$objectives4, _stage$title;
		const spec = this._specs.get(questId);
		const rt = this._states.get(questId);
		if (!spec || !rt) return null;
		const stage = rt.currentStageId ? (_spec$stages$find = spec.stages.find((s) => s.id === rt.currentStageId)) !== null && _spec$stages$find !== void 0 ? _spec$stages$find : null : null;
		const objectives = {};
		for (const obj of (_stage$objectives4 = stage === null || stage === void 0 ? void 0 : stage.objectives) !== null && _stage$objectives4 !== void 0 ? _stage$objectives4 : []) {
			var _obj$target, _rt$objectiveCounts$o;
			const target = Math.max(1, (_obj$target = obj.target) !== null && _obj$target !== void 0 ? _obj$target : 1);
			const current = Math.min(target, (_rt$objectiveCounts$o = rt.objectiveCounts[obj.id]) !== null && _rt$objectiveCounts$o !== void 0 ? _rt$objectiveCounts$o : 0);
			objectives[obj.id] = {
				id: obj.id,
				title: obj.title,
				current,
				target,
				optional: Boolean(obj.optional),
				completed: current >= target
			};
		}
		return {
			id: spec.id,
			title: spec.title,
			status: rt.status,
			currentStageId: rt.currentStageId,
			currentStageTitle: (_stage$title = stage === null || stage === void 0 ? void 0 : stage.title) !== null && _stage$title !== void 0 ? _stage$title : null,
			objectives,
			completedStages: rt.completedStages.slice()
		};
	}
	listQuests(statusFilter) {
		const out = [];
		for (const id of this._specs.keys()) {
			const st = this.getQuestState(id);
			if (st && (!statusFilter || st.status === statusFilter)) out.push(st);
		}
		return out;
	}
	captureSnapshot() {
		const quests = {};
		for (const [id, rt] of this._states.entries()) quests[id] = {
			status: rt.status,
			currentStageId: rt.currentStageId,
			objectiveCounts: { ...rt.objectiveCounts },
			completedStages: rt.completedStages.slice()
		};
		return { quests };
	}
	restoreSnapshot(snapshot) {
		for (const [id, spec] of this._specs.entries()) {
			const saved = snapshot.quests[id];
			if (saved) this._states.set(id, {
				status: saved.status,
				currentStageId: saved.currentStageId,
				objectiveCounts: { ...saved.objectiveCounts },
				completedStages: saved.completedStages.slice()
			});
			else this._states.set(spec.id, {
				status: "not_started",
				currentStageId: null,
				objectiveCounts: {},
				completedStages: []
			});
			this._emit(id, "restored");
		}
	}
};
function normalizeEffectFromRaw(raw) {
	if (!raw || typeof raw !== "object") return void 0;
	const set = {};
	if (raw.set && typeof raw.set === "object") {
		for (const [k, v] of Object.entries(raw.set)) if (typeof v === "boolean" || typeof v === "number" || typeof v === "string") set[k] = v;
	}
	const add = {};
	if (raw.add && typeof raw.add === "object") for (const [k, v] of Object.entries(raw.add)) {
		const n = Number(v);
		if (Number.isFinite(n)) add[k] = n;
	}
	const toggle = Array.isArray(raw.toggle) ? raw.toggle.map(String) : void 0;
	const statements = Array.isArray(raw.do) ? raw.do.map(String) : Array.isArray(raw.statements) ? raw.statements.map(String) : void 0;
	const quests = Array.isArray(raw.quests) ? raw.quests.map((q) => ({
		id: String(q.id),
		action: q.action === "start" || q.action === "setStage" || q.action === "complete" || q.action === "fail" ? q.action : "advance",
		stageId: q.stageId !== void 0 ? String(q.stageId) : void 0,
		objectiveId: q.objectiveId !== void 0 ? String(q.objectiveId) : void 0,
		delta: q.delta !== void 0 ? Number(q.delta) : void 0
	})) : void 0;
	const camera = raw.camera && typeof raw.camera === "object" ? {
		shot: raw.camera.shot !== void 0 ? String(raw.camera.shot) : void 0,
		transition: raw.camera.transition === "cut" || raw.camera.transition === "release" ? raw.camera.transition : "blend",
		durationSec: raw.camera.durationSec !== void 0 ? Number(raw.camera.durationSec) : void 0,
		easing: raw.camera.easing,
		trauma: raw.camera.trauma !== void 0 ? Number(raw.camera.trauma) : void 0
	} : void 0;
	const events = Array.isArray(raw.events) ? raw.events.map((e) => ({
		topic: String(e.topic),
		payload: e.payload
	})) : void 0;
	return {
		set: Object.keys(set).length > 0 ? set : void 0,
		add: Object.keys(add).length > 0 ? add : void 0,
		toggle,
		statements,
		quests,
		camera,
		events
	};
}
function extractMergedEffectFromRawItem(item) {
	if (!item || typeof item !== "object") return void 0;
	if (item.effects && typeof item.effects === "object") {
		if (Array.isArray(item.do)) {
			const prevDo = Array.isArray(item.effects.do) ? item.effects.do : Array.isArray(item.effects.statements) ? item.effects.statements : [];
			return normalizeEffectFromRaw({
				...item.effects,
				do: [...prevDo, ...item.do]
			});
		}
		return normalizeEffectFromRaw(item.effects);
	}
	if (Array.isArray(item.do)) return normalizeEffectFromRaw({ do: item.do });
}
/** Validate and freeze a `StoryGraphSpec` (verifies `startNode` and all `next` target node references exist!). */
function defineStoryGraph(spec) {
	if (!spec.id || spec.nodes.length === 0) throw new Error("defineStoryGraph: story graph requires an `id` and at least one node.");
	const ids = /* @__PURE__ */ new Set();
	for (const n of spec.nodes) {
		if (!n.id) throw new Error(`defineStoryGraph("${spec.id}"): node is missing an id.`);
		if (ids.has(n.id)) throw new Error(`defineStoryGraph("${spec.id}"): duplicate node id "${n.id}".`);
		ids.add(n.id);
	}
	if (!ids.has(spec.startNode)) throw new Error(`defineStoryGraph("${spec.id}"): startNode "${spec.startNode}" does not exist.`);
	const checkTarget = (target, fromId) => {
		if (!target || target === "END") return;
		if (!ids.has(target)) throw new Error(`defineStoryGraph("${spec.id}"): node "${fromId}" references missing target node "${target}".`);
	};
	for (const n of spec.nodes) {
		var _n$choices, _n$branches;
		checkTarget(n.next, n.id);
		for (const c of (_n$choices = n.choices) !== null && _n$choices !== void 0 ? _n$choices : []) checkTarget(c.next, n.id);
		for (const b of (_n$branches = n.branches) !== null && _n$branches !== void 0 ? _n$branches : []) checkTarget(b.next, n.id);
	}
	return spec;
}
/**
* Compile a `.dl` `DataSheet` text document into a validated `StoryGraphSpec` (including embedded `quests` and `vars`).
*/
function parseStoryDataSheet(sheetText) {
	const raw = parseDataSheet(sheetText);
	if (!raw || typeof raw !== "object") throw new Error("parseStoryDataSheet: expected a `.dl` DataSheet root record.");
	const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "story";
	const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
	if (rawNodes.length === 0) throw new Error(`parseStoryDataSheet("${id}"): expected a non-empty \`nodes\` list.`);
	const vars = {};
	if (raw.vars && typeof raw.vars === "object") {
		for (const [k, v] of Object.entries(raw.vars)) if (typeof v === "boolean" || typeof v === "number" || typeof v === "string") vars[k] = v;
	}
	const quests = Array.isArray(raw.quests) ? raw.quests.map((q) => {
		var _q$title;
		return {
			id: String(q.id),
			title: String((_q$title = q.title) !== null && _q$title !== void 0 ? _q$title : q.id),
			description: q.description !== void 0 ? String(q.description) : void 0,
			initialStageId: q.initialStageId !== void 0 ? String(q.initialStageId) : void 0,
			stages: Array.isArray(q.stages) ? q.stages.map((st) => {
				var _st$title;
				return {
					id: String(st.id),
					title: String((_st$title = st.title) !== null && _st$title !== void 0 ? _st$title : st.id),
					description: st.description !== void 0 ? String(st.description) : void 0,
					nextStageId: st.nextStageId !== void 0 ? String(st.nextStageId) : void 0,
					completeQuestOnFinish: st.completeQuestOnFinish !== void 0 ? Boolean(st.completeQuestOnFinish) : void 0,
					objectives: Array.isArray(st.objectives) ? st.objectives.map((ob) => {
						var _ob$title;
						return {
							id: String(ob.id),
							title: String((_ob$title = ob.title) !== null && _ob$title !== void 0 ? _ob$title : ob.id),
							target: ob.target !== void 0 ? Number(ob.target) : 1,
							optional: Boolean(ob.optional)
						};
					}) : void 0
				};
			}) : []
		};
	}) : void 0;
	const nodes = rawNodes.map((n, idx) => {
		const nodeId = typeof n.id === "string" && n.id.trim() ? n.id.trim() : `node_${idx}`;
		return {
			id: nodeId,
			kind: n.kind === "branch" || n.kind === "end" ? n.kind : Array.isArray(n.branches) && n.branches.length > 0 ? "branch" : "dialogue",
			speaker: n.speaker !== void 0 ? String(n.speaker) : void 0,
			portrait: n.portrait !== void 0 ? String(n.portrait) : void 0,
			text: n.text !== void 0 ? String(n.text) : void 0,
			durationSec: n.durationSec !== void 0 ? Number(n.durationSec) : void 0,
			shot: n.shot !== void 0 ? String(n.shot) : void 0,
			shotTransition: n.shotTransition === "cut" ? "cut" : n.shotTransition === "blend" ? "blend" : void 0,
			shotBlendSec: n.shotBlendSec !== void 0 ? Number(n.shotBlendSec) : void 0,
			when: n.when !== void 0 ? String(n.when) : void 0,
			effects: extractMergedEffectFromRawItem(n),
			choices: Array.isArray(n.choices) ? n.choices.map((c, cIdx) => {
				var _c$text, _c$next;
				return {
					id: c.id !== void 0 ? String(c.id) : `${nodeId}_c${cIdx}`,
					text: String((_c$text = c.text) !== null && _c$text !== void 0 ? _c$text : ""),
					next: String((_c$next = c.next) !== null && _c$next !== void 0 ? _c$next : "END"),
					when: c.when !== void 0 ? String(c.when) : void 0,
					hideWhenLocked: Boolean(c.hideWhenLocked),
					lockedReason: c.lockedReason !== void 0 ? String(c.lockedReason) : void 0,
					effects: extractMergedEffectFromRawItem(c)
				};
			}) : void 0,
			branches: Array.isArray(n.branches) ? n.branches.map((b) => {
				var _b$next;
				return {
					when: b.when !== void 0 ? String(b.when) : void 0,
					next: String((_b$next = b.next) !== null && _b$next !== void 0 ? _b$next : "END"),
					effects: extractMergedEffectFromRawItem(b)
				};
			}) : void 0,
			next: n.next !== void 0 && n.next !== null ? String(n.next) : null,
			releaseCameraOnEnd: n.releaseCameraOnEnd !== void 0 ? Boolean(n.releaseCameraOnEnd) : void 0,
			releaseCameraBlendSec: n.releaseCameraBlendSec !== void 0 ? Number(n.releaseCameraBlendSec) : void 0,
			tags: Array.isArray(n.tags) ? n.tags.map(String) : void 0
		};
	});
	const startNode = typeof raw.startNode === "string" ? raw.startNode : nodes[0].id;
	return defineStoryGraph({
		id,
		title: raw.title !== void 0 ? String(raw.title) : void 0,
		version: raw.version !== void 0 ? Number(raw.version) : 1,
		startNode,
		vars,
		quests,
		nodes
	});
}
/** Serialize a `StoryGraphSpec` back into deterministic human-readable `.dl` `DataSheet` text. */
function formatStoryDataSheet(graph) {
	return formatDataSheet(graph);
}
var StoryRunner = class {
	constructor(options) {
		var _options$journal, _options$scene, _options$cameraDirect, _options$defaultChars, _options$defaultShotB;
		_defineProperty(this, "graph", void 0);
		_defineProperty(this, "journal", void 0);
		_defineProperty(this, "scene", void 0);
		_defineProperty(this, "cameraDirector", void 0);
		_defineProperty(this, "defaultCharsPerSec", void 0);
		_defineProperty(this, "defaultShotBlendSec", void 0);
		_defineProperty(this, "_nodeMap", /* @__PURE__ */ new Map());
		_defineProperty(this, "_vars", {});
		_defineProperty(this, "_currentNode", null);
		_defineProperty(this, "_parsedLine", null);
		_defineProperty(this, "_lineElapsedSec", 0);
		_defineProperty(this, "_firedCues", /* @__PURE__ */ new Set());
		_defineProperty(this, "_visited", /* @__PURE__ */ new Set());
		_defineProperty(this, "_history", []);
		_defineProperty(this, "_cueListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "_eventListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "_disposeStateAdapter", null);
		this.graph = defineStoryGraph(options.graph);
		this.journal = (_options$journal = options.journal) !== null && _options$journal !== void 0 ? _options$journal : new QuestJournal();
		if (this.graph.quests && this.graph.quests.length > 0) this.journal.registerQuests(this.graph.quests);
		this.scene = (_options$scene = options.scene) !== null && _options$scene !== void 0 ? _options$scene : null;
		this.cameraDirector = (_options$cameraDirect = options.cameraDirector) !== null && _options$cameraDirect !== void 0 ? _options$cameraDirect : null;
		this.defaultCharsPerSec = (_options$defaultChars = options.defaultCharsPerSec) !== null && _options$defaultChars !== void 0 ? _options$defaultChars : 14;
		this.defaultShotBlendSec = (_options$defaultShotB = options.defaultShotBlendSec) !== null && _options$defaultShotB !== void 0 ? _options$defaultShotB : .65;
		for (const n of this.graph.nodes) this._nodeMap.set(n.id, n);
		this.resetVars();
		if (this.scene) this._disposeStateAdapter = this.scene.registerStateAdapter(`story:${this.graph.id}`, {
			capture: () => this.captureSnapshot(),
			restore: (snap) => this.restoreSnapshot(snap)
		});
	}
	get isRunning() {
		return this._currentNode !== null;
	}
	get currentNodeId() {
		var _this$_currentNode$id, _this$_currentNode;
		return (_this$_currentNode$id = (_this$_currentNode = this._currentNode) === null || _this$_currentNode === void 0 ? void 0 : _this$_currentNode.id) !== null && _this$_currentNode$id !== void 0 ? _this$_currentNode$id : null;
	}
	get vars() {
		return this._vars;
	}
	get visitedNodes() {
		return this._visited;
	}
	get history() {
		return this._history;
	}
	resetVars() {
		var _this$graph$vars;
		this._vars = { ...(_this$graph$vars = this.graph.vars) !== null && _this$graph$vars !== void 0 ? _this$graph$vars : {} };
	}
	getVar(key) {
		return this._vars[key];
	}
	setVar(key, value) {
		this._vars[key] = value;
		return this;
	}
	onWordCue(listener) {
		this._cueListeners.add(listener);
		return () => {
			this._cueListeners.delete(listener);
		};
	}
	onEvent(listener) {
		this._eventListeners.add(listener);
		return () => {
			this._eventListeners.delete(listener);
		};
	}
	_emitTopic(topic, payload) {
		var _this$scene;
		for (const fn of Array.from(this._eventListeners)) fn({
			topic,
			payload
		});
		(_this$scene = this.scene) === null || _this$scene === void 0 || _this$scene.emitEvent(topic, payload);
	}
	_evalCondition(expr) {
		return evaluateStoryCondition(expr, {
			vars: this._vars,
			visited: this._visited,
			journal: this.journal
		});
	}
	_applyEffects(effects) {
		if (!effects) return;
		if (effects.set) for (const [k, v] of Object.entries(effects.set)) this._vars[k] = v;
		if (effects.add) for (const [k, delta] of Object.entries(effects.add)) {
			var _this$_vars$k;
			this._vars[k] = Number((_this$_vars$k = this._vars[k]) !== null && _this$_vars$k !== void 0 ? _this$_vars$k : 0) + delta;
		}
		if (effects.toggle) for (const k of effects.toggle) {
			var _this$_vars$k2;
			this._vars[k] = !toTruthy((_this$_vars$k2 = this._vars[k]) !== null && _this$_vars$k2 !== void 0 ? _this$_vars$k2 : false);
		}
		if (effects.statements) for (const stmt of effects.statements) applyStatementMutation(stmt, this._vars);
		if (effects.quests) for (const qa of effects.quests) {
			const qs = this.journal.applyAction(qa);
			this._emitTopic("story:quest", {
				action: qa,
				state: qs
			});
		}
		if (effects.camera && this.cameraDirector) {
			const cam = effects.camera;
			if (cam.trauma && cam.trauma > 0) this.cameraDirector.addTrauma(cam.trauma);
			if (cam.transition === "release") {
				var _cam$durationSec;
				this.cameraDirector.releaseToGameplay((_cam$durationSec = cam.durationSec) !== null && _cam$durationSec !== void 0 ? _cam$durationSec : this.defaultShotBlendSec, cam.easing);
			} else if (cam.shot) {
				if (cam.transition === "cut") this.cameraDirector.cutTo(cam.shot);
				else {
					var _cam$durationSec2;
					this.cameraDirector.blendTo(cam.shot, (_cam$durationSec2 = cam.durationSec) !== null && _cam$durationSec2 !== void 0 ? _cam$durationSec2 : this.defaultShotBlendSec, cam.easing);
				}
			}
		}
		if (effects.events) for (const ev of effects.events) this._emitTopic(ev.topic, ev.payload);
	}
	/** Start (or jump to) `nodeId` (`graph.startNode` by default). */
	start(nodeId = this.graph.startNode) {
		this._emitTopic("story:start", {
			graphId: this.graph.id,
			nodeId
		});
		return this._enterNode(nodeId, 0);
	}
	_enterNode(nodeId, hopDepth) {
		var _node$text;
		if (hopDepth > 128) throw new Error(`StoryRunner("${this.graph.id}"): exceeded 128 instant branch hops (possible cycle at "${nodeId}").`);
		if (!nodeId || nodeId === "END") return this._finishConversation(true, this.defaultShotBlendSec);
		const node = this._nodeMap.get(nodeId);
		if (!node) throw new Error(`StoryRunner("${this.graph.id}"): unknown node "${nodeId}".`);
		if (node.when && !this._evalCondition(node.when)) {
			var _node$next;
			return this._enterNode((_node$next = node.next) !== null && _node$next !== void 0 ? _node$next : "END", hopDepth + 1);
		}
		this._visited.add(node.id);
		this._history.push(node.id);
		this._applyEffects(node.effects);
		if (node.kind === "branch" || node.branches && node.branches.length > 0) {
			var _node$branches, _node$next2;
			for (const br of (_node$branches = node.branches) !== null && _node$branches !== void 0 ? _node$branches : []) if (this._evalCondition(br.when)) {
				this._applyEffects(br.effects);
				return this._enterNode(br.next, hopDepth + 1);
			}
			return this._enterNode((_node$next2 = node.next) !== null && _node$next2 !== void 0 ? _node$next2 : "END", hopDepth + 1);
		}
		if (node.kind === "end") {
			var _node$releaseCameraBl;
			return this._finishConversation(node.releaseCameraOnEnd !== false, (_node$releaseCameraBl = node.releaseCameraBlendSec) !== null && _node$releaseCameraBl !== void 0 ? _node$releaseCameraBl : this.defaultShotBlendSec);
		}
		this._currentNode = node;
		this._lineElapsedSec = 0;
		this._firedCues.clear();
		this._parsedLine = buildStoryLineTimeline((_node$text = node.text) !== null && _node$text !== void 0 ? _node$text : "", this._vars, {
			durationSec: node.durationSec,
			charsPerSec: this.defaultCharsPerSec
		});
		if (node.shot && this.cameraDirector) {
			if (node.shotTransition === "cut") this.cameraDirector.cutTo(node.shot);
			else {
				var _node$shotBlendSec;
				this.cameraDirector.blendTo(node.shot, (_node$shotBlendSec = node.shotBlendSec) !== null && _node$shotBlendSec !== void 0 ? _node$shotBlendSec : this.defaultShotBlendSec);
			}
		}
		this._processDueWordCues();
		const view = this.getView();
		this._emitTopic("story:node", {
			graphId: this.graph.id,
			view
		});
		return view;
	}
	_finishConversation(releaseCam, blendSec) {
		this._currentNode = null;
		this._parsedLine = null;
		this._lineElapsedSec = 0;
		this._firedCues.clear();
		if (releaseCam && this.cameraDirector && this.cameraDirector.isActive) this.cameraDirector.releaseToGameplay(blendSec);
		this._emitTopic("story:end", { graphId: this.graph.id });
		return null;
	}
	_processDueWordCues() {
		if (!this._currentNode || !this._parsedLine) return;
		const cues = this._parsedLine.wordCues;
		for (let i = 0; i < cues.length; i++) {
			if (this._firedCues.has(i)) continue;
			if (this._lineElapsedSec + 1e-6 >= cues[i].triggerSec) {
				this._firedCues.add(i);
				for (const fn of Array.from(this._cueListeners)) fn(cues[i], this._currentNode);
				this._emitTopic("story:cue", {
					nodeId: this._currentNode.id,
					cue: cues[i]
				});
			}
		}
	}
	/** Advance dialogue timeline by `deltaSec`, firing scheduled `@{word:cue}` events and updating `activeSubtitle`. */
	tick(deltaSec) {
		if (!this._currentNode || !this._parsedLine) return null;
		this._lineElapsedSec += Math.max(0, deltaSec);
		this._processDueWordCues();
		return this.getView();
	}
	/** Advance from a non-choice dialogue line to its `next` node (`throws` if player choices are pending). */
	advance() {
		var _this$_currentNode$ne;
		if (!this._currentNode) return null;
		if (this.getView().choices.length > 0) throw new Error(`StoryRunner.advance: node "${this._currentNode.id}" requires a player choice via choose(...).`);
		return this._enterNode((_this$_currentNode$ne = this._currentNode.next) !== null && _this$_currentNode$ne !== void 0 ? _this$_currentNode$ne : "END", 0);
	}
	/** Select a player dialogue option by choice `id` or visible choice `index`. */
	choose(choiceIdOrIndex) {
		var _this$_currentNode$ch;
		if (!this._currentNode) return null;
		const view = this.getView();
		const picked = typeof choiceIdOrIndex === "number" ? view.choices[choiceIdOrIndex] : view.choices.find((c) => c.id === choiceIdOrIndex);
		if (!picked) throw new Error(`StoryRunner.choose: choice "${String(choiceIdOrIndex)}" not found on node "${this._currentNode.id}".`);
		if (!picked.enabled) {
			var _picked$lockedReason;
			throw new Error(`StoryRunner.choose: choice "${picked.id}" is locked (${(_picked$lockedReason = picked.lockedReason) !== null && _picked$lockedReason !== void 0 ? _picked$lockedReason : "condition failed"}).`);
		}
		const rawSpec = ((_this$_currentNode$ch = this._currentNode.choices) !== null && _this$_currentNode$ch !== void 0 ? _this$_currentNode$ch : []).find((c, idx) => {
			var _c$id;
			return ((_c$id = c.id) !== null && _c$id !== void 0 ? _c$id : `${this._currentNode.id}_c${idx}`) === picked.id;
		});
		this._emitTopic("story:choice", {
			nodeId: this._currentNode.id,
			choice: picked
		});
		this._applyEffects(rawSpec === null || rawSpec === void 0 ? void 0 : rawSpec.effects);
		return this._enterNode(picked.next, 0);
	}
	/** Return the current UI-ready `StoryView` (`null` when no conversation is active). */
	getView() {
		var _node$choices, _node$portrait, _node$shot, _node$tags;
		const node = this._currentNode;
		const line = this._parsedLine;
		if (!node || !line) return null;
		const evaluatedChoices = [];
		const rawChoices = (_node$choices = node.choices) !== null && _node$choices !== void 0 ? _node$choices : [];
		for (let i = 0; i < rawChoices.length; i++) {
			var _c$id2;
			const c = rawChoices[i];
			const ok = this._evalCondition(c.when);
			if (!ok && c.hideWhenLocked) continue;
			evaluatedChoices.push({
				index: evaluatedChoices.length,
				id: (_c$id2 = c.id) !== null && _c$id2 !== void 0 ? _c$id2 : `${node.id}_c${i}`,
				text: interpolateStoryText(c.text, this._vars),
				next: c.next,
				enabled: ok,
				lockedReason: ok ? null : c.lockedReason ? interpolateStoryText(c.lockedReason, this._vars) : "Locked"
			});
		}
		let activeSubtitle = null;
		for (let i = 0; i < line.subtitleCues.length; i++) {
			const sc = line.subtitleCues[i];
			if (this._lineElapsedSec >= sc.startSec && this._lineElapsedSec <= sc.endSec) {
				activeSubtitle = sc;
				break;
			}
		}
		if (!activeSubtitle && line.subtitleCues.length > 0 && this._lineElapsedSec > line.durationSec) activeSubtitle = line.subtitleCues[line.subtitleCues.length - 1];
		return {
			nodeId: node.id,
			speaker: node.speaker ? interpolateStoryText(node.speaker, this._vars) : null,
			portrait: (_node$portrait = node.portrait) !== null && _node$portrait !== void 0 ? _node$portrait : null,
			text: line.cleanText,
			durationSec: line.durationSec,
			lineElapsedSec: this._lineElapsedSec,
			activeSubtitle,
			subtitleCues: line.subtitleCues,
			wordCues: line.wordCues,
			choices: evaluatedChoices,
			canAdvance: evaluatedChoices.length === 0,
			shot: (_node$shot = node.shot) !== null && _node$shot !== void 0 ? _node$shot : null,
			tags: (_node$tags = node.tags) !== null && _node$tags !== void 0 ? _node$tags : []
		};
	}
	captureSnapshot() {
		var _this$_currentNode$id2, _this$_currentNode2;
		return {
			graphId: this.graph.id,
			vars: { ...this._vars },
			currentNodeId: (_this$_currentNode$id2 = (_this$_currentNode2 = this._currentNode) === null || _this$_currentNode2 === void 0 ? void 0 : _this$_currentNode2.id) !== null && _this$_currentNode$id2 !== void 0 ? _this$_currentNode$id2 : null,
			lineElapsedSec: this._lineElapsedSec,
			firedWordCueIndices: Array.from(this._firedCues),
			visited: Array.from(this._visited),
			history: this._history.slice(),
			journal: this.journal.captureSnapshot()
		};
	}
	restoreSnapshot(snapshot) {
		var _this$graph$vars2;
		this._vars = {
			...(_this$graph$vars2 = this.graph.vars) !== null && _this$graph$vars2 !== void 0 ? _this$graph$vars2 : {},
			...snapshot.vars
		};
		this._visited.clear();
		for (const v of snapshot.visited) this._visited.add(v);
		this._history = snapshot.history.slice();
		this.journal.restoreSnapshot(snapshot.journal);
		this._firedCues.clear();
		for (const idx of snapshot.firedWordCueIndices) this._firedCues.add(idx);
		this._lineElapsedSec = snapshot.lineElapsedSec;
		if (snapshot.currentNodeId) {
			var _this$_nodeMap$get;
			const node = (_this$_nodeMap$get = this._nodeMap.get(snapshot.currentNodeId)) !== null && _this$_nodeMap$get !== void 0 ? _this$_nodeMap$get : null;
			this._currentNode = node;
			if (node) {
				var _node$text2;
				this._parsedLine = buildStoryLineTimeline((_node$text2 = node.text) !== null && _node$text2 !== void 0 ? _node$text2 : "", this._vars, {
					durationSec: node.durationSec,
					charsPerSec: this.defaultCharsPerSec
				});
				if (node.shot && this.cameraDirector) this.cameraDirector.cutTo(node.shot);
			} else this._parsedLine = null;
		} else {
			this._currentNode = null;
			this._parsedLine = null;
			if (this.cameraDirector && this.cameraDirector.isActive) this.cameraDirector.releaseToGameplay(0);
		}
		return this.getView();
	}
	destroy() {
		if (this._disposeStateAdapter) {
			this._disposeStateAdapter();
			this._disposeStateAdapter = null;
		}
		this._cueListeners.clear();
		this._eventListeners.clear();
	}
};
/** Create a CRC-32 verified `@holtjs/stage/save` codec for `StoryCheckpointArchive` persistence! */
function createStoryCheckpointCodec(gameId = "holt.story.checkpoints") {
	return defineSaveCodec({
		gameId,
		currentVersion: 1,
		validate: (data) => Boolean(data && typeof data === "object" && Array.isArray(data.checkpoints))
	});
}
var StoryCheckpointManager = class {
	constructor(options) {
		var _ref2, _options$scene2, _options$maxCheckpoin;
		_defineProperty(this, "runner", void 0);
		_defineProperty(this, "scene", void 0);
		_defineProperty(this, "maxCheckpoints", void 0);
		_defineProperty(this, "_trackedEntities", /* @__PURE__ */ new Map());
		_defineProperty(this, "_checkpoints", /* @__PURE__ */ new Map());
		_defineProperty(this, "_order", []);
		_defineProperty(this, "_codec", createStoryCheckpointCodec());
		this.runner = options.runner;
		this.scene = (_ref2 = (_options$scene2 = options.scene) !== null && _options$scene2 !== void 0 ? _options$scene2 : options.runner.scene) !== null && _ref2 !== void 0 ? _ref2 : null;
		this.maxCheckpoints = Math.max(1, (_options$maxCheckpoin = options.maxCheckpoints) !== null && _options$maxCheckpoin !== void 0 ? _options$maxCheckpoin : 32);
	}
	/** Register a 3D/2D `Entity` under a stable `key` so its TRS transform & `isActive` flag rollback with checkpoints! */
	trackEntity(key, entity) {
		this._trackedEntities.set(key, entity);
		return this;
	}
	untrackEntity(key) {
		return this._trackedEntities.delete(key);
	}
	/** Capture a named checkpoint (`id`) storing story flags, dialogue cursor, quests, tracked entities, and scene state adapters. */
	captureCheckpoint(id, label = id, nowMs = Date.now()) {
		var _this$scene2;
		const entities = {};
		for (const [key, ent] of this._trackedEntities.entries()) {
			if (ent.isDestroyed) continue;
			const p = ent.transform.position;
			const q = ent.transform.rotationQuaternion;
			const s = ent.transform.scale;
			entities[key] = {
				position: [
					p[0],
					p[1],
					p[2]
				],
				rotationQuaternion: [
					q[0],
					q[1],
					q[2],
					q[3]
				],
				scale: [
					s[0],
					s[1],
					s[2]
				],
				isActive: ent.isActive
			};
		}
		const sceneExtensions = this.scene ? this.scene.captureExtensionStates() : {};
		delete sceneExtensions[`story:${this.runner.graph.id}`];
		const cp = {
			id,
			label,
			createdAtMs: nowMs,
			story: this.runner.captureSnapshot(),
			entities,
			sceneExtensions
		};
		if (!this._checkpoints.has(id)) {
			this._order.push(id);
			while (this._order.length > this.maxCheckpoints) {
				const oldest = this._order.shift();
				this._checkpoints.delete(oldest);
			}
		}
		this._checkpoints.set(id, cp);
		(_this$scene2 = this.scene) === null || _this$scene2 === void 0 || _this$scene2.emitEvent("story:checkpoint:captured", {
			id,
			label
		});
		return cp;
	}
	/** Deterministically rewind story variables, dialogue node, quest progress, and 3D `Entity` transforms to checkpoint `id`! */
	rollbackToCheckpoint(id) {
		var _this$scene3;
		const cp = this._checkpoints.get(id);
		if (!cp) throw new Error(`StoryCheckpointManager.rollbackToCheckpoint: unknown checkpoint "${id}".`);
		for (const [key, snap] of Object.entries(cp.entities)) {
			const ent = this._trackedEntities.get(key);
			if (!ent || ent.isDestroyed) continue;
			ent.isActive = snap.isActive;
			ent.transform.setPosition(snap.position[0], snap.position[1], snap.position[2]);
			ent.transform.setRotationQuaternion(snap.rotationQuaternion[0], snap.rotationQuaternion[1], snap.rotationQuaternion[2], snap.rotationQuaternion[3]);
			ent.transform.setScale(snap.scale[0], snap.scale[1], snap.scale[2]);
		}
		if (this.scene) {
			this.scene.restoreExtensionStates(cp.sceneExtensions);
			this.scene.updateWorldMatrices();
		}
		const view = this.runner.restoreSnapshot(cp.story);
		(_this$scene3 = this.scene) === null || _this$scene3 === void 0 || _this$scene3.emitEvent("story:checkpoint:restored", {
			id,
			label: cp.label,
			view
		});
		return view;
	}
	hasCheckpoint(id) {
		return this._checkpoints.has(id);
	}
	getCheckpoint(id) {
		return this._checkpoints.get(id);
	}
	listCheckpoints() {
		return this._order.map((id) => this._checkpoints.get(id)).filter(Boolean);
	}
	deleteCheckpoint(id) {
		const idx = this._order.indexOf(id);
		if (idx >= 0) this._order.splice(idx, 1);
		return this._checkpoints.delete(id);
	}
	/** Serialize all checkpoints into a CRC-32 verified `.dl` save envelope string (`@holtjs/stage/save`). */
	exportSaveText() {
		return this._codec.encode({ checkpoints: this.listCheckpoints() });
	}
	/** Load checkpoints from a CRC-32 verified `.dl` save envelope string. */
	importSaveText(saveText) {
		const decoded = this._codec.decode(saveText);
		if (!decoded.ok) throw new Error(`StoryCheckpointManager.importSaveText failed (${decoded.code}): ${decoded.message}`);
		this._checkpoints.clear();
		this._order.length = 0;
		for (const cp of decoded.data.checkpoints) {
			this._checkpoints.set(cp.id, cp);
			this._order.push(cp.id);
		}
		return this.listCheckpoints();
	}
};
export { QuestJournal, StoryCheckpointManager, StoryRunner, buildStoryLineTimeline, createStoryCheckpointCodec, defineStoryGraph, evaluateStoryCondition, formatStoryDataSheet, interpolateStoryText, parseStoryDataSheet };
