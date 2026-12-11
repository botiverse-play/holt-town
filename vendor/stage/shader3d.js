import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/shader3d.ts
/** A source the shared form cannot express, or a mistake in it. `line` is the 1-based line of the source. */
var SharedShaderError3D = class extends Error {
	constructor(message, line, source) {
		const text = source.split("\n")[line - 1];
		super(`shared shader, line ${line}: ${message}${text !== void 0 ? `\n  ${line} | ${text.trim()}` : ""}`);
		_defineProperty(this, "line", void 0);
		this.name = "SharedShaderError3D";
		this.line = line;
	}
};
const isGroup = (n, open) => !!n && "items" in n && (!open || n.open.t === open);
const isTok = (n, text) => !!n && !("items" in n) && (text === void 0 || n.t === text);
const mk = (t, ws = "") => ({
	t,
	k: "o",
	ws,
	line: 0
});
const TOKEN_RE = /0[xX][0-9a-fA-F]+[uU]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[fFuU]?|[A-Za-z_]\w*|<<=|>>=|\+\+|--|[-+*/%&|^]=|[=!<>]=|&&|\|\||\^\^|<<|>>|[\s\S]/y;
function tokenize(source, fail) {
	const out = [];
	let i = 0;
	let line = 1;
	let ws = "";
	while (i < source.length) {
		const c = source[i];
		if (c === "\n") {
			ws += c;
			line++;
			i++;
		} else if (c === " " || c === "	" || c === "\r") {
			ws += c === "\r" ? "" : c;
			i++;
		} else if (c === "/" && source[i + 1] === "/") while (i < source.length && source[i] !== "\n") i++;
		else if (c === "/" && source[i + 1] === "*") {
			const end = source.indexOf("*/", i + 2);
			const stop = end < 0 ? source.length : end + 2;
			for (; i < stop; i++) if (source[i] === "\n") {
				ws += "\n";
				line++;
			}
		} else if (c === "#") fail("preprocessor lines (`#define`, `#if`, ...) are not part of the shared form: use a `const` or a function", line);
		else {
			TOKEN_RE.lastIndex = i;
			const t = TOKEN_RE.exec(source)[0];
			const k = /^[A-Za-z_]/.test(t) ? "i" : /^[\d.]/.test(t) && t !== "." ? "n" : "o";
			out.push({
				t,
				k,
				ws,
				line
			});
			ws = "";
			i += t.length;
		}
	}
	return out;
}
const CLOSERS = {
	"(": ")",
	"[": "]",
	"{": "}"
};
/** Nest the tokens from `pos.i` into groups until `close` (or the end, when `close` is empty). */
function nest(toks, pos, close, opener, fail) {
	const items = [];
	while (pos.i < toks.length) {
		const t = toks[pos.i];
		if (t.t === close) return items;
		pos.i++;
		if (CLOSERS[t.t]) {
			const inner = nest(toks, pos, CLOSERS[t.t], t, fail);
			const closeTok = toks[pos.i++];
			if (!closeTok) fail(`\`${t.t}\` is never closed`, t.line);
			items.push({
				open: t,
				items: inner,
				close: closeTok
			});
		} else if (t.t === ")" || t.t === "]" || t.t === "}") {
			if (opener) fail(`\`${opener.t}\` is never closed`, opener.line);
			fail(`unexpected \`${t.t}\``, t.line);
		} else items.push(t);
	}
	if (close) fail(`\`${opener.t}\` is never closed`, opener.line);
	return items;
}
function flatten(nodes, out = []) {
	for (const n of nodes) if (isGroup(n)) {
		out.push(n.open);
		flatten(n.items, out);
		out.push(n.close);
	} else out.push(n);
	return out;
}
function split(nodes, sep) {
	const parts = [[]];
	for (const n of nodes) if (isTok(n, sep)) parts.push([]);
	else parts[parts.length - 1].push(n);
	return parts;
}
const lineOf = (n, fallback = 1) => n ? (isGroup(n) ? n.open.line : n.line) || fallback : fallback;
const WGSL_TYPES = {
	float: "f32",
	int: "i32",
	uint: "u32",
	bool: "bool",
	vec2: "vec2f",
	vec3: "vec3f",
	vec4: "vec4f",
	ivec2: "vec2i",
	ivec3: "vec3i",
	ivec4: "vec4i",
	uvec2: "vec2u",
	uvec3: "vec3u",
	uvec4: "vec4u",
	bvec2: "vec2<bool>",
	bvec3: "vec3<bool>",
	bvec4: "vec4<bool>",
	mat2: "mat2x2f",
	mat3: "mat3x3f",
	mat4: "mat4x4f"
};
const UNIFORM_SIZES = {
	float: 1,
	vec2: 2,
	vec3: 3,
	vec4: 4
};
/** Built-in functions WGSL spells differently. */
const WGSL_FUNCTIONS = {
	inversesqrt: "inverseSqrt",
	faceforward: "faceForward",
	dFdx: "dpdx"
};
/** GLSL functions with no counterpart that a translation by text can give. */
const UNSUPPORTED_FUNCTIONS = {
	inverse: "WGSL has no matrix inverse",
	lessThan: "compare the components one by one",
	lessThanEqual: "compare the components one by one",
	greaterThan: "compare the components one by one",
	greaterThanEqual: "compare the components one by one",
	equal: "compare the components one by one",
	notEqual: "compare the components one by one",
	not: "use `!` on each component",
	texelFetch: "use `texture(name, uv)`",
	textureSize: "pass the size as a uniform",
	textureGrad: "use `texture` or `textureLod`",
	matrixCompMult: "multiply the columns one by one",
	outerProduct: "build the matrix from its columns",
	modf: "use `floor` and `fract`",
	floatBitsToInt: "bit casts are not part of the shared form",
	intBitsToFloat: "bit casts are not part of the shared form"
};
/** Words that cannot start a statement or declaration here, with what to do instead. */
const UNSUPPORTED_WORDS = {
	struct: "structs are not part of the shared form: pass the fields as separate values",
	switch: "`switch` is not part of the shared form: use `if` / `else`",
	do: "`do` loops are not part of the shared form: use `while` or `for`",
	precision: "remove the `precision` line: the precision is set for you",
	layout: "`layout` is not part of the shared form",
	in: "inputs are the parameters of the entry function, not `in` globals",
	out: "the output is the value the entry function returns, not an `out` global",
	inout: "`inout` parameters are not part of the shared form: return the value",
	varying: "inputs are the parameters of the entry function",
	attribute: "the vertex stage is not part of the shared form",
	highp: "remove the precision qualifier",
	mediump: "remove the precision qualifier",
	lowp: "remove the precision qualifier"
};
const WGSL_RESERVED = new Set("alias array atomic bitcast const_assert continuing default diagnostic enable fallthrough fn let loop override ptr requires var NULL Self abstract active alignas alignof as asm async auto await become cast catch class common compile concept consteval constexpr crate debugger decltype delete demote enum explicit export extends extern external filter final finally friend from get goto impl implements import inline interface macro match meta mod module move mut mutable namespace new nil noexcept null nullptr of operator package partition pass patch precise premerge priv protected pub public readonly ref regardless register require resource restrict self set shared sizeof smooth static std super target template this throw trait try type typedef typeof union unless use using virtual volatile wgsl where with yield select atan2 dpdx dpdy f32 i32 u32 f16 vec2f vec3f vec4f saturate textureSample textureSampleLevel".split(" "));
const ASSIGN_OPS = /* @__PURE__ */ new Set([
	"=",
	"+=",
	"-=",
	"*=",
	"/=",
	"%=",
	"&=",
	"|=",
	"^=",
	"<<=",
	">>="
]);
const SWIZZLE_RE = /^(?:[xyzw]{2,4}|[rgba]{2,4})$/;
function rename(env, name, wgsl) {
	if (env.globals.has(name)) return name + "_u";
	if (env.builtins.has(name)) return name + "_b";
	return wgsl && WGSL_RESERVED.has(name) ? name + "_r" : name;
}
/** An expression (or a comma-separated list of them) as WGSL tokens. */
const COMPARE_OPS = /* @__PURE__ */ new Set([
	"<",
	">",
	"<=",
	">=",
	"==",
	"!=",
	"&&",
	"||",
	"^^",
	"!"
]);
const SCALAR_RESULT = /* @__PURE__ */ new Set([
	"length",
	"dot",
	"distance",
	"determinant"
]);
const BROADCAST_ARGS = {
	clamp: 3,
	min: 2,
	max: 2,
	pow: 2,
	step: 2,
	smoothstep: 3,
	mix: 2
};
const sizeOf = (type) => {
	var _exec$, _exec;
	return Number((_exec$ = (_exec = /\d$/.exec(type)) === null || _exec === void 0 ? void 0 : _exec[0]) !== null && _exec$ !== void 0 ? _exec$ : 1);
};
const scalarOf = (type) => type[0] === "i" ? "int" : type[0] === "u" ? "uint" : type[0] === "b" ? "bool" : "float";
const vectorOf = (scalar, n) => n === 1 ? scalar : (scalar === "float" ? "vec" : scalar[0] + "vec") + n;
function wider(a, b) {
	if (a === null) return b;
	const ma = a.startsWith("mat");
	if (ma !== b.startsWith("mat")) return (ma ? sizeOf(b) : sizeOf(a)) > 1 ? ma ? b : a : ma ? a : b;
	if (sizeOf(a) !== sizeOf(b)) return sizeOf(a) > sizeOf(b) ? a : b;
	return a === "float" ? a : b;
}
/** The GLSL type of an expression, or `null` when the declarations do not tell. */
function typeOf(env, nodes) {
	const q = nodes.findIndex((n) => isTok(n, "?"));
	if (q >= 0) {
		const colon = nodes.findIndex((n, i) => i > q && isTok(n, ":"));
		return colon < 0 ? null : typeOf(env, nodes.slice(q + 1, colon));
	}
	if (nodes.some((n) => isTok(n) && COMPARE_OPS.has(n.t))) return "bool";
	let best = null;
	for (let i = 0; i < nodes.length; i++) {
		const n = nodes[i];
		let type = null;
		if (isGroup(n)) type = n.open.t === "(" ? typeOf(env, n.items) : null;
		else if (n.k === "n") type = /^0[xX]/.test(n.t) ? "int" : /[.eEfF]/.test(n.t) ? "float" : /[uU]$/.test(n.t) ? "uint" : "int";
		else if (n.k === "i") {
			const call = nodes[i + 1];
			if (n.t === "true" || n.t === "false") type = "bool";
			else if (isGroup(call, "(")) {
				i++;
				if (WGSL_TYPES[n.t]) type = n.t;
				else if (env.returns.has(n.t)) type = env.returns.get(n.t);
				else if (SCALAR_RESULT.has(n.t)) type = "float";
				else if (n.t === "cross") type = "vec3";
				else if (n.t === "texture" || n.t === "textureLod") type = "vec4";
				else for (const arg of call.items.length ? split(call.items, ",") : []) {
					const t = typeOf(env, arg);
					if (t === null) return null;
					type = wider(type, t);
				}
			} else {
				var _get;
				for (let k = env.types.length - 1; k >= 0 && type === null; k--) type = (_get = env.types[k].get(n.t)) !== null && _get !== void 0 ? _get : null;
			}
		} else continue;
		for (;;) {
			const after = nodes[i + 1];
			if (isTok(after, ".") && isTok(nodes[i + 2])) {
				if (type !== null) type = vectorOf(scalarOf(type), nodes[i + 2].t.length);
				i += 2;
			} else if (isGroup(after, "[")) {
				if (type !== null) type = type.startsWith("mat") ? vectorOf("float", sizeOf(type)) : scalarOf(type);
				i++;
			} else break;
		}
		if (type === null) return null;
		best = wider(best, type);
	}
	return best;
}
/** An expression (or a comma-separated list of them) inside brackets, as WGSL tokens. */
function wgslExpr(env, nodes) {
	const out = [];
	split(nodes, ",").forEach((part, n) => {
		if (n > 0) out.push(mk(","));
		out.push(...wgslValue(env, part));
	});
	return out;
}
/** One expression that is a value: WGSL has no assignment inside an expression. */
function wgslValue(env, nodes) {
	const assign = nodes.find((n) => isTok(n) && ASSIGN_OPS.has(n.t));
	if (assign) env.fail(`\`${assign.t}\` inside an expression is not part of the shared form: an assignment is a statement of its own`, assign.line);
	return wgslTernary(env, nodes);
}
/** `target = value` (one assignment) or a value. */
function wgslAssign(env, nodes) {
	const at = nodes.findIndex((n) => isTok(n) && ASSIGN_OPS.has(n.t));
	if (at < 0) return wgslTernary(env, nodes);
	return [
		...wgslFlat(env, nodes.slice(0, at)),
		nodes[at],
		...wgslValue(env, nodes.slice(at + 1))
	];
}
/** `c ? a : b` becomes `select(b, a, c)`. Both sides are evaluated, which is the same thing as long as they are plain values. */
function wgslTernary(env, nodes) {
	const q = nodes.findIndex((n) => isTok(n, "?"));
	if (q < 0) return wgslFlat(env, nodes);
	let depth = 0;
	let colon = -1;
	for (let i = q + 1; i < nodes.length; i++) {
		const n = nodes[i];
		if (isTok(n, "?")) depth++;
		else if (isTok(n, ":")) {
			if (depth === 0) {
				colon = i;
				break;
			}
			depth--;
		}
	}
	if (colon < 0) env.fail("`?` without `:`", lineOf(nodes[q]));
	const first = flatten(nodes)[0];
	return [
		mk("select(", first && first.ws ? " " : ""),
		...wgslTernary(env, nodes.slice(colon + 1)),
		mk(","),
		...wgslTernary(env, nodes.slice(q + 1, colon)),
		mk(","),
		...wgslFlat(env, nodes.slice(0, q)),
		mk(")")
	];
}
function wgslFlat(env, nodes) {
	const out = [];
	for (let i = 0; i < nodes.length; i++) {
		const n = nodes[i];
		const prev = nodes[i - 1];
		const next = nodes[i + 1];
		if (isGroup(n)) {
			if (n.open.t === "{") env.fail("unexpected `{`", n.open.line);
			out.push(n.open, ...wgslExpr(env, n.items), n.close);
			continue;
		}
		if (n.t === "++" || n.t === "--") {
			if (!(isGroup(prev) || isTok(prev) && prev.k === "i") || next !== void 0) env.fail(`\`${n.t}\` is only supported as a statement of its own (\`i${n.t};\`)`, n.line);
		}
		if (n.k === "i" && isTok(prev, ".") && /^[stpq]{1,4}$/.test(n.t)) env.fail(`WGSL has no \`.${n.t}\` components: write \`.${n.t.replace(/[stpq]/g, (c) => "xyzw"["stpq".indexOf(c)])}\``, n.line);
		if (n.k !== "i" || isTok(prev, ".")) {
			out.push(n);
			continue;
		}
		const name = n.t;
		if (UNSUPPORTED_WORDS[name]) env.fail(UNSUPPORTED_WORDS[name], n.line);
		const pushArgs = (group, wrap) => {
			out.push(group.open);
			(group.items.length ? split(group.items, ",") : []).forEach((arg, a) => {
				if (a > 0) out.push(mk(","));
				const conversion = wrap(typeOf(env, arg), a);
				if (conversion) out.push(mk(conversion + "("), ...wgslValue(env, arg), mk(")"));
				else out.push(...wgslValue(env, arg));
			});
			out.push(group.close);
			i++;
		};
		if (WGSL_TYPES[name]) {
			out.push({
				...n,
				t: WGSL_TYPES[name]
			});
			if (isGroup(next, "(") && scalarOf(name) === "float" && sizeOf(name) > 1) {
				const count = next.items.length ? split(next.items, ",").length : 0;
				if (name.startsWith("mat") && count === 1 && typeOf(env, next.items) !== null && sizeOf(typeOf(env, next.items)) === 1) env.fail(`WGSL cannot build a \`${name}\` from one number: write its columns`, n.line);
				pushArgs(next, (type) => type === null || scalarOf(type) === "float" ? null : WGSL_TYPES[vectorOf("float", sizeOf(type))]);
			}
			continue;
		}
		if (env.samplers.has(name)) env.fail(`the sampler \`${name}\` can only be the first argument of \`texture\` or \`textureLod\``, n.line);
		if (!isGroup(next, "(") || env.globals.has(name)) {
			out.push({
				...n,
				t: rename(env, name, true)
			});
			continue;
		}
		const args = next.items.length ? split(next.items, ",") : [];
		if (UNSUPPORTED_FUNCTIONS[name]) env.fail(`\`${name}\` is not part of the shared form: ${UNSUPPORTED_FUNCTIONS[name]}`, n.line);
		if (name === "texture" || name === "textureLod") {
			var _args$;
			const sampler = ((_args$ = args[0]) === null || _args$ === void 0 ? void 0 : _args$.length) === 1 && isTok(args[0][0]) ? env.samplers.get(args[0][0].t) : void 0;
			if (sampler === void 0 || args.length !== (name === "texture" ? 2 : 3)) env.fail(`\`${name}\` takes a declared \`uniform sampler2D\` name, a vec2${name === "texture" ? "" : " and a level"}`, n.line);
			out.push({
				...n,
				t: name === "texture" ? "textureSample" : "textureSampleLevel"
			}, next.open, mk(`tex${sampler}, texSamp`));
			for (let a = 1; a < args.length; a++) out.push(mk(","), ...wgslValue(env, args[a]));
			out.push(next.close);
			i++;
		} else if (name === "mod" && args.length === 2) {
			const a = wgslValue(env, args[0]);
			const b = wgslValue(env, args[1]);
			const strip = (list) => list.map((tok) => ({
				...tok,
				ws: tok.ws.replace(/\n/g, "")
			}));
			out.push(mk("((", n.ws), ...a, mk(") - ("), ...b, mk(") * floor(("), ...strip(a), mk(") / ("), ...strip(b), mk(")))"));
			i++;
		} else if (name === "dFdy") {
			out.push(mk("(-dpdy", n.ws), next.open, ...wgslExpr(env, next.items), next.close, mk(")"));
			i++;
		} else if (name === "atan" && args.length === 2) out.push({
			...n,
			t: "atan2"
		});
		else if (BROADCAST_ARGS[name] !== void 0) {
			const types = args.map((arg) => typeOf(env, arg));
			const widest = types.every((t) => t !== null) ? types.reduce((acc, t) => wider(acc, t), null) : null;
			out.push(n);
			pushArgs(next, (type, a) => widest !== null && sizeOf(widest) > 1 && type !== null && sizeOf(type) === 1 && a < BROADCAST_ARGS[name] ? WGSL_TYPES[widest] : null);
		} else {
			var _WGSL_FUNCTIONS$name;
			out.push({
				...n,
				t: (_WGSL_FUNCTIONS$name = WGSL_FUNCTIONS[name]) !== null && _WGSL_FUNCTIONS$name !== void 0 ? _WGSL_FUNCTIONS$name : rename(env, name, true)
			});
		}
	}
	return out;
}
const isTypeTok = (n) => isTok(n) && n.k === "i" && WGSL_TYPES[n.t] !== void 0;
/** `float a = 1.0, b;` as `var a: f32 = 1.0; var b: f32;`. */
function wgslDeclaration(env, part, out) {
	const isConst = isTok(part[0], "const");
	const lead = part[0];
	const type = part[isConst ? 1 : 0];
	if (!isTypeTok(type)) env.fail("expected a type after `const`", lead.line);
	split(part.slice(isConst ? 2 : 1), ",").forEach((piece, n) => {
		const name = piece[0];
		if (!isTok(name) || name.k !== "i") env.fail("expected a variable name", lineOf(name, lead.line));
		if (isGroup(piece[1], "[")) env.fail("arrays are not part of the shared form", name.line);
		const hasInit = isTok(piece[1], "=");
		if (piece.length > 1 && !hasInit) env.fail(`expected \`=\` or \`;\` after \`${name.t}\``, name.line);
		if (isConst && !hasInit) env.fail("a `const` needs a value", name.line);
		if (n > 0) out.push(mk(";"));
		const init = hasInit ? wgslValue(env, piece.slice(2)) : [];
		env.types[env.types.length - 1].set(name.t, type.t);
		out.push(mk(isConst ? "let" : "var", n === 0 ? lead.ws : " "), {
			...name,
			t: rename(env, name.t, true),
			ws: " "
		}, mk(":"), mk(WGSL_TYPES[type.t], " "));
		if (hasInit) out.push(mk("=", " "), ...init);
	});
}
function wgslSimple(env, part, semi, out, inFor = false) {
	const first = part[0];
	if (first === void 0) {
		if (semi) out.push(semi);
		return;
	}
	if (isTok(first) && UNSUPPORTED_WORDS[first.t]) env.fail(UNSUPPORTED_WORDS[first.t], first.line);
	if (isTok(first, "return")) out.push(first, ...wgslExpr(env, part.slice(1)));
	else if (isTok(first, "const") || isTypeTok(first) && isTok(part[1]) && part[1].k === "i") wgslDeclaration(env, part, out);
	else {
		const at = part.findIndex((n) => isTok(n) && ASSIGN_OPS.has(n.t));
		const swizzle = at >= 2 && isTok(part[at - 2], ".") && isTok(part[at - 1]) ? part[at - 1] : null;
		if (swizzle && SWIZZLE_RE.test(swizzle.t)) {
			var _base$0$ws, _base$;
			if (inFor) env.fail("assigning to several components at once is not supported inside the header of a `for`", swizzle.line);
			const op = part[at].t;
			const base = wgslFlat(env, part.slice(0, at - 2));
			const bare = base.map((tok, n) => ({
				...tok,
				ws: n === 0 ? "" : tok.ws.replace(/\n/g, "")
			}));
			const value = wgslValue(env, part.slice(at + 1));
			out.push(mk("{ let stage_sw =", (_base$0$ws = (_base$ = base[0]) === null || _base$ === void 0 ? void 0 : _base$.ws) !== null && _base$0$ws !== void 0 ? _base$0$ws : ""));
			if (op === "=") out.push(...value);
			else out.push(mk(" "), ...bare, mk("." + swizzle.t + " " + op.slice(0, -1) + " ("), ...value, mk(")"));
			out.push(mk(";"));
			for (let c = 0; c < swizzle.t.length; c++) out.push(mk(" "), ...bare, mk(`.${swizzle.t[c]} = stage_sw.${"xyzw"[c]};`));
			out.push(mk(" }"));
			return;
		}
		const comma = part.find((x) => isTok(x, ","));
		if (comma) env.fail("the comma operator is not part of the shared form: write one statement per step", comma.line);
		out.push(...wgslAssign(env, part));
	}
	if (semi) out.push(semi);
}
/** One statement from `items[i]`; returns the index after it. */
function wgslStatement(env, items, i, out) {
	const before = out.length;
	const next = wgslStatementInner(env, items, i, out);
	const breaks = (toks) => toks.reduce((sum, tok) => sum + tok.ws.split("\n").length - 1 + (tok.t.split("\n").length - 1), 0);
	const missing = breaks(flatten(items.slice(i, next))) - breaks(out.slice(before));
	if (missing > 0) out.push(mk("", "\n".repeat(missing)));
	return next;
}
function wgslStatementInner(env, items, i, out) {
	const n = items[i];
	if (isGroup(n, "{")) {
		out.push(n.open);
		env.types.push(/* @__PURE__ */ new Map());
		wgslBlock(env, n.items, out);
		env.types.pop();
		out.push(n.close);
		return i + 1;
	}
	if (isTok(n) && (n.t === "if" || n.t === "while" || n.t === "for")) {
		const head = items[i + 1];
		if (!isGroup(head, "(")) env.fail(`expected \`(\` after \`${n.t}\``, n.line);
		const g = head;
		env.types.push(/* @__PURE__ */ new Map());
		out.push(n, g.open);
		if (n.t === "for") {
			const parts = split(g.items, ";");
			if (parts.length !== 3) env.fail("a `for` needs `(start; condition; step)`", n.line);
			wgslSimple(env, parts[0], null, out, true);
			out.push(mk(";"), ...wgslExpr(env, parts[1]), mk(";"));
			wgslSimple(env, parts[2], null, out, true);
		} else out.push(...wgslExpr(env, g.items));
		out.push(g.close);
		let next = wgslBraced(env, items, i + 2, out, n);
		if (n.t === "if" && isTok(items[next], "else")) {
			out.push(items[next]);
			next = isTok(items[next + 1], "if") ? wgslStatement(env, items, next + 1, out) : wgslBraced(env, items, next + 1, out, n);
		}
		env.types.pop();
		return next;
	}
	let end = i;
	while (end < items.length && !isTok(items[end], ";")) end++;
	if (end >= items.length) env.fail("missing `;`", lineOf(items[items.length - 1], lineOf(n)));
	wgslSimple(env, items.slice(i, end), items[end], out);
	return end + 1;
}
/** WGSL wants braces around the body of `if`, `else`, `for` and `while`. */
function wgslBraced(env, items, i, out, owner) {
	if (items[i] === void 0) env.fail(`\`${owner.t}\` without a body`, owner.line);
	if (isGroup(items[i], "{")) return wgslStatement(env, items, i, out);
	out.push(mk(" {"));
	const next = wgslStatement(env, items, i, out);
	out.push(mk(" }"));
	return next;
}
function wgslBlock(env, items, out) {
	let i = 0;
	while (i < items.length) i = wgslStatement(env, items, i, out);
}
function wgslFunction(env, fn, out) {
	const body = flatten(fn.body.items);
	const copies = [];
	out.push(mk("@diagnostic(off, derivative_uniformity) fn", fn.ret.ws), {
		...fn.name,
		t: rename(env, fn.name.t, true),
		ws: " "
	}, fn.header.open);
	fn.params.forEach((p, n) => {
		const name = rename(env, p.name.t, true);
		const assigned = body.some((tok, k) => {
			var _body, _body$after, _body$after$t, _body$after2;
			if (tok.t !== p.name.t || ((_body = body[k - 1]) === null || _body === void 0 ? void 0 : _body.t) === ".") return false;
			let after = k + 1;
			while (((_body$after = body[after]) === null || _body$after === void 0 ? void 0 : _body$after.t) === ".") after += 2;
			const follow = (_body$after$t = (_body$after2 = body[after]) === null || _body$after2 === void 0 ? void 0 : _body$after2.t) !== null && _body$after$t !== void 0 ? _body$after$t : "";
			return ASSIGN_OPS.has(follow) || follow === "++" || follow === "--";
		});
		if (assigned) copies.push(` var ${name} = ${name}_p;`);
		out.push(mk((n > 0 ? ", " : "") + name + (assigned ? "_p" : "") + ": " + WGSL_TYPES[p.type.t], n === 0 ? "" : p.type.ws.replace(/[^\n]/g, "")));
	});
	out.push(fn.header.close);
	if (fn.ret.t !== "void") out.push(mk(" -> " + WGSL_TYPES[fn.ret.t]));
	out.push(fn.body.open, mk(copies.join("")));
	env.types.push(new Map(fn.params.map((p) => [p.name.t, p.type.t])));
	wgslBlock(env, fn.body.items, out);
	env.types.pop();
	out.push(fn.body.close);
}
const WGSL_LINE_MARKER_3D = "//#line 1";
const join = (toks) => {
	let text = "";
	for (const tok of toks) {
		const glue = tok.ws === "" && /\w$/.test(text) && /^\w/.test(tok.t) ? " " : "";
		text += tok.ws + glue + tok.t;
	}
	return text;
};
const SURFACE_TARGET = {
	kind: "surface",
	entry: "surface",
	entryReturn: "vec4",
	entryParams: [
		"vec2",
		"vec3",
		"vec3",
		"vec3"
	],
	slots: 9,
	maxTextures: 5,
	builtins: [
		"time",
		"resolution",
		"cameraPosition"
	]
};
const POST_TARGET = {
	kind: "post",
	entry: "effect",
	entryReturn: "vec3",
	entryParams: ["vec2"],
	slots: 4,
	maxTextures: 0,
	builtins: [
		"time",
		"resolution",
		"cameraPosition",
		"sceneColor",
		"sceneDistance",
		"cameraRay"
	]
};
function translate(source, target) {
	const fail = (message, line) => {
		throw new SharedShaderError3D(message, line, source);
	};
	if (typeof source !== "string") throw new TypeError("shared shader: the source must be a string");
	const toks = tokenize(source, fail);
	const nodes = nest(toks, { i: 0 }, "", null, fail);
	const items = [];
	const env = {
		fail,
		globals: /* @__PURE__ */ new Set(),
		builtins: new Set(target.builtins),
		samplers: /* @__PURE__ */ new Map(),
		types: [/* @__PURE__ */ new Map([
			["time", "float"],
			["resolution", "vec2"],
			["cameraPosition", "vec3"]
		])],
		returns: /* @__PURE__ */ new Map([
			["sceneColor", "vec3"],
			["sceneDistance", "float"],
			["cameraRay", "vec3"]
		])
	};
	const uniforms = [];
	const used = new Array(target.slots).fill(0);
	const declare = (name) => {
		if (name.k !== "i" || WGSL_TYPES[name.t]) fail(`\`${name.t}\` cannot be a name`, name.line);
		if (env.globals.has(name.t) || env.samplers.has(name.t)) fail(`\`${name.t}\` is declared twice`, name.line);
		env.globals.add(name.t);
	};
	for (let i = 0; i < nodes.length;) {
		const n = nodes[i];
		if (isGroup(n)) fail(`unexpected \`${n.open.t}\``, n.open.line);
		const first = n;
		if (first.t === "uniform") {
			const [type, name, semi] = [
				nodes[i + 1],
				nodes[i + 2],
				nodes[i + 3]
			];
			if (!isTok(type) || !isTok(name) || name.k !== "i" || !isTok(semi, ";")) fail("a uniform is written `uniform <type> <name>;`", first.line);
			const typeTok = type;
			const nameTok = name;
			if (typeTok.t === "sampler2D") {
				if (env.samplers.size >= target.maxTextures) fail(target.maxTextures === 0 ? "a full-screen pass has no texture slots: read the picture with `sceneColor(uv)`" : `a surface has ${target.maxTextures} texture slots`, first.line);
				if (env.globals.has(nameTok.t) || env.samplers.has(nameTok.t)) fail(`\`${nameTok.t}\` is declared twice`, nameTok.line);
				env.samplers.set(nameTok.t, env.samplers.size);
			} else {
				const size = UNIFORM_SIZES[typeTok.t];
				if (!size) fail(`a uniform is a float, vec2, vec3, vec4 or sampler2D, not \`${typeTok.t}\``, typeTok.line);
				declare(nameTok);
				env.types[0].set(nameTok.t, typeTok.t);
				const slot = used.findIndex((u) => u + size <= 4);
				if (slot < 0) fail(`no room left for \`${nameTok.t}\`: the uniforms of a ${target.kind === "surface" ? "surface" : "pass"} hold ${target.slots * 4} floats`, nameTok.line);
				uniforms.push({
					name: nameTok.t,
					type: typeTok.t,
					slot,
					first: used[slot],
					size
				});
				used[slot] += size;
			}
			items.push({
				kind: "uniform",
				toks: [
					first,
					typeTok,
					nameTok,
					semi
				]
			});
			i += 4;
		} else if (first.t === "const") {
			const [type, name, eq] = [
				nodes[i + 1],
				nodes[i + 2],
				nodes[i + 3]
			];
			if (!isTypeTok(type) || !isTok(name) || !isTok(eq, "=")) fail("a constant is written `const <type> <name> = <value>;`", first.line);
			let end = i + 4;
			while (end < nodes.length && !isTok(nodes[end], ";")) end++;
			if (end >= nodes.length) fail("missing `;`", first.line);
			declare(name);
			env.types[0].set(name.t, type.t);
			items.push({
				kind: "const",
				first,
				type,
				name,
				init: nodes.slice(i + 4, end),
				semi: nodes[end]
			});
			i = end + 1;
		} else if (WGSL_TYPES[first.t] !== void 0 || first.t === "void") {
			const [name, header, body] = [
				nodes[i + 1],
				nodes[i + 2],
				nodes[i + 3]
			];
			if (!isTok(name) || name.k !== "i") fail("expected a name", first.line);
			if (!isGroup(header, "(")) fail(`\`${name.t}\`: only functions, \`const\` values and \`uniform\` declarations can stand outside a function`, first.line);
			if (!isGroup(body, "{")) fail(`\`${name.t}\`: a function is defined where it is declared (no prototypes): define it before the function that calls it`, first.line);
			declare(name);
			env.returns.set(name.t, first.t);
			const params = [];
			const headerGroup = header;
			for (const piece of headerGroup.items.length ? split(headerGroup.items, ",") : []) {
				const p = piece.filter((x) => !isTok(x, "in") && !isTok(x, "const"));
				const bad = piece.find((x) => isTok(x) && UNSUPPORTED_WORDS[x.t]);
				if (bad && bad.t !== "in") fail(UNSUPPORTED_WORDS[bad.t], bad.line);
				if (p.length === 1 && isTok(p[0], "void")) continue;
				if (p.length !== 2 || !isTypeTok(p[0]) || !isTok(p[1]) || p[1].k !== "i") fail(`\`${name.t}\`: a parameter is written \`<type> <name>\``, lineOf(piece[0], first.line));
				params.push({
					type: p[0],
					name: p[1]
				});
			}
			items.push({
				kind: "fn",
				fn: {
					ret: first,
					name,
					params,
					header: headerGroup,
					body
				}
			});
			i += 4;
		} else {
			var _UNSUPPORTED_WORDS$fi;
			fail((_UNSUPPORTED_WORDS$fi = UNSUPPORTED_WORDS[first.t]) !== null && _UNSUPPORTED_WORDS$fi !== void 0 ? _UNSUPPORTED_WORDS$fi : `expected a function, a \`const\` or a \`uniform\`, found \`${first.t}\``, first.line);
		}
	}
	const entryText = `${target.entryReturn} ${target.entry}(${target.entryParams.join(", ")})`;
	const entry = items.find((it) => it.kind === "fn" && it.fn.name.t === target.entry);
	if (!entry || entry.kind !== "fn") throw new SharedShaderError3D(`the source must define the entry function \`${entryText}\``, Math.max(1, source.split("\n").length), source);
	if (entry.fn.ret.t !== target.entryReturn || entry.fn.params.map((p) => p.type.t).join() !== target.entryParams.join()) fail(`the entry function must be \`${entryText}\``, entry.fn.name.line);
	const wgslToks = [];
	const glslToks = [];
	for (const item of items) {
		if (item.kind === "uniform") {
			const blank = mk("", item.toks.map((tok) => tok.ws.replace(/[^\n]/g, "")).join(""));
			wgslToks.push(blank);
			glslToks.push(blank);
			continue;
		}
		const src = item.kind === "fn" ? [
			item.fn.ret,
			item.fn.name,
			...flatten([item.fn.header, item.fn.body])
		] : [
			item.first,
			item.type,
			item.name,
			mk("=", " "),
			...flatten(item.init),
			item.semi
		];
		src.forEach((tok, n) => {
			var _src;
			const member = ((_src = src[n - 1]) === null || _src === void 0 ? void 0 : _src.t) === ".";
			const sampler = tok.k === "i" && !member ? env.samplers.get(tok.t) : void 0;
			glslToks.push(sampler !== void 0 ? {
				...tok,
				t: `u_tex${sampler}`
			} : tok.k === "i" && !member ? {
				...tok,
				t: rename(env, tok.t, false)
			} : tok);
		});
		if (item.kind === "fn") wgslFunction(env, item.fn, wgslToks);
		else {
			wgslToks.push(mk("const", item.first.ws), {
				...item.name,
				t: rename(env, item.name.t, true),
				ws: " "
			}, mk(":"), mk(WGSL_TYPES[item.type.t], " "), mk("=", " "));
			wgslToks.push(...wgslValue(env, item.init), item.semi);
		}
	}
	const isSurface = target.kind === "surface";
	const paramsW = isSurface ? "customU.params" : "postU.params";
	const globalsW = uniforms.map((u) => `var<private> ${u.name}_u: ${WGSL_TYPES[u.type]};`);
	const globalsG = uniforms.map((u) => `${u.type} ${u.name}_u;`);
	const setW = uniforms.map((u) => `${u.name}_u = ${paramsW}[${u.slot}].${"xyzw".slice(u.first, u.first + u.size)};`);
	const setG = uniforms.map((u) => `${u.name}_u = u_params[${u.slot}].${"xyzw".slice(u.first, u.first + u.size)};`);
	const e = target.entry + "_u";
	let wgsl;
	let glsl;
	if (isSurface) {
		const setBuiltinsW = "time_b = stageTime(); resolution_b = frame.viewport.xy; cameraPosition_b = frame.camPosAndFog.xyz;";
		const callW = `${e}(in.uv, in.worldPos, normalize(in.worldNormal), normalize(frame.camPosAndFog.xyz - in.worldPos))`;
		wgsl = `var<private> time_b: f32; var<private> resolution_b: vec2f; var<private> cameraPosition_b: vec3f; ${globalsW.join(" ")}\n${WGSL_LINE_MARKER_3D}\n${join(wgslToks)}\n@fragment fn fsMain(in: ShaderVsOut) -> @location(0) vec4f {\n  ${setBuiltinsW} ${setW.join(" ")}\n  return ${callW};\n}\n@fragment fn fsOpaque(in: ShaderVsOut) -> @location(0) vec4f {\n  ${setBuiltinsW} ${setW.join(" ")}\n  return vec4f(${callW}.rgb, distance(frame.camPosAndFog.xyz, in.worldPos));\n}\n`;
		glsl = `float time_b; vec2 resolution_b; vec3 cameraPosition_b; ${globalsG.join(" ")}\n#line 1\n${join(glslToks)}\nvoid main() {\n  time_b = u_timeSec; resolution_b = u_viewportSize; cameraPosition_b = u_camPos; ${setG.join(" ")}\n  vec4 stageOut = ${e}(v_uv, v_worldPos, normalize(v_worldNormal), normalize(u_camPos - v_worldPos));\n  fragColor = stageEncodeHdrGl2(stageOut.rgb, stageOut.a);\n  stageFragDist = distance(u_camPos, v_worldPos);\n}\n`;
	} else {
		wgsl = `var<private> time_b: f32; var<private> resolution_b: vec2f; var<private> cameraPosition_b: vec3f; ${globalsW.join(" ")}\nfn sceneColor_b(uv: vec2f) -> vec3f { return textureSampleLevel(inputTex, linearSamp, uv, 0.0).rgb; }\nfn sceneDistance_b(uv: vec2f) -> f32 { return textureSampleLevel(sceneDistTex, linearSamp, uv, 0.0).a; }\nfn cameraRay_b(uv: vec2f) -> vec3f { let p = postU.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.5, 1.0); return normalize(p.xyz / p.w - postU.camPos.xyz); }\n${WGSL_LINE_MARKER_3D}\n${join(wgslToks)}\n@fragment fn fsMain(in: PostVsOut) -> @location(0) vec4f {\n  time_b = postU.timeAndIdx.x; resolution_b = postU.viewport.xy; cameraPosition_b = postU.camPos.xyz; ${setW.join(" ")}\n  return vec4f(${e}(in.uv), 1.0);\n}\n`;
		glsl = `float time_b; vec2 resolution_b; vec3 cameraPosition_b; ${globalsG.join(" ")}\nvec3 sceneColor_b(vec2 uv) { return textureLod(u_inputTex, vec2(uv.x, 1.0 - uv.y), 0.0).rgb; }\n` + (toks.some((tok) => tok.t === "sceneDistance") ? `float sceneDistance_b(vec2 uv) { return stageSceneDistanceGl2(vec2(uv.x, 1.0 - uv.y)); }\n` : "") + `vec3 cameraRay_b(vec2 uv) { vec4 p = u_invVp * vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.5, 1.0); return normalize(p.xyz / p.w - u_camPos); }\n#line 1\n${join(glslToks)}\nvoid main() {\n  time_b = u_timeSec; resolution_b = u_viewport.xy; cameraPosition_b = u_camPos; ${setG.join(" ")}\n  fragColor = vec4(${e}(vec2(v_uv.x, 1.0 - v_uv.y)), 1.0);\n}\n`;
	}
	return {
		wgsl,
		glsl,
		uniforms,
		textureNames: [...env.samplers.keys()]
	};
}
function makeProgram(source, target) {
	const tr = translate(source, target);
	const uniformLayout = {};
	for (const u of tr.uniforms) uniformLayout[u.name] = Object.freeze({
		offset: u.slot * 4 + u.first,
		size: u.size
	});
	const write = (out, name, value) => {
		const u = uniformLayout[name];
		if (!u) throw new Error(`shared shader: no uniform named \`${name}\` (declared: ${tr.uniforms.map((x) => x.name).join(", ") || "none"})`);
		const list = typeof value === "number" ? [value] : value;
		if (list.length < u.size) throw new Error(`shared shader: the uniform \`${name}\` takes ${u.size} number(s), got ${list.length}`);
		for (let i = 0; i < u.size; i++) out[u.offset + i] = Number(list[i]);
	};
	return {
		fragmentWgsl: tr.wgsl,
		fragmentGlsl: tr.glsl,
		uniformLayout: Object.freeze(uniformLayout),
		textureNames: Object.freeze(tr.textureNames),
		packUniforms(values) {
			const out = new Float32Array(target.slots * 4);
			if (values) for (const name of Object.keys(values)) write(out, name, values[name]);
			return out;
		},
		setUniform(to, name, ...value) {
			write(to.uniforms, name, value);
		}
	};
}
/**
* Compile a surface material written once. The source defines
*
*     vec4 surface(vec2 uv, vec3 position, vec3 normal, vec3 view)
*
* `position` and `normal` are in world space, `view` points from the surface to the camera; the result is the linear
* colour (it goes through the scene's exposure and tone mapping like every other surface) and the opacity. Also
* there: `time` (seconds), `resolution` (pixels), `cameraPosition`, the declared uniforms by name and
* `texture(name, uv)` for a declared `uniform sampler2D name;`.
*/
function compileSharedSurfaceShader3D(source) {
	const program = makeProgram(source, SURFACE_TARGET);
	return {
		...program,
		materialOptions(options = {}) {
			var _options$textures, _options$blendMode;
			for (const name of Object.keys((_options$textures = options.textures) !== null && _options$textures !== void 0 ? _options$textures : {})) if (!program.textureNames.includes(name)) throw new Error(`shared shader: no \`uniform sampler2D ${name};\` in the source`);
			const blendMode = (_options$blendMode = options.blendMode) !== null && _options$blendMode !== void 0 ? _options$blendMode : "opaque";
			const out = {
				fragmentWgsl: program.fragmentWgsl,
				fragmentGlsl: program.fragmentGlsl,
				fragmentEntryPoint: blendMode === "opaque" ? "fsOpaque" : "fsMain",
				uniforms: program.packUniforms(options.uniforms),
				textures: program.textureNames.map((name) => {
					var _options$textures$nam, _options$textures2;
					return (_options$textures$nam = (_options$textures2 = options.textures) === null || _options$textures2 === void 0 ? void 0 : _options$textures2[name]) !== null && _options$textures$nam !== void 0 ? _options$textures$nam : null;
				}),
				blendMode
			};
			if (options.cullMode !== void 0) out.cullMode = options.cullMode;
			if (options.depthWrite !== void 0) out.depthWrite = options.depthWrite;
			if (options.depthTest !== void 0) out.depthTest = options.depthTest;
			if (options.castShadow !== void 0) out.castShadow = options.castShadow;
			return out;
		}
	};
}
/**
* Compile a full-screen pass written once. The source defines
*
*     vec3 effect(vec2 uv)
*
* `uv` runs from (0, 0) at the top left to (1, 1) at the bottom right; the result is the colour as it is shown (the
* pass runs after tone mapping). Also there: `sceneColor(uv)` (the picture so far), `sceneDistance(uv)` (meters from
* the camera to what the pixel shows; the sky is 85), `cameraRay(uv)` (the world-space direction a perspective camera
* looks through that pixel), `cameraPosition`, `time` (seconds), `resolution` (pixels) and the declared uniforms.
*/
function compileSharedPostShader3D(source) {
	const program = makeProgram(source, POST_TARGET);
	return {
		...program,
		passOptions(options = {}) {
			const out = {
				fragmentWgsl: program.fragmentWgsl,
				fragmentGlsl: program.fragmentGlsl,
				fragmentEntryPoint: "fsMain",
				uniforms: program.packUniforms(options.uniforms)
			};
			if (options.name !== void 0) out.name = options.name;
			if (options.enabled !== void 0) out.enabled = options.enabled;
			return out;
		}
	};
}
export { SharedShaderError3D, compileSharedPostShader3D, compileSharedSurfaceShader3D };
