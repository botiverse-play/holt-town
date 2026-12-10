import { Animator, MeshRenderer, NavMeshHelper3D, createNavMeshLineGeometry3D, detectHumanoidBoneMap, quatFromEulerXYZ, quatMultiply, quatNormalize } from "./entity.js";
import { deformGeometryByImpact3D, mat4Identity } from "./pbr3d.js";
import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/physics3d.ts
/**
* @holtjs/stage/physics3d — Zero-Dependency 3D Spatial Queries, Rigid-Body Solver & Optional Open-World Kits
*
* Strictly partitioned into two orthogonal tiers:
*   - Tier 1 (Engine Core Primitives): `PhysicsWorld3D` broadphase, `raycast`, `overlapSphere`,
*     Quake/Godot-style multi-plane `moveAndSlideCapsule` (walkable slopes, wall sliding, acute-corner crease guard,
*     curb/stair `stepOffset`, ground snap), and dynamic `RigidBody3D` simulation: box / sphere / capsule contact
*     points, sequential impulses with the full effective mass, Coulomb friction, rolling resistance, restitution
*     above a speed threshold, position-only overlap correction, and sleeping.
*   - Tier 2 (Optional Pluggable Framework Kits): Thin, replaceable controllers built strictly on Tier 1 primitives —
*     `CharacterMotor3D`, 4-wheel suspension `RaycastVehicle3D` (with anti-roll COM offset & handbrake drift slip),
*     and collision-aware `SpringArmCamera3D`.
*
* Zero runtime dependencies and zero static `node:*` imports (Browser, Bun, Node.js, Deno).
*/
function v3Dot(ax, ay, az, bx, by, bz) {
	return ax * bx + ay * by + az * bz;
}
function rotateVecByQuat(out, v, q) {
	const vx = v[0], vy = v[1], vz = v[2];
	const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
	const tx = 2 * (qy * vz - qz * vy);
	const ty = 2 * (qz * vx - qx * vz);
	const tz = 2 * (qx * vy - qy * vx);
	out[0] = vx + qw * tx + (qy * tz - qz * ty);
	out[1] = vy + qw * ty + (qz * tx - qx * tz);
	out[2] = vz + qw * tz + (qx * ty - qy * tx);
	return out;
}
function invRotateVecByQuat(out, v, q) {
	return rotateVecByQuat(out, v, [
		-q[0],
		-q[1],
		-q[2],
		q[3]
	]);
}
function clamp(v, lo, hi) {
	return v < lo ? lo : v > hi ? hi : v;
}
/** Build a bilinearly interpolated `heightfield` `ColliderShape3D` from a regular `(rows x cols)` elevation grid. */
function createGridHeightfieldShape3D(opts) {
	var _opts$centerX, _opts$centerZ;
	const rows = Math.max(2, opts.rows | 0);
	const cols = Math.max(2, opts.cols | 0);
	const cs = Math.max(1e-4, opts.cellSize);
	const widthX = (cols - 1) * cs;
	const depthZ = (rows - 1) * cs;
	const cx = (_opts$centerX = opts.centerX) !== null && _opts$centerX !== void 0 ? _opts$centerX : 0;
	const cz = (_opts$centerZ = opts.centerZ) !== null && _opts$centerZ !== void 0 ? _opts$centerZ : 0;
	const minX = cx - widthX * .5;
	const maxX = cx + widthX * .5;
	const minZ = cz - depthZ * .5;
	const maxZ = cz + depthZ * .5;
	const h = opts.heights;
	return {
		kind: "heightfield",
		minX,
		maxX,
		minZ,
		maxZ,
		sampleHeight(x, z) {
			var _h, _h2, _h3, _h4;
			const fx = Math.max(0, Math.min(cols - 1, (x - minX) / cs));
			const fz = Math.max(0, Math.min(rows - 1, (z - minZ) / cs));
			const c0 = Math.min(cols - 2, Math.floor(fx));
			const r0 = Math.min(rows - 2, Math.floor(fz));
			const tx = fx - c0;
			const tz = fz - r0;
			const h00 = (_h = h[r0 * cols + c0]) !== null && _h !== void 0 ? _h : 0;
			const h10 = (_h2 = h[r0 * cols + c0 + 1]) !== null && _h2 !== void 0 ? _h2 : 0;
			const h01 = (_h3 = h[(r0 + 1) * cols + c0]) !== null && _h3 !== void 0 ? _h3 : 0;
			const h11 = (_h4 = h[(r0 + 1) * cols + c0 + 1]) !== null && _h4 !== void 0 ? _h4 : 0;
			const top = h00 + (h10 - h00) * tx;
			return top + (h01 + (h11 - h01) * tx - top) * tz;
		}
	};
}
let _nextColliderSeq = 1;
var PhysicsCollider3D = class {
	constructor(opts) {
		var _opts$id, _opts$rotationQuatern, _opts$layer, _opts$mask, _opts$isTrigger, _opts$friction, _opts$restitution, _opts$tag, _opts$entity;
		_defineProperty(this, "id", void 0);
		_defineProperty(this, "shape", void 0);
		_defineProperty(this, "position", void 0);
		_defineProperty(this, "rotationQuaternion", void 0);
		_defineProperty(this, "layer", void 0);
		_defineProperty(this, "mask", void 0);
		_defineProperty(this, "isTrigger", void 0);
		_defineProperty(this, "friction", void 0);
		_defineProperty(this, "restitution", void 0);
		_defineProperty(this, "tag", void 0);
		_defineProperty(this, "entity", void 0);
		_defineProperty(this, "userData", void 0);
		_defineProperty(this, "enabled", true);
		_defineProperty(
			this,
			/** Attached dynamic/kinematic rigid body when owned by a `RigidBody3D`. */
			"body",
			null
		);
		_defineProperty(this, "aabb", {
			minX: 0,
			minY: 0,
			minZ: 0,
			maxX: 0,
			maxY: 0,
			maxZ: 0
		});
		_defineProperty(
			this,
			/** @internal Set when `updateAabb()` changed the box; the world reads and clears it to wake sleeping neighbours. */
			"_moved",
			false
		);
		_defineProperty(this, "_swept", {
			minX: 0,
			minY: 0,
			minZ: 0,
			maxX: 0,
			maxY: 0,
			maxZ: 0
		});
		_defineProperty(
			this,
			/** @internal `enabled && !isTrigger` as the world last saw it. */
			"_seenSolid",
			true
		);
		this.id = (_opts$id = opts.id) !== null && _opts$id !== void 0 ? _opts$id : `col3d_${_nextColliderSeq++}`;
		this.shape = opts.shape;
		this.position = opts.position ? [
			opts.position[0],
			opts.position[1],
			opts.position[2]
		] : [
			0,
			0,
			0
		];
		const rq = (_opts$rotationQuatern = opts.rotationQuaternion) !== null && _opts$rotationQuatern !== void 0 ? _opts$rotationQuatern : opts.rotation;
		this.rotationQuaternion = rq ? [
			rq[0],
			rq[1],
			rq[2],
			rq[3]
		] : [
			0,
			0,
			0,
			1
		];
		this.layer = (_opts$layer = opts.layer) !== null && _opts$layer !== void 0 ? _opts$layer : 1;
		this.mask = (_opts$mask = opts.mask) !== null && _opts$mask !== void 0 ? _opts$mask : 0xffffffff;
		this.isTrigger = (_opts$isTrigger = opts.isTrigger) !== null && _opts$isTrigger !== void 0 ? _opts$isTrigger : false;
		this.friction = (_opts$friction = opts.friction) !== null && _opts$friction !== void 0 ? _opts$friction : .6;
		this.restitution = (_opts$restitution = opts.restitution) !== null && _opts$restitution !== void 0 ? _opts$restitution : .15;
		this.tag = (_opts$tag = opts.tag) !== null && _opts$tag !== void 0 ? _opts$tag : "";
		this.entity = (_opts$entity = opts.entity) !== null && _opts$entity !== void 0 ? _opts$entity : null;
		this.userData = opts.userData;
		this.updateAabb();
		this._moved = false;
		this._seenSolid = !this.isTrigger;
	}
	setPosition(x, y, z) {
		this.position[0] = x;
		this.position[1] = y;
		this.position[2] = z;
		this.updateAabb();
		return this;
	}
	setRotationQuaternion(x, y, z, w) {
		const l = Math.sqrt(x * x + y * y + z * z + w * w);
		const q = this.rotationQuaternion;
		if (l > 1e-8) {
			q[0] = x / l;
			q[1] = y / l;
			q[2] = z / l;
			q[3] = w / l;
		} else {
			q[0] = 0;
			q[1] = 0;
			q[2] = 0;
			q[3] = 1;
		}
		this.updateAabb();
		return this;
	}
	updateAabb() {
		const px = this.position[0], py = this.position[1], pz = this.position[2];
		const s = this.shape;
		let minX, minY, minZ, maxX, maxY, maxZ;
		if (s.kind === "sphere") {
			const r = Math.max(0, s.radius);
			minX = px - r;
			minY = py - r;
			minZ = pz - r;
			maxX = px + r;
			maxY = py + r;
			maxZ = pz + r;
		} else if (s.kind === "capsule") {
			const r = Math.max(0, s.radius);
			const hh = Math.max(0, s.halfHeight);
			const q = this.rotationQuaternion;
			const ex = Math.abs(2 * (q[0] * q[1] - q[3] * q[2])) * hh + r;
			const ey = Math.abs(1 - 2 * (q[0] * q[0] + q[2] * q[2])) * hh + r;
			const ez = Math.abs(2 * (q[1] * q[2] + q[3] * q[0])) * hh + r;
			minX = px - ex;
			minY = py - ey;
			minZ = pz - ez;
			maxX = px + ex;
			maxY = py + ey;
			maxZ = pz + ez;
		} else if (s.kind === "box") {
			const hx = Math.max(0, s.halfExtents[0]);
			const hy = Math.max(0, s.halfExtents[1]);
			const hz = Math.max(0, s.halfExtents[2]);
			const q = this.rotationQuaternion;
			const x = q[0], y = q[1], z = q[2], w = q[3];
			const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
			const ex = Math.abs(1 - 2 * (yy + zz)) * hx + Math.abs(2 * (xy - wz)) * hy + Math.abs(2 * (xz + wy)) * hz;
			const ey = Math.abs(2 * (xy + wz)) * hx + Math.abs(1 - 2 * (xx + zz)) * hy + Math.abs(2 * (yz - wx)) * hz;
			const ez = Math.abs(2 * (xz - wy)) * hx + Math.abs(2 * (yz + wx)) * hy + Math.abs(1 - 2 * (xx + yy)) * hz;
			minX = px - ex;
			minY = py - ey;
			minZ = pz - ez;
			maxX = px + ex;
			maxY = py + ey;
			maxZ = pz + ez;
		} else {
			minX = s.minX;
			maxX = s.maxX;
			minZ = s.minZ;
			maxZ = s.maxZ;
			minY = -1e5;
			maxY = 1e5;
		}
		const b = this.aabb;
		if (b.minX === minX && b.minY === minY && b.minZ === minZ && b.maxX === maxX && b.maxY === maxY && b.maxZ === maxZ) return;
		const sw = this._swept;
		if (!this._moved) {
			this._moved = true;
			sw.minX = b.minX;
			sw.minY = b.minY;
			sw.minZ = b.minZ;
			sw.maxX = b.maxX;
			sw.maxY = b.maxY;
			sw.maxZ = b.maxZ;
		}
		if (minX < sw.minX) sw.minX = minX;
		if (minY < sw.minY) sw.minY = minY;
		if (minZ < sw.minZ) sw.minZ = minZ;
		if (maxX > sw.maxX) sw.maxX = maxX;
		if (maxY > sw.maxY) sw.maxY = maxY;
		if (maxZ > sw.maxZ) sw.maxZ = maxZ;
		b.minX = minX;
		b.minY = minY;
		b.minZ = minZ;
		b.maxX = maxX;
		b.maxY = maxY;
		b.maxZ = maxZ;
	}
};
let _nextBodySeq = 1;
let _nextBodyUid = 1;
/** `true` while the world applies joint impulses through the public `apply*` methods, which must not restart rest timers. */
let _solverRunning = false;
var RigidBody3D = class {
	constructor(opts) {
		var _opts$id2, _opts$kinematic, _opts$freezeRotationX, _opts$mass, _opts$rotationQuatern2, _opts$linearDamping, _opts$angularDamping, _opts$gravityScale, _opts$rollingFriction, _opts$canSleep, _opts$friction2, _opts$restitution2;
		_defineProperty(this, "id", void 0);
		_defineProperty(this, "collider", void 0);
		_defineProperty(this, "mass", void 0);
		_defineProperty(this, "invMass", void 0);
		_defineProperty(
			this,
			/** Diagonal principal local inverse inertia `[ix, iy, iz]`. */
			"invInertiaLocal",
			void 0
		);
		_defineProperty(this, "kinematic", void 0);
		_defineProperty(this, "freezeRotationXZ", void 0);
		_defineProperty(this, "position", void 0);
		_defineProperty(this, "rotationQuaternion", void 0);
		_defineProperty(this, "velocity", void 0);
		_defineProperty(this, "angularVelocity", void 0);
		_defineProperty(this, "linearDamping", void 0);
		_defineProperty(this, "angularDamping", void 0);
		_defineProperty(this, "gravityScale", void 0);
		_defineProperty(
			this,
			/** Rolling and spinning resistance coefficient (see `CreateRigidBodyOptions3D.rollingFriction`). */
			"rollingFriction",
			void 0
		);
		_defineProperty(
			this,
			/** Whether the body may fall asleep when it rests. Setting it to `false` does not wake a body that already sleeps: call `wake()`. */
			"canSleep",
			void 0
		);
		_defineProperty(this, "_forceAccum", [
			0,
			0,
			0
		]);
		_defineProperty(this, "_torqueAccum", [
			0,
			0,
			0
		]);
		_defineProperty(this, "_collisionListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "_uid", _nextBodyUid++);
		_defineProperty(
			this,
			/** @internal Position in the world's insertion order (contact events name the earlier body `bodyA`). */
			"_seq",
			0
		);
		_defineProperty(
			this,
			/** @internal */
			"_asleep",
			false
		);
		_defineProperty(
			this,
			/** @internal Seconds this body has been slow and supported. */
			"_sleepTimer",
			0
		);
		_defineProperty(
			this,
			/** @internal A contact pushed on this body, or a joint holds it, during the current step. */
			"_touched",
			false
		);
		_defineProperty(this, "_sleepPose", /* @__PURE__ */ new Float64Array(8));
		_defineProperty(
			this,
			/** @internal World-space inverse inertia tensor (symmetric): xx, xy, xz, yy, yz, zz. */
			"_i00",
			0
		);
		_defineProperty(this, "_i01", 0);
		_defineProperty(this, "_i02", 0);
		_defineProperty(this, "_i11", 0);
		_defineProperty(this, "_i12", 0);
		_defineProperty(this, "_i22", 0);
		_defineProperty(
			this,
			/** @internal Position correction accumulated in the current substep. */
			"_dpx",
			0
		);
		_defineProperty(this, "_dpy", 0);
		_defineProperty(this, "_dpz", 0);
		_defineProperty(
			this,
			/** @internal Extra distance around the collider in which contacts are generated this substep. */
			"_margin",
			0
		);
		_defineProperty(
			this,
			/** @internal Linear velocity added by gravity, forces and damping in the current substep. */
			"_fvx",
			0
		);
		_defineProperty(this, "_fvy", 0);
		_defineProperty(this, "_fvz", 0);
		_defineProperty(
			this,
			/** @internal Energy as last measured by `_measureKinetic()`, and as it was before the contact solve of the substep `_keStamp`. */
			"_ke",
			0
		);
		_defineProperty(
			this,
			/** @internal */
			"_ke0",
			0
		);
		_defineProperty(
			this,
			/** @internal */
			"_keStamp",
			-1
		);
		_defineProperty(
			this,
			/** @internal Sleep island bookkeeping. */
			"_ufParent",
			this
		);
		_defineProperty(
			this,
			/** @internal */
			"_ufMin",
			0
		);
		this.id = (_opts$id2 = opts.id) !== null && _opts$id2 !== void 0 ? _opts$id2 : `rb3d_${_nextBodySeq++}`;
		this.kinematic = (_opts$kinematic = opts.kinematic) !== null && _opts$kinematic !== void 0 ? _opts$kinematic : false;
		this.freezeRotationXZ = (_opts$freezeRotationX = opts.freezeRotationXZ) !== null && _opts$freezeRotationX !== void 0 ? _opts$freezeRotationX : false;
		const rawMass = (_opts$mass = opts.mass) !== null && _opts$mass !== void 0 ? _opts$mass : 1;
		this.mass = this.kinematic || rawMass <= 0 ? 0 : rawMass;
		this.invMass = this.mass > 0 ? 1 / this.mass : 0;
		this.position = opts.position ? [
			opts.position[0],
			opts.position[1],
			opts.position[2]
		] : [
			0,
			0,
			0
		];
		const rq = (_opts$rotationQuatern2 = opts.rotationQuaternion) !== null && _opts$rotationQuatern2 !== void 0 ? _opts$rotationQuatern2 : opts.rotation;
		this.rotationQuaternion = rq ? [
			rq[0],
			rq[1],
			rq[2],
			rq[3]
		] : [
			0,
			0,
			0,
			1
		];
		quatNormalize(this.rotationQuaternion, this.rotationQuaternion);
		this.velocity = opts.velocity ? [
			opts.velocity[0],
			opts.velocity[1],
			opts.velocity[2]
		] : [
			0,
			0,
			0
		];
		this.angularVelocity = opts.angularVelocity ? [
			opts.angularVelocity[0],
			opts.angularVelocity[1],
			opts.angularVelocity[2]
		] : [
			0,
			0,
			0
		];
		this.linearDamping = (_opts$linearDamping = opts.linearDamping) !== null && _opts$linearDamping !== void 0 ? _opts$linearDamping : .08;
		this.angularDamping = (_opts$angularDamping = opts.angularDamping) !== null && _opts$angularDamping !== void 0 ? _opts$angularDamping : 1.8;
		this.gravityScale = (_opts$gravityScale = opts.gravityScale) !== null && _opts$gravityScale !== void 0 ? _opts$gravityScale : 1;
		this.rollingFriction = Math.max(0, (_opts$rollingFriction = opts.rollingFriction) !== null && _opts$rollingFriction !== void 0 ? _opts$rollingFriction : .05);
		this.canSleep = (_opts$canSleep = opts.canSleep) !== null && _opts$canSleep !== void 0 ? _opts$canSleep : true;
		this.invInertiaLocal = this._computeInvInertia(opts.shape, this.mass);
		this.collider = new PhysicsCollider3D({
			id: `${this.id}.col`,
			shape: opts.shape,
			position: this.position,
			rotationQuaternion: this.rotationQuaternion,
			layer: opts.layer,
			mask: opts.mask,
			friction: (_opts$friction2 = opts.friction) !== null && _opts$friction2 !== void 0 ? _opts$friction2 : .5,
			restitution: (_opts$restitution2 = opts.restitution) !== null && _opts$restitution2 !== void 0 ? _opts$restitution2 : .2,
			tag: opts.tag,
			entity: opts.entity,
			userData: opts.userData
		});
		this.collider.body = this;
	}
	_computeInvInertia(shape, mass) {
		if (mass <= 0) return [
			0,
			0,
			0
		];
		if (shape.kind === "sphere") {
			const inv = 1 / (.4 * mass * Math.max(.05, shape.radius) ** 2);
			return this.freezeRotationXZ ? [
				0,
				inv,
				0
			] : [
				inv,
				inv,
				inv
			];
		}
		if (shape.kind === "capsule") {
			const r = Math.max(.05, shape.radius);
			const h = Math.max(.1, shape.halfHeight * 2 + r * 2);
			const ix = 1 / 12 * mass * (3 * r * r + h * h);
			const iy = .5 * mass * r * r;
			return this.freezeRotationXZ ? [
				0,
				1 / iy,
				0
			] : [
				1 / ix,
				1 / iy,
				1 / ix
			];
		}
		const wx = Math.max(.1, shape.halfExtents[0] * 2);
		const wy = Math.max(.1, shape.halfExtents[1] * 2);
		const wz = Math.max(.1, shape.halfExtents[2] * 2);
		const ix = 1 / 12 * mass * (wy * wy + wz * wz);
		const iy = 1 / 12 * mass * (wx * wx + wz * wz);
		const iz = 1 / 12 * mass * (wx * wx + wy * wy);
		return this.freezeRotationXZ ? [
			0,
			1 / iy,
			0
		] : [
			1 / ix,
			1 / iy,
			1 / iz
		];
	}
	/** `true` while the body rests and is skipped by `PhysicsWorld3D.step()`. A contact, an impulse, a force or a moved pose wakes it. */
	get isSleeping() {
		return this._asleep;
	}
	/** Wake the body and restart its rest timer. */
	wake() {
		this._asleep = false;
		this._sleepTimer = 0;
		return this;
	}
	/** Put the body to sleep now: its velocities are set to zero and it is skipped until something wakes it. */
	sleep() {
		if (this.invMass <= 0) return this;
		this.velocity[0] = 0;
		this.velocity[1] = 0;
		this.velocity[2] = 0;
		this.angularVelocity[0] = 0;
		this.angularVelocity[1] = 0;
		this.angularVelocity[2] = 0;
		const sp = this._sleepPose;
		sp[0] = this.position[0];
		sp[1] = this.position[1];
		sp[2] = this.position[2];
		sp[3] = this.rotationQuaternion[0];
		sp[4] = this.rotationQuaternion[1];
		sp[5] = this.rotationQuaternion[2];
		sp[6] = this.rotationQuaternion[3];
		sp[7] = this.gravityScale;
		this._asleep = true;
		return this;
	}
	/** @internal Whether user code changed velocity, pose or gravity scale of a sleeping body. */
	_disturbed() {
		const v = this.velocity, w = this.angularVelocity, p = this.position, q = this.rotationQuaternion, sp = this._sleepPose;
		return v[0] !== 0 || v[1] !== 0 || v[2] !== 0 || w[0] !== 0 || w[1] !== 0 || w[2] !== 0 || p[0] !== sp[0] || p[1] !== sp[1] || p[2] !== sp[2] || q[0] !== sp[3] || q[1] !== sp[4] || q[2] !== sp[5] || q[3] !== sp[6] || this.gravityScale !== sp[7];
	}
	setPosition(x, y, z) {
		if (this._asleep) this.wake();
		this.position[0] = x;
		this.position[1] = y;
		this.position[2] = z;
		this.collider.setPosition(x, y, z);
		return this;
	}
	setRotationQuaternion(x, y, z, w) {
		if (this._asleep) this.wake();
		quatNormalize(this.rotationQuaternion, [
			x,
			y,
			z,
			w
		]);
		this.collider.setRotationQuaternion(this.rotationQuaternion[0], this.rotationQuaternion[1], this.rotationQuaternion[2], this.rotationQuaternion[3]);
		return this;
	}
	/** Compute linear velocity `[vx, vy, vz]` of a world-space point attached to this body (`v + omega x r`). */
	getVelocityAtWorldPoint(worldPoint, out = [
		0,
		0,
		0
	]) {
		const rx = worldPoint[0] - this.position[0];
		const ry = worldPoint[1] - this.position[1];
		const rz = worldPoint[2] - this.position[2];
		const wx = this.angularVelocity[0], wy = this.angularVelocity[1], wz = this.angularVelocity[2];
		out[0] = this.velocity[0] + (wy * rz - wz * ry);
		out[1] = this.velocity[1] + (wz * rx - wx * rz);
		out[2] = this.velocity[2] + (wx * ry - wy * rx);
		return out;
	}
	applyForce(force) {
		if (this.invMass <= 0) return this;
		if (force[0] !== 0 || force[1] !== 0 || force[2] !== 0) this.wake();
		this._forceAccum[0] += force[0];
		this._forceAccum[1] += force[1];
		this._forceAccum[2] += force[2];
		return this;
	}
	applyForceAtPoint(force, worldPoint) {
		if (this.invMass <= 0) return this;
		if (force[0] !== 0 || force[1] !== 0 || force[2] !== 0) this.wake();
		this._forceAccum[0] += force[0];
		this._forceAccum[1] += force[1];
		this._forceAccum[2] += force[2];
		const rx = worldPoint[0] - this.position[0];
		const ry = worldPoint[1] - this.position[1];
		const rz = worldPoint[2] - this.position[2];
		this._torqueAccum[0] += ry * force[2] - rz * force[1];
		this._torqueAccum[1] += rz * force[0] - rx * force[2];
		this._torqueAccum[2] += rx * force[1] - ry * force[0];
		return this;
	}
	applyImpulse(impulse) {
		if (this.invMass <= 0) return this;
		if (!_solverRunning && (impulse[0] !== 0 || impulse[1] !== 0 || impulse[2] !== 0)) this.wake();
		this.velocity[0] += impulse[0] * this.invMass;
		this.velocity[1] += impulse[1] * this.invMass;
		this.velocity[2] += impulse[2] * this.invMass;
		return this;
	}
	/** Subscribe to impact contact events involving this rigid body (returns an unsubscribe cleanup function). */
	onCollision(listener) {
		this._collisionListeners.add(listener);
		return () => {
			this._collisionListeners.delete(listener);
		};
	}
	applyAngularImpulse(torqueImpulse) {
		if (this.invMass <= 0) return this;
		if (!_solverRunning && (torqueImpulse[0] !== 0 || torqueImpulse[1] !== 0 || torqueImpulse[2] !== 0)) this.wake();
		const localT = [
			0,
			0,
			0
		];
		invRotateVecByQuat(localT, torqueImpulse, this.rotationQuaternion);
		localT[0] *= this.invInertiaLocal[0];
		localT[1] *= this.invInertiaLocal[1];
		localT[2] *= this.invInertiaLocal[2];
		const worldDw = [
			0,
			0,
			0
		];
		rotateVecByQuat(worldDw, localT, this.rotationQuaternion);
		this.angularVelocity[0] += worldDw[0];
		this.angularVelocity[1] += worldDw[1];
		this.angularVelocity[2] += worldDw[2];
		if (this.freezeRotationXZ) {
			this.angularVelocity[0] = 0;
			this.angularVelocity[2] = 0;
		}
		return this;
	}
	applyImpulseAtPoint(impulse, worldPoint) {
		if (this.invMass <= 0) return this;
		if (!_solverRunning && (impulse[0] !== 0 || impulse[1] !== 0 || impulse[2] !== 0)) this.wake();
		this.velocity[0] += impulse[0] * this.invMass;
		this.velocity[1] += impulse[1] * this.invMass;
		this.velocity[2] += impulse[2] * this.invMass;
		const rx = worldPoint[0] - this.position[0];
		const ry = worldPoint[1] - this.position[1];
		const rz = worldPoint[2] - this.position[2];
		return this.applyAngularImpulse([
			ry * impulse[2] - rz * impulse[1],
			rz * impulse[0] - rx * impulse[2],
			rx * impulse[1] - ry * impulse[0]
		]);
	}
	/**
	* @internal Refresh the world-space inverse inertia tensor `R * diag(invInertiaLocal) * R^T` from the current rotation.
	* With `freezeRotationXZ` only the world `Y` term is kept, so no impulse can tip the body.
	*/
	_updateWorldInertia() {
		if (this.invMass <= 0) {
			this._i00 = 0;
			this._i01 = 0;
			this._i02 = 0;
			this._i11 = 0;
			this._i12 = 0;
			this._i22 = 0;
			return;
		}
		const il = this.invInertiaLocal;
		if (this.freezeRotationXZ) {
			this._i00 = 0;
			this._i01 = 0;
			this._i02 = 0;
			this._i11 = il[1];
			this._i12 = 0;
			this._i22 = 0;
			return;
		}
		const q = this.rotationQuaternion;
		const x = q[0], y = q[1], z = q[2], w = q[3];
		const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
		const ax = 1 - 2 * (yy + zz), ay = 2 * (xy + wz), az = 2 * (xz - wy);
		const bx = 2 * (xy - wz), by = 1 - 2 * (xx + zz), bz = 2 * (yz + wx);
		const cx = 2 * (xz + wy), cy = 2 * (yz - wx), cz = 1 - 2 * (xx + yy);
		const ia = il[0], ib = il[1], ic = il[2];
		this._i00 = ia * ax * ax + ib * bx * bx + ic * cx * cx;
		this._i01 = ia * ax * ay + ib * bx * by + ic * cx * cy;
		this._i02 = ia * ax * az + ib * bx * bz + ic * cx * cz;
		this._i11 = ia * ay * ay + ib * by * by + ic * cy * cy;
		this._i12 = ia * ay * az + ib * by * bz + ic * cy * cz;
		this._i22 = ia * az * az + ib * bz * bz + ic * cz * cz;
	}
	/**
	* @internal Write `0.5 m v^2 + 0.5 w . I w - 0.5 m (dv . v)` to `_ke`, where `dv` is the velocity gravity and forces
	* added in this substep. The integrator updates velocity before position, so the velocity it stores belongs half a
	* substep earlier than the position; the last term moves the kinetic energy to the time of the position. This is the
	* quantity a contact must not increase (plain `0.5 m v^2` would let every bounce keep a little of the gravity kick).
	*/
	_measureKinetic() {
		if (this.invMass <= 0) {
			this._ke = 0;
			return;
		}
		const v = this.velocity, w = this.angularVelocity, il = this.invInertiaLocal;
		let e = .5 / this.invMass * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - (this._fvx * v[0] + this._fvy * v[1] + this._fvz * v[2]));
		if (this.freezeRotationXZ) {
			if (il[1] > 0) e += .5 * w[1] * w[1] / il[1];
		} else {
			const q = this.rotationQuaternion;
			const x = q[0], y = q[1], z = q[2], qw = q[3];
			const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = qw * x, wy = qw * y, wz = qw * z;
			const la = w[0] * (1 - 2 * (yy + zz)) + w[1] * (2 * (xy + wz)) + w[2] * (2 * (xz - wy));
			const lb = w[0] * (2 * (xy - wz)) + w[1] * (1 - 2 * (xx + zz)) + w[2] * (2 * (yz + wx));
			const lc = w[0] * (2 * (xz + wy)) + w[1] * (2 * (yz - wx)) + w[2] * (1 - 2 * (xx + yy));
			if (il[0] > 0) e += .5 * la * la / il[0];
			if (il[1] > 0) e += .5 * lb * lb / il[1];
			if (il[2] > 0) e += .5 * lc * lc / il[2];
		}
		this._ke = e;
	}
	/** @internal */
	_integrateForces(dt, gravity) {
		if (this.invMass <= 0) return;
		const vx0 = this.velocity[0], vy0 = this.velocity[1], vz0 = this.velocity[2];
		this.velocity[0] += (gravity[0] * this.gravityScale + this._forceAccum[0] * this.invMass) * dt;
		this.velocity[1] += (gravity[1] * this.gravityScale + this._forceAccum[1] * this.invMass) * dt;
		this.velocity[2] += (gravity[2] * this.gravityScale + this._forceAccum[2] * this.invMass) * dt;
		const tx = this._torqueAccum[0], ty = this._torqueAccum[1], tz = this._torqueAccum[2];
		if (tx !== 0 || ty !== 0 || tz !== 0) {
			this._updateWorldInertia();
			this.angularVelocity[0] += (this._i00 * tx + this._i01 * ty + this._i02 * tz) * dt;
			this.angularVelocity[1] += (this._i01 * tx + this._i11 * ty + this._i12 * tz) * dt;
			this.angularVelocity[2] += (this._i02 * tx + this._i12 * ty + this._i22 * tz) * dt;
		}
		const linDecay = Math.exp(-Math.max(0, this.linearDamping) * dt);
		const angDecay = Math.exp(-Math.max(0, this.angularDamping) * dt);
		this.velocity[0] *= linDecay;
		this.velocity[1] *= linDecay;
		this.velocity[2] *= linDecay;
		this._fvx = this.velocity[0] - vx0;
		this._fvy = this.velocity[1] - vy0;
		this._fvz = this.velocity[2] - vz0;
		this.angularVelocity[0] = this.freezeRotationXZ ? 0 : this.angularVelocity[0] * angDecay;
		this.angularVelocity[1] *= angDecay;
		this.angularVelocity[2] = this.freezeRotationXZ ? 0 : this.angularVelocity[2] * angDecay;
		this._forceAccum[0] = 0;
		this._forceAccum[1] = 0;
		this._forceAccum[2] = 0;
		this._torqueAccum[0] = 0;
		this._torqueAccum[1] = 0;
		this._torqueAccum[2] = 0;
	}
	/** @internal Copy the body pose to its collider (one bounding-box update) and to the bound entity. */
	_syncPose() {
		const c = this.collider, p = this.position, q = this.rotationQuaternion;
		c.position[0] = p[0];
		c.position[1] = p[1];
		c.position[2] = p[2];
		c.rotationQuaternion[0] = q[0];
		c.rotationQuaternion[1] = q[1];
		c.rotationQuaternion[2] = q[2];
		c.rotationQuaternion[3] = q[3];
		c.updateAabb();
		if (c.entity && this.invMass > 0) {
			c.entity.transform.setPosition(p[0], p[1], p[2]);
			c.entity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
		}
	}
	/** @internal */
	_integrateVelocities(dt) {
		if (this.invMass <= 0) {
			if (this.kinematic) this._syncPose();
			return;
		}
		this.position[0] += this.velocity[0] * dt;
		this.position[1] += this.velocity[1] * dt;
		this.position[2] += this.velocity[2] * dt;
		const wx = this.angularVelocity[0], wy = this.angularVelocity[1], wz = this.angularVelocity[2];
		const wMag = Math.sqrt(wx * wx + wy * wy + wz * wz);
		if (wMag > 1e-7) {
			const halfAngle = .5 * wMag * dt;
			const s = Math.sin(halfAngle) / wMag;
			const dx = wx * s, dy = wy * s, dz = wz * s, dw = Math.cos(halfAngle);
			const q = this.rotationQuaternion;
			const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
			let nx = dw * qx + dx * qw + dy * qz - dz * qy;
			let ny = dw * qy - dx * qz + dy * qw + dz * qx;
			let nz = dw * qz + dx * qy - dy * qx + dz * qw;
			let nw = dw * qw - dx * qx - dy * qy - dz * qz;
			const nl = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw) || 1;
			nx /= nl;
			ny /= nl;
			nz /= nl;
			nw /= nl;
			q[0] = nx;
			q[1] = ny;
			q[2] = nz;
			q[3] = nw;
		}
		this._syncPose();
	}
};
function rayIntersectAabb(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ, maxDist) {
	let tmin = 0;
	let tmax = maxDist;
	let hnx = 0, hny = 0, hnz = 0;
	const checkAxis = (o, d, lo, hi, ax, ay, az) => {
		if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
		const inv = 1 / d;
		let t1 = (lo - o) * inv;
		let t2 = (hi - o) * inv;
		let sgn = -1;
		if (t1 > t2) {
			const tmp = t1;
			t1 = t2;
			t2 = tmp;
			sgn = 1;
		}
		if (t1 > tmin) {
			tmin = t1;
			hnx = ax * sgn;
			hny = ay * sgn;
			hnz = az * sgn;
		}
		if (t2 < tmax) tmax = t2;
		return tmin <= tmax;
	};
	if (!checkAxis(ox, dx, minX, maxX, 1, 0, 0)) return null;
	if (!checkAxis(oy, dy, minY, maxY, 0, 1, 0)) return null;
	if (!checkAxis(oz, dz, minZ, maxZ, 0, 0, 1)) return null;
	if (tmin < 0 || tmin > maxDist) return null;
	if (hnx === 0 && hny === 0 && hnz === 0) {
		hnx = -dx;
		hny = -dy;
		hnz = -dz;
	}
	return {
		t: tmin,
		nx: hnx,
		ny: hny,
		nz: hnz
	};
}
function rayIntersectSphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxDist) {
	const mx = ox - cx, my = oy - cy, mz = oz - cz;
	const b = mx * dx + my * dy + mz * dz;
	const c = mx * mx + my * my + mz * mz - r * r;
	if (c > 0 && b > 0) return null;
	const disc = b * b - c;
	if (disc < 0) return null;
	let t = -b - Math.sqrt(disc);
	if (t < 0) t = 0;
	if (t > maxDist) return null;
	const hx = ox + dx * t - cx;
	const hy = oy + dy * t - cy;
	const hz = oz + dz * t - cz;
	const hl = Math.hypot(hx, hy, hz) || 1;
	return {
		t,
		nx: hx / hl,
		ny: hy / hl,
		nz: hz / hl
	};
}
function rayIntersectVerticalLocalCapsule(ox, oy, oz, dx, dy, dz, r, hh, maxDist) {
	let best = null;
	const a = dx * dx + dz * dz;
	if (a > 1e-10) {
		const b = ox * dx + oz * dz;
		const c = ox * ox + oz * oz - r * r;
		const disc = b * b - a * c;
		if (disc >= 0) {
			let t = (-b - Math.sqrt(disc)) / a;
			if (t < 0) t = 0;
			if (t <= maxDist) {
				const yAt = oy + dy * t;
				if (Math.abs(yAt) <= hh) {
					const hx = ox + dx * t;
					const hz = oz + dz * t;
					const hl = Math.hypot(hx, hz) || 1;
					best = {
						t,
						nx: hx / hl,
						ny: 0,
						nz: hz / hl
					};
				}
			}
		}
	}
	const topCap = rayIntersectSphere(ox, oy, oz, dx, dy, dz, 0, hh, 0, r, best ? best.t : maxDist);
	if (topCap && (!best || topCap.t < best.t)) best = topCap;
	const botCap = rayIntersectSphere(ox, oy, oz, dx, dy, dz, 0, -hh, 0, r, best ? best.t : maxDist);
	if (botCap && (!best || botCap.t < best.t)) best = botCap;
	return best;
}
function rayIntersectCollider(col, ox, oy, oz, dx, dy, dz, maxDist) {
	const b = col.aabb;
	if (!rayIntersectAabb(ox, oy, oz, dx, dy, dz, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, maxDist)) return null;
	const s = col.shape;
	if (s.kind === "sphere") {
		const hit = rayIntersectSphere(ox, oy, oz, dx, dy, dz, col.position[0], col.position[1], col.position[2], s.radius, maxDist);
		if (!hit) return null;
		return {
			collider: col,
			distance: hit.t,
			point: [
				ox + dx * hit.t,
				oy + dy * hit.t,
				oz + dz * hit.t
			],
			normal: [
				hit.nx,
				hit.ny,
				hit.nz
			]
		};
	}
	if (s.kind === "box") {
		const locO = [
			0,
			0,
			0
		];
		const locD = [
			0,
			0,
			0
		];
		invRotateVecByQuat(locO, [
			ox - col.position[0],
			oy - col.position[1],
			oz - col.position[2]
		], col.rotationQuaternion);
		invRotateVecByQuat(locD, [
			dx,
			dy,
			dz
		], col.rotationQuaternion);
		const hx = s.halfExtents[0], hy = s.halfExtents[1], hz = s.halfExtents[2];
		const hit = rayIntersectAabb(locO[0], locO[1], locO[2], locD[0], locD[1], locD[2], -hx, -hy, -hz, hx, hy, hz, maxDist);
		if (!hit) return null;
		const wn = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			hit.nx,
			hit.ny,
			hit.nz
		], col.rotationQuaternion);
		return {
			collider: col,
			distance: hit.t,
			point: [
				ox + dx * hit.t,
				oy + dy * hit.t,
				oz + dz * hit.t
			],
			normal: wn
		};
	}
	if (s.kind === "capsule") {
		const locO = [
			0,
			0,
			0
		];
		const locD = [
			0,
			0,
			0
		];
		invRotateVecByQuat(locO, [
			ox - col.position[0],
			oy - col.position[1],
			oz - col.position[2]
		], col.rotationQuaternion);
		invRotateVecByQuat(locD, [
			dx,
			dy,
			dz
		], col.rotationQuaternion);
		const hit = rayIntersectVerticalLocalCapsule(locO[0], locO[1], locO[2], locD[0], locD[1], locD[2], s.radius, s.halfHeight, maxDist);
		if (!hit) return null;
		const wn = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			hit.nx,
			hit.ny,
			hit.nz
		], col.rotationQuaternion);
		return {
			collider: col,
			distance: hit.t,
			point: [
				ox + dx * hit.t,
				oy + dy * hit.t,
				oz + dz * hit.t
			],
			normal: wn
		};
	}
	const steps = Math.min(256, Math.max(16, Math.ceil(maxDist / .5)));
	const dt = maxDist / steps;
	let prevT = 0;
	let prevAbove = oy - s.sampleHeight(ox, oz);
	for (let i = 1; i <= steps; i++) {
		const t = i * dt;
		const px = ox + dx * t;
		const py = oy + dy * t;
		const pz = oz + dz * t;
		if (px < s.minX || px > s.maxX || pz < s.minZ || pz > s.maxZ) {
			prevT = t;
			continue;
		}
		const above = py - s.sampleHeight(px, pz);
		if (above <= 0 && prevAbove >= 0) {
			let lo = prevT;
			let hi = t;
			for (let k = 0; k < 8; k++) {
				const mid = .5 * (lo + hi);
				const mx = ox + dx * mid, my = oy + dy * mid, mz = oz + dz * mid;
				if (my - s.sampleHeight(mx, mz) <= 0) hi = mid;
				else lo = mid;
			}
			const hitT = .5 * (lo + hi);
			const hx = ox + dx * hitT, hz = oz + dz * hitT;
			const hy = s.sampleHeight(hx, hz);
			const eps = .15;
			const hL = s.sampleHeight(hx - eps, hz);
			const hR = s.sampleHeight(hx + eps, hz);
			const hD = s.sampleHeight(hx, hz - eps);
			const hU = s.sampleHeight(hx, hz + eps);
			let nx = hL - hR;
			let ny = 2 * eps;
			let nz = hD - hU;
			const nl = Math.hypot(nx, ny, nz) || 1;
			return {
				collider: col,
				distance: hitT,
				point: [
					hx,
					hy,
					hz
				],
				normal: [
					nx / nl,
					ny / nl,
					nz / nl
				]
			};
		}
		prevT = t;
		prevAbove = above;
	}
	return null;
}
/** Closest point & outward penetration push vector for a sphere `(cx, cy, cz, r)` against `col`. */
function spherePenetrationAgainstCollider(cx, cy, cz, r, col) {
	const b = col.aabb;
	if (cx + r < b.minX || cx - r > b.maxX || cy + r < b.minY || cy - r > b.maxY || cz + r < b.minZ || cz - r > b.maxZ) return null;
	const s = col.shape;
	if (s.kind === "sphere") {
		const dx = cx - col.position[0];
		const dy = cy - col.position[1];
		const dz = cz - col.position[2];
		const dist = Math.hypot(dx, dy, dz);
		const sumR = r + s.radius;
		if (dist >= sumR) return null;
		const nx = dist > 1e-7 ? dx / dist : 0;
		const ny = dist > 1e-7 ? dy / dist : 1;
		const nz = dist > 1e-7 ? dz / dist : 0;
		return {
			depth: sumR - dist,
			nx,
			ny,
			nz,
			contact: [
				col.position[0] + nx * s.radius,
				col.position[1] + ny * s.radius,
				col.position[2] + nz * s.radius
			]
		};
	}
	if (s.kind === "box") {
		const loc = [
			0,
			0,
			0
		];
		invRotateVecByQuat(loc, [
			cx - col.position[0],
			cy - col.position[1],
			cz - col.position[2]
		], col.rotationQuaternion);
		const hx = s.halfExtents[0], hy = s.halfExtents[1], hz = s.halfExtents[2];
		const qx = clamp(loc[0], -hx, hx);
		const qy = clamp(loc[1], -hy, hy);
		const qz = clamp(loc[2], -hz, hz);
		const dx = loc[0] - qx;
		const dy = loc[1] - qy;
		const dz = loc[2] - qz;
		const dist2 = dx * dx + dy * dy + dz * dz;
		if (dist2 >= r * r) return null;
		let lnx = 0, lny = 1, lnz = 0;
		let depth = 0;
		let cLoc = [
			qx,
			qy,
			qz
		];
		if (dist2 > 1e-12) {
			const dist = Math.sqrt(dist2);
			lnx = dx / dist;
			lny = dy / dist;
			lnz = dz / dist;
			depth = r - dist;
		} else {
			const px = hx - Math.abs(loc[0]);
			const py = hy - Math.abs(loc[1]);
			const pz = hz - Math.abs(loc[2]);
			if (py <= px && py <= pz) {
				lnx = 0;
				lny = loc[1] >= 0 ? 1 : -1;
				lnz = 0;
				depth = py + r;
				cLoc = [
					loc[0],
					lny * hy,
					loc[2]
				];
			} else if (px <= pz) {
				lnx = loc[0] >= 0 ? 1 : -1;
				lny = 0;
				lnz = 0;
				depth = px + r;
				cLoc = [
					lnx * hx,
					loc[1],
					loc[2]
				];
			} else {
				lnx = 0;
				lny = 0;
				lnz = loc[2] >= 0 ? 1 : -1;
				depth = pz + r;
				cLoc = [
					loc[0],
					loc[1],
					lnz * hz
				];
			}
		}
		const wn = [
			0,
			0,
			0
		];
		const wc = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			lnx,
			lny,
			lnz
		], col.rotationQuaternion);
		rotateVecByQuat(wc, cLoc, col.rotationQuaternion);
		wc[0] += col.position[0];
		wc[1] += col.position[1];
		wc[2] += col.position[2];
		return {
			depth,
			nx: wn[0],
			ny: wn[1],
			nz: wn[2],
			contact: wc
		};
	}
	if (s.kind === "capsule") {
		const loc = [
			0,
			0,
			0
		];
		invRotateVecByQuat(loc, [
			cx - col.position[0],
			cy - col.position[1],
			cz - col.position[2]
		], col.rotationQuaternion);
		const segY = clamp(loc[1], -s.halfHeight, s.halfHeight);
		const dx = loc[0];
		const dy = loc[1] - segY;
		const dz = loc[2];
		const dist = Math.hypot(dx, dy, dz);
		const sumR = r + s.radius;
		if (dist >= sumR) return null;
		const lnx = dist > 1e-7 ? dx / dist : 1;
		const lny = dist > 1e-7 ? dy / dist : 0;
		const lnz = dist > 1e-7 ? dz / dist : 0;
		const wn = [
			0,
			0,
			0
		];
		const wc = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			lnx,
			lny,
			lnz
		], col.rotationQuaternion);
		rotateVecByQuat(wc, [
			lnx * s.radius,
			segY + lny * s.radius,
			lnz * s.radius
		], col.rotationQuaternion);
		wc[0] += col.position[0];
		wc[1] += col.position[1];
		wc[2] += col.position[2];
		return {
			depth: sumR - dist,
			nx: wn[0],
			ny: wn[1],
			nz: wn[2],
			contact: wc
		};
	}
	if (cx < s.minX || cx > s.maxX || cz < s.minZ || cz > s.maxZ) return null;
	const h = s.sampleHeight(cx, cz);
	if (cy - r >= h) return null;
	const eps = .15;
	const hL = s.sampleHeight(cx - eps, cz);
	const hR = s.sampleHeight(cx + eps, cz);
	const hD = s.sampleHeight(cx, cz - eps);
	const hU = s.sampleHeight(cx, cz + eps);
	let nx = hL - hR;
	let ny = 2 * eps;
	let nz = hD - hU;
	const nl = Math.hypot(nx, ny, nz) || 1;
	nx /= nl;
	ny /= nl;
	nz /= nl;
	const depth = (h - (cy - r)) * ny;
	if (depth <= 0) return null;
	return {
		depth,
		nx,
		ny,
		nz,
		contact: [
			cx,
			h,
			cz
		]
	};
}
/** Check upright capsule (`footPos = [fx, fy, fz]`, `radius`, `totalHeight`) penetration against `col`. */
function uprightCapsulePenetration(fx, fy, fz, radius, totalHeight, col) {
	const r = Math.max(.01, radius);
	const h = Math.max(r * 2, totalHeight);
	const botY = fy + r;
	const topY = fy + h - r;
	const midY = .5 * (botY + topY);
	const ySamples = topY - botY > 1e-4 ? [
		botY,
		midY,
		topY
	] : [botY];
	let best = null;
	for (let i = 0; i < ySamples.length; i++) {
		const pen = spherePenetrationAgainstCollider(fx, ySamples[i], fz, r, col);
		if (pen && (!best || pen.depth > best.depth)) best = {
			depth: pen.depth,
			nx: pen.nx,
			ny: pen.ny,
			nz: pen.nz
		};
	}
	return best;
}
const MF_MAX = 32;
const MF_STRIDE = 7;
const _mf = /* @__PURE__ */ new Float64Array(224);
let _mfCount = 0;
function mfAdd(px, py, pz, nx, ny, nz, sep) {
	if (_mfCount >= MF_MAX) return;
	const o = _mfCount * MF_STRIDE;
	_mf[o] = px;
	_mf[o + 1] = py;
	_mf[o + 2] = pz;
	_mf[o + 3] = nx;
	_mf[o + 4] = ny;
	_mf[o + 5] = nz;
	_mf[o + 6] = sep;
	_mfCount++;
}
function mfFlipFrom(start) {
	for (let i = start; i < _mfCount; i++) {
		const o = i * MF_STRIDE;
		_mf[o + 3] = -_mf[o + 3];
		_mf[o + 4] = -_mf[o + 4];
		_mf[o + 5] = -_mf[o + 5];
	}
}
/** Write the world-space X, Y and Z axes of rotation `q` to `out[o .. o + 8]`. */
function quatAxes(out, o, q) {
	const x = q[0], y = q[1], z = q[2], w = q[3];
	const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
	out[o] = 1 - 2 * (yy + zz);
	out[o + 1] = 2 * (xy + wz);
	out[o + 2] = 2 * (xz - wy);
	out[o + 3] = 2 * (xy - wz);
	out[o + 4] = 1 - 2 * (xx + zz);
	out[o + 5] = 2 * (yz + wx);
	out[o + 6] = 2 * (xz + wy);
	out[o + 7] = 2 * (yz - wx);
	out[o + 8] = 1 - 2 * (xx + yy);
}
const _axS = /* @__PURE__ */ new Float64Array(9);
const _axA = /* @__PURE__ */ new Float64Array(9);
const _axB = /* @__PURE__ */ new Float64Array(9);
function contactSpherePair(ax, ay, az, ra, bx, by, bz, rb, margin) {
	const dx = ax - bx, dy = ay - by, dz = az - bz;
	const d2 = dx * dx + dy * dy + dz * dz;
	const reach = ra + rb + margin;
	if (d2 >= reach * reach) return;
	const dist = Math.sqrt(d2);
	let nx = 0, ny = 1, nz = 0;
	if (dist > 1e-9) {
		nx = dx / dist;
		ny = dy / dist;
		nz = dz / dist;
	}
	const sep = dist - ra - rb;
	const k = rb + sep * .5;
	mfAdd(bx + nx * k, by + ny * k, bz + nz * k, nx, ny, nz, sep);
}
/** Arguments of `contactSphereCollider`: centre x, y, z, radius, margin. Passed in an array because numeric call arguments can cost a heap allocation each. */
const _probe = /* @__PURE__ */ new Float64Array(5);
/** Sphere (centre and radius in `_probe`) as shape A against collider `col` as shape B. The radius may be `0` to test a single point. */
function contactSphereCollider(col) {
	const cx = _probe[0], cy = _probe[1], cz = _probe[2], r = _probe[3], margin = _probe[4];
	const s = col.shape;
	const p = col.position;
	if (s.kind === "sphere") {
		contactSpherePair(cx, cy, cz, r, p[0], p[1], p[2], s.radius, margin);
		return;
	}
	if (s.kind === "capsule") {
		quatAxes(_axS, 0, col.rotationQuaternion);
		const ux = _axS[3], uy = _axS[4], uz = _axS[5];
		const t = clamp((cx - p[0]) * ux + (cy - p[1]) * uy + (cz - p[2]) * uz, -s.halfHeight, s.halfHeight);
		contactSpherePair(cx, cy, cz, r, p[0] + ux * t, p[1] + uy * t, p[2] + uz * t, s.radius, margin);
		return;
	}
	if (s.kind === "box") {
		quatAxes(_axS, 0, col.rotationQuaternion);
		const dx = cx - p[0], dy = cy - p[1], dz = cz - p[2];
		const lx = dx * _axS[0] + dy * _axS[1] + dz * _axS[2];
		const ly = dx * _axS[3] + dy * _axS[4] + dz * _axS[5];
		const lz = dx * _axS[6] + dy * _axS[7] + dz * _axS[8];
		const hx = s.halfExtents[0], hy = s.halfExtents[1], hz = s.halfExtents[2];
		const ex = lx - clamp(lx, -hx, hx);
		const ey = ly - clamp(ly, -hy, hy);
		const ez = lz - clamp(lz, -hz, hz);
		const d2 = ex * ex + ey * ey + ez * ez;
		let nlx = 0, nly = 0, nlz = 0, sep = 0;
		if (d2 > 1e-18) {
			const reach = r + margin;
			if (d2 >= reach * reach) return;
			const dist = Math.sqrt(d2);
			nlx = ex / dist;
			nly = ey / dist;
			nlz = ez / dist;
			sep = dist - r;
		} else {
			const px = hx - Math.abs(lx), py = hy - Math.abs(ly), pz = hz - Math.abs(lz);
			if (py <= px && py <= pz) {
				nly = ly >= 0 ? 1 : -1;
				sep = -py - r;
			} else if (px <= pz) {
				nlx = lx >= 0 ? 1 : -1;
				sep = -px - r;
			} else {
				nlz = lz >= 0 ? 1 : -1;
				sep = -pz - r;
			}
		}
		const nx = _axS[0] * nlx + _axS[3] * nly + _axS[6] * nlz;
		const ny = _axS[1] * nlx + _axS[4] * nly + _axS[7] * nlz;
		const nz = _axS[2] * nlx + _axS[5] * nly + _axS[8] * nlz;
		const k = r + sep * .5;
		mfAdd(cx - nx * k, cy - ny * k, cz - nz * k, nx, ny, nz, sep);
		return;
	}
	if (cx < s.minX || cx > s.maxX || cz < s.minZ || cz > s.maxZ) return;
	const h = s.sampleHeight(cx, cz);
	if ((cy - h) * .5 - r >= margin) return;
	const eps = .15;
	let nx = s.sampleHeight(cx - eps, cz) - s.sampleHeight(cx + eps, cz);
	let ny = 2 * eps;
	let nz = s.sampleHeight(cx, cz - eps) - s.sampleHeight(cx, cz + eps);
	const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
	nx /= nl;
	ny /= nl;
	nz /= nl;
	const sep = (cy - h) * ny - r;
	if (sep >= margin) return;
	const k = r + sep * .5;
	mfAdd(cx - nx * k, cy - ny * k, cz - nz * k, nx, ny, nz, sep);
}
let _segS = 0;
let _segT = 0;
/** Closest points of segments `p1 + s * d1` and `p2 + t * d2` (`s`, `t` in `0..1`); the result is left in `_segS` / `_segT`. */
function closestSegmentSegment(p1x, p1y, p1z, d1x, d1y, d1z, p2x, p2y, p2z, d2x, d2y, d2z) {
	const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
	const a = d1x * d1x + d1y * d1y + d1z * d1z;
	const e = d2x * d2x + d2y * d2y + d2z * d2z;
	const f = d2x * rx + d2y * ry + d2z * rz;
	let s = 0, t = 0;
	if (a <= 1e-12 && e <= 1e-12) {
		s = 0;
		t = 0;
	} else if (a <= 1e-12) t = clamp(f / e, 0, 1);
	else {
		const c = d1x * rx + d1y * ry + d1z * rz;
		if (e <= 1e-12) s = clamp(-c / a, 0, 1);
		else {
			const b = d1x * d2x + d1y * d2y + d1z * d2z;
			const den = a * e - b * b;
			s = den > 1e-12 ? clamp((b * f - c * e) / den, 0, 1) : .5;
			t = (b * s + f) / e;
			if (t < 0) {
				t = 0;
				s = clamp(-c / a, 0, 1);
			} else if (t > 1) {
				t = 1;
				s = clamp((b - c) / a, 0, 1);
			}
		}
	}
	_segS = s;
	_segT = t;
}
function boxPointDist2(x, y, z, hx, hy, hz) {
	const ex = x - clamp(x, -hx, hx), ey = y - clamp(y, -hy, hy), ez = z - clamp(z, -hz, hz);
	return ex * ex + ey * ey + ez * ez;
}
/** Capsule collider `A` against collider `B`. */
function contactCapsuleCollider(A, B, margin) {
	const sa = A.shape;
	const ra = sa.radius, hh = sa.halfHeight;
	const pa = A.position;
	quatAxes(_axA, 0, A.rotationQuaternion);
	const ux = _axA[3], uy = _axA[4], uz = _axA[5];
	const sb = B.shape;
	const pb = B.position;
	if (sb.kind === "sphere") {
		const t = clamp((pb[0] - pa[0]) * ux + (pb[1] - pa[1]) * uy + (pb[2] - pa[2]) * uz, -hh, hh);
		contactSpherePair(pa[0] + ux * t, pa[1] + uy * t, pa[2] + uz * t, ra, pb[0], pb[1], pb[2], sb.radius, margin);
		return;
	}
	if (sb.kind === "capsule") {
		quatAxes(_axB, 0, B.rotationQuaternion);
		const vx = _axB[3], vy = _axB[4], vz = _axB[5];
		const hb = sb.halfHeight, rb = sb.radius;
		const a0x = pa[0] - ux * hh, a0y = pa[1] - uy * hh, a0z = pa[2] - uz * hh;
		const b0x = pb[0] - vx * hb, b0y = pb[1] - vy * hb, b0z = pb[2] - vz * hb;
		const start = _mfCount;
		if (Math.abs(ux * vx + uy * vy + uz * vz) > .985 && hh > 1e-4 && hb > 1e-4) {
			for (let k = -1; k <= 1; k += 2) {
				const ex = pa[0] + ux * hh * k, ey = pa[1] + uy * hh * k, ez = pa[2] + uz * hh * k;
				const t = clamp((ex - pb[0]) * vx + (ey - pb[1]) * vy + (ez - pb[2]) * vz, -hb, hb);
				const before = _mfCount;
				contactSpherePair(ex, ey, ez, ra, pb[0] + vx * t, pb[1] + vy * t, pb[2] + vz * t, rb, margin);
				if (_mfCount > before && before > start && mfDuplicateOfEarlier(start, before)) _mfCount = before;
			}
			for (let k = -1; k <= 1; k += 2) {
				const fx = pb[0] + vx * hb * k, fy = pb[1] + vy * hb * k, fz = pb[2] + vz * hb * k;
				const t = clamp((fx - pa[0]) * ux + (fy - pa[1]) * uy + (fz - pa[2]) * uz, -hh, hh);
				const before = _mfCount;
				contactSpherePair(pa[0] + ux * t, pa[1] + uy * t, pa[2] + uz * t, ra, fx, fy, fz, rb, margin);
				if (_mfCount > before && before > start && mfDuplicateOfEarlier(start, before)) _mfCount = before;
			}
			if (_mfCount > start) return;
		}
		closestSegmentSegment(a0x, a0y, a0z, ux * 2 * hh, uy * 2 * hh, uz * 2 * hh, b0x, b0y, b0z, vx * 2 * hb, vy * 2 * hb, vz * 2 * hb);
		const s = _segS * 2 * hh, t = _segT * 2 * hb;
		contactSpherePair(a0x + ux * s, a0y + uy * s, a0z + uz * s, ra, b0x + vx * t, b0y + vy * t, b0z + vz * t, rb, margin);
		return;
	}
	if (sb.kind === "box") {
		quatAxes(_axB, 0, B.rotationQuaternion);
		const dx = pa[0] - pb[0], dy = pa[1] - pb[1], dz = pa[2] - pb[2];
		const cx = dx * _axB[0] + dy * _axB[1] + dz * _axB[2];
		const cy = dx * _axB[3] + dy * _axB[4] + dz * _axB[5];
		const cz = dx * _axB[6] + dy * _axB[7] + dz * _axB[8];
		const lx = ux * _axB[0] + uy * _axB[1] + uz * _axB[2];
		const ly = ux * _axB[3] + uy * _axB[4] + uz * _axB[5];
		const lz = ux * _axB[6] + uy * _axB[7] + uz * _axB[8];
		const hx = sb.halfExtents[0], hy = sb.halfExtents[1], hz = sb.halfExtents[2];
		let lo = -hh, hi = hh;
		for (let i = 0; i < 28 && hi - lo > 1e-5; i++) {
			const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
			if (boxPointDist2(cx + lx * m1, cy + ly * m1, cz + lz * m1, hx, hy, hz) <= boxPointDist2(cx + lx * m2, cy + ly * m2, cz + lz * m2, hx, hy, hz)) hi = m2;
			else lo = m1;
		}
		const tBest = .5 * (lo + hi);
		_probe[3] = ra;
		_probe[4] = margin;
		_probe[0] = pa[0] + ux * tBest;
		_probe[1] = pa[1] + uy * tBest;
		_probe[2] = pa[2] + uz * tBest;
		contactSphereCollider(B);
		const tol = Math.max(.02, ra * .25);
		if (tBest > -hh + tol) {
			_probe[0] = pa[0] - ux * hh;
			_probe[1] = pa[1] - uy * hh;
			_probe[2] = pa[2] - uz * hh;
			contactSphereCollider(B);
		}
		if (tBest < hh - tol) {
			_probe[0] = pa[0] + ux * hh;
			_probe[1] = pa[1] + uy * hh;
			_probe[2] = pa[2] + uz * hh;
			contactSphereCollider(B);
		}
		return;
	}
	_probe[3] = ra;
	_probe[4] = margin;
	_probe[0] = pa[0] - ux * hh;
	_probe[1] = pa[1] - uy * hh;
	_probe[2] = pa[2] - uz * hh;
	contactSphereCollider(B);
	if (hh > 1e-4) {
		_probe[0] = pa[0] + ux * hh;
		_probe[1] = pa[1] + uy * hh;
		_probe[2] = pa[2] + uz * hh;
		contactSphereCollider(B);
	}
	if (hh > ra) {
		_probe[0] = pa[0];
		_probe[1] = pa[1];
		_probe[2] = pa[2];
		contactSphereCollider(B);
	}
}
/** Whether manifold point `idx` lies within 2 cm of a point in `start .. idx - 1`. */
function mfDuplicateOfEarlier(start, idx) {
	const o = idx * MF_STRIDE;
	const px = _mf[o], py = _mf[o + 1], pz = _mf[o + 2];
	for (let i = start; i < idx; i++) {
		const io = i * MF_STRIDE;
		const dx = _mf[io] - px, dy = _mf[io + 1] - py, dz = _mf[io + 2] - pz;
		if (dx * dx + dy * dy + dz * dz < 4e-4) return true;
	}
	return false;
}
const _bbR = /* @__PURE__ */ new Float64Array(9);
const _bbAbs = /* @__PURE__ */ new Float64Array(9);
const _polyA = /* @__PURE__ */ new Float64Array(48);
const _polyB = /* @__PURE__ */ new Float64Array(48);
const _cornerSep = /* @__PURE__ */ new Float64Array(8);
/** Clip polygon `src` (`n` points of `x, y, depth`) against `sign * coord[axis] <= limit`; returns the new point count in `dst`. */
function clipPolygon(src, n, dst, axis, sign, limit) {
	let m = 0;
	for (let i = 0; i < n; i++) {
		const a = i * 3, b = (i + 1) % n * 3;
		const da = sign * src[a + axis] - limit;
		const db = sign * src[b + axis] - limit;
		if (da <= 0) {
			dst[m * 3] = src[a];
			dst[m * 3 + 1] = src[a + 1];
			dst[m * 3 + 2] = src[a + 2];
			m++;
		}
		if (da < 0 && db > 0 || da > 0 && db < 0) {
			const t = da / (da - db);
			dst[m * 3] = src[a] + (src[b] - src[a]) * t;
			dst[m * 3 + 1] = src[a + 1] + (src[b + 1] - src[a + 1]) * t;
			dst[m * 3 + 2] = src[a + 2] + (src[b + 2] - src[a + 2]) * t;
			m++;
		}
		if (m >= 15) break;
	}
	return m;
}
/**
* Face contact of two boxes: the face of the incident box that looks most toward reference face `axis` is clipped
* against the side planes of the reference face, and every clipped corner closer than `margin` becomes a point.
* `normalSign` is `-1` when the reference box is shape A (the stored normal points from B toward A).
*/
function contactBoxFace(rp, rAx, rh, ip, iAx, ih, axis, normalSign, margin) {
	const ao = axis * 3;
	let nx = rAx[ao], ny = rAx[ao + 1], nz = rAx[ao + 2];
	if ((ip[0] - rp[0]) * nx + (ip[1] - rp[1]) * ny + (ip[2] - rp[2]) * nz < 0) {
		nx = -nx;
		ny = -ny;
		nz = -nz;
	}
	let j = 0, jDot = 0;
	for (let k = 0; k < 3; k++) {
		const d = nx * iAx[k * 3] + ny * iAx[k * 3 + 1] + nz * iAx[k * 3 + 2];
		if (Math.abs(d) > Math.abs(jDot)) {
			jDot = d;
			j = k;
		}
	}
	const fs = jDot > 0 ? -1 : 1;
	const j1 = (j + 1) % 3, j2 = (j + 2) % 3;
	const fcx = ip[0] + iAx[j * 3] * fs * ih[j];
	const fcy = ip[1] + iAx[j * 3 + 1] * fs * ih[j];
	const fcz = ip[2] + iAx[j * 3 + 2] * fs * ih[j];
	const e1x = iAx[j1 * 3] * ih[j1], e1y = iAx[j1 * 3 + 1] * ih[j1], e1z = iAx[j1 * 3 + 2] * ih[j1];
	const e2x = iAx[j2 * 3] * ih[j2], e2y = iAx[j2 * 3 + 1] * ih[j2], e2z = iAx[j2 * 3 + 2] * ih[j2];
	const u = (axis + 1) % 3, v = (axis + 2) % 3;
	const uo = u * 3, vo = v * 3;
	const rcx = rp[0] + nx * rh[axis], rcy = rp[1] + ny * rh[axis], rcz = rp[2] + nz * rh[axis];
	for (let c = 0; c < 4; c++) {
		const s1 = c === 0 || c === 3 ? -1 : 1;
		const s2 = c < 2 ? -1 : 1;
		const wx = fcx + e1x * s1 + e2x * s2 - rcx;
		const wy = fcy + e1y * s1 + e2y * s2 - rcy;
		const wz = fcz + e1z * s1 + e2z * s2 - rcz;
		_polyA[c * 3] = wx * rAx[uo] + wy * rAx[uo + 1] + wz * rAx[uo + 2];
		_polyA[c * 3 + 1] = wx * rAx[vo] + wy * rAx[vo + 1] + wz * rAx[vo + 2];
		_polyA[c * 3 + 2] = wx * nx + wy * ny + wz * nz;
	}
	let n = 4;
	n = clipPolygon(_polyA, n, _polyB, 0, 1, rh[u]);
	n = clipPolygon(_polyB, n, _polyA, 0, -1, rh[u]);
	n = clipPolygon(_polyA, n, _polyB, 1, 1, rh[v]);
	n = clipPolygon(_polyB, n, _polyA, 1, -1, rh[v]);
	for (let i = 0; i < n; i++) {
		const x = _polyA[i * 3], y = _polyA[i * 3 + 1], d = _polyA[i * 3 + 2];
		if (d >= margin) continue;
		const hd = d * .5;
		mfAdd(rcx + rAx[uo] * x + rAx[vo] * y + nx * hd, rcy + rAx[uo + 1] * x + rAx[vo + 1] * y + ny * hd, rcz + rAx[uo + 2] * x + rAx[vo + 2] * y + nz * hd, nx * normalSign, ny * normalSign, nz * normalSign, d);
	}
}
/** Box against box: separating-axis test over the 15 candidate axes, then face clipping or the closest points of two edges. */
function contactBoxBox(A, B, margin) {
	const ha = A.shape.halfExtents;
	const hb = B.shape.halfExtents;
	const pa = A.position, pb = B.position;
	quatAxes(_axA, 0, A.rotationQuaternion);
	quatAxes(_axB, 0, B.rotationQuaternion);
	const dx = pb[0] - pa[0], dy = pb[1] - pa[1], dz = pb[2] - pa[2];
	for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
		const r = _axA[i * 3] * _axB[j * 3] + _axA[i * 3 + 1] * _axB[j * 3 + 1] + _axA[i * 3 + 2] * _axB[j * 3 + 2];
		_bbR[i * 3 + j] = r;
		_bbAbs[i * 3 + j] = Math.abs(r) + 1e-9;
	}
	let sA = -1e400, iA = 0;
	for (let i = 0; i < 3; i++) {
		const d = dx * _axA[i * 3] + dy * _axA[i * 3 + 1] + dz * _axA[i * 3 + 2];
		const s = Math.abs(d) - ha[i] - (_bbAbs[i * 3] * hb[0] + _bbAbs[i * 3 + 1] * hb[1] + _bbAbs[i * 3 + 2] * hb[2]);
		if (s >= margin) return;
		if (s > sA) {
			sA = s;
			iA = i;
		}
	}
	let sB = -1e400, iB = 0;
	for (let j = 0; j < 3; j++) {
		const d = dx * _axB[j * 3] + dy * _axB[j * 3 + 1] + dz * _axB[j * 3 + 2];
		const s = Math.abs(d) - hb[j] - (_bbAbs[j] * ha[0] + _bbAbs[3 + j] * ha[1] + _bbAbs[6 + j] * ha[2]);
		if (s >= margin) return;
		if (s > sB) {
			sB = s;
			iB = j;
		}
	}
	let sE = -1e400, eI = -1, eJ = -1, elx = 0, ely = 0, elz = 0;
	for (let i = 0; i < 3; i++) {
		const aix = _axA[i * 3], aiy = _axA[i * 3 + 1], aiz = _axA[i * 3 + 2];
		for (let j = 0; j < 3; j++) {
			const bjx = _axB[j * 3], bjy = _axB[j * 3 + 1], bjz = _axB[j * 3 + 2];
			let lx = aiy * bjz - aiz * bjy, ly = aiz * bjx - aix * bjz, lz = aix * bjy - aiy * bjx;
			const l2 = lx * lx + ly * ly + lz * lz;
			if (l2 < 1e-6) continue;
			const il = 1 / Math.sqrt(l2);
			lx *= il;
			ly *= il;
			lz *= il;
			let d = dx * lx + dy * ly + dz * lz;
			if (d < 0) {
				d = -d;
				lx = -lx;
				ly = -ly;
				lz = -lz;
			}
			let ra = 0, rb = 0;
			for (let k = 0; k < 3; k++) {
				ra += Math.abs(_axA[k * 3] * lx + _axA[k * 3 + 1] * ly + _axA[k * 3 + 2] * lz) * ha[k];
				rb += Math.abs(_axB[k * 3] * lx + _axB[k * 3 + 1] * ly + _axB[k * 3 + 2] * lz) * hb[k];
			}
			const s = d - ra - rb;
			if (s >= margin) return;
			if (s > sE) {
				sE = s;
				eI = i;
				eJ = j;
				elx = lx;
				ely = ly;
				elz = lz;
			}
		}
	}
	const sF = Math.max(sA, sB);
	if (eI >= 0 && sE > sF + .005 + .05 * Math.abs(sF)) {
		let cax = pa[0], cay = pa[1], caz = pa[2];
		let cbx = pb[0], cby = pb[1], cbz = pb[2];
		for (let k = 0; k < 3; k++) {
			if (k !== eI) {
				const sg = _axA[k * 3] * elx + _axA[k * 3 + 1] * ely + _axA[k * 3 + 2] * elz >= 0 ? ha[k] : -ha[k];
				cax += _axA[k * 3] * sg;
				cay += _axA[k * 3 + 1] * sg;
				caz += _axA[k * 3 + 2] * sg;
			}
			if (k !== eJ) {
				const sg = _axB[k * 3] * elx + _axB[k * 3 + 1] * ely + _axB[k * 3 + 2] * elz >= 0 ? -hb[k] : hb[k];
				cbx += _axB[k * 3] * sg;
				cby += _axB[k * 3 + 1] * sg;
				cbz += _axB[k * 3 + 2] * sg;
			}
		}
		const la = ha[eI], lb = hb[eJ];
		const ax = _axA[eI * 3], ay = _axA[eI * 3 + 1], az = _axA[eI * 3 + 2];
		const bx = _axB[eJ * 3], by = _axB[eJ * 3 + 1], bz = _axB[eJ * 3 + 2];
		closestSegmentSegment(cax - ax * la, cay - ay * la, caz - az * la, ax * 2 * la, ay * 2 * la, az * 2 * la, cbx - bx * lb, cby - by * lb, cbz - bz * lb, bx * 2 * lb, by * 2 * lb, bz * 2 * lb);
		const s = (_segS * 2 - 1) * la, t = (_segT * 2 - 1) * lb;
		const qax = cax + ax * s, qay = cay + ay * s, qaz = caz + az * s;
		const qbx = cbx + bx * t, qby = cby + by * t, qbz = cbz + bz * t;
		const sep = (qbx - qax) * elx + (qby - qay) * ely + (qbz - qaz) * elz;
		mfAdd(.5 * (qax + qbx), .5 * (qay + qby), .5 * (qaz + qbz), -elx, -ely, -elz, sep);
		return;
	}
	if (sA >= sB - .002) contactBoxFace(pa, _axA, ha, pb, _axB, hb, iA, -1, margin);
	else contactBoxFace(pb, _axB, hb, pa, _axA, ha, iB, 1, margin);
}
/** Box collider `A` against collider `B`. */
function contactBoxCollider(A, B, margin) {
	const sb = B.shape;
	if (sb.kind === "box") {
		contactBoxBox(A, B, margin);
		return;
	}
	const start = _mfCount;
	if (sb.kind === "sphere") {
		_probe[0] = B.position[0];
		_probe[1] = B.position[1];
		_probe[2] = B.position[2];
		_probe[3] = sb.radius;
		_probe[4] = margin;
		contactSphereCollider(A);
		mfFlipFrom(start);
		return;
	}
	if (sb.kind === "capsule") {
		contactCapsuleCollider(B, A, margin);
		mfFlipFrom(start);
		return;
	}
	const h = A.shape.halfExtents;
	const p = A.position;
	quatAxes(_axA, 0, A.rotationQuaternion);
	_probe[3] = 0;
	_probe[4] = margin;
	for (let pass = 0; pass < 2; pass++) for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) for (let iz = -1; iz <= 1; iz++) {
		const isCorner = ix !== 0 && iy !== 0 && iz !== 0;
		if (isCorner !== (pass === 0) || ix === 0 && iy === 0 && iz === 0) continue;
		const lx = ix * h[0], ly = iy * h[1], lz = iz * h[2];
		_probe[0] = p[0] + _axA[0] * lx + _axA[3] * ly + _axA[6] * lz;
		_probe[1] = p[1] + _axA[1] * lx + _axA[4] * ly + _axA[7] * lz;
		_probe[2] = p[2] + _axA[2] * lx + _axA[5] * ly + _axA[8] * lz;
		const before = _mfCount;
		contactSphereCollider(B);
		const hit = _mfCount > before;
		if (isCorner) {
			_cornerSep[(ix + 1) / 2 + (iy + 1) + (iz + 1) * 2] = hit ? _mf[before * MF_STRIDE + 6] : 1e400;
			continue;
		}
		if (!hit) continue;
		let sum = 0, n = 0;
		for (let cx = -1; cx <= 1; cx += 2) {
			if (ix !== 0 && cx !== ix) continue;
			for (let cy = -1; cy <= 1; cy += 2) {
				if (iy !== 0 && cy !== iy) continue;
				for (let cz = -1; cz <= 1; cz += 2) {
					if (iz !== 0 && cz !== iz) continue;
					sum += _cornerSep[(cx + 1) / 2 + (cy + 1) + (cz + 1) * 2];
					n++;
				}
			}
		}
		if (_mf[before * MF_STRIDE + 6] >= sum / n - .005) _mfCount = before;
	}
}
/** Fill the manifold buffer with the contact points of body collider `A` against collider `B` (normals from B toward A). */
function collideColliders(A, B, margin) {
	_mfCount = 0;
	const ka = A.shape.kind;
	if (ka === "sphere") {
		_probe[0] = A.position[0];
		_probe[1] = A.position[1];
		_probe[2] = A.position[2];
		_probe[3] = A.shape.radius;
		_probe[4] = margin;
		contactSphereCollider(B);
	} else if (ka === "capsule") contactCapsuleCollider(A, B, margin);
	else if (ka === "box") contactBoxCollider(A, B, margin);
}
const C_STRIDE = 64;
const C_PX = 48;
const C_PY = 49;
const C_PZ = 50;
const C_SEP = 51;
const C_BIAS = 52;
const C_VN0 = 53;
const C_PRED = 54;
const C_REST = 55;
const C_MU = 56;
const C_ROLL = 57;
const C_JN = 58;
const C_JRX = 61;
const C_JRY = 62;
const C_JRZ = 63;
/** Contacts are generated this far ahead of touching (plus the distance the body can travel in the substep). */
const CONTACT_MARGIN = .02;
/** Overlap that is left alone, so resting contacts do not flicker on and off. */
const CONTACT_SLOP = .005;
/** Share of the remaining overlap removed per correction pass, and the most one pass may move a body (metres). */
const CORRECTION_RATE = .2;
const CORRECTION_MAX = .2;
/** A contact point this close (metres) to one of the previous substep is the same contact and inherits its impulse. */
const WARM_START_DISTANCE = .03;
/** Stands in for the velocity of a static collider. Every impulse it receives is scaled by an inverse mass of 0. */
const ZERO_VELOCITY = [
	0,
	0,
	0
];
function compareColliderMinX(a, b) {
	return a.aabb.minX - b.aabb.minX;
}
/**
* Lever arm of the rolling resistance: the radius a round body rolls on. A box has none: its faces and edges already
* resist rotation through several contact points, and an extra torque there only disturbs a resting stack.
*/
function bodyRollRadius(b) {
	const sh = b.collider.shape;
	return sh.kind === "sphere" || sh.kind === "capsule" ? sh.radius : 0;
}
function findBodyRoot(b) {
	let root = b;
	while (root._ufParent !== root) root = root._ufParent;
	while (b._ufParent !== root) {
		const next = b._ufParent;
		b._ufParent = root;
		b = next;
	}
	return root;
}
function unionBodies(a, b) {
	const ra = findBodyRoot(a), rb = findBodyRoot(b);
	if (ra !== rb) ra._ufParent = rb;
}
let _nextJointSeq = 1;
/**
* 3D Point-to-Point Ball-and-Socket Joint with optional anatomical Swing-Cone Angular Limit (`@holtjs/stage/physics3d`).
* Solves the exact `3x3` coupled translational + rotational effective-mass impulse matrix plus Baumgarte & split-position stabilization.
*/
var BallSocketJoint3D = class {
	constructor(opts) {
		var _opts$id3, _opts$bodyB, _opts$localAxisA, _opts$localAxisB, _opts$stiffness, _opts$collideConnecte;
		_defineProperty(this, "id", void 0);
		_defineProperty(this, "bodyA", void 0);
		_defineProperty(this, "bodyB", void 0);
		_defineProperty(this, "localAnchorA", void 0);
		_defineProperty(this, "localAnchorB", void 0);
		_defineProperty(this, "maxConeAngleRad", void 0);
		_defineProperty(this, "localAxisA", void 0);
		_defineProperty(this, "localAxisB", void 0);
		_defineProperty(this, "stiffness", void 0);
		_defineProperty(this, "collideConnected", void 0);
		_defineProperty(this, "enabled", true);
		this.id = (_opts$id3 = opts.id) !== null && _opts$id3 !== void 0 ? _opts$id3 : `joint3d_${_nextJointSeq++}`;
		this.bodyA = opts.bodyA;
		this.bodyB = (_opts$bodyB = opts.bodyB) !== null && _opts$bodyB !== void 0 ? _opts$bodyB : null;
		this.localAnchorA = [
			opts.localAnchorA[0],
			opts.localAnchorA[1],
			opts.localAnchorA[2]
		];
		this.localAnchorB = [
			opts.localAnchorB[0],
			opts.localAnchorB[1],
			opts.localAnchorB[2]
		];
		this.maxConeAngleRad = opts.maxConeAngleRad != null ? Math.max(.02, Math.min(Math.PI, opts.maxConeAngleRad)) : null;
		const axA = (_opts$localAxisA = opts.localAxisA) !== null && _opts$localAxisA !== void 0 ? _opts$localAxisA : [
			0,
			1,
			0
		];
		const lA = Math.hypot(axA[0], axA[1], axA[2]) || 1;
		this.localAxisA = [
			axA[0] / lA,
			axA[1] / lA,
			axA[2] / lA
		];
		const axB = (_opts$localAxisB = opts.localAxisB) !== null && _opts$localAxisB !== void 0 ? _opts$localAxisB : [
			0,
			1,
			0
		];
		const lB = Math.hypot(axB[0], axB[1], axB[2]) || 1;
		this.localAxisB = [
			axB[0] / lB,
			axB[1] / lB,
			axB[2] / lB
		];
		this.stiffness = clamp((_opts$stiffness = opts.stiffness) !== null && _opts$stiffness !== void 0 ? _opts$stiffness : .24, .01, .9);
		this.collideConnected = (_opts$collideConnecte = opts.collideConnected) !== null && _opts$collideConnecte !== void 0 ? _opts$collideConnecte : false;
	}
	getWorldAnchorA(out = [
		0,
		0,
		0
	]) {
		rotateVecByQuat(out, this.localAnchorA, this.bodyA.rotationQuaternion);
		out[0] += this.bodyA.position[0];
		out[1] += this.bodyA.position[1];
		out[2] += this.bodyA.position[2];
		return out;
	}
	getWorldAnchorB(out = [
		0,
		0,
		0
	]) {
		if (!this.bodyB) {
			out[0] = this.localAnchorB[0];
			out[1] = this.localAnchorB[1];
			out[2] = this.localAnchorB[2];
			return out;
		}
		rotateVecByQuat(out, this.localAnchorB, this.bodyB.rotationQuaternion);
		out[0] += this.bodyB.position[0];
		out[1] += this.bodyB.position[1];
		out[2] += this.bodyB.position[2];
		return out;
	}
	/** @internal Solve velocity + Baumgarte impulse constraint for one solver iteration. */
	_solveVelocity(subDt) {
		if (!this.enabled) return;
		const a = this.bodyA;
		const b = this.bodyB;
		const invMassB = b ? b.invMass : 0;
		if (a.invMass <= 0 && invMassB <= 0) return;
		const rA = [
			0,
			0,
			0
		];
		rotateVecByQuat(rA, this.localAnchorA, a.rotationQuaternion);
		const pA = [
			a.position[0] + rA[0],
			a.position[1] + rA[1],
			a.position[2] + rA[2]
		];
		const rB = [
			0,
			0,
			0
		];
		let pBx = this.localAnchorB[0], pBy = this.localAnchorB[1], pBz = this.localAnchorB[2];
		if (b) {
			rotateVecByQuat(rB, this.localAnchorB, b.rotationQuaternion);
			pBx = b.position[0] + rB[0];
			pBy = b.position[1] + rB[1];
			pBz = b.position[2] + rB[2];
		}
		const va = a.getVelocityAtWorldPoint(pA);
		const vb = b ? b.getVelocityAtWorldPoint([
			pBx,
			pBy,
			pBz
		]) : [
			0,
			0,
			0
		];
		const biasScale = this.stiffness / Math.max(1e-4, subDt);
		const rhsX = -(va[0] - vb[0] + (pA[0] - pBx) * biasScale);
		const rhsY = -(va[1] - vb[1] + (pA[1] - pBy) * biasScale);
		const rhsZ = -(va[2] - vb[2] + (pA[2] - pBz) * biasScale);
		const evalColumn = (ex, ey, ez, colOut) => {
			const invSum = a.invMass + invMassB;
			let dvx = invSum * ex;
			let dvy = invSum * ey;
			let dvz = invSum * ez;
			if (a.invMass > 0) {
				const tx = rA[1] * ez - rA[2] * ey;
				const ty = rA[2] * ex - rA[0] * ez;
				const tz = rA[0] * ey - rA[1] * ex;
				const locT = [
					0,
					0,
					0
				];
				invRotateVecByQuat(locT, [
					tx,
					ty,
					tz
				], a.rotationQuaternion);
				locT[0] *= a.invInertiaLocal[0];
				locT[1] *= a.invInertiaLocal[1];
				locT[2] *= a.invInertiaLocal[2];
				const dw = [
					0,
					0,
					0
				];
				rotateVecByQuat(dw, locT, a.rotationQuaternion);
				if (a.freezeRotationXZ) {
					dw[0] = 0;
					dw[2] = 0;
				}
				dvx += dw[1] * rA[2] - dw[2] * rA[1];
				dvy += dw[2] * rA[0] - dw[0] * rA[2];
				dvz += dw[0] * rA[1] - dw[1] * rA[0];
			}
			if (b && b.invMass > 0) {
				const tx = rB[1] * ez - rB[2] * ey;
				const ty = rB[2] * ex - rB[0] * ez;
				const tz = rB[0] * ey - rB[1] * ex;
				const locT = [
					0,
					0,
					0
				];
				invRotateVecByQuat(locT, [
					tx,
					ty,
					tz
				], b.rotationQuaternion);
				locT[0] *= b.invInertiaLocal[0];
				locT[1] *= b.invInertiaLocal[1];
				locT[2] *= b.invInertiaLocal[2];
				const dw = [
					0,
					0,
					0
				];
				rotateVecByQuat(dw, locT, b.rotationQuaternion);
				if (b.freezeRotationXZ) {
					dw[0] = 0;
					dw[2] = 0;
				}
				dvx += dw[1] * rB[2] - dw[2] * rB[1];
				dvy += dw[2] * rB[0] - dw[0] * rB[2];
				dvz += dw[0] * rB[1] - dw[1] * rB[0];
			}
			colOut[0] = dvx;
			colOut[1] = dvy;
			colOut[2] = dvz;
		};
		const c0 = [
			0,
			0,
			0
		];
		const c1 = [
			0,
			0,
			0
		];
		const c2 = [
			0,
			0,
			0
		];
		evalColumn(1, 0, 0, c0);
		evalColumn(0, 1, 0, c1);
		evalColumn(0, 0, 1, c2);
		c0[0] += 1e-6;
		c1[1] += 1e-6;
		c2[2] += 1e-6;
		const m00 = c0[0], m01 = c1[0], m02 = c2[0];
		const m10 = c0[1], m11 = c1[1], m12 = c2[1];
		const m20 = c0[2], m21 = c1[2], m22 = c2[2];
		const co00 = m11 * m22 - m12 * m21;
		const co01 = -(m10 * m22 - m12 * m20);
		const co02 = m10 * m21 - m11 * m20;
		const det = m00 * co00 + m01 * co01 + m02 * co02;
		if (Math.abs(det) > 1e-10) {
			const invDet = 1 / det;
			const co10 = -(m01 * m22 - m02 * m21);
			const co11 = m00 * m22 - m02 * m20;
			const co12 = -(m00 * m21 - m01 * m20);
			const co20 = m01 * m12 - m02 * m11;
			const co21 = -(m00 * m12 - m02 * m10);
			const co22 = m00 * m11 - m01 * m10;
			const jx = (co00 * rhsX + co10 * rhsY + co20 * rhsZ) * invDet;
			const jy = (co01 * rhsX + co11 * rhsY + co21 * rhsZ) * invDet;
			const jz = (co02 * rhsX + co12 * rhsY + co22 * rhsZ) * invDet;
			a.applyImpulseAtPoint([
				jx,
				jy,
				jz
			], pA);
			if (b) b.applyImpulseAtPoint([
				-jx,
				-jy,
				-jz
			], [
				pBx,
				pBy,
				pBz
			]);
		}
		if (this.maxConeAngleRad !== null) {
			const uA = [
				0,
				0,
				0
			];
			rotateVecByQuat(uA, this.localAxisA, a.rotationQuaternion);
			const uB = [
				0,
				0,
				0
			];
			if (b) rotateVecByQuat(uB, this.localAxisB, b.rotationQuaternion);
			else {
				uB[0] = this.localAxisB[0];
				uB[1] = this.localAxisB[1];
				uB[2] = this.localAxisB[2];
			}
			const cosTheta = clamp(v3Dot(uA[0], uA[1], uA[2], uB[0], uB[1], uB[2]), -1, 1);
			const theta = Math.acos(cosTheta);
			if (theta > this.maxConeAngleRad) {
				let ax = uA[1] * uB[2] - uA[2] * uB[1];
				let ay = uA[2] * uB[0] - uA[0] * uB[2];
				let az = uA[0] * uB[1] - uA[1] * uB[0];
				const al = Math.hypot(ax, ay, az);
				if (al > 1e-6) {
					ax /= al;
					ay /= al;
					az /= al;
					const angBias = (theta - this.maxConeAngleRad) * this.stiffness * .85 / Math.max(1e-4, subDt);
					const wAlong = v3Dot(a.angularVelocity[0] - (b ? b.angularVelocity[0] : 0), a.angularVelocity[1] - (b ? b.angularVelocity[1] : 0), a.angularVelocity[2] - (b ? b.angularVelocity[2] : 0), ax, ay, az);
					const targetW = angBias;
					if (wAlong < targetW) {
						const invI = (a.invMass > 0 ? (a.invInertiaLocal[0] + a.invInertiaLocal[1] + a.invInertiaLocal[2]) / 3 : 0) + (b && b.invMass > 0 ? (b.invInertiaLocal[0] + b.invInertiaLocal[1] + b.invInertiaLocal[2]) / 3 : 0);
						if (invI > 1e-8) {
							const jAng = (targetW - wAlong) / invI;
							a.applyAngularImpulse([
								ax * jAng,
								ay * jAng,
								az * jAng
							]);
							if (b) b.applyAngularImpulse([
								-ax * jAng,
								-ay * jAng,
								-az * jAng
							]);
						}
					}
				}
			}
		}
	}
	/** @internal Direct post-substep positional snap preventing high-speed impact stretching. */
	_solvePosition() {
		if (!this.enabled) return;
		const a = this.bodyA;
		const b = this.bodyB;
		const invSum = a.invMass + (b ? b.invMass : 0);
		if (invSum <= 1e-8) return;
		const pA = this.getWorldAnchorA();
		const pB = this.getWorldAnchorB();
		const errX = pB[0] - pA[0];
		const errY = pB[1] - pA[1];
		const errZ = pB[2] - pA[2];
		const errDist = Math.hypot(errX, errY, errZ);
		if (errDist > 1e-4) {
			const clampFactor = Math.min(.65, .45 / Math.max(.45, errDist));
			const wA = a.invMass / invSum * clampFactor;
			const wB = b ? b.invMass / invSum * clampFactor : 0;
			if (a.invMass > 0) a.setPosition(a.position[0] + errX * wA, a.position[1] + errY * wA, a.position[2] + errZ * wA);
			if (b && b.invMass > 0) b.setPosition(b.position[0] - errX * wB, b.position[1] - errY * wB, b.position[2] - errZ * wB);
		}
	}
};
var PhysicsWorld3D = class {
	constructor(options = {}) {
		var _options$substeps, _options$solverIterat, _options$minCollision, _options$maxSubstepDt, _options$restitutionT, _options$allowSleep, _options$sleepLinearT, _options$sleepAngular, _options$sleepTime;
		_defineProperty(this, "gravity", void 0);
		_defineProperty(this, "substeps", void 0);
		_defineProperty(this, "solverIterations", void 0);
		_defineProperty(this, "minCollisionEventSpeed", void 0);
		_defineProperty(this, "maxSubstepDt", void 0);
		_defineProperty(this, "restitutionThreshold", void 0);
		_defineProperty(this, "allowSleep", void 0);
		_defineProperty(this, "sleepLinearThreshold", void 0);
		_defineProperty(this, "sleepAngularThreshold", void 0);
		_defineProperty(this, "sleepTime", void 0);
		_defineProperty(this, "_colliders", []);
		_defineProperty(this, "_bodies", []);
		_defineProperty(this, "_joints", []);
		_defineProperty(this, "_nonCollidingPairs", /* @__PURE__ */ new Set());
		_defineProperty(this, "_collisionListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "_stepContactEvents", /* @__PURE__ */ new Map());
		_defineProperty(this, "_lastGravity", [
			0,
			0,
			0
		]);
		_defineProperty(this, "_nextBodySeq", 1);
		_defineProperty(this, "_bpSmall", []);
		_defineProperty(this, "_bpLarge", []);
		_defineProperty(this, "_bpSmallMaxWidth", 0);
		_defineProperty(this, "_bpBodies", []);
		_defineProperty(this, "_staticsDirty", true);
		_defineProperty(this, "_bodiesDirty", true);
		_defineProperty(this, "_c", /* @__PURE__ */ new Float64Array(4096));
		_defineProperty(this, "_cFirst", /* @__PURE__ */ new Uint8Array(64));
		_defineProperty(this, "_cA", []);
		_defineProperty(this, "_cB", []);
		_defineProperty(this, "_cColB", []);
		_defineProperty(this, "_cCount", 0);
		_defineProperty(this, "_p", /* @__PURE__ */ new Float64Array(4096));
		_defineProperty(this, "_pFirst", /* @__PURE__ */ new Uint8Array(64));
		_defineProperty(this, "_pA", []);
		_defineProperty(this, "_pB", []);
		_defineProperty(this, "_pColB", []);
		_defineProperty(this, "_pCount", 0);
		_defineProperty(this, "_pCursor", 0);
		_defineProperty(this, "_substepStamp", 0);
		this.gravity = options.gravity ? [
			options.gravity[0],
			options.gravity[1],
			options.gravity[2]
		] : [
			0,
			-9.81,
			0
		];
		this.substeps = Math.max(1, (_options$substeps = options.substeps) !== null && _options$substeps !== void 0 ? _options$substeps : 2);
		this.solverIterations = Math.max(1, (_options$solverIterat = options.solverIterations) !== null && _options$solverIterat !== void 0 ? _options$solverIterat : 6);
		this.minCollisionEventSpeed = Math.max(0, (_options$minCollision = options.minCollisionEventSpeed) !== null && _options$minCollision !== void 0 ? _options$minCollision : .65);
		this.maxSubstepDt = Math.max(0, (_options$maxSubstepDt = options.maxSubstepDt) !== null && _options$maxSubstepDt !== void 0 ? _options$maxSubstepDt : 1 / 120);
		this.restitutionThreshold = Math.max(0, (_options$restitutionT = options.restitutionThreshold) !== null && _options$restitutionT !== void 0 ? _options$restitutionT : 1);
		this.allowSleep = (_options$allowSleep = options.allowSleep) !== null && _options$allowSleep !== void 0 ? _options$allowSleep : true;
		this.sleepLinearThreshold = Math.max(0, (_options$sleepLinearT = options.sleepLinearThreshold) !== null && _options$sleepLinearT !== void 0 ? _options$sleepLinearT : .05);
		this.sleepAngularThreshold = Math.max(0, (_options$sleepAngular = options.sleepAngularThreshold) !== null && _options$sleepAngular !== void 0 ? _options$sleepAngular : .1);
		this.sleepTime = Math.max(0, (_options$sleepTime = options.sleepTime) !== null && _options$sleepTime !== void 0 ? _options$sleepTime : .5);
		this._lastGravity[0] = this.gravity[0];
		this._lastGravity[1] = this.gravity[1];
		this._lastGravity[2] = this.gravity[2];
	}
	get colliders() {
		return this._colliders;
	}
	get bodies() {
		return this._bodies;
	}
	get joints() {
		return this._joints;
	}
	/**
	* Subscribe to world-wide rigid-body impact contact events: one per colliding pair and impact. An impact that is
	* still going on in the last substep of a `step()` is delivered at the end of the next `step()`.
	*/
	onCollision(listener) {
		this._collisionListeners.add(listener);
		return () => {
			this._collisionListeners.delete(listener);
		};
	}
	_pairKey(a, b) {
		return a._uid < b._uid ? a._uid * 67108864 + b._uid : b._uid * 67108864 + a._uid;
	}
	_rebuildNonCollidingPairs() {
		this._nonCollidingPairs.clear();
		for (let i = 0; i < this._joints.length; i++) {
			const j = this._joints[i];
			if (j.enabled && j.bodyB && !j.collideConnected) this._nonCollidingPairs.add(this._pairKey(j.bodyA, j.bodyB));
		}
	}
	addJoint(jointOrOptions) {
		const j = jointOrOptions instanceof BallSocketJoint3D ? jointOrOptions : new BallSocketJoint3D(jointOrOptions);
		if (!this._joints.includes(j)) this._joints.push(j);
		this._rebuildNonCollidingPairs();
		return j;
	}
	removeJoint(joint) {
		const idx = this._joints.indexOf(joint);
		if (idx < 0) return false;
		this._joints.splice(idx, 1);
		this._rebuildNonCollidingPairs();
		return true;
	}
	addCollider(colliderOrOptions) {
		const col = colliderOrOptions instanceof PhysicsCollider3D ? colliderOrOptions : new PhysicsCollider3D(colliderOrOptions);
		if (!this._colliders.includes(col)) {
			this._colliders.push(col);
			this._staticsDirty = true;
		}
		return col;
	}
	removeCollider(collider) {
		const idx = this._colliders.indexOf(collider);
		if (idx < 0) return false;
		this._colliders.splice(idx, 1);
		this._staticsDirty = true;
		this._wakeInBox(collider.aabb, .1);
		return true;
	}
	addRigidBody(bodyOrOptions) {
		const body = bodyOrOptions instanceof RigidBody3D ? bodyOrOptions : new RigidBody3D(bodyOrOptions);
		if (!this._bodies.includes(body)) {
			this._bodies.push(body);
			body._seq = this._nextBodySeq++;
			this._bodiesDirty = true;
			body.wake();
		}
		this.addCollider(body.collider);
		return body;
	}
	removeRigidBody(body) {
		this.removeCollider(body.collider);
		const idx = this._bodies.indexOf(body);
		if (idx < 0) return false;
		this._bodies.splice(idx, 1);
		this._bodiesDirty = true;
		return true;
	}
	clear() {
		this._colliders.length = 0;
		this._bodies.length = 0;
		this._joints.length = 0;
		this._nonCollidingPairs.clear();
		this._stepContactEvents.clear();
		this._bpSmall.length = 0;
		this._bpLarge.length = 0;
		this._bpBodies.length = 0;
		this._cA.length = 0;
		this._cB.length = 0;
		this._cColB.length = 0;
		this._cCount = 0;
		this._pA.length = 0;
		this._pB.length = 0;
		this._pColB.length = 0;
		this._pCount = 0;
		this._staticsDirty = true;
		this._bodiesDirty = true;
	}
	_passesFilter(col, filter) {
		var _filter$mask;
		if (!col.enabled) return false;
		if (!(filter === null || filter === void 0 ? void 0 : filter.includeTriggers) && col.isTrigger) return false;
		if ((filter === null || filter === void 0 ? void 0 : filter.ignoreCollider) && col === filter.ignoreCollider) return false;
		if ((filter === null || filter === void 0 ? void 0 : filter.ignoreBody) && col.body === filter.ignoreBody) return false;
		const mask = (_filter$mask = filter === null || filter === void 0 ? void 0 : filter.mask) !== null && _filter$mask !== void 0 ? _filter$mask : 0xffffffff;
		if ((col.layer & mask) === 0) return false;
		if ((filter === null || filter === void 0 ? void 0 : filter.predicate) && !filter.predicate(col)) return false;
		return true;
	}
	/** Cast a 3D ray from `origin` along `direction` up to `maxDistance`, returning the closest `RaycastHit3D`. */
	raycast(origin, direction, maxDistance = 1e3, filter) {
		const dl = Math.hypot(direction[0], direction[1], direction[2]);
		if (dl < 1e-9 || maxDistance <= 0) return null;
		const dx = direction[0] / dl, dy = direction[1] / dl, dz = direction[2] / dl;
		let best = null;
		let curMax = maxDistance;
		for (let i = 0; i < this._colliders.length; i++) {
			const col = this._colliders[i];
			if (!this._passesFilter(col, filter)) continue;
			const hit = rayIntersectCollider(col, origin[0], origin[1], origin[2], dx, dy, dz, curMax);
			if (hit && hit.distance < curMax) {
				best = hit;
				curMax = hit.distance;
			}
		}
		return best;
	}
	/** Return all active colliders intersecting a world-space sphere `(center, radius)`. */
	overlapSphere(center, radius, filter) {
		const out = [];
		const r = Math.max(0, radius);
		for (let i = 0; i < this._colliders.length; i++) {
			const col = this._colliders[i];
			if (!this._passesFilter(col, filter)) continue;
			if (spherePenetrationAgainstCollider(center[0], center[1], center[2], r, col)) out.push(col);
		}
		return out;
	}
	/**
	* Move an upright 3D capsule (`footPosition`, `radius`, `totalHeight`) by `displacement` with:
	* - Iterative depenetration & multi-plane Quake/Godot crease-safe sliding (`dot(n1, n2)` crease vector prevent corner jitter)
	* - Walkable slope projection (`maxSlopeDeg`) vs. steep wall horizontal blocking
	* - Automatic curb / stair stepping (`stepOffset`)
	* - Downward ramp ground adhesion (`groundSnap`)
	*/
	moveAndSlideCapsule(footPosition, radius, totalHeight, displacement, options = {}) {
		var _options$maxSlopeDeg, _options$stepOffset, _options$groundSnap, _options$skinWidth, _options$maxSlides;
		const r = Math.max(.02, radius);
		const h = Math.max(r * 2 + .02, totalHeight);
		const minGroundNy = Math.cos(((_options$maxSlopeDeg = options.maxSlopeDeg) !== null && _options$maxSlopeDeg !== void 0 ? _options$maxSlopeDeg : 46) * Math.PI / 180);
		const stepOffset = Math.max(0, (_options$stepOffset = options.stepOffset) !== null && _options$stepOffset !== void 0 ? _options$stepOffset : .38);
		const groundSnap = Math.max(0, (_options$groundSnap = options.groundSnap) !== null && _options$groundSnap !== void 0 ? _options$groundSnap : .12);
		const skin = Math.max(1e-4, (_options$skinWidth = options.skinWidth) !== null && _options$skinWidth !== void 0 ? _options$skinWidth : .004);
		const maxSlides = Math.max(1, (_options$maxSlides = options.maxSlides) !== null && _options$maxSlides !== void 0 ? _options$maxSlides : 4);
		let px = footPosition[0];
		let py = footPosition[1];
		let pz = footPosition[2];
		let grounded = false;
		let groundNormal = [
			0,
			1,
			0
		];
		let groundCollider = null;
		let hitWall = false;
		let wallNormal = [
			0,
			0,
			0
		];
		let steppedUp = false;
		const depenetrateAt = (tx, ty, tz, recordHits) => {
			let x = tx, y = ty, z = tz;
			const planes = [];
			let wallCol = null;
			for (let pass = 0; pass < 3; pass++) {
				let moved = false;
				for (let i = 0; i < this._colliders.length; i++) {
					const col = this._colliders[i];
					if (!this._passesFilter(col, options)) continue;
					const pen = uprightCapsulePenetration(x, y, z, r, h, col);
					if (!pen || pen.depth <= 0) continue;
					moved = true;
					const push = pen.depth + skin * .25;
					x += pen.nx * push;
					y += pen.ny * push;
					z += pen.nz * push;
					if (recordHits) {
						if (pen.ny >= minGroundNy) {
							grounded = true;
							groundNormal = [
								pen.nx,
								pen.ny,
								pen.nz
							];
							groundCollider = col;
						} else {
							hitWall = true;
							wallNormal = [
								pen.nx,
								pen.ny,
								pen.nz
							];
							wallCol = col;
						}
						if (!planes.some((p) => v3Dot(p[0], p[1], p[2], pen.nx, pen.ny, pen.nz) > .98)) planes.push([
							pen.nx,
							pen.ny,
							pen.nz
						]);
					}
				}
				if (!moved) break;
			}
			return {
				x,
				y,
				z,
				planes,
				wallCol
			};
		};
		const isCollisionFree = (tx, ty, tz) => {
			for (let i = 0; i < this._colliders.length; i++) {
				const col = this._colliders[i];
				if (!this._passesFilter(col, options)) continue;
				const pen = uprightCapsulePenetration(tx, ty, tz, r - skin * .5, h, col);
				if (pen && pen.depth > skin) return false;
			}
			return true;
		};
		let remX = displacement[0];
		let remY = displacement[1];
		let remZ = displacement[2];
		const subSteps = Math.max(1, Math.min(8, Math.ceil(Math.hypot(remX, remY, remZ) / Math.max(.05, r * .6))));
		const sx = remX / subSteps;
		const sy = remY / subSteps;
		const sz = remZ / subSteps;
		let velDirX = sx, velDirY = sy, velDirZ = sz;
		const allPlanes = [];
		for (let s = 0; s < subSteps; s++) {
			const res = depenetrateAt(px + velDirX, py + velDirY, pz + velDirZ, true);
			const horizSpeed = Math.hypot(velDirX, velDirZ);
			if (res.wallCol && stepOffset > .01 && horizSpeed > 1e-4) {
				const upY = py + stepOffset;
				if (isCollisionFree(px, upY, pz) && isCollisionFree(px + velDirX, upY, pz + velDirZ)) {
					const downHit = this.raycast([
						px + velDirX,
						upY + r,
						pz + velDirZ
					], [
						0,
						-1,
						0
					], stepOffset + r + skin * 2, options);
					if (downHit && downHit.normal[1] >= minGroundNy) {
						const landY = downHit.point[1] + skin;
						if (landY > py + .005 && landY <= py + stepOffset + .02 && isCollisionFree(px + velDirX, landY, pz + velDirZ)) {
							px = px + velDirX;
							py = landY;
							pz = pz + velDirZ;
							grounded = true;
							groundNormal = [
								downHit.normal[0],
								downHit.normal[1],
								downHit.normal[2]
							];
							groundCollider = downHit.collider;
							hitWall = false;
							steppedUp = true;
							continue;
						}
					}
				}
			}
			px = res.x;
			py = res.y;
			pz = res.z;
			for (const pl of res.planes) if (allPlanes.length < maxSlides && !allPlanes.some((q) => v3Dot(q[0], q[1], q[2], pl[0], pl[1], pl[2]) > .98)) allPlanes.push(pl);
			if (allPlanes.length >= 2) {
				const n0 = allPlanes[allPlanes.length - 2];
				const n1 = allPlanes[allPlanes.length - 1];
				if (v3Dot(velDirX, velDirY, velDirZ, n0[0], n0[1], n0[2]) < 0 && v3Dot(velDirX, velDirY, velDirZ, n1[0], n1[1], n1[2]) < 0) {
					let cx = n0[1] * n1[2] - n0[2] * n1[1];
					let cy = n0[2] * n1[0] - n0[0] * n1[2];
					let cz = n0[0] * n1[1] - n0[1] * n1[0];
					const cl = Math.hypot(cx, cy, cz);
					if (cl > 1e-5) {
						cx /= cl;
						cy /= cl;
						cz /= cl;
						const proj = v3Dot(velDirX, velDirY, velDirZ, cx, cy, cz);
						velDirX = cx * proj;
						velDirY = cy * proj;
						velDirZ = cz * proj;
					} else {
						velDirX = 0;
						velDirY = 0;
						velDirZ = 0;
					}
				}
			} else if (allPlanes.length === 1) {
				const n0 = allPlanes[0];
				const vn = v3Dot(velDirX, velDirY, velDirZ, n0[0], n0[1], n0[2]);
				if (vn < 0) {
					velDirX -= n0[0] * vn;
					velDirY -= n0[1] * vn;
					velDirZ -= n0[2] * vn;
				}
			}
		}
		if (!grounded && groundSnap > 0 && displacement[1] <= .001) {
			const snapRay = this.raycast([
				px,
				py + r,
				pz
			], [
				0,
				-1,
				0
			], r + groundSnap, options);
			if (snapRay && snapRay.normal[1] >= minGroundNy) {
				const snapY = snapRay.point[1] + skin;
				if (isCollisionFree(px, snapY, pz)) {
					py = snapY;
					grounded = true;
					groundNormal = [
						snapRay.normal[0],
						snapRay.normal[1],
						snapRay.normal[2]
					];
					groundCollider = snapRay.collider;
				}
			}
		}
		return {
			position: [
				px,
				py,
				pz
			],
			grounded,
			groundNormal,
			groundCollider,
			hitWall,
			wallNormal,
			steppedUp
		};
	}
	/**
	* Advance the simulation by `deltaSec` (clamped to `0.05`). The step is cut into `substeps` equal parts, or into more
	* when a part would be longer than `maxSubstepDt`, so a slow frame is simulated with the same step size as a fast one.
	* `preSubstep(subDt)` runs before each part.
	*/
	step(deltaSec, preSubstep) {
		if (deltaSec <= 0) return;
		_solverRunning = false;
		const dt = Math.min(.05, deltaSec);
		let n = Math.max(1, Math.ceil(this.substeps));
		if (this.maxSubstepDt > 0) n = Math.max(n, Math.ceil(dt / this.maxSubstepDt - 1e-6));
		const subDt = dt / n;
		if (this._joints.length > 0) this._rebuildNonCollidingPairs();
		const g = this.gravity;
		if (g[0] !== this._lastGravity[0] || g[1] !== this._lastGravity[1] || g[2] !== this._lastGravity[2]) {
			this._lastGravity[0] = g[0];
			this._lastGravity[1] = g[1];
			this._lastGravity[2] = g[2];
			this.wakeAll();
		}
		for (let s = 0; s < n; s++) {
			if (preSubstep) preSubstep(subDt);
			this._substep(subDt);
		}
		this._updateSleep(dt);
		if (this._stepContactEvents.size > 0) for (const [key, pending] of this._stepContactEvents) {
			if (pending.stamp === this._substepStamp && !pending.carried) {
				pending.carried = true;
				continue;
			}
			this._stepContactEvents.delete(key);
			const ev = pending.event;
			for (const fn of this._collisionListeners) fn(ev);
			for (const fn of ev.bodyA._collisionListeners) fn(ev);
			if (ev.bodyB) for (const fn of ev.bodyB._collisionListeners) fn(ev);
		}
	}
	/** Wake every sleeping body. */
	wakeAll() {
		for (let i = 0; i < this._bodies.length; i++) if (this._bodies[i]._asleep) this._bodies[i].wake();
	}
	/** Number of contact points the solver worked on in the last substep (touching and about-to-touch). */
	get contactCount() {
		return this._cCount;
	}
	_wakeInBox(box, pad) {
		for (let i = 0; i < this._bodies.length; i++) {
			const b = this._bodies[i];
			if (!b._asleep) continue;
			const a = b.collider.aabb;
			if (a.maxX < box.minX - pad || a.minX > box.maxX + pad || a.maxY < box.minY - pad || a.minY > box.maxY + pad || a.maxZ < box.minZ - pad || a.minZ > box.maxZ + pad) continue;
			b.wake();
		}
	}
	/**
	* One substep: forces, contact generation, velocity solve (contacts and joints), restitution, position integration,
	* then a position-only correction of what still overlaps.
	*/
	_substep(subDt) {
		const bodies = this._bodies;
		const joints = this._joints;
		for (let i = 0; i < this._colliders.length; i++) {
			const col = this._colliders[i];
			if (col.body !== null && col.body.invMass > 0) continue;
			const solid = col.enabled && !col.isTrigger;
			if (col._moved || solid !== col._seenSolid) {
				if (!col._moved) {
					const sw = col._swept, b = col.aabb;
					sw.minX = b.minX;
					sw.minY = b.minY;
					sw.minZ = b.minZ;
					sw.maxX = b.maxX;
					sw.maxY = b.maxY;
					sw.maxZ = b.maxZ;
				}
				this._wakeInBox(col._swept, .1);
				col._moved = false;
				col._seenSolid = solid;
				if (col.body === null) this._staticsDirty = true;
			}
		}
		for (let i = 0; i < bodies.length; i++) {
			const b = bodies[i];
			if (b._asleep && (b._disturbed() || !this.allowSleep)) b.wake();
		}
		if (joints.length > 0) {
			let changed = true;
			while (changed) {
				changed = false;
				for (let j = 0; j < joints.length; j++) {
					const jt = joints[j];
					if (!jt.enabled || !jt.bodyB) continue;
					const a = jt.bodyA, b = jt.bodyB;
					if (a.invMass <= 0 || b.invMass <= 0 || a._asleep === b._asleep) continue;
					a.wake();
					b.wake();
					changed = true;
				}
			}
		}
		for (let i = 0; i < bodies.length; i++) {
			const b = bodies[i];
			if (b.invMass <= 0 || b._asleep) {
				b._i00 = 0;
				b._i01 = 0;
				b._i02 = 0;
				b._i11 = 0;
				b._i12 = 0;
				b._i22 = 0;
				b._fvx = 0;
				b._fvy = 0;
				b._fvz = 0;
				continue;
			}
			b._updateWorldInertia();
			b._integrateForces(subDt, this.gravity);
		}
		this._collide(subDt);
		this._prepareContacts(subDt);
		_solverRunning = true;
		for (let iter = 0; iter < this.solverIterations; iter++) {
			this._solveContacts();
			for (let j = 0; j < joints.length; j++) {
				const jt = joints[j];
				if (jt.bodyA._asleep && (!jt.bodyB || jt.bodyB._asleep)) continue;
				jt._solveVelocity(subDt);
			}
		}
		_solverRunning = false;
		this._applyRestitution();
		for (let i = 0; i < bodies.length; i++) if (!bodies[i]._asleep) bodies[i]._integrateVelocities(subDt);
		this._correctPositions(subDt);
		_solverRunning = true;
		for (let j = 0; j < joints.length; j++) {
			const jt = joints[j];
			if (jt.bodyA._asleep && (!jt.bodyB || jt.bodyB._asleep)) continue;
			jt._solvePosition();
		}
		_solverRunning = false;
		this._reportContacts();
	}
	_recordContactEvent(bodyA, bodyB, colliderA, colliderB, nx, ny, nz, px, py, pz, jn, relSpeed) {
		if (relSpeed < this.minCollisionEventSpeed || jn <= 1e-4) return;
		if (!(this._collisionListeners.size > 0 || bodyA._collisionListeners.size > 0 || bodyB !== null && bodyB._collisionListeners.size > 0)) return;
		const key = colliderA.id < colliderB.id ? `${colliderA.id}|${colliderB.id}` : `${colliderB.id}|${colliderA.id}`;
		const prev = this._stepContactEvents.get(key);
		if (!prev) {
			this._stepContactEvents.set(key, {
				event: {
					bodyA,
					bodyB,
					colliderA,
					colliderB,
					worldPoint: [
						px,
						py,
						pz
					],
					worldNormal: [
						nx,
						ny,
						nz
					],
					impulse: jn,
					relativeSpeed: relSpeed
				},
				peak: jn,
				stamp: this._substepStamp,
				carried: false
			});
			return;
		}
		const ev = prev.event;
		ev.impulse += jn;
		if (relSpeed > ev.relativeSpeed) ev.relativeSpeed = relSpeed;
		if (jn > prev.peak) {
			prev.peak = jn;
			ev.worldPoint[0] = px;
			ev.worldPoint[1] = py;
			ev.worldPoint[2] = pz;
			ev.worldNormal[0] = nx;
			ev.worldNormal[1] = ny;
			ev.worldNormal[2] = nz;
		}
		prev.stamp = this._substepStamp;
	}
	_rebuildStatics() {
		this._staticsDirty = false;
		const small = this._bpSmall, large = this._bpLarge;
		small.length = 0;
		large.length = 0;
		let maxW = 0;
		for (let i = 0; i < this._colliders.length; i++) {
			const col = this._colliders[i];
			if (col.body !== null) continue;
			const w = col.aabb.maxX - col.aabb.minX;
			if (col.shape.kind === "heightfield" || w > 12) large.push(col);
			else {
				small.push(col);
				if (w > maxW) maxW = w;
			}
		}
		small.sort(compareColliderMinX);
		this._bpSmallMaxWidth = maxW;
	}
	/**
	* Find the pairs whose padded bounding boxes overlap and generate their contact points.
	* Static colliders are kept sorted along X (wide ones and heightfields in a short separate list) and searched by
	* bisection; bodies are swept along X against each other. Pairs of sleeping bodies are skipped.
	*/
	_collide(subDt) {
		const c0 = this._c, f0 = this._cFirst, a0 = this._cA, b0 = this._cB, col0 = this._cColB;
		this._c = this._p;
		this._cFirst = this._pFirst;
		this._cA = this._pA;
		this._cB = this._pB;
		this._cColB = this._pColB;
		this._p = c0;
		this._pFirst = f0;
		this._pA = a0;
		this._pB = b0;
		this._pColB = col0;
		this._pCount = this._cCount;
		this._pCursor = 0;
		this._cCount = 0;
		if (this._staticsDirty) this._rebuildStatics();
		const order = this._bpBodies;
		if (this._bodiesDirty) {
			this._bodiesDirty = false;
			order.length = 0;
			for (let i = 0; i < this._bodies.length; i++) order.push(this._bodies[i]);
		}
		const count = order.length;
		for (let i = 0; i < count; i++) {
			const b = order[i];
			const sh = b.collider.shape;
			const r = sh.kind === "sphere" ? sh.radius : sh.kind === "capsule" ? sh.radius + sh.halfHeight : sh.kind === "box" ? Math.sqrt(sh.halfExtents[0] * sh.halfExtents[0] + sh.halfExtents[1] * sh.halfExtents[1] + sh.halfExtents[2] * sh.halfExtents[2]) : 0;
			const v = b.velocity, w = b.angularVelocity;
			b._margin = CONTACT_MARGIN + (Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) + Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) * r) * subDt;
		}
		for (let i = 1; i < count; i++) {
			const b = order[i];
			const key = b.collider.aabb.minX - b._margin;
			let j = i - 1;
			while (j >= 0 && order[j].collider.aabb.minX - order[j]._margin > key) {
				order[j + 1] = order[j];
				j--;
			}
			order[j + 1] = b;
		}
		const small = this._bpSmall, large = this._bpLarge;
		const checkPairs = this._nonCollidingPairs.size > 0;
		for (let i = 0; i < count; i++) {
			const a = order[i];
			const ca = a.collider;
			if (!ca.enabled) continue;
			const ab = ca.aabb;
			const m = a._margin;
			const aMaxX = ab.maxX + m;
			const aActive = a.invMass > 0 && !a._asleep;
			if (aActive) {
				for (let k = 0; k < large.length; k++) {
					const col = large[k];
					const cb = col.aabb;
					if (cb.minX > aMaxX || cb.maxX < ab.minX - m || cb.minY > ab.maxY + m || cb.maxY < ab.minY - m || cb.minZ > ab.maxZ + m || cb.maxZ < ab.minZ - m) continue;
					this._collideStatic(a, col);
				}
				const from = ab.minX - m - this._bpSmallMaxWidth;
				let lo = 0, hi = small.length;
				while (lo < hi) {
					const mid = lo + hi >> 1;
					if (small[mid].aabb.minX < from) lo = mid + 1;
					else hi = mid;
				}
				for (let k = lo; k < small.length; k++) {
					const col = small[k];
					const cb = col.aabb;
					if (cb.minX > aMaxX) break;
					if (cb.maxX < ab.minX - m || cb.minY > ab.maxY + m || cb.maxY < ab.minY - m || cb.minZ > ab.maxZ + m || cb.maxZ < ab.minZ - m) continue;
					this._collideStatic(a, col);
				}
			}
			for (let j = i + 1; j < count; j++) {
				const b = order[j];
				const bb = b.collider.aabb;
				const mb = b._margin;
				if (bb.minX - mb > aMaxX) break;
				if (!b.collider.enabled) continue;
				if (!aActive && !(b.invMass > 0 && !b._asleep)) continue;
				const pad = m + mb;
				if (bb.minY > ab.maxY + pad || bb.maxY < ab.minY - pad || bb.minZ > ab.maxZ + pad || bb.maxZ < ab.minZ - pad) continue;
				if ((ca.mask & b.collider.layer) === 0 && (b.collider.mask & ca.layer) === 0) continue;
				if (checkPairs && this._nonCollidingPairs.has(this._pairKey(a, b))) continue;
				if (a._seq < b._seq) this._collideBodies(a, b);
				else this._collideBodies(b, a);
			}
		}
	}
	_collideStatic(a, col) {
		if (!col.enabled || col.isTrigger) return;
		if ((a.collider.mask & col.layer) === 0 && (col.mask & a.collider.layer) === 0) return;
		collideColliders(a.collider, col, a._margin);
		if (_mfCount === 0) return;
		const prev = this._findPrevious(a, col);
		for (let i = 0; i < _mfCount; i++) this._pushContact(a, null, col, i, i === 0, prev);
	}
	/** Index of the first point the pair had in the previous substep, or `-1`. The pair order is stable, so the search resumes where the last one ended. */
	_findPrevious(a, colB) {
		const n = this._pCount;
		let k = this._pCursor;
		const tries = n < 96 ? n : 96;
		for (let t = 0; t < tries; t++) {
			if (k >= n) k = 0;
			if (this._pFirst[k] === 1 && this._pA[k] === a && this._pColB[k] === colB) {
				this._pCursor = k + 1;
				return k;
			}
			k++;
		}
		return -1;
	}
	_collideBodies(a, b) {
		if (a.collider.shape.kind === "heightfield" || b.collider.shape.kind === "heightfield") return;
		collideColliders(a.collider, b.collider, a._margin + b._margin - CONTACT_MARGIN);
		if (_mfCount === 0) return;
		if (a._asleep) {
			a.wake();
			a._updateWorldInertia();
		}
		if (b._asleep) {
			b.wake();
			b._updateWorldInertia();
		}
		const prev = this._findPrevious(a, b.collider);
		for (let i = 0; i < _mfCount; i++) this._pushContact(a, b, b.collider, i, i === 0, prev);
	}
	_pushContact(a, b, colB, mfIndex, first, prev) {
		const i = this._cCount;
		if ((i + 1) * C_STRIDE > this._c.length) {
			const grown = new Float64Array(this._c.length * 2);
			grown.set(this._c);
			this._c = grown;
			const firstGrown = new Uint8Array(this._cFirst.length * 2);
			firstGrown.set(this._cFirst);
			this._cFirst = firstGrown;
		}
		const c = this._c;
		const o = i * C_STRIDE;
		const m = mfIndex * MF_STRIDE;
		const px = _mf[m], py = _mf[m + 1], pz = _mf[m + 2];
		const nx = _mf[m + 3], ny = _mf[m + 4], nz = _mf[m + 5];
		c[o + C_PX] = px;
		c[o + C_PY] = py;
		c[o + C_PZ] = pz;
		c[o] = nx;
		c[o + 1] = ny;
		c[o + 2] = nz;
		c[o + C_SEP] = _mf[m + 6];
		let jn = 0, jt1 = 0, jt2 = 0;
		if (prev >= 0) {
			const q = this._p;
			let k = prev;
			do {
				const ko = k * C_STRIDE;
				const dx = q[ko + C_PX] - px, dy = q[ko + C_PY] - py, dz = q[ko + C_PZ] - pz;
				if (dx * dx + dy * dy + dz * dz < WARM_START_DISTANCE * WARM_START_DISTANCE && q[ko] * nx + q[ko + 1] * ny + q[ko + 2] * nz > .98 && q[ko + C_REST] === 0 && q[ko + C_VN0] > -.5) {
					jn = q[ko + C_JN];
					jt1 = q[ko + C_JN + 1];
					jt2 = q[ko + C_JN + 2];
					break;
				}
				k++;
			} while (k < this._pCount && this._pFirst[k] === 0);
		}
		c[o + C_JN] = jn;
		c[o + C_JN + 1] = jt1;
		c[o + C_JN + 2] = jt2;
		this._cA[i] = a;
		this._cB[i] = b;
		this._cColB[i] = colB;
		this._cFirst[i] = first ? 1 : 0;
		this._cCount = i + 1;
	}
	/**
	* Fill the three direction blocks of every contact (normal and two tangents): the lever-arm cross products, the
	* angular responses `I^-1 (r x d)` and the effective mass
	* `1 / (1/mA + 1/mB + (rA x d) . I_A^-1 (rA x d) + (rB x d) . I_B^-1 (rB x d))`,
	* read the pre-solve normal velocity, then apply the warm-start impulses.
	*/
	_prepareContacts(subDt) {
		const c = this._c;
		const threshold = this.restitutionThreshold;
		const count = this._cCount;
		const stamp = ++this._substepStamp;
		for (let i = 0; i < count; i++) {
			const o = i * C_STRIDE;
			const a = this._cA[i], b = this._cB[i], colB = this._cColB[i];
			const nx = c[o], ny = c[o + 1], nz = c[o + 2];
			const px = c[o + C_PX], py = c[o + C_PY], pz = c[o + C_PZ];
			const rax = px - a.position[0], ray = py - a.position[1], raz = pz - a.position[2];
			let rbx = 0, rby = 0, rbz = 0, imb = 0;
			let b00 = 0, b01 = 0, b02 = 0, b11 = 0, b12 = 0, b22 = 0;
			let vb = ZERO_VELOCITY, wb = ZERO_VELOCITY;
			if (b) {
				rbx = px - b.position[0];
				rby = py - b.position[1];
				rbz = pz - b.position[2];
				imb = b.invMass;
				b00 = b._i00;
				b01 = b._i01;
				b02 = b._i02;
				b11 = b._i11;
				b12 = b._i12;
				b22 = b._i22;
				vb = b.velocity;
				wb = b.angularVelocity;
			}
			const ima = a.invMass;
			const a00 = a._i00, a01 = a._i01, a02 = a._i02, a11 = a._i11, a12 = a._i12, a22 = a._i22;
			if (Math.abs(nx) >= .57735) {
				const il = 1 / Math.sqrt(nx * nx + ny * ny);
				c[o + 16] = ny * il;
				c[o + 17] = -nx * il;
				c[o + 18] = 0;
			} else {
				const il = 1 / Math.sqrt(ny * ny + nz * nz);
				c[o + 16] = 0;
				c[o + 17] = nz * il;
				c[o + 18] = -ny * il;
			}
			c[o + 32] = ny * c[o + 18] - nz * c[o + 17];
			c[o + 33] = nz * c[o + 16] - nx * c[o + 18];
			c[o + 34] = nx * c[o + 17] - ny * c[o + 16];
			for (let k = 0; k < 3; k++) {
				const d = o + k * 16;
				const dx = c[d], dy = c[d + 1], dz = c[d + 2];
				const ax = ray * dz - raz * dy, ay = raz * dx - rax * dz, az = rax * dy - ray * dx;
				const iax = a00 * ax + a01 * ay + a02 * az;
				const iay = a01 * ax + a11 * ay + a12 * az;
				const iaz = a02 * ax + a12 * ay + a22 * az;
				const bx = rby * dz - rbz * dy, by = rbz * dx - rbx * dz, bz = rbx * dy - rby * dx;
				const ibx = b00 * bx + b01 * by + b02 * bz;
				const iby = b01 * bx + b11 * by + b12 * bz;
				const ibz = b02 * bx + b12 * by + b22 * bz;
				c[d + 3] = iax;
				c[d + 4] = iay;
				c[d + 5] = iaz;
				c[d + 6] = ibx;
				c[d + 7] = iby;
				c[d + 8] = ibz;
				c[d + 9] = ax;
				c[d + 10] = ay;
				c[d + 11] = az;
				c[d + 12] = bx;
				c[d + 13] = by;
				c[d + 14] = bz;
				const kk = ima + imb + ax * iax + ay * iay + az * iaz + bx * ibx + by * iby + bz * ibz;
				c[d + 15] = kk > 1e-12 ? 1 / kk : 0;
			}
			const va = a.velocity, wa = a.angularVelocity;
			const vn = (va[0] - vb[0]) * nx + (va[1] - vb[1]) * ny + (va[2] - vb[2]) * nz + wa[0] * c[o + 9] + wa[1] * c[o + 10] + wa[2] * c[o + 11] - wb[0] * c[o + 12] - wb[1] * c[o + 13] - wb[2] * c[o + 14];
			const sep = c[o + C_SEP];
			c[o + C_VN0] = vn;
			let vnBefore = vn - (a._fvx * nx + a._fvy * ny + a._fvz * nz);
			if (b) vnBefore += b._fvx * nx + b._fvy * ny + b._fvz * nz;
			const rest = vn < -threshold && vnBefore < 0 ? -Math.min(a.collider.restitution, colB.restitution) * vnBefore : 0;
			c[o + C_REST] = rest;
			if (rest > 0) {
				if (a._keStamp !== stamp) {
					a._measureKinetic();
					a._ke0 = a._ke;
					a._keStamp = stamp;
				}
				if (b && b._keStamp !== stamp) {
					b._measureKinetic();
					b._ke0 = b._ke;
					b._keStamp = stamp;
				}
			}
			c[o + C_BIAS] = sep > 0 ? sep / subDt : 0;
			c[o + C_MU] = Math.sqrt(Math.max(0, a.collider.friction * colB.friction));
			let roll = a.rollingFriction * bodyRollRadius(a);
			if (b && imb > 0) {
				const rollB = b.rollingFriction * bodyRollRadius(b);
				if (rollB > roll) roll = rollB;
			}
			c[o + C_ROLL] = roll;
			c[o + C_JRX] = 0;
			c[o + C_JRY] = 0;
			c[o + C_JRZ] = 0;
		}
		for (let i = 0; i < count; i++) {
			const o = i * C_STRIDE;
			if (c[o + C_JN] === 0) {
				c[o + C_JN + 1] = 0;
				c[o + C_JN + 2] = 0;
				continue;
			}
			const a = this._cA[i], b = this._cB[i];
			const va = a.velocity, wa = a.angularVelocity, ima = a.invMass;
			const vb = b ? b.velocity : ZERO_VELOCITY, wb = b ? b.angularVelocity : ZERO_VELOCITY, imb = b ? b.invMass : 0;
			for (let k = 0; k < 3; k++) {
				const d = o + k * 16;
				const l = c[o + C_JN + k];
				const ka = l * ima, kb = l * imb;
				va[0] += c[d] * ka;
				va[1] += c[d + 1] * ka;
				va[2] += c[d + 2] * ka;
				wa[0] += c[d + 3] * l;
				wa[1] += c[d + 4] * l;
				wa[2] += c[d + 5] * l;
				vb[0] -= c[d] * kb;
				vb[1] -= c[d + 1] * kb;
				vb[2] -= c[d + 2] * kb;
				wb[0] -= c[d + 6] * l;
				wb[1] -= c[d + 7] * l;
				wb[2] -= c[d + 8] * l;
			}
		}
	}
	/** One pass of sequential impulses: non-penetration, then Coulomb friction, then rolling resistance, per contact point. */
	_solveContacts() {
		const c = this._c;
		const count = this._cCount;
		for (let i = 0; i < count; i++) {
			const o = i * C_STRIDE;
			const a = this._cA[i], b = this._cB[i];
			const va = a.velocity, wa = a.angularVelocity, ima = a.invMass;
			const vb = b ? b.velocity : ZERO_VELOCITY, wb = b ? b.angularVelocity : ZERO_VELOCITY, imb = b ? b.invMass : 0;
			let limit = 0;
			for (let k = 0; k < 3; k++) {
				const d = o + k * 16;
				const dx = c[d], dy = c[d + 1], dz = c[d + 2];
				const v = (va[0] - vb[0]) * dx + (va[1] - vb[1]) * dy + (va[2] - vb[2]) * dz + wa[0] * c[d + 9] + wa[1] * c[d + 10] + wa[2] * c[d + 11] - wb[0] * c[d + 12] - wb[1] * c[d + 13] - wb[2] * c[d + 14];
				const old = c[o + C_JN + k];
				let acc;
				if (k === 0) {
					acc = old - c[d + 15] * (v + c[o + C_BIAS]);
					if (acc < 0) acc = 0;
					limit = c[o + C_MU] * acc;
				} else {
					acc = old - c[d + 15] * v;
					if (acc > limit) acc = limit;
					else if (acc < -limit) acc = -limit;
				}
				const l = acc - old;
				if (l !== 0) {
					c[o + C_JN + k] = acc;
					const ka = l * ima, kb = l * imb;
					va[0] += dx * ka;
					va[1] += dy * ka;
					va[2] += dz * ka;
					wa[0] += c[d + 3] * l;
					wa[1] += c[d + 4] * l;
					wa[2] += c[d + 5] * l;
					vb[0] -= dx * kb;
					vb[1] -= dy * kb;
					vb[2] -= dz * kb;
					wb[0] -= c[d + 6] * l;
					wb[1] -= c[d + 7] * l;
					wb[2] -= c[d + 8] * l;
				}
			}
			const rollLimit = c[o + C_ROLL] * c[o + C_JN];
			if (rollLimit > 0) {
				const wx = wa[0] - wb[0], wy = wa[1] - wb[1], wz = wa[2] - wb[2];
				const w2 = wx * wx + wy * wy + wz * wz;
				if (w2 > 1e-14) {
					const wl = Math.sqrt(w2);
					const ux = wx / wl, uy = wy / wl, uz = wz / wl;
					let kk = ux * (a._i00 * ux + a._i01 * uy + a._i02 * uz) + uy * (a._i01 * ux + a._i11 * uy + a._i12 * uz) + uz * (a._i02 * ux + a._i12 * uy + a._i22 * uz);
					if (b) kk += ux * (b._i00 * ux + b._i01 * uy + b._i02 * uz) + uy * (b._i01 * ux + b._i11 * uy + b._i12 * uz) + uz * (b._i02 * ux + b._i12 * uy + b._i22 * uz);
					if (kk > 1e-12) {
						const j = -wl / kk;
						const ox = c[o + C_JRX], oy = c[o + C_JRY], oz = c[o + C_JRZ];
						let jx = ox + ux * j, jy = oy + uy * j, jz = oz + uz * j;
						const jl2 = jx * jx + jy * jy + jz * jz;
						if (jl2 > rollLimit * rollLimit) {
							const sc = rollLimit / Math.sqrt(jl2);
							jx *= sc;
							jy *= sc;
							jz *= sc;
						}
						c[o + C_JRX] = jx;
						c[o + C_JRY] = jy;
						c[o + C_JRZ] = jz;
						const ddx = jx - ox, ddy = jy - oy, ddz = jz - oz;
						wa[0] += a._i00 * ddx + a._i01 * ddy + a._i02 * ddz;
						wa[1] += a._i01 * ddx + a._i11 * ddy + a._i12 * ddz;
						wa[2] += a._i02 * ddx + a._i12 * ddy + a._i22 * ddz;
						if (b) {
							wb[0] -= b._i00 * ddx + b._i01 * ddy + b._i02 * ddz;
							wb[1] -= b._i01 * ddx + b._i11 * ddy + b._i12 * ddz;
							wb[2] -= b._i02 * ddx + b._i12 * ddy + b._i22 * ddz;
						}
					}
				}
			}
		}
	}
	/**
	* After the solve, contacts that were hit faster than the threshold get their bounce: `vn = -restitution * vn_before`
	* (`C_REST` holds that target speed).
	* With friction, or with several points of one body bouncing at once, that rule alone can hand back more kinetic
	* energy than the pair had before the impact, so each bounce impulse is cut where the pair's energy would exceed it.
	*/
	_applyRestitution() {
		const c = this._c;
		const count = this._cCount;
		let bounced = false;
		for (let i = 0; i < count; i++) {
			const o = i * C_STRIDE;
			const e = c[o + C_REST];
			const old = c[o + C_JN];
			if (e <= 0 || old <= 0) continue;
			const a = this._cA[i], b = this._cB[i];
			const va = a.velocity, wa = a.angularVelocity, ima = a.invMass;
			const vb = b ? b.velocity : ZERO_VELOCITY, wb = b ? b.angularVelocity : ZERO_VELOCITY, imb = b ? b.invMass : 0;
			const dx = c[o], dy = c[o + 1], dz = c[o + 2];
			const vn = (va[0] - vb[0]) * dx + (va[1] - vb[1]) * dy + (va[2] - vb[2]) * dz + wa[0] * c[o + 9] + wa[1] * c[o + 10] + wa[2] * c[o + 11] - wb[0] * c[o + 12] - wb[1] * c[o + 13] - wb[2] * c[o + 14];
			let acc = old - c[o + 15] * (vn - e);
			if (acc < 0) acc = 0;
			let l = acc - old;
			if (l === 0) continue;
			if (l > 0) {
				a._measureKinetic();
				let kNow = a._ke, kBefore = a._ke0;
				let vE = vn - .5 * (a._fvx * dx + a._fvy * dy + a._fvz * dz);
				if (b) {
					b._measureKinetic();
					kNow += b._ke;
					kBefore += b._ke0;
					vE += .5 * (b._fvx * dx + b._fvy * dy + b._fvz * dz);
				}
				const kInv = 1 / c[o + 15];
				const disc = vE * vE + 2 * kInv * (kBefore - kNow);
				let lMax = disc > 0 ? (Math.sqrt(disc) - vE) / kInv : -vE / kInv;
				if (lMax < 0) lMax = 0;
				if (l > lMax) {
					l = lMax;
					acc = old + l;
				}
				if (l === 0) continue;
			}
			c[o + C_JN] = acc;
			bounced = true;
			const ka = l * ima, kb = l * imb;
			va[0] += dx * ka;
			va[1] += dy * ka;
			va[2] += dz * ka;
			wa[0] += c[o + 3] * l;
			wa[1] += c[o + 4] * l;
			wa[2] += c[o + 5] * l;
			vb[0] -= dx * kb;
			vb[1] -= dy * kb;
			vb[2] -= dz * kb;
			wb[0] -= c[o + 6] * l;
			wb[1] -= c[o + 7] * l;
			wb[2] -= c[o + 8] * l;
		}
		if (!bounced) return;
		for (let pass = 0; pass < 3; pass++) for (let i = 0; i < count; i++) {
			const o = i * C_STRIDE;
			const a = this._cA[i], b = this._cB[i];
			const va = a.velocity, wa = a.angularVelocity;
			const vb = b ? b.velocity : ZERO_VELOCITY, wb = b ? b.angularVelocity : ZERO_VELOCITY;
			const dx = c[o], dy = c[o + 1], dz = c[o + 2];
			const closing = (va[0] - vb[0]) * dx + (va[1] - vb[1]) * dy + (va[2] - vb[2]) * dz + wa[0] * c[o + 9] + wa[1] * c[o + 10] + wa[2] * c[o + 11] - wb[0] * c[o + 12] - wb[1] * c[o + 13] - wb[2] * c[o + 14] + c[o + C_BIAS];
			if (closing >= -1e-9) continue;
			const l = -c[o + 15] * closing;
			c[o + C_JN] += l;
			const ka = l * a.invMass, kb = b ? l * b.invMass : 0;
			va[0] += dx * ka;
			va[1] += dy * ka;
			va[2] += dz * ka;
			wa[0] += c[o + 3] * l;
			wa[1] += c[o + 4] * l;
			wa[2] += c[o + 5] * l;
			vb[0] -= dx * kb;
			vb[1] -= dy * kb;
			vb[2] -= dz * kb;
			wb[0] -= c[o + 6] * l;
			wb[1] -= c[o + 7] * l;
			wb[2] -= c[o + 8] * l;
		}
	}
	/**
	* Push apart what still overlaps by more than `CONTACT_SLOP`, moving positions only: no velocity is created, so the
	* correction cannot launch a body. The gap after integration is estimated from the solved normal velocity.
	*/
	_correctPositions(subDt) {
		const c = this._c;
		const n = this._cCount;
		if (n === 0) return;
		let any = false;
		for (let i = 0; i < n; i++) {
			const o = i * C_STRIDE;
			const a = this._cA[i], b = this._cB[i];
			const va = a.velocity, wa = a.angularVelocity;
			const vb = b ? b.velocity : ZERO_VELOCITY, wb = b ? b.angularVelocity : ZERO_VELOCITY;
			const vn = (va[0] - vb[0]) * c[o] + (va[1] - vb[1]) * c[o + 1] + (va[2] - vb[2]) * c[o + 2] + wa[0] * c[o + 9] + wa[1] * c[o + 10] + wa[2] * c[o + 11] - wb[0] * c[o + 12] - wb[1] * c[o + 13] - wb[2] * c[o + 14];
			const pred = c[o + C_SEP] + vn * subDt;
			c[o + C_PRED] = pred;
			if (pred < -.005) any = true;
		}
		if (!any) return;
		for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
			const o = i * C_STRIDE;
			const a = this._cA[i], b = this._cB[i];
			const nx = c[o], ny = c[o + 1], nz = c[o + 2];
			let s = c[o + C_PRED] + a._dpx * nx + a._dpy * ny + a._dpz * nz;
			if (b) s -= b._dpx * nx + b._dpy * ny + b._dpz * nz;
			if (s >= -.005) continue;
			const ima = a.invMass, imb = b ? b.invMass : 0;
			const sum = ima + imb;
			if (sum <= 0) continue;
			let corr = CORRECTION_RATE * (-s - CONTACT_SLOP);
			if (corr > CORRECTION_MAX) corr = CORRECTION_MAX;
			corr /= sum;
			a._dpx += nx * corr * ima;
			a._dpy += ny * corr * ima;
			a._dpz += nz * corr * ima;
			if (b) {
				b._dpx -= nx * corr * imb;
				b._dpy -= ny * corr * imb;
				b._dpz -= nz * corr * imb;
			}
		}
		for (let i = 0; i < this._bodies.length; i++) {
			const b = this._bodies[i];
			if (b._dpx === 0 && b._dpy === 0 && b._dpz === 0) continue;
			b.position[0] += b._dpx;
			b.position[1] += b._dpy;
			b.position[2] += b._dpz;
			b._dpx = 0;
			b._dpy = 0;
			b._dpz = 0;
			b._syncPose();
		}
	}
	/**
	* Mark supported bodies and emit one impact event per pair: the summed normal impulse, the fastest closing speed, and
	* the impulse-weighted centre of the contact points (the middle of the bumper for a square hit, not one of its corners).
	*/
	_reportContacts() {
		const c = this._c;
		const n = this._cCount;
		let i = 0;
		while (i < n) {
			let total = 0, speed = 0, best = i, bestJ = -1;
			let sx = 0, sy = 0, sz = 0;
			let k = i;
			do {
				const o = k * C_STRIDE;
				const jn = c[o + C_JN];
				total += jn;
				sx += c[o + C_PX] * jn;
				sy += c[o + C_PY] * jn;
				sz += c[o + C_PZ] * jn;
				if (jn > bestJ) {
					bestJ = jn;
					best = k;
				}
				if (-c[o + C_VN0] > speed) speed = -c[o + C_VN0];
				k++;
			} while (k < n && this._cFirst[k] === 0);
			if (total > 0) {
				const a = this._cA[i], b = this._cB[i];
				a._touched = true;
				if (b) b._touched = true;
				if (speed >= this.minCollisionEventSpeed) {
					const o = best * C_STRIDE;
					this._recordContactEvent(a, b, a.collider, this._cColB[i], c[o], c[o + 1], c[o + 2], sx / total, sy / total, sz / total, total, speed);
				}
			}
			i = k;
		}
	}
	/**
	* A body counts as resting while it is slower than both thresholds and something holds it (a contact that pushed
	* back, a joint, or no gravity). Bodies that touch or are jointed form an island; the island falls asleep when all
	* of its bodies have rested for `sleepTime`.
	*/
	_updateSleep(dt) {
		const bodies = this._bodies;
		const joints = this._joints;
		if (!this.allowSleep) {
			for (let i = 0; i < bodies.length; i++) {
				bodies[i]._touched = false;
				bodies[i]._sleepTimer = 0;
			}
			return;
		}
		for (let j = 0; j < joints.length; j++) {
			const jt = joints[j];
			if (!jt.enabled) continue;
			jt.bodyA._touched = true;
			if (jt.bodyB) jt.bodyB._touched = true;
		}
		const g = this.gravity;
		const weightless = g[0] === 0 && g[1] === 0 && g[2] === 0;
		const lin2 = this.sleepLinearThreshold * this.sleepLinearThreshold;
		const ang2 = this.sleepAngularThreshold * this.sleepAngularThreshold;
		let candidates = 0;
		for (let i = 0; i < bodies.length; i++) {
			const b = bodies[i];
			b._ufParent = b;
			b._ufMin = 1e400;
			if (b.invMass > 0 && !b._asleep) {
				const v = b.velocity, w = b.angularVelocity;
				b._sleepTimer = b.canSleep && (b._touched || weightless || b.gravityScale === 0) && v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < lin2 && w[0] * w[0] + w[1] * w[1] + w[2] * w[2] < ang2 ? b._sleepTimer + dt : 0;
				if (b._sleepTimer >= this.sleepTime) candidates++;
			}
			b._touched = false;
		}
		if (candidates === 0) return;
		for (let i = 0; i < this._cCount; i++) {
			const a = this._cA[i], b = this._cB[i];
			if (!b || a.invMass <= 0 || b.invMass <= 0) continue;
			unionBodies(a, b);
		}
		for (let j = 0; j < joints.length; j++) {
			const jt = joints[j];
			if (!jt.enabled || !jt.bodyB || jt.bodyA.invMass <= 0 || jt.bodyB.invMass <= 0) continue;
			unionBodies(jt.bodyA, jt.bodyB);
		}
		for (let i = 0; i < bodies.length; i++) {
			const b = bodies[i];
			if (b.invMass <= 0 || b._asleep) continue;
			const root = findBodyRoot(b);
			if (b._sleepTimer < root._ufMin) root._ufMin = b._sleepTimer;
		}
		for (let i = 0; i < bodies.length; i++) {
			const b = bodies[i];
			if (b.invMass <= 0 || b._asleep) continue;
			if (findBodyRoot(b)._ufMin >= this.sleepTime) b.sleep();
		}
	}
};
/**
* Optional pluggable 3D Capsule Character Motor built atop `PhysicsWorld3D.moveAndSlideCapsule`.
* Handles ground locomotion, slope climbing, stair stepping, coyote-time jumping, and smooth heading alignment.
*/
var CharacterMotor3D = class {
	constructor(opts) {
		var _opts$entity2, _opts$position, _opts$radius, _opts$height, _opts$moveSpeed, _opts$sprintMultiplie, _opts$jumpSpeed, _opts$gravity, _opts$maxSlopeDeg, _opts$stepOffset, _opts$coyoteTimeSec, _opts$turnSpeedRad, _opts$mask2;
		_defineProperty(this, "world", void 0);
		_defineProperty(this, "entity", void 0);
		_defineProperty(this, "position", void 0);
		_defineProperty(this, "velocity", [
			0,
			0,
			0
		]);
		_defineProperty(this, "yawRad", 0);
		_defineProperty(this, "radius", void 0);
		_defineProperty(this, "height", void 0);
		_defineProperty(this, "moveSpeed", void 0);
		_defineProperty(this, "sprintMultiplier", void 0);
		_defineProperty(this, "jumpSpeed", void 0);
		_defineProperty(this, "gravity", void 0);
		_defineProperty(this, "maxSlopeDeg", void 0);
		_defineProperty(this, "stepOffset", void 0);
		_defineProperty(this, "coyoteTimeSec", void 0);
		_defineProperty(this, "turnSpeedRad", void 0);
		_defineProperty(this, "mask", void 0);
		_defineProperty(this, "grounded", false);
		_defineProperty(this, "groundNormal", [
			0,
			1,
			0
		]);
		_defineProperty(this, "hitWall", false);
		_defineProperty(this, "enabled", true);
		_defineProperty(this, "_coyoteTimer", 0);
		_defineProperty(this, "_jumpQueued", false);
		this.world = opts.world;
		this.entity = (_opts$entity2 = opts.entity) !== null && _opts$entity2 !== void 0 ? _opts$entity2 : null;
		const initPos = (_opts$position = opts.position) !== null && _opts$position !== void 0 ? _opts$position : this.entity ? this.entity.transform.getWorldPosition() : [
			0,
			0,
			0
		];
		this.position = [
			initPos[0],
			initPos[1],
			initPos[2]
		];
		this.radius = (_opts$radius = opts.radius) !== null && _opts$radius !== void 0 ? _opts$radius : .35;
		this.height = (_opts$height = opts.height) !== null && _opts$height !== void 0 ? _opts$height : 1.75;
		this.moveSpeed = (_opts$moveSpeed = opts.moveSpeed) !== null && _opts$moveSpeed !== void 0 ? _opts$moveSpeed : 5.4;
		this.sprintMultiplier = (_opts$sprintMultiplie = opts.sprintMultiplier) !== null && _opts$sprintMultiplie !== void 0 ? _opts$sprintMultiplie : 1.55;
		this.jumpSpeed = (_opts$jumpSpeed = opts.jumpSpeed) !== null && _opts$jumpSpeed !== void 0 ? _opts$jumpSpeed : 6.2;
		this.gravity = (_opts$gravity = opts.gravity) !== null && _opts$gravity !== void 0 ? _opts$gravity : -18;
		this.maxSlopeDeg = (_opts$maxSlopeDeg = opts.maxSlopeDeg) !== null && _opts$maxSlopeDeg !== void 0 ? _opts$maxSlopeDeg : 46;
		this.stepOffset = (_opts$stepOffset = opts.stepOffset) !== null && _opts$stepOffset !== void 0 ? _opts$stepOffset : .38;
		this.coyoteTimeSec = (_opts$coyoteTimeSec = opts.coyoteTimeSec) !== null && _opts$coyoteTimeSec !== void 0 ? _opts$coyoteTimeSec : .12;
		this.turnSpeedRad = (_opts$turnSpeedRad = opts.turnSpeedRad) !== null && _opts$turnSpeedRad !== void 0 ? _opts$turnSpeedRad : 12;
		this.mask = (_opts$mask2 = opts.mask) !== null && _opts$mask2 !== void 0 ? _opts$mask2 : 0xffffffff;
	}
	queueJump() {
		this._jumpQueued = true;
		return this;
	}
	teleport(x, y, z) {
		this.position[0] = x;
		this.position[1] = y;
		this.position[2] = z;
		this.velocity[0] = 0;
		this.velocity[1] = 0;
		this.velocity[2] = 0;
		this._syncEntity();
		return this;
	}
	/** Advance character motor by `dt` given world-XZ wish direction `[wishX, wishZ]` (`-1..1`). */
	step(dt, wishXZ = [0, 0], sprinting = false) {
		if (!this.enabled || dt <= 0) return {
			position: [
				this.position[0],
				this.position[1],
				this.position[2]
			],
			grounded: this.grounded,
			groundNormal: this.groundNormal,
			groundCollider: null,
			hitWall: false,
			wallNormal: [
				0,
				0,
				0
			],
			steppedUp: false
		};
		let wx = wishXZ[0];
		let wz = wishXZ[1];
		const wl = Math.hypot(wx, wz);
		if (wl > 1) {
			wx /= wl;
			wz /= wl;
		}
		const speed = this.moveSpeed * (sprinting ? this.sprintMultiplier : 1);
		this.velocity[0] = wx * speed;
		this.velocity[2] = wz * speed;
		if (this.grounded) this._coyoteTimer = this.coyoteTimeSec;
		else this._coyoteTimer = Math.max(0, this._coyoteTimer - dt);
		let jumpedThisFrame = false;
		if (this._jumpQueued) {
			this._jumpQueued = false;
			if (this._coyoteTimer > 0) {
				this.velocity[1] = this.jumpSpeed;
				this._coyoteTimer = 0;
				this.grounded = false;
				jumpedThisFrame = true;
			}
		}
		if (!jumpedThisFrame) this.velocity[1] += this.gravity * dt;
		const slide = this.world.moveAndSlideCapsule(this.position, this.radius, this.height, [
			this.velocity[0] * dt,
			this.velocity[1] * dt,
			this.velocity[2] * dt
		], {
			maxSlopeDeg: this.maxSlopeDeg,
			stepOffset: this.stepOffset,
			groundSnap: jumpedThisFrame || this.velocity[1] > .05 ? 0 : .14,
			mask: this.mask
		});
		this.position[0] = slide.position[0];
		this.position[1] = slide.position[1];
		this.position[2] = slide.position[2];
		this.grounded = slide.grounded;
		this.groundNormal = slide.groundNormal;
		this.hitWall = slide.hitWall;
		if (this.grounded && this.velocity[1] < 0) this.velocity[1] = -.25;
		if (wl > .05) {
			let diff = Math.atan2(-wx, -wz) - this.yawRad;
			while (diff > Math.PI) diff -= Math.PI * 2;
			while (diff < -Math.PI) diff += Math.PI * 2;
			const maxTurn = this.turnSpeedRad * dt;
			this.yawRad += clamp(diff, -maxTurn, maxTurn);
		}
		this._syncEntity();
		return slide;
	}
	_syncEntity() {
		if (!this.entity) return;
		this.entity.transform.setPosition(this.position[0], this.position[1], this.position[2]);
		const q = [
			0,
			0,
			0,
			1
		];
		quatFromEulerXYZ(q, 0, this.yawRad, 0);
		this.entity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
	}
};
/**
* Optional pluggable 4-Wheel (or N-Wheel) Raycast Suspension Vehicle Chassis (`@holtjs/stage/physics3d`).
* Incorporates proven open-world web vehicle physics safeguards:
*   - Unilateral Hooke spring + asymmetric compression/rebound damper (never pulls vehicle downward into road)
*   - `rollInfluence` anti-roll lateral force application height (prevents arcade rollover on sharp turns)
*   - Speed-sensitive steering envelope + `handbrakeSlipMultiplier` rear drift control
*/
var RaycastVehicle3D = class {
	constructor(opts) {
		var _opts$chassisEntity, _opts$chassisHalfExte, _opts$chassisBody, _opts$mass2, _opts$position2, _opts$suspensionStiff, _opts$suspensionDampi, _opts$suspensionDampi2, _opts$maxSuspensionFo, _opts$engineForce, _opts$reverseForce, _opts$brakeForce, _opts$handbrakeForce, _opts$maxSpeed, _opts$maxSteerRad, _opts$sideFrictionSti, _opts$handbrakeSlipMu, _opts$rollInfluence;
		_defineProperty(this, "world", void 0);
		_defineProperty(this, "body", void 0);
		_defineProperty(this, "chassisEntity", void 0);
		_defineProperty(this, "wheels", void 0);
		_defineProperty(this, "suspensionStiffness", void 0);
		_defineProperty(this, "suspensionDampingCompression", void 0);
		_defineProperty(this, "suspensionDampingRelaxation", void 0);
		_defineProperty(this, "maxSuspensionForce", void 0);
		_defineProperty(this, "engineForce", void 0);
		_defineProperty(this, "reverseForce", void 0);
		_defineProperty(this, "brakeForce", void 0);
		_defineProperty(this, "handbrakeForce", void 0);
		_defineProperty(this, "maxSpeed", void 0);
		_defineProperty(this, "maxSteerRad", void 0);
		_defineProperty(this, "sideFrictionStiffness", void 0);
		_defineProperty(this, "handbrakeSlipMultiplier", void 0);
		_defineProperty(this, "rollInfluence", void 0);
		_defineProperty(
			this,
			/** Controls updated per frame (`throttle` in `-1..1`, `steer` in `-1..1` where `+1` = steer right, `brake` `0..1`, `handbrake` boolean). */
			"throttleInput",
			0
		);
		_defineProperty(this, "steerInput", 0);
		_defineProperty(this, "brakeInput", 0);
		_defineProperty(this, "handbrakeInput", false);
		_defineProperty(this, "_currentSteerRad", 0);
		this.world = opts.world;
		this.chassisEntity = (_opts$chassisEntity = opts.chassisEntity) !== null && _opts$chassisEntity !== void 0 ? _opts$chassisEntity : null;
		const halfExt = (_opts$chassisHalfExte = opts.chassisHalfExtents) !== null && _opts$chassisHalfExte !== void 0 ? _opts$chassisHalfExte : [
			.92,
			.32,
			2.05
		];
		this.body = (_opts$chassisBody = opts.chassisBody) !== null && _opts$chassisBody !== void 0 ? _opts$chassisBody : this.world.addRigidBody({
			shape: {
				kind: "box",
				halfExtents: halfExt
			},
			mass: (_opts$mass2 = opts.mass) !== null && _opts$mass2 !== void 0 ? _opts$mass2 : 1200,
			position: (_opts$position2 = opts.position) !== null && _opts$position2 !== void 0 ? _opts$position2 : [
				0,
				.9,
				0
			],
			linearDamping: .14,
			angularDamping: 2.8,
			friction: .25,
			restitution: .08,
			entity: this.chassisEntity
		});
		this.suspensionStiffness = (_opts$suspensionStiff = opts.suspensionStiffness) !== null && _opts$suspensionStiff !== void 0 ? _opts$suspensionStiff : 58;
		this.suspensionDampingCompression = (_opts$suspensionDampi = opts.suspensionDampingCompression) !== null && _opts$suspensionDampi !== void 0 ? _opts$suspensionDampi : 8.4;
		this.suspensionDampingRelaxation = (_opts$suspensionDampi2 = opts.suspensionDampingRelaxation) !== null && _opts$suspensionDampi2 !== void 0 ? _opts$suspensionDampi2 : 9.2;
		this.maxSuspensionForce = (_opts$maxSuspensionFo = opts.maxSuspensionForce) !== null && _opts$maxSuspensionFo !== void 0 ? _opts$maxSuspensionFo : 65e3;
		this.engineForce = (_opts$engineForce = opts.engineForce) !== null && _opts$engineForce !== void 0 ? _opts$engineForce : 11500;
		this.reverseForce = (_opts$reverseForce = opts.reverseForce) !== null && _opts$reverseForce !== void 0 ? _opts$reverseForce : 7200;
		this.brakeForce = (_opts$brakeForce = opts.brakeForce) !== null && _opts$brakeForce !== void 0 ? _opts$brakeForce : 14e3;
		this.handbrakeForce = (_opts$handbrakeForce = opts.handbrakeForce) !== null && _opts$handbrakeForce !== void 0 ? _opts$handbrakeForce : 9e3;
		this.maxSpeed = (_opts$maxSpeed = opts.maxSpeed) !== null && _opts$maxSpeed !== void 0 ? _opts$maxSpeed : 34;
		this.maxSteerRad = (_opts$maxSteerRad = opts.maxSteerRad) !== null && _opts$maxSteerRad !== void 0 ? _opts$maxSteerRad : .54;
		this.sideFrictionStiffness = (_opts$sideFrictionSti = opts.sideFrictionStiffness) !== null && _opts$sideFrictionSti !== void 0 ? _opts$sideFrictionSti : 3.6;
		this.handbrakeSlipMultiplier = (_opts$handbrakeSlipMu = opts.handbrakeSlipMultiplier) !== null && _opts$handbrakeSlipMu !== void 0 ? _opts$handbrakeSlipMu : .28;
		this.rollInfluence = clamp((_opts$rollInfluence = opts.rollInfluence) !== null && _opts$rollInfluence !== void 0 ? _opts$rollInfluence : .18, 0, 1);
		const wheelSpecs = opts.wheels && opts.wheels.length > 0 ? opts.wheels : [
			{
				connectionPointLocal: [
					-.84,
					-.12,
					-1.32
				],
				isFrontSteer: true,
				isDriven: true,
				hasHandbrake: false
			},
			{
				connectionPointLocal: [
					.84,
					-.12,
					-1.32
				],
				isFrontSteer: true,
				isDriven: true,
				hasHandbrake: false
			},
			{
				connectionPointLocal: [
					-.84,
					-.12,
					1.32
				],
				isFrontSteer: false,
				isDriven: true,
				hasHandbrake: true
			},
			{
				connectionPointLocal: [
					.84,
					-.12,
					1.32
				],
				isFrontSteer: false,
				isDriven: true,
				hasHandbrake: true
			}
		];
		this.wheels = wheelSpecs.map((w) => {
			var _w$restLength, _w$radius, _w$isFrontSteer, _w$isDriven, _w$hasHandbrake, _w$visualEntity;
			const rest = (_w$restLength = w.restLength) !== null && _w$restLength !== void 0 ? _w$restLength : .42;
			return {
				spec: {
					connectionPointLocal: [
						w.connectionPointLocal[0],
						w.connectionPointLocal[1],
						w.connectionPointLocal[2]
					],
					radius: (_w$radius = w.radius) !== null && _w$radius !== void 0 ? _w$radius : .36,
					restLength: rest,
					isFrontSteer: (_w$isFrontSteer = w.isFrontSteer) !== null && _w$isFrontSteer !== void 0 ? _w$isFrontSteer : false,
					isDriven: (_w$isDriven = w.isDriven) !== null && _w$isDriven !== void 0 ? _w$isDriven : true,
					hasHandbrake: (_w$hasHandbrake = w.hasHandbrake) !== null && _w$hasHandbrake !== void 0 ? _w$hasHandbrake : false,
					visualEntity: (_w$visualEntity = w.visualEntity) !== null && _w$visualEntity !== void 0 ? _w$visualEntity : null
				},
				inContact: false,
				suspensionLength: rest,
				compression: 0,
				suspensionForce: 0,
				steerAngleRad: 0,
				spinAngleRad: 0,
				skidIntensity: 0,
				contactPoint: [
					0,
					0,
					0
				],
				contactNormal: [
					0,
					1,
					0
				]
			};
		});
	}
	/** Signed forward speed in m/s along the chassis `-Z` forward axis. */
	get forwardSpeed() {
		const fwd = [
			0,
			0,
			0
		];
		rotateVecByQuat(fwd, [
			0,
			0,
			-1
		], this.body.rotationQuaternion);
		return v3Dot(this.body.velocity[0], this.body.velocity[1], this.body.velocity[2], fwd[0], fwd[1], fwd[2]);
	}
	get groundedWheelCount() {
		let n = 0;
		for (let i = 0; i < this.wheels.length; i++) if (this.wheels[i].inContact) n++;
		return n;
	}
	setControls(controls) {
		if (controls.throttle !== void 0) this.throttleInput = clamp(controls.throttle, -1, 1);
		if (controls.steer !== void 0) this.steerInput = clamp(controls.steer, -1, 1);
		if (controls.brake !== void 0) this.brakeInput = clamp(controls.brake, 0, 1);
		if (controls.handbrake !== void 0) this.handbrakeInput = Boolean(controls.handbrake);
		return this;
	}
	/** Evaluate suspension rays, spring-damper forces, drive/brake impulses, and anti-roll tire grip for `dt` seconds. */
	updateSuspensionAndTires(dt) {
		if (dt <= 0 || this.body.invMass <= 0) return;
		const q = this.body.rotationQuaternion;
		const chassisUp = [
			0,
			0,
			0
		];
		const chassisDown = [
			0,
			0,
			0
		];
		const chassisRight = [
			0,
			0,
			0
		];
		const chassisFwd = [
			0,
			0,
			0
		];
		rotateVecByQuat(chassisUp, [
			0,
			1,
			0
		], q);
		chassisDown[0] = -chassisUp[0];
		chassisDown[1] = -chassisUp[1];
		chassisDown[2] = -chassisUp[2];
		rotateVecByQuat(chassisRight, [
			1,
			0,
			0
		], q);
		rotateVecByQuat(chassisFwd, [
			0,
			0,
			-1
		], q);
		const spdAbs = Math.abs(this.forwardSpeed);
		const speedAtten = 1 / (1 + spdAbs / Math.max(8, this.maxSpeed) * 1.15);
		const targetSteer = -this.steerInput * this.maxSteerRad * speedAtten;
		const steerRate = 6.5 * dt;
		this._currentSteerRad += clamp(targetSteer - this._currentSteerRad, -steerRate, steerRate);
		let groundedCount = 0;
		for (let i = 0; i < this.wheels.length; i++) {
			const w = this.wheels[i];
			const sp = w.spec;
			w.steerAngleRad = sp.isFrontSteer ? this._currentSteerRad : 0;
			const connOffset = [
				0,
				0,
				0
			];
			rotateVecByQuat(connOffset, sp.connectionPointLocal, q);
			const rayOrig = [
				this.body.position[0] + connOffset[0],
				this.body.position[1] + connOffset[1],
				this.body.position[2] + connOffset[2]
			];
			const maxRay = sp.restLength + sp.radius;
			const hit = this.world.raycast(rayOrig, chassisDown, maxRay, { ignoreBody: this.body });
			if (!hit || v3Dot(hit.normal[0], hit.normal[1], hit.normal[2], chassisUp[0], chassisUp[1], chassisUp[2]) < .45) {
				w.inContact = false;
				w.suspensionLength = sp.restLength;
				w.compression = 0;
				w.suspensionForce = 0;
				w.skidIntensity = 0;
				w.spinAngleRad += this.forwardSpeed / Math.max(.1, sp.radius) * dt;
				this._syncWheelVisual(w);
				continue;
			}
			groundedCount++;
			w.inContact = true;
			w.contactPoint[0] = hit.point[0];
			w.contactPoint[1] = hit.point[1];
			w.contactPoint[2] = hit.point[2];
			w.contactNormal[0] = hit.normal[0];
			w.contactNormal[1] = hit.normal[1];
			w.contactNormal[2] = hit.normal[2];
			const suspLen = clamp(hit.distance - sp.radius, 0, sp.restLength);
			w.suspensionLength = suspLen;
			const compression = sp.restLength - suspLen;
			w.compression = compression;
			const vConn = this.body.getVelocityAtWorldPoint(rayOrig);
			const vSupport = hit.collider.body ? hit.collider.body.getVelocityAtWorldPoint(hit.point) : [
				0,
				0,
				0
			];
			const compVel = -v3Dot(vConn[0] - vSupport[0], vConn[1] - vSupport[1], vConn[2] - vSupport[2], hit.normal[0], hit.normal[1], hit.normal[2]);
			const damp = compVel >= 0 ? this.suspensionDampingCompression : this.suspensionDampingRelaxation;
			const perWheelMass = this.body.mass / Math.max(1, this.wheels.length);
			let normalForce = perWheelMass * (this.suspensionStiffness * compression + damp * compVel);
			normalForce = clamp(normalForce, 0, this.maxSuspensionForce);
			w.suspensionForce = normalForce;
			this.body.applyForceAtPoint([
				hit.normal[0] * normalForce,
				hit.normal[1] * normalForce,
				hit.normal[2] * normalForce
			], rayOrig);
			const cs = Math.cos(w.steerAngleRad);
			const sn = Math.sin(w.steerAngleRad);
			let wFwdX = chassisFwd[0] * cs - chassisRight[0] * sn;
			let wFwdY = chassisFwd[1] * cs - chassisRight[1] * sn;
			let wFwdZ = chassisFwd[2] * cs - chassisRight[2] * sn;
			const fnDot = v3Dot(wFwdX, wFwdY, wFwdZ, hit.normal[0], hit.normal[1], hit.normal[2]);
			wFwdX -= hit.normal[0] * fnDot;
			wFwdY -= hit.normal[1] * fnDot;
			wFwdZ -= hit.normal[2] * fnDot;
			const fl = Math.hypot(wFwdX, wFwdY, wFwdZ) || 1;
			wFwdX /= fl;
			wFwdY /= fl;
			wFwdZ /= fl;
			let wRightX = wFwdY * hit.normal[2] - wFwdZ * hit.normal[1];
			let wRightY = wFwdZ * hit.normal[0] - wFwdX * hit.normal[2];
			let wRightZ = wFwdX * hit.normal[1] - wFwdY * hit.normal[0];
			const rl = Math.hypot(wRightX, wRightY, wRightZ) || 1;
			wRightX /= rl;
			wRightY /= rl;
			wRightZ /= rl;
			const vContact = this.body.getVelocityAtWorldPoint(hit.point);
			const vLong = v3Dot(vContact[0], vContact[1], vContact[2], wFwdX, wFwdY, wFwdZ);
			const vLat = v3Dot(vContact[0], vContact[1], vContact[2], wRightX, wRightY, wRightZ);
			const upShift = v3Dot(hit.point[0] - this.body.position[0], hit.point[1] - this.body.position[1], hit.point[2] - this.body.position[2], chassisUp[0], chassisUp[1], chassisUp[2]) * (1 - this.rollInfluence);
			const tireAppPt = [
				hit.point[0] - chassisUp[0] * upShift,
				hit.point[1] - chassisUp[1] * upShift,
				hit.point[2] - chassisUp[2] * upShift
			];
			let longForce = 0;
			if (sp.isDriven && Math.abs(this.throttleInput) > .001) {
				if (this.throttleInput > 0 && vLong < this.maxSpeed) {
					const topFade = Math.max(0, 1 - Math.max(0, vLong) / this.maxSpeed);
					longForce += this.throttleInput * this.engineForce * (.35 + .65 * topFade) / Math.max(1, this.wheels.length * .5);
				} else if (this.throttleInput < 0 && vLong > -this.maxSpeed * .45) longForce += this.throttleInput * this.reverseForce / Math.max(1, this.wheels.length * .5);
			}
			const hbActive = this.handbrakeInput && sp.hasHandbrake;
			const totalBrake = this.brakeInput * this.brakeForce + (hbActive ? this.handbrakeForce : 0);
			if (totalBrake > 0 && Math.abs(vLong) > .02) {
				const maxStopForce = perWheelMass * Math.abs(vLong) / dt;
				longForce -= Math.sign(vLong) * Math.min(maxStopForce, totalBrake / this.wheels.length);
			} else if (Math.abs(this.throttleInput) < .02 && Math.abs(vLong) > .01) longForce -= vLong * perWheelMass * .45;
			const slipMul = hbActive ? this.handbrakeSlipMultiplier : 1;
			const desiredLatForce = -vLat * perWheelMass * this.sideFrictionStiffness * 4 * slipMul;
			const maxFriction = Math.max(400, normalForce * 1.45) * slipMul;
			const latForce = clamp(desiredLatForce, -maxFriction, maxFriction);
			w.skidIntensity = clamp((Math.abs(vLat) - 1.5) / 6 + (hbActive && spdAbs > 2 ? .6 : 0), 0, 1);
			this.body.applyForceAtPoint([
				wFwdX * longForce + wRightX * latForce,
				wFwdY * longForce + wRightY * latForce,
				wFwdZ * longForce + wRightZ * latForce
			], tireAppPt);
			w.spinAngleRad += vLong / Math.max(.1, sp.radius) * dt;
			this._syncWheelVisual(w);
		}
		const swayK = this.body.mass / Math.max(1, this.wheels.length) * this.suspensionStiffness * (1 - this.rollInfluence) * 1.35;
		for (let pair = 0; pair + 1 < this.wheels.length; pair += 2) {
			const wL = this.wheels[pair];
			const wR = this.wheels[pair + 1];
			if (!wL.inContact && !wR.inContact) continue;
			const antiRollF = clamp((wL.compression - wR.compression) * swayK, -this.maxSuspensionForce * .5, this.maxSuspensionForce * .5);
			if (Math.abs(antiRollF) > .001) {
				const offL = [
					0,
					0,
					0
				];
				const offR = [
					0,
					0,
					0
				];
				rotateVecByQuat(offL, wL.spec.connectionPointLocal, q);
				rotateVecByQuat(offR, wR.spec.connectionPointLocal, q);
				const ptL = [
					this.body.position[0] + offL[0],
					this.body.position[1] + offL[1],
					this.body.position[2] + offL[2]
				];
				const ptR = [
					this.body.position[0] + offR[0],
					this.body.position[1] + offR[1],
					this.body.position[2] + offR[2]
				];
				this.body.applyForceAtPoint([
					chassisUp[0] * antiRollF,
					chassisUp[1] * antiRollF,
					chassisUp[2] * antiRollF
				], ptL);
				this.body.applyForceAtPoint([
					-chassisUp[0] * antiRollF,
					-chassisUp[1] * antiRollF,
					-chassisUp[2] * antiRollF
				], ptR);
			}
		}
		if (this.chassisEntity) {
			this.chassisEntity.transform.setPosition(this.body.position[0], this.body.position[1], this.body.position[2]);
			this.chassisEntity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
		}
	}
	_syncWheelVisual(w) {
		const vis = w.spec.visualEntity;
		if (!vis) return;
		vis.transform.setPosition(w.spec.connectionPointLocal[0], w.spec.connectionPointLocal[1] - w.suspensionLength, w.spec.connectionPointLocal[2]);
		const qSteer = [
			0,
			0,
			0,
			1
		];
		const qSpin = [
			0,
			0,
			0,
			1
		];
		const qComb = [
			0,
			0,
			0,
			1
		];
		quatFromEulerXYZ(qSteer, 0, w.steerAngleRad, 0);
		quatFromEulerXYZ(qSpin, -w.spinAngleRad, 0, 0);
		quatMultiply(qComb, qSteer, qSpin);
		vis.transform.setRotationQuaternion(qComb[0], qComb[1], qComb[2], qComb[3]);
	}
	/**
	* Automatically deform chassis visual `Geometry3D` / `MeshRenderer` / `Entity` hierarchy vertices inward
	* on high-speed collisions (`relativeSpeed >= minImpactSpeed`) without mutating the vehicle's physics OBB!
	* Returns an unsubscribe cleanup callback.
	*/
	bindImpactDeformation(target, options = {}) {
		var _options$minImpactSpe, _options$radius, _options$depthPerSpee, _options$maxSingleDep, _options$maxDisplacem;
		const minSpeed = Math.max(.5, (_options$minImpactSpe = options.minImpactSpeed) !== null && _options$minImpactSpe !== void 0 ? _options$minImpactSpe : 3);
		const radius = Math.max(.08, (_options$radius = options.radius) !== null && _options$radius !== void 0 ? _options$radius : .75);
		const depthPerSpeed = Math.max(1e-4, (_options$depthPerSpee = options.depthPerSpeed) !== null && _options$depthPerSpee !== void 0 ? _options$depthPerSpee : .028);
		const maxSingleDepth = Math.max(.02, (_options$maxSingleDep = options.maxSingleDepth) !== null && _options$maxSingleDep !== void 0 ? _options$maxSingleDep : .32);
		const maxCumulativeDisp = Math.max(.04, (_options$maxDisplacem = options.maxDisplacement) !== null && _options$maxDisplacem !== void 0 ? _options$maxDisplacem : .42);
		const invWm = mat4Identity();
		return this.body.onCollision((ev) => {
			if (ev.relativeSpeed < minSpeed) return;
			const chassisUp = [
				0,
				0,
				0
			];
			rotateVecByQuat(chassisUp, [
				0,
				1,
				0
			], this.body.rotationQuaternion);
			const inwardSign = ev.bodyA === this.body ? 1 : -1;
			const pushWorld = [
				ev.worldNormal[0] * inwardSign,
				ev.worldNormal[1] * inwardSign,
				ev.worldNormal[2] * inwardSign
			];
			if (v3Dot(pushWorld[0], pushWorld[1], pushWorld[2], chassisUp[0], chassisUp[1], chassisUp[2]) > .78) return;
			const depth = clamp((ev.relativeSpeed - minSpeed) * depthPerSpeed, .01, maxSingleDepth);
			const deformWithMeshWorld = (geom, meshWorldMat) => {
				let localPt;
				let localDir;
				if (meshWorldMat && invertMat4Full(invWm, meshWorldMat)) {
					const wx = ev.worldPoint[0], wy = ev.worldPoint[1], wz = ev.worldPoint[2];
					localPt = [
						invWm[0] * wx + invWm[4] * wy + invWm[8] * wz + invWm[12],
						invWm[1] * wx + invWm[5] * wy + invWm[9] * wz + invWm[13],
						invWm[2] * wx + invWm[6] * wy + invWm[10] * wz + invWm[14]
					];
					localDir = [
						invWm[0] * pushWorld[0] + invWm[4] * pushWorld[1] + invWm[8] * pushWorld[2],
						invWm[1] * pushWorld[0] + invWm[5] * pushWorld[1] + invWm[9] * pushWorld[2],
						invWm[2] * pushWorld[0] + invWm[6] * pushWorld[1] + invWm[10] * pushWorld[2]
					];
				} else {
					localPt = [
						0,
						0,
						0
					];
					localDir = [
						0,
						0,
						0
					];
					invRotateVecByQuat(localPt, [
						ev.worldPoint[0] - this.body.position[0],
						ev.worldPoint[1] - this.body.position[1],
						ev.worldPoint[2] - this.body.position[2]
					], this.body.rotationQuaternion);
					invRotateVecByQuat(localDir, pushWorld, this.body.rotationQuaternion);
				}
				const affected = deformGeometryByImpact3D(geom, {
					localPoint: localPt,
					localDirection: localDir,
					radius,
					depth,
					maxDisplacement: maxCumulativeDisp
				});
				if (affected > 0 && options.onDeform) options.onDeform({
					event: ev,
					affectedVertices: affected,
					depth
				});
			};
			if (this.chassisEntity) {
				this.chassisEntity.transform.setPosition(this.body.position[0], this.body.position[1], this.body.position[2]);
				this.chassisEntity.transform.setRotationQuaternion(this.body.rotationQuaternion[0], this.body.rotationQuaternion[1], this.body.rotationQuaternion[2], this.body.rotationQuaternion[3]);
			}
			if ("vertices" in target && "indices" in target) deformWithMeshWorld(target, this.chassisEntity ? this.chassisEntity.transform.worldMatrix : null);
			else if (target instanceof MeshRenderer) {
				if (target.geometry) deformWithMeshWorld(target.geometry, target.transform.worldMatrix);
			} else {
				const mrs = target.getComponentsInChildren(MeshRenderer);
				for (let i = 0; i < mrs.length; i++) {
					const mr = mrs[i];
					if (mr.geometry) deformWithMeshWorld(mr.geometry, mr.transform.worldMatrix);
				}
			}
		});
	}
};
function invertMat4Full(out, a) {
	const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
	const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
	const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
	const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
	const b00 = a00 * a11 - a01 * a10;
	const b01 = a00 * a12 - a02 * a10;
	const b02 = a00 * a13 - a03 * a10;
	const b03 = a01 * a12 - a02 * a11;
	const b04 = a01 * a13 - a03 * a11;
	const b05 = a02 * a13 - a03 * a12;
	const b06 = a20 * a31 - a21 * a30;
	const b07 = a20 * a32 - a22 * a30;
	const b08 = a20 * a33 - a23 * a30;
	const b09 = a21 * a32 - a22 * a31;
	const b10 = a21 * a33 - a23 * a31;
	const b11 = a22 * a33 - a23 * a32;
	let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
	if (Math.abs(det) < 1e-12) return false;
	det = 1 / det;
	out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
	out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
	out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
	out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
	out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
	out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
	out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
	out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
	out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
	out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
	out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
	out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
	out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
	out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
	out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
	out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
	return true;
}
/**
* Optional pluggable Collision-Aware 3rd-Person Orbit / Chase Camera Arm (`@holtjs/stage/physics3d`).
* Casts a `PhysicsWorld3D.raycast` probe from pivot to desired camera eye:
*   - Pulls in immediately on wall/building occlusion (zero wall clipping!)
*   - Smoothly eases back to `targetDistance` once clear
*/
var SpringArmCamera3D = class {
	constructor(opts = {}) {
		var _opts$world, _opts$cameraEntity, _opts$cameraComponent, _opts$target, _opts$yawRad, _opts$pitchRad, _opts$minDistance, _opts$maxDistance, _opts$targetDistance, _opts$wallMargin, _opts$relaxSpeed, _opts$pivotFollowSpee, _opts$collisionMask, _opts$ignoreBody;
		_defineProperty(this, "world", void 0);
		_defineProperty(this, "cameraEntity", void 0);
		_defineProperty(this, "cameraComponent", void 0);
		_defineProperty(this, "target", void 0);
		_defineProperty(this, "yawRad", void 0);
		_defineProperty(this, "pitchRad", void 0);
		_defineProperty(this, "targetDistance", void 0);
		_defineProperty(this, "minDistance", void 0);
		_defineProperty(this, "maxDistance", void 0);
		_defineProperty(this, "targetOffset", void 0);
		_defineProperty(this, "wallMargin", void 0);
		_defineProperty(this, "relaxSpeed", void 0);
		_defineProperty(this, "pivotFollowSpeed", void 0);
		_defineProperty(this, "collisionMask", void 0);
		_defineProperty(this, "ignoreBody", void 0);
		_defineProperty(this, "currentDistance", void 0);
		_defineProperty(this, "eyePosition", [
			0,
			2,
			6
		]);
		_defineProperty(this, "lookAtPosition", [
			0,
			1.35,
			0
		]);
		_defineProperty(this, "isOccluded", false);
		_defineProperty(this, "_initializedPivot", false);
		this.world = (_opts$world = opts.world) !== null && _opts$world !== void 0 ? _opts$world : null;
		this.cameraEntity = (_opts$cameraEntity = opts.cameraEntity) !== null && _opts$cameraEntity !== void 0 ? _opts$cameraEntity : null;
		this.cameraComponent = (_opts$cameraComponent = opts.cameraComponent) !== null && _opts$cameraComponent !== void 0 ? _opts$cameraComponent : null;
		this.target = (_opts$target = opts.target) !== null && _opts$target !== void 0 ? _opts$target : null;
		this.yawRad = (_opts$yawRad = opts.yawRad) !== null && _opts$yawRad !== void 0 ? _opts$yawRad : 0;
		this.pitchRad = clamp((_opts$pitchRad = opts.pitchRad) !== null && _opts$pitchRad !== void 0 ? _opts$pitchRad : .32, -1.35, 1.42);
		this.minDistance = Math.max(.2, (_opts$minDistance = opts.minDistance) !== null && _opts$minDistance !== void 0 ? _opts$minDistance : .65);
		this.maxDistance = Math.max(this.minDistance + .5, (_opts$maxDistance = opts.maxDistance) !== null && _opts$maxDistance !== void 0 ? _opts$maxDistance : 24);
		this.targetDistance = clamp((_opts$targetDistance = opts.targetDistance) !== null && _opts$targetDistance !== void 0 ? _opts$targetDistance : 5.8, this.minDistance, this.maxDistance);
		this.currentDistance = this.targetDistance;
		this.targetOffset = opts.targetOffset ? [
			opts.targetOffset[0],
			opts.targetOffset[1],
			opts.targetOffset[2]
		] : [
			0,
			1.35,
			0
		];
		this.wallMargin = Math.max(.05, (_opts$wallMargin = opts.wallMargin) !== null && _opts$wallMargin !== void 0 ? _opts$wallMargin : .28);
		this.relaxSpeed = Math.max(.5, (_opts$relaxSpeed = opts.relaxSpeed) !== null && _opts$relaxSpeed !== void 0 ? _opts$relaxSpeed : 8);
		this.pivotFollowSpeed = Math.max(0, (_opts$pivotFollowSpee = opts.pivotFollowSpeed) !== null && _opts$pivotFollowSpee !== void 0 ? _opts$pivotFollowSpee : 16);
		this.collisionMask = (_opts$collisionMask = opts.collisionMask) !== null && _opts$collisionMask !== void 0 ? _opts$collisionMask : 0xffffffff;
		this.ignoreBody = (_opts$ignoreBody = opts.ignoreBody) !== null && _opts$ignoreBody !== void 0 ? _opts$ignoreBody : null;
	}
	rotateOrbit(deltaYawRad, deltaPitchRad) {
		this.yawRad += deltaYawRad;
		this.pitchRad = clamp(this.pitchRad + deltaPitchRad, -1.35, 1.42);
		return this;
	}
	zoom(deltaDistance) {
		this.targetDistance = clamp(this.targetDistance + deltaDistance, this.minDistance, this.maxDistance);
		return this;
	}
	step(dt) {
		let rawTx = 0, rawTy = 0, rawTz = 0;
		if (this.target) {
			if (Array.isArray(this.target)) {
				rawTx = this.target[0];
				rawTy = this.target[1];
				rawTz = this.target[2];
			} else {
				const wp = this.target.transform.getWorldPosition();
				rawTx = wp[0];
				rawTy = wp[1];
				rawTz = wp[2];
			}
		}
		const goalX = rawTx + this.targetOffset[0];
		const goalY = rawTy + this.targetOffset[1];
		const goalZ = rawTz + this.targetOffset[2];
		if (!this._initializedPivot || this.pivotFollowSpeed <= 0 || dt <= 0) {
			this.lookAtPosition[0] = goalX;
			this.lookAtPosition[1] = goalY;
			this.lookAtPosition[2] = goalZ;
			this._initializedPivot = true;
		} else {
			const alpha = 1 - Math.exp(-this.pivotFollowSpeed * dt);
			this.lookAtPosition[0] += (goalX - this.lookAtPosition[0]) * alpha;
			this.lookAtPosition[1] += (goalY - this.lookAtPosition[1]) * alpha;
			this.lookAtPosition[2] += (goalZ - this.lookAtPosition[2]) * alpha;
		}
		const cp = Math.cos(this.pitchRad);
		const sp = Math.sin(this.pitchRad);
		const armDirX = Math.sin(this.yawRad) * cp;
		const armDirY = sp;
		const armDirZ = Math.cos(this.yawRad) * cp;
		let allowedDist = this.targetDistance;
		this.isOccluded = false;
		if (this.world) {
			const hit = this.world.raycast(this.lookAtPosition, [
				armDirX,
				armDirY,
				armDirZ
			], this.targetDistance + this.wallMargin, {
				mask: this.collisionMask,
				ignoreBody: this.ignoreBody
			});
			if (hit) {
				allowedDist = clamp(hit.distance - this.wallMargin, this.minDistance, this.targetDistance);
				this.isOccluded = true;
			}
		}
		if (allowedDist <= this.currentDistance || dt <= 0) this.currentDistance = allowedDist;
		else {
			const alpha = 1 - Math.exp(-this.relaxSpeed * dt);
			this.currentDistance += (allowedDist - this.currentDistance) * alpha;
		}
		this.eyePosition[0] = this.lookAtPosition[0] + armDirX * this.currentDistance;
		this.eyePosition[1] = this.lookAtPosition[1] + armDirY * this.currentDistance;
		this.eyePosition[2] = this.lookAtPosition[2] + armDirZ * this.currentDistance;
		if (this.cameraEntity) this.cameraEntity.transform.setPosition(this.eyePosition[0], this.eyePosition[1], this.eyePosition[2]);
		if (this.cameraComponent) this.cameraComponent.lookAtTarget = [
			this.lookAtPosition[0],
			this.lookAtPosition[1],
			this.lookAtPosition[2]
		];
		return {
			eye: [
				this.eyePosition[0],
				this.eyePosition[1],
				this.eyePosition[2]
			],
			lookAt: [
				this.lookAtPosition[0],
				this.lookAtPosition[1],
				this.lookAtPosition[2]
			],
			distance: this.currentDistance,
			occluded: this.isOccluded
		};
	}
};
function quatConj(q) {
	return [
		-q[0],
		-q[1],
		-q[2],
		q[3]
	];
}
function quatFromYAxisToDir(dir) {
	const l = Math.hypot(dir[0], dir[1], dir[2]);
	if (l < 1e-6) return [
		0,
		0,
		0,
		1
	];
	const dx = dir[0] / l, dy = dir[1] / l, dz = dir[2] / l;
	if (dy > .99999) return [
		0,
		0,
		0,
		1
	];
	if (dy < -.99999) return [
		1,
		0,
		0,
		0
	];
	return quatNormalize([
		0,
		0,
		0,
		1
	], [
		dz,
		0,
		-dx,
		1 + dy
	]);
}
/**
* Articulated multi-body humanoid `Ragdoll3D` coupled to a 3D `Entity` skeleton via `BallSocketJoint3D`s.
* Supports zero-pop mid-animation `activate()` on vehicle/explosion impact, per-frame `syncToSkeleton()`
* driving `SkinnedMeshRenderer` or hierarchical bone meshes, and clean `deactivate()` recovery back to `Animator`.
*/
var Ragdoll3D = class {
	constructor(world, rootEntity, boneMap, parts, joints) {
		_defineProperty(this, "world", void 0);
		_defineProperty(this, "rootEntity", void 0);
		_defineProperty(this, "boneMap", void 0);
		_defineProperty(this, "parts", void 0);
		_defineProperty(this, "partsById", void 0);
		_defineProperty(this, "joints", void 0);
		_defineProperty(this, "_active", false);
		_defineProperty(this, "_pausedAnimators", []);
		_defineProperty(this, "_invParentMat", mat4Identity());
		this.world = world;
		this.rootEntity = rootEntity;
		this.boneMap = boneMap;
		this.parts = parts;
		this.joints = joints;
		const byId = /* @__PURE__ */ new Map();
		for (const p of parts) byId.set(p.id, p);
		this.partsById = byId;
	}
	get isActive() {
		return this._active;
	}
	get pelvisBody() {
		var _this$partsById$get;
		return ((_this$partsById$get = this.partsById.get("pelvis")) !== null && _this$partsById$get !== void 0 ? _this$partsById$get : this.parts[0]).body;
	}
	/**
	* Snap every articulated limb rigid body to the skeleton's current live world pose, pause `Animator`s,
	* enable physics bodies & joints in `world`, and optionally apply an impact impulse at `hitWorldPoint`.
	*/
	activate(options = {}) {
		var _options$initialVeloc, _options$angularVeloc;
		if (!this._active) {
			this._pausedAnimators = [];
			const anims = this.rootEntity.getComponentsInChildren(Animator);
			for (const a of anims) if (a.enabled) {
				a.enabled = false;
				this._pausedAnimators.push(a);
			}
		}
		const v0 = (_options$initialVeloc = options.initialVelocity) !== null && _options$initialVeloc !== void 0 ? _options$initialVeloc : [
			0,
			0,
			0
		];
		const w0 = (_options$angularVeloc = options.angularVelocity) !== null && _options$angularVeloc !== void 0 ? _options$angularVeloc : [
			0,
			0,
			0
		];
		for (let i = 0; i < this.parts.length; i++) {
			const p = this.parts[i];
			const pJoint = p.bone.transform.getWorldPosition();
			const qBone = p.bone.transform.getWorldRotationQuaternion();
			const qOffsetInv = quatConj(p.bodyToBoneRotOffset);
			const qBody = [
				0,
				0,
				0,
				1
			];
			quatMultiply(qBody, qBone, qOffsetInv);
			quatNormalize(qBody, qBody);
			const pivWorld = [
				0,
				0,
				0
			];
			rotateVecByQuat(pivWorld, p.localPivotInBody, qBody);
			p.body.setRotationQuaternion(qBody[0], qBody[1], qBody[2], qBody[3]);
			p.body.setPosition(pJoint[0] - pivWorld[0], pJoint[1] - pivWorld[1], pJoint[2] - pivWorld[2]);
			p.body.velocity[0] = v0[0];
			p.body.velocity[1] = v0[1];
			p.body.velocity[2] = v0[2];
			p.body.angularVelocity[0] = w0[0];
			p.body.angularVelocity[1] = w0[1];
			p.body.angularVelocity[2] = w0[2];
			p.body.collider.enabled = true;
			this.world.addRigidBody(p.body);
		}
		for (let j = 0; j < this.joints.length; j++) {
			this.joints[j].enabled = true;
			this.world.addJoint(this.joints[j]);
		}
		if (options.hitImpulse) {
			var _options$hitWorldPoin;
			let targetBody = this.pelvisBody;
			const hitPt = (_options$hitWorldPoin = options.hitWorldPoint) !== null && _options$hitWorldPoin !== void 0 ? _options$hitWorldPoin : targetBody.position;
			if (options.hitWorldPoint) {
				let bestD2 = 1e400;
				for (let i = 0; i < this.parts.length; i++) {
					const bp = this.parts[i].body.position;
					const dx = bp[0] - hitPt[0], dy = bp[1] - hitPt[1], dz = bp[2] - hitPt[2];
					const d2 = dx * dx + dy * dy + dz * dz;
					if (d2 < bestD2) {
						bestD2 = d2;
						targetBody = this.parts[i].body;
					}
				}
			}
			targetBody.applyImpulseAtPoint(options.hitImpulse, hitPt);
		}
		this._active = true;
		return this;
	}
	/** Write simulated ragdoll rigid-body poses back into the humanoid `Entity` bone hierarchy in parent-to-child order. */
	syncToSkeleton() {
		if (!this._active || this.parts.length === 0) return this;
		const pelvis = this.parts[0];
		const pivW = [
			0,
			0,
			0
		];
		rotateVecByQuat(pivW, pelvis.localPivotInBody, pelvis.body.rotationQuaternion);
		const wx = pelvis.body.position[0] + pivW[0];
		const wy = pelvis.body.position[1] + pivW[1];
		const wz = pelvis.body.position[2] + pivW[2];
		const pParent = pelvis.bone.parent;
		if (pParent && invertMat4Full(this._invParentMat, pParent.transform.worldMatrix)) {
			const m = this._invParentMat;
			pelvis.bone.transform.setPosition(m[0] * wx + m[4] * wy + m[8] * wz + m[12], m[1] * wx + m[5] * wy + m[9] * wz + m[13], m[2] * wx + m[6] * wy + m[10] * wz + m[14]);
		} else pelvis.bone.transform.setPosition(wx, wy, wz);
		const qBoneW = [
			0,
			0,
			0,
			1
		];
		const qLocal = [
			0,
			0,
			0,
			1
		];
		for (let i = 0; i < this.parts.length; i++) {
			const p = this.parts[i];
			quatMultiply(qBoneW, p.body.rotationQuaternion, p.bodyToBoneRotOffset);
			const par = p.bone.parent;
			if (par) {
				const qParInv = quatConj(par.transform.getWorldRotationQuaternion());
				quatMultiply(qLocal, qParInv, qBoneW);
			} else {
				qLocal[0] = qBoneW[0];
				qLocal[1] = qBoneW[1];
				qLocal[2] = qBoneW[2];
				qLocal[3] = qBoneW[3];
			}
			quatNormalize(qLocal, qLocal);
			p.bone.transform.setRotationQuaternion(qLocal[0], qLocal[1], qLocal[2], qLocal[3]);
		}
		return this;
	}
	/** Remove ragdoll bodies & joints from active simulation and optionally restore upright root & `Animator`. */
	deactivate(options = {}) {
		const pelvisPos = [
			this.pelvisBody.position[0],
			this.pelvisBody.position[1],
			this.pelvisBody.position[2]
		];
		for (let j = 0; j < this.joints.length; j++) {
			this.joints[j].enabled = false;
			this.world.removeJoint(this.joints[j]);
		}
		for (let i = 0; i < this.parts.length; i++) {
			this.parts[i].body.collider.enabled = false;
			this.world.removeRigidBody(this.parts[i].body);
		}
		this._active = false;
		if (options.snapRootToPelvisXZ !== false) {
			var _options$groundY;
			const gy = (_options$groundY = options.groundY) !== null && _options$groundY !== void 0 ? _options$groundY : 0;
			this.rootEntity.transform.setPosition(pelvisPos[0], gy, pelvisPos[2]);
			const pelvis = this.parts[0];
			if (pelvis && pelvis.bone !== this.rootEntity) pelvis.bone.transform.setPosition(0, this.boneMap.hipsHeight, 0);
		}
		if (options.resumeAnimator !== false) {
			for (const a of this._pausedAnimators) if (!a.isDestroyed) a.enabled = true;
		}
		this._pausedAnimators = [];
		return this;
	}
	dispose() {
		this.deactivate({
			snapRootToPelvisXZ: false,
			resumeAnimator: false
		});
	}
};
/**
* Construct an articulated multi-limb `Ragdoll3D` from any 3D humanoid `Entity` skeleton (`detectHumanoidBoneMap`).
* Automatically sizes limb capsules between parent-child joints and links them via cone-limited `BallSocketJoint3D`s.
*/
function createHumanoidRagdoll3D(options) {
	var _options$boneMap, _options$totalMass, _options$limbRadius, _options$maxConeAngle, _options$layer, _options$mask, _b$hips, _ref, _b$chest, _ref2, _b$head, _ref3, _b$lower_arm_l, _b$hand_l, _ref4, _b$lower_arm_r, _b$hand_r, _ref5, _b$lower_leg_l, _b$foot_l, _ref6, _b$lower_leg_r, _b$foot_r;
	const { world, rootEntity } = options;
	const boneMap = (_options$boneMap = options.boneMap) !== null && _options$boneMap !== void 0 ? _options$boneMap : detectHumanoidBoneMap(rootEntity);
	const totalMass = Math.max(5, (_options$totalMass = options.totalMass) !== null && _options$totalMass !== void 0 ? _options$totalMass : 72);
	const baseRadius = Math.max(.03, (_options$limbRadius = options.limbRadius) !== null && _options$limbRadius !== void 0 ? _options$limbRadius : .085);
	const coneLimit = Math.max(.15, Math.min(Math.PI * .9, (_options$maxConeAngle = options.maxConeAngleRad) !== null && _options$maxConeAngle !== void 0 ? _options$maxConeAngle : .88));
	const layer = (_options$layer = options.layer) !== null && _options$layer !== void 0 ? _options$layer : 2;
	const mask = (_options$mask = options.mask) !== null && _options$mask !== void 0 ? _options$mask : 0xffffffff;
	const b = boneMap.bones;
	const hipsBone = (_b$hips = b.hips) !== null && _b$hips !== void 0 ? _b$hips : rootEntity;
	const torsoBone = (_ref = (_b$chest = b.chest) !== null && _b$chest !== void 0 ? _b$chest : b.spine) !== null && _ref !== void 0 ? _ref : null;
	const headBone = (_ref2 = (_b$head = b.head) !== null && _b$head !== void 0 ? _b$head : b.neck) !== null && _ref2 !== void 0 ? _ref2 : null;
	const activeSpecs = [
		{
			id: "pelvis",
			boneId: "hips",
			bone: hipsBone,
			tipBone: torsoBone,
			fallbackOffset: [
				0,
				.22,
				0
			],
			massFrac: .2,
			radiusMul: 1.45,
			parentId: null,
			cone: coneLimit * .65
		},
		torsoBone && torsoBone !== hipsBone ? {
			id: "torso",
			boneId: b.chest ? "chest" : "spine",
			bone: torsoBone,
			tipBone: headBone,
			fallbackOffset: [
				0,
				.34,
				0
			],
			massFrac: .26,
			radiusMul: 1.55,
			parentId: "pelvis",
			cone: coneLimit * .6
		} : null,
		headBone && headBone !== torsoBone && headBone !== hipsBone ? {
			id: "head",
			boneId: b.head ? "head" : "neck",
			bone: headBone,
			tipBone: null,
			fallbackOffset: [
				0,
				.22,
				0
			],
			massFrac: .08,
			radiusMul: 1.25,
			parentId: torsoBone && torsoBone !== hipsBone ? "torso" : "pelvis",
			cone: coneLimit * .55
		} : null,
		b.upper_arm_l ? {
			id: "upper_arm_l",
			boneId: "upper_arm_l",
			bone: b.upper_arm_l,
			tipBone: (_ref3 = (_b$lower_arm_l = b.lower_arm_l) !== null && _b$lower_arm_l !== void 0 ? _b$lower_arm_l : b.hand_l) !== null && _ref3 !== void 0 ? _ref3 : null,
			fallbackOffset: [
				-.26,
				0,
				0
			],
			massFrac: .045,
			radiusMul: .85,
			parentId: torsoBone && torsoBone !== hipsBone ? "torso" : "pelvis",
			cone: coneLimit * 1.15
		} : null,
		b.lower_arm_l && b.upper_arm_l ? {
			id: "lower_arm_l",
			boneId: "lower_arm_l",
			bone: b.lower_arm_l,
			tipBone: (_b$hand_l = b.hand_l) !== null && _b$hand_l !== void 0 ? _b$hand_l : null,
			fallbackOffset: [
				-.24,
				0,
				0
			],
			massFrac: .035,
			radiusMul: .78,
			parentId: "upper_arm_l",
			cone: coneLimit
		} : null,
		b.upper_arm_r ? {
			id: "upper_arm_r",
			boneId: "upper_arm_r",
			bone: b.upper_arm_r,
			tipBone: (_ref4 = (_b$lower_arm_r = b.lower_arm_r) !== null && _b$lower_arm_r !== void 0 ? _b$lower_arm_r : b.hand_r) !== null && _ref4 !== void 0 ? _ref4 : null,
			fallbackOffset: [
				.26,
				0,
				0
			],
			massFrac: .045,
			radiusMul: .85,
			parentId: torsoBone && torsoBone !== hipsBone ? "torso" : "pelvis",
			cone: coneLimit * 1.15
		} : null,
		b.lower_arm_r && b.upper_arm_r ? {
			id: "lower_arm_r",
			boneId: "lower_arm_r",
			bone: b.lower_arm_r,
			tipBone: (_b$hand_r = b.hand_r) !== null && _b$hand_r !== void 0 ? _b$hand_r : null,
			fallbackOffset: [
				.24,
				0,
				0
			],
			massFrac: .035,
			radiusMul: .78,
			parentId: "upper_arm_r",
			cone: coneLimit
		} : null,
		b.upper_leg_l ? {
			id: "upper_leg_l",
			boneId: "upper_leg_l",
			bone: b.upper_leg_l,
			tipBone: (_ref5 = (_b$lower_leg_l = b.lower_leg_l) !== null && _b$lower_leg_l !== void 0 ? _b$lower_leg_l : b.foot_l) !== null && _ref5 !== void 0 ? _ref5 : null,
			fallbackOffset: [
				0,
				-.4,
				0
			],
			massFrac: .09,
			radiusMul: 1.08,
			parentId: "pelvis",
			cone: coneLimit
		} : null,
		b.lower_leg_l && b.upper_leg_l ? {
			id: "lower_leg_l",
			boneId: "lower_leg_l",
			bone: b.lower_leg_l,
			tipBone: (_b$foot_l = b.foot_l) !== null && _b$foot_l !== void 0 ? _b$foot_l : null,
			fallbackOffset: [
				0,
				-.38,
				0
			],
			massFrac: .06,
			radiusMul: .92,
			parentId: "upper_leg_l",
			cone: coneLimit * .9
		} : null,
		b.upper_leg_r ? {
			id: "upper_leg_r",
			boneId: "upper_leg_r",
			bone: b.upper_leg_r,
			tipBone: (_ref6 = (_b$lower_leg_r = b.lower_leg_r) !== null && _b$lower_leg_r !== void 0 ? _b$lower_leg_r : b.foot_r) !== null && _ref6 !== void 0 ? _ref6 : null,
			fallbackOffset: [
				0,
				-.4,
				0
			],
			massFrac: .09,
			radiusMul: 1.08,
			parentId: "pelvis",
			cone: coneLimit
		} : null,
		b.lower_leg_r && b.upper_leg_r ? {
			id: "lower_leg_r",
			boneId: "lower_leg_r",
			bone: b.lower_leg_r,
			tipBone: (_b$foot_r = b.foot_r) !== null && _b$foot_r !== void 0 ? _b$foot_r : null,
			fallbackOffset: [
				0,
				-.38,
				0
			],
			massFrac: .06,
			radiusMul: .92,
			parentId: "upper_leg_r",
			cone: coneLimit * .9
		} : null
	].filter((s) => s !== null);
	let sumFrac = 0;
	for (const s of activeSpecs) sumFrac += s.massFrac;
	const massScale = totalMass / Math.max(.01, sumFrac);
	const parts = [];
	const partMap = /* @__PURE__ */ new Map();
	const joints = [];
	for (const sp of activeSpecs) {
		const p0 = sp.bone.transform.getWorldPosition();
		let p1;
		if (sp.tipBone) p1 = sp.tipBone.transform.getWorldPosition();
		else {
			const qB = sp.bone.transform.getWorldRotationQuaternion();
			const offW = [
				0,
				0,
				0
			];
			rotateVecByQuat(offW, sp.fallbackOffset, qB);
			p1 = [
				p0[0] + offW[0],
				p0[1] + offW[1],
				p0[2] + offW[2]
			];
		}
		let dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
		let segLen = Math.hypot(dx, dy, dz);
		if (segLen < .08) {
			dx = sp.fallbackOffset[0];
			dy = sp.fallbackOffset[1];
			dz = sp.fallbackOffset[2];
			segLen = Math.hypot(dx, dy, dz) || .24;
			p1 = [
				p0[0] + dx,
				p0[1] + dy,
				p0[2] + dz
			];
		}
		const mid = [
			.5 * (p0[0] + p1[0]),
			.5 * (p0[1] + p1[1]),
			.5 * (p0[2] + p1[2])
		];
		const qBodyBind = quatFromYAxisToDir([
			dx,
			dy,
			dz
		]);
		const qBoneBind = sp.bone.transform.getWorldRotationQuaternion();
		const bodyToBoneRotOffset = [
			0,
			0,
			0,
			1
		];
		quatMultiply(bodyToBoneRotOffset, quatConj(qBodyBind), qBoneBind);
		quatNormalize(bodyToBoneRotOffset, bodyToBoneRotOffset);
		const localPivotInBody = [
			0,
			0,
			0
		];
		invRotateVecByQuat(localPivotInBody, [
			p0[0] - mid[0],
			p0[1] - mid[1],
			p0[2] - mid[2]
		], qBodyBind);
		const rad = Math.min(baseRadius * sp.radiusMul, segLen * .42);
		const halfH = Math.max(.01, segLen * .5 - rad);
		const body = new RigidBody3D({
			id: `ragdoll_${rootEntity.id}_${sp.id}`,
			shape: sp.id === "head" ? {
				kind: "sphere",
				radius: Math.max(rad, segLen * .46)
			} : {
				kind: "capsule",
				radius: rad,
				halfHeight: halfH
			},
			mass: sp.massFrac * massScale,
			position: mid,
			rotationQuaternion: qBodyBind,
			linearDamping: .35,
			angularDamping: 3.4,
			friction: .7,
			restitution: .08,
			layer,
			mask,
			tag: `ragdoll:${sp.id}`
		});
		body.collider.enabled = false;
		const part = {
			id: sp.id,
			boneId: sp.boneId,
			bone: sp.bone,
			body,
			bodyToBoneRotOffset,
			localPivotInBody
		};
		parts.push(part);
		partMap.set(sp.id, part);
		if (sp.parentId) {
			const parentPart = partMap.get(sp.parentId);
			if (parentPart) {
				const anchorOnParent = [
					0,
					0,
					0
				];
				invRotateVecByQuat(anchorOnParent, [
					p0[0] - parentPart.body.position[0],
					p0[1] - parentPart.body.position[1],
					p0[2] - parentPart.body.position[2]
				], parentPart.body.rotationQuaternion);
				const worldSegDir = [
					dx / segLen,
					dy / segLen,
					dz / segLen
				];
				const axisInParent = [
					0,
					0,
					0
				];
				const axisInChild = [
					0,
					0,
					0
				];
				invRotateVecByQuat(axisInParent, worldSegDir, parentPart.body.rotationQuaternion);
				invRotateVecByQuat(axisInChild, worldSegDir, body.rotationQuaternion);
				const joint = new BallSocketJoint3D({
					id: `ragdoll_${rootEntity.id}_${sp.parentId}_to_${sp.id}`,
					bodyA: parentPart.body,
					bodyB: body,
					localAnchorA: anchorOnParent,
					localAnchorB: localPivotInBody,
					maxConeAngleRad: sp.cone,
					localAxisA: axisInParent,
					localAxisB: axisInChild,
					stiffness: .32,
					collideConnected: false
				});
				joint.enabled = false;
				joints.push(joint);
			}
		}
	}
	const ragdoll = new Ragdoll3D(world, rootEntity, boneMap, parts, joints);
	if (options.startActive) ragdoll.activate();
	return ragdoll;
}
function triArea2XZ(a, b, c) {
	return (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
}
function vEqualXZ(a, b, eps = 1e-5) {
	return Math.hypot(a[0] - b[0], a[2] - b[2]) <= eps;
}
function closestPointOnTriangle3D(px, py, pz, a, b, c) {
	const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
	const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
	const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
	const d1 = abx * apx + aby * apy + abz * apz;
	const d2 = acx * apx + acy * apy + acz * apz;
	if (d1 <= 0 && d2 <= 0) return [
		a[0],
		a[1],
		a[2]
	];
	const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
	const d3 = abx * bpx + aby * bpy + abz * bpz;
	const d4 = acx * bpx + acy * bpy + acz * bpz;
	if (d3 >= 0 && d4 <= d3) return [
		b[0],
		b[1],
		b[2]
	];
	const vc = d1 * d4 - d3 * d2;
	if (vc <= 0 && d1 >= 0 && d3 <= 0) {
		const v = d1 / Math.max(1e-12, d1 - d3);
		return [
			a[0] + abx * v,
			a[1] + aby * v,
			a[2] + abz * v
		];
	}
	const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
	const d5 = abx * cpx + aby * cpy + abz * cpz;
	const d6 = acx * cpx + acy * cpy + acz * cpz;
	if (d6 >= 0 && d5 <= d6) return [
		c[0],
		c[1],
		c[2]
	];
	const vb = d5 * d2 - d1 * d6;
	if (vb <= 0 && d2 >= 0 && d6 <= 0) {
		const w = d2 / Math.max(1e-12, d2 - d6);
		return [
			a[0] + acx * w,
			a[1] + acy * w,
			a[2] + acz * w
		];
	}
	const va = d3 * d6 - d5 * d4;
	if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
		const w = (d4 - d3) / Math.max(1e-12, d4 - d3 + (d5 - d6));
		return [
			b[0] + (c[0] - b[0]) * w,
			b[1] + (c[1] - b[1]) * w,
			b[2] + (c[2] - b[2]) * w
		];
	}
	const denom = 1 / Math.max(1e-12, va + vb + vc);
	const v = vb * denom;
	const w = vc * denom;
	return [
		a[0] + abx * v + acx * w,
		a[1] + aby * v + acy * w,
		a[2] + abz * v + acz * w
	];
}
function orientPortalFromCentroid(c, p0, p1) {
	if (triArea2XZ(c, p0, p1) >= 0) return {
		left: [
			p0[0],
			p0[1],
			p0[2]
		],
		right: [
			p1[0],
			p1[1],
			p1[2]
		]
	};
	return {
		left: [
			p1[0],
			p1[1],
			p1[2]
		],
		right: [
			p0[0],
			p0[1],
			p0[2]
		]
	};
}
/**
* Zero-WASM 3D Multi-Story Triangle Navigation Mesh (`@holtjs/stage/physics3d`).
*
* Supports multi-floor bridges, ramps, stairs, weighted terrain costs, exact 3D triangle snapping,
* A* corridor search, and Simple Stupid Funnel + 3D slope-break portal string-pulling!
*/
var NavMesh3D = class {
	constructor(triangles) {
		_defineProperty(this, "triangles", void 0);
		this.triangles = triangles;
	}
	get triangleCount() {
		return this.triangles.length;
	}
	get portalCount() {
		let n = 0;
		for (let i = 0; i < this.triangles.length; i++) n += this.triangles[i].portals.length;
		return n;
	}
	/** Project a 3D world point onto the nearest walkable `NavMesh3D` triangle within `maxDistance`. */
	findClosestPoint(point, maxDistance = 1e400) {
		const px = point[0], py = point[1], pz = point[2];
		let bestD2 = maxDistance < 1e400 ? maxDistance * maxDistance : 1e400;
		let bestTri = -1;
		let bestPt = [
			px,
			py,
			pz
		];
		for (let i = 0; i < this.triangles.length; i++) {
			const t = this.triangles[i];
			const q = closestPointOnTriangle3D(px, py, pz, t.a, t.b, t.c);
			const dx = q[0] - px, dy = q[1] - py, dz = q[2] - pz;
			const d2 = dx * dx + dy * dy + dz * dz;
			if (d2 < bestD2) {
				bestD2 = d2;
				bestTri = t.id;
				bestPt = q;
			}
		}
		if (bestTri < 0) return null;
		return {
			triangleId: bestTri,
			point: bestPt,
			distance: Math.sqrt(bestD2)
		};
	}
	/**
	* Compute the shortest 3D walkable surface path between `start` and `goal` via A* triangle-corridor
	* search + Simple Stupid Funnel portal string-pulling + 3D ramp/stair slope-break preservation.
	*/
	findPath(start, goal, options = {}) {
		var _options$maxSnapDista, _options$agentRadius, _options$slopeBreakEp;
		const maxSnap = Math.max(.05, (_options$maxSnapDista = options.maxSnapDistance) !== null && _options$maxSnapDista !== void 0 ? _options$maxSnapDista : 8);
		const radius = Math.max(0, (_options$agentRadius = options.agentRadius) !== null && _options$agentRadius !== void 0 ? _options$agentRadius : 0);
		const slopeEps = Math.max(.002, (_options$slopeBreakEp = options.slopeBreakEpsilon) !== null && _options$slopeBreakEp !== void 0 ? _options$slopeBreakEp : .025);
		const sSample = this.findClosestPoint(start, maxSnap);
		const gSample = this.findClosestPoint(goal, maxSnap);
		if (!sSample || !gSample) return {
			found: false,
			waypoints: [],
			triangleCorridor: [],
			totalLength: 0
		};
		const startPt = sSample.point;
		const goalPt = gSample.point;
		if (sSample.triangleId === gSample.triangleId) {
			const len = Math.hypot(goalPt[0] - startPt[0], goalPt[1] - startPt[1], goalPt[2] - startPt[2]);
			return {
				found: true,
				waypoints: len < 1e-5 ? [startPt] : [startPt, goalPt],
				triangleCorridor: [sSample.triangleId],
				totalLength: len
			};
		}
		const nTris = this.triangles.length;
		const gScore = new Float64Array(nTris).fill(1e400);
		const fScore = new Float64Array(nTris).fill(1e400);
		const cameFrom = new Int32Array(nTris).fill(-1);
		const entryPos = new Array(nTris).fill(null);
		const closed = new Uint8Array(nTris);
		const startId = sSample.triangleId;
		const goalId = gSample.triangleId;
		gScore[startId] = 0;
		fScore[startId] = Math.hypot(goalPt[0] - startPt[0], goalPt[1] - startPt[1], goalPt[2] - startPt[2]);
		entryPos[startId] = startPt;
		const openHeap = [startId];
		const inOpen = new Uint8Array(nTris);
		inOpen[startId] = 1;
		const heapPush = (node) => {
			openHeap.push(node);
			let idx = openHeap.length - 1;
			while (idx > 0) {
				const p = idx - 1 >> 1;
				if (fScore[openHeap[p]] <= fScore[openHeap[idx]]) break;
				const tmp = openHeap[p];
				openHeap[p] = openHeap[idx];
				openHeap[idx] = tmp;
				idx = p;
			}
		};
		const heapPop = () => {
			const top = openHeap[0];
			const last = openHeap.pop();
			if (openHeap.length > 0) {
				openHeap[0] = last;
				let idx = 0;
				const n = openHeap.length;
				while (true) {
					let best = idx;
					const l = idx * 2 + 1;
					const r = l + 1;
					if (l < n && fScore[openHeap[l]] < fScore[openHeap[best]]) best = l;
					if (r < n && fScore[openHeap[r]] < fScore[openHeap[best]]) best = r;
					if (best === idx) break;
					const tmp = openHeap[idx];
					openHeap[idx] = openHeap[best];
					openHeap[best] = tmp;
					idx = best;
				}
			}
			return top;
		};
		let reached = false;
		while (openHeap.length > 0) {
			var _entryPos$cur;
			const cur = heapPop();
			inOpen[cur] = 0;
			if (closed[cur]) continue;
			if (cur === goalId) {
				reached = true;
				break;
			}
			closed[cur] = 1;
			const curTri = this.triangles[cur];
			const curAnchor = (_entryPos$cur = entryPos[cur]) !== null && _entryPos$cur !== void 0 ? _entryPos$cur : curTri.centroid;
			for (let p = 0; p < curTri.portals.length; p++) {
				const portal = curTri.portals[p];
				const nb = portal.neighborId;
				if (closed[nb]) continue;
				if (radius > 0 && portal.width < radius * 1.85) continue;
				const nbTri = this.triangles[nb];
				const stepDist = Math.hypot(portal.midpoint[0] - curAnchor[0], portal.midpoint[1] - curAnchor[1], portal.midpoint[2] - curAnchor[2]);
				const avgCost = .5 * (curTri.areaCost + nbTri.areaCost);
				let tentativeG = gScore[cur] + stepDist * avgCost;
				if (nb === goalId) tentativeG += Math.hypot(goalPt[0] - portal.midpoint[0], goalPt[1] - portal.midpoint[1], goalPt[2] - portal.midpoint[2]) * nbTri.areaCost;
				if (tentativeG < gScore[nb]) {
					cameFrom[nb] = cur;
					entryPos[nb] = portal.midpoint;
					gScore[nb] = tentativeG;
					const h = nb === goalId ? 0 : Math.hypot(goalPt[0] - portal.midpoint[0], goalPt[1] - portal.midpoint[1], goalPt[2] - portal.midpoint[2]);
					fScore[nb] = tentativeG + h;
					if (!inOpen[nb]) {
						inOpen[nb] = 1;
						heapPush(nb);
					} else heapPush(nb);
				}
			}
		}
		if (!reached) return {
			found: false,
			waypoints: [],
			triangleCorridor: [],
			totalLength: 0
		};
		const corridor = [];
		let walk = goalId;
		while (walk !== -1) {
			corridor.push(walk);
			walk = cameFrom[walk];
		}
		corridor.reverse();
		const rawPortals = [];
		for (let i = 0; i + 1 < corridor.length; i++) {
			const tA = this.triangles[corridor[i]];
			const nextId = corridor[i + 1];
			const port = tA.portals.find((pt) => pt.neighborId === nextId);
			let L = [
				port.left[0],
				port.left[1],
				port.left[2]
			];
			let R = [
				port.right[0],
				port.right[1],
				port.right[2]
			];
			if (radius > 1e-4 && port.width > 1e-4) {
				const inset = Math.min(radius, port.width * .45) / port.width;
				const dx = R[0] - L[0], dy = R[1] - L[1], dz = R[2] - L[2];
				L = [
					L[0] + dx * inset,
					L[1] + dy * inset,
					L[2] + dz * inset
				];
				R = [
					R[0] - dx * inset,
					R[1] - dy * inset,
					R[2] - dz * inset
				];
			}
			rawPortals.push({
				left: L,
				right: R
			});
		}
		const funnelPortals = [
			{
				left: startPt,
				right: startPt
			},
			...rawPortals,
			{
				left: goalPt,
				right: goalPt
			}
		];
		const corners = [{
			pt: startPt,
			portalIdx: 0
		}];
		let portalApex = startPt;
		let portalLeft = startPt;
		let portalRight = startPt;
		let apexIndex = 0;
		let leftIndex = 0;
		let rightIndex = 0;
		for (let i = 1; i < funnelPortals.length && corners.length < funnelPortals.length + 16; i++) {
			const left = funnelPortals[i].left;
			const right = funnelPortals[i].right;
			if (triArea2XZ(portalApex, portalRight, right) <= 0) {
				if (vEqualXZ(portalApex, portalRight) || triArea2XZ(portalApex, portalLeft, right) > 0) {
					portalRight = right;
					rightIndex = i;
				} else {
					corners.push({
						pt: portalLeft,
						portalIdx: leftIndex
					});
					portalApex = portalLeft;
					apexIndex = leftIndex;
					portalLeft = portalApex;
					portalRight = portalApex;
					leftIndex = apexIndex;
					rightIndex = apexIndex;
					i = apexIndex;
					continue;
				}
			}
			if (triArea2XZ(portalApex, portalLeft, left) >= 0) {
				if (vEqualXZ(portalApex, portalLeft) || triArea2XZ(portalApex, portalRight, left) < 0) {
					portalLeft = left;
					leftIndex = i;
				} else {
					corners.push({
						pt: portalRight,
						portalIdx: rightIndex
					});
					portalApex = portalRight;
					apexIndex = rightIndex;
					portalLeft = portalApex;
					portalRight = portalApex;
					leftIndex = apexIndex;
					rightIndex = apexIndex;
					i = apexIndex;
					continue;
				}
			}
		}
		const lastCorner = corners[corners.length - 1];
		if (Math.hypot(lastCorner.pt[0] - goalPt[0], lastCorner.pt[1] - goalPt[1], lastCorner.pt[2] - goalPt[2]) > 1e-5) corners.push({
			pt: goalPt,
			portalIdx: funnelPortals.length - 1
		});
		const waypoints = [[
			corners[0].pt[0],
			corners[0].pt[1],
			corners[0].pt[2]
		]];
		for (let k = 0; k + 1 < corners.length; k++) {
			const A = corners[k];
			const B = corners[k + 1], ax = A.pt[0];
			A.pt[1];
			const az = A.pt[2];
			const bx = B.pt[0], by = B.pt[1], bz = B.pt[2];
			const cdx = bx - ax, cdz = bz - az;
			const chordLenXZ = Math.hypot(cdx, cdz);
			if (chordLenXZ > 1e-5 && B.portalIdx > A.portalIdx + 1) {
				let prevS = 0;
				const pending = [];
				for (let pi = A.portalIdx + 1; pi < B.portalIdx; pi++) {
					const L = funnelPortals[pi].left;
					const R = funnelPortals[pi].right;
					const pdx = R[0] - L[0], pdz = R[2] - L[2];
					const denom = cdx * pdz - cdz * pdx;
					let s = .5;
					let u = .5;
					if (Math.abs(denom) > 1e-8) {
						s = ((L[0] - ax) * pdz - (L[2] - az) * pdx) / denom;
						u = ((L[0] - ax) * cdz - (L[2] - az) * cdx) / denom;
					} else s = ((.5 * (L[0] + R[0]) - ax) * cdx + (.5 * (L[2] + R[2]) - az) * cdz) / (chordLenXZ * chordLenXZ);
					s = clamp(s, 0, 1);
					u = clamp(u, 0, 1);
					if (s <= prevS + 1e-4 || s >= .9999) continue;
					const surfX = ax + cdx * s;
					const surfZ = az + cdz * s;
					const surfY = L[1] + (R[1] - L[1]) * u;
					pending.push({
						s,
						pt: [
							surfX,
							surfY,
							surfZ
						]
					});
					prevS = s;
				}
				const emitSub = (idxLo, idxHi, pLo, sLo, pHi, sHi) => {
					let maxErr = 0;
					let splitIdx = -1;
					for (let m = idxLo; m <= idxHi; m++) {
						const frac = (pending[m].s - sLo) / Math.max(1e-6, sHi - sLo);
						const linY = pLo[1] + (pHi[1] - pLo[1]) * frac;
						const err = Math.abs(pending[m].pt[1] - linY);
						if (err > maxErr) {
							maxErr = err;
							splitIdx = m;
						}
					}
					if (splitIdx >= 0 && maxErr > slopeEps) {
						emitSub(idxLo, splitIdx - 1, pLo, sLo, pending[splitIdx].pt, pending[splitIdx].s);
						waypoints.push(pending[splitIdx].pt);
						emitSub(splitIdx + 1, idxHi, pending[splitIdx].pt, pending[splitIdx].s, pHi, sHi);
					}
				};
				if (pending.length > 0) emitSub(0, pending.length - 1, A.pt, 0, B.pt, 1);
			}
			const lastWp = waypoints[waypoints.length - 1];
			if (Math.hypot(lastWp[0] - bx, lastWp[1] - by, lastWp[2] - bz) > 1e-5) waypoints.push([
				bx,
				by,
				bz
			]);
		}
		let totalLength = 0;
		for (let i = 0; i + 1 < waypoints.length; i++) totalLength += Math.hypot(waypoints[i + 1][0] - waypoints[i][0], waypoints[i + 1][1] - waypoints[i][1], waypoints[i + 1][2] - waypoints[i][2]);
		return {
			found: true,
			waypoints,
			triangleCorridor: corridor,
			totalLength
		};
	}
};
/**
* Bake a walkable 3D `NavMesh3D` directly from an array of `Geometry3D` + `worldMatrix` meshes,
* automatically welding contiguous triangles in O(N) AND linking modular T-junction / stair-riser
* boundary edges across separate floor, ramp, stair, and bridge slabs!
*/
function bakeNavMeshFromGeometries3D(inputs, options = {}) {
	var _options$maxSlopeDeg2, _options$weldEpsilon, _options$minTriangleA, _options$edgeLinkTole, _options$maxStepHeigh, _options$minPortalWid;
	const maxSlopeDeg = clamp((_options$maxSlopeDeg2 = options.maxSlopeDeg) !== null && _options$maxSlopeDeg2 !== void 0 ? _options$maxSlopeDeg2 : 48, 1, 89);
	const minNormalY = Math.cos(maxSlopeDeg * Math.PI / 180);
	const invWeld = 1 / Math.max(1e-5, (_options$weldEpsilon = options.weldEpsilon) !== null && _options$weldEpsilon !== void 0 ? _options$weldEpsilon : .005);
	const minArea = Math.max(1e-7, (_options$minTriangleA = options.minTriangleArea) !== null && _options$minTriangleA !== void 0 ? _options$minTriangleA : 1e-4);
	const edgeTol = Math.max(1e-4, (_options$edgeLinkTole = options.edgeLinkTolerance) !== null && _options$edgeLinkTole !== void 0 ? _options$edgeLinkTole : .08);
	const maxStep = Math.max(0, (_options$maxStepHeigh = options.maxStepHeight) !== null && _options$maxStepHeigh !== void 0 ? _options$maxStepHeigh : .38);
	const minPortalW = Math.max(.01, (_options$minPortalWid = options.minPortalWidth) !== null && _options$minPortalWid !== void 0 ? _options$minPortalWid : .15);
	const weldedPos = [];
	const weldMap = /* @__PURE__ */ new Map();
	const weldVertex = (x, y, z) => {
		const key = `${Math.round(x * invWeld)},${Math.round(y * invWeld)},${Math.round(z * invWeld)}`;
		const hit = weldMap.get(key);
		if (hit !== void 0) return hit;
		const id = weldedPos.length;
		weldedPos.push([
			x,
			y,
			z
		]);
		weldMap.set(key, id);
		return id;
	};
	const tris = [];
	const ident = mat4Identity();
	for (let m = 0; m < inputs.length; m++) {
		var _item$worldMatrix, _item$areaCost;
		const item = inputs[m];
		const vArr = item.geometry.vertices;
		const iArr = item.geometry.indices;
		const wm = (_item$worldMatrix = item.worldMatrix) !== null && _item$worldMatrix !== void 0 ? _item$worldMatrix : ident;
		const cost = Math.max(.1, (_item$areaCost = item.areaCost) !== null && _item$areaCost !== void 0 ? _item$areaCost : 1);
		const xform = (vIdx) => {
			const o = vIdx * 8;
			const lx = vArr[o], ly = vArr[o + 1], lz = vArr[o + 2];
			return [
				wm[0] * lx + wm[4] * ly + wm[8] * lz + wm[12],
				wm[1] * lx + wm[5] * ly + wm[9] * lz + wm[13],
				wm[2] * lx + wm[6] * ly + wm[10] * lz + wm[14]
			];
		};
		for (let f = 0; f + 2 < iArr.length; f += 3) {
			const p0 = xform(iArr[f]);
			const p1 = xform(iArr[f + 1]);
			const p2 = xform(iArr[f + 2]);
			const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
			const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
			const nx = e1y * e2z - e1z * e2y;
			const ny = e1z * e2x - e1x * e2z;
			const nz = e1x * e2y - e1y * e2x;
			const crossLen = Math.hypot(nx, ny, nz);
			const area = crossLen * .5;
			if (area < minArea) continue;
			const invL = 1 / crossLen;
			const uny = ny * invL;
			if (uny < minNormalY) continue;
			const w0 = weldVertex(p0[0], p0[1], p0[2]);
			const w1 = weldVertex(p1[0], p1[1], p1[2]);
			const w2 = weldVertex(p2[0], p2[1], p2[2]);
			if (w0 === w1 || w1 === w2 || w2 === w0) continue;
			const a = weldedPos[w0];
			const b = weldedPos[w1];
			const c = weldedPos[w2];
			tris.push({
				id: tris.length,
				vi: [
					w0,
					w1,
					w2
				],
				a,
				b,
				c,
				centroid: [
					(a[0] + b[0] + c[0]) / 3,
					(a[1] + b[1] + c[1]) / 3,
					(a[2] + b[2] + c[2]) / 3
				],
				normal: [
					nx * invL,
					uny,
					nz * invL
				],
				area,
				areaCost: cost,
				portals: []
			});
		}
	}
	const edgeMap = /* @__PURE__ */ new Map();
	for (let i = 0; i < tris.length; i++) {
		const t = tris[i];
		const vs = t.vi;
		for (let e = 0; e < 3; e++) {
			const u = vs[e];
			const v = vs[(e + 1) % 3];
			const key = u < v ? `${u}:${v}` : `${v}:${u}`;
			let list = edgeMap.get(key);
			if (!list) {
				list = [];
				edgeMap.set(key, list);
			}
			list.push({
				triId: t.id,
				u,
				v
			});
		}
	}
	const addBidirectionalPortal = (tA, tB, p0, p1, stepH) => {
		if (tA.portals.some((p) => p.neighborId === tB.id)) return;
		const width = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
		if (width < minPortalW) return;
		const mid = [
			(p0[0] + p1[0]) * .5,
			(p0[1] + p1[1]) * .5,
			(p0[2] + p1[2]) * .5
		];
		const oA = orientPortalFromCentroid(tA.centroid, p0, p1);
		const oB = orientPortalFromCentroid(tB.centroid, p0, p1);
		tA.portals.push({
			neighborId: tB.id,
			left: oA.left,
			right: oA.right,
			midpoint: mid,
			width,
			stepHeight: stepH
		});
		tB.portals.push({
			neighborId: tA.id,
			left: oB.left,
			right: oB.right,
			midpoint: mid,
			width,
			stepHeight: stepH
		});
	};
	const boundaryEdges = [];
	for (const list of edgeMap.values()) if (list.length === 1) {
		const only = list[0];
		const p0 = weldedPos[only.u];
		const p1 = weldedPos[only.v];
		boundaryEdges.push({
			triId: only.triId,
			p0,
			p1,
			minX: Math.min(p0[0], p1[0]),
			maxX: Math.max(p0[0], p1[0]),
			minY: Math.min(p0[1], p1[1]),
			maxY: Math.max(p0[1], p1[1]),
			minZ: Math.min(p0[2], p1[2]),
			maxZ: Math.max(p0[2], p1[2])
		});
	} else for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) addBidirectionalPortal(tris[list[i].triId], tris[list[j].triId], weldedPos[list[i].u], weldedPos[list[i].v], 0);
	for (let i = 0; i < boundaryEdges.length; i++) {
		const e1 = boundaryEdges[i];
		const dx1 = e1.p1[0] - e1.p0[0];
		const dz1 = e1.p1[2] - e1.p0[2];
		const len1XZ = Math.hypot(dx1, dz1);
		if (len1XZ < minPortalW) continue;
		const ux1 = dx1 / len1XZ;
		const uz1 = dz1 / len1XZ;
		for (let j = i + 1; j < boundaryEdges.length; j++) {
			const e2 = boundaryEdges[j];
			if (e1.triId === e2.triId) continue;
			if (e2.minX > e1.maxX + edgeTol || e2.maxX < e1.minX - edgeTol) continue;
			if (e2.minZ > e1.maxZ + edgeTol || e2.maxZ < e1.minZ - edgeTol) continue;
			if (e2.minY > e1.maxY + maxStep + 1e-4 || e2.maxY < e1.minY - maxStep - 1e-4) continue;
			const dx2 = e2.p1[0] - e2.p0[0];
			const dz2 = e2.p1[2] - e2.p0[2];
			const len2XZ = Math.hypot(dx2, dz2);
			if (len2XZ < minPortalW) continue;
			if (Math.abs(ux1 * (dz2 / len2XZ) - uz1 * (dx2 / len2XZ)) > .15) continue;
			const rel0X = e2.p0[0] - e1.p0[0], rel0Z = e2.p0[2] - e1.p0[2];
			const perp0 = Math.abs(rel0X * uz1 - rel0Z * ux1);
			const rel1X = e2.p1[0] - e1.p0[0], rel1Z = e2.p1[2] - e1.p0[2];
			const perp1 = Math.abs(rel1X * uz1 - rel1Z * ux1);
			if (Math.max(perp0, perp1) > edgeTol) continue;
			const t0 = rel0X * ux1 + rel0Z * uz1;
			const t1 = rel1X * ux1 + rel1Z * uz1;
			const tLo = Math.max(0, Math.min(t0, t1));
			const tHi = Math.min(len1XZ, Math.max(t0, t1));
			if (tHi - tLo < minPortalW) continue;
			const sLo1 = tLo / len1XZ;
			const sHi1 = tHi / len1XZ;
			const y1Lo = e1.p0[1] + (e1.p1[1] - e1.p0[1]) * sLo1;
			const y1Hi = e1.p0[1] + (e1.p1[1] - e1.p0[1]) * sHi1;
			const span2 = Math.abs(t1 - t0) > 1e-6 ? t1 - t0 : 1;
			const sLo2 = clamp((tLo - t0) / span2, 0, 1);
			const sHi2 = clamp((tHi - t0) / span2, 0, 1);
			const y2Lo = e2.p0[1] + (e2.p1[1] - e2.p0[1]) * sLo2;
			const y2Hi = e2.p0[1] + (e2.p1[1] - e2.p0[1]) * sHi2;
			const stepH = Math.max(Math.abs(y1Lo - y2Lo), Math.abs(y1Hi - y2Hi));
			if (stepH > maxStep + 1e-4) continue;
			const pStart = [
				e1.p0[0] + dx1 * sLo1,
				.5 * (y1Lo + y2Lo),
				e1.p0[2] + dz1 * sLo1
			];
			const pEnd = [
				e1.p0[0] + dx1 * sHi1,
				.5 * (y1Hi + y2Hi),
				e1.p0[2] + dz1 * sHi1
			];
			addBidirectionalPortal(tris[e1.triId], tris[e2.triId], pStart, pEnd, stepH);
		}
	}
	return new NavMesh3D(tris);
}
/** Bake a 3D `NavMesh3D` from all active walkable `MeshRenderer` surfaces in `scene` (excluding entities tagged `'no-navmesh'`). */
function bakeNavMeshFromScene3D(scene, options = {}) {
	scene.updateWorldMatrices();
	const inputs = [];
	scene.componentsManager.meshRenderers.forEach((mr) => {
		if (!mr._activeAndEnabled || mr.isDestroyed) return;
		if (mr.entity.tag === "no-navmesh") return;
		if (options.filter && !options.filter(mr.entity)) return;
		const g = mr.getEffectiveGeometry();
		if (g) inputs.push({
			geometry: g,
			worldMatrix: mr.transform.worldMatrix
		});
	});
	return bakeNavMeshFromGeometries3D(inputs, options);
}
/**
* Composable 3D Crowd / NPC Navigation Agent (`@holtjs/stage/physics3d`).
*
* Steers a 3D `Entity` (or pure `[x, y, z]` state) along `NavMesh3D` string-pulled multi-floor paths
* with smooth acceleration, yaw rotation, surface elevation tracking, and neighbor separation avoidance!
*/
var NavAgent3D = class {
	constructor(options) {
		var _options$entity, _options$radius2, _options$maxSpeed, _options$acceleration, _options$stoppingDist, _options$turnSpeedRad;
		_defineProperty(this, "navMesh", void 0);
		_defineProperty(this, "entity", void 0);
		_defineProperty(this, "position", void 0);
		_defineProperty(this, "velocity", [
			0,
			0,
			0
		]);
		_defineProperty(this, "yawRad", 0);
		_defineProperty(this, "radius", void 0);
		_defineProperty(this, "maxSpeed", void 0);
		_defineProperty(this, "acceleration", void 0);
		_defineProperty(this, "stoppingDistance", void 0);
		_defineProperty(this, "turnSpeedRad", void 0);
		_defineProperty(this, "_waypoints", []);
		_defineProperty(this, "_waypointIndex", 0);
		_defineProperty(this, "_hasGoal", false);
		this.navMesh = options.navMesh;
		this.entity = (_options$entity = options.entity) !== null && _options$entity !== void 0 ? _options$entity : null;
		if (options.position) this.position = [
			options.position[0],
			options.position[1],
			options.position[2]
		];
		else if (this.entity) {
			const wp = this.entity.transform.getWorldPosition();
			this.position = [
				wp[0],
				wp[1],
				wp[2]
			];
		} else this.position = [
			0,
			0,
			0
		];
		this.radius = Math.max(.05, (_options$radius2 = options.radius) !== null && _options$radius2 !== void 0 ? _options$radius2 : .35);
		this.maxSpeed = Math.max(.1, (_options$maxSpeed = options.maxSpeed) !== null && _options$maxSpeed !== void 0 ? _options$maxSpeed : 4.2);
		this.acceleration = Math.max(.5, (_options$acceleration = options.acceleration) !== null && _options$acceleration !== void 0 ? _options$acceleration : 18);
		this.stoppingDistance = Math.max(.02, (_options$stoppingDist = options.stoppingDistance) !== null && _options$stoppingDist !== void 0 ? _options$stoppingDist : .15);
		this.turnSpeedRad = Math.max(.5, (_options$turnSpeedRad = options.turnSpeedRad) !== null && _options$turnSpeedRad !== void 0 ? _options$turnSpeedRad : 10);
	}
	get currentPath() {
		return this._waypoints;
	}
	get reachedDestination() {
		return !this._hasGoal;
	}
	/** Compute a `NavMesh3D` path from the agent's current position to `goal` and begin steering along it. */
	setDestination(goal, pathOptions = {}) {
		var _pathOptions$agentRad;
		const res = this.navMesh.findPath(this.position, goal, {
			agentRadius: (_pathOptions$agentRad = pathOptions.agentRadius) !== null && _pathOptions$agentRad !== void 0 ? _pathOptions$agentRad : this.radius,
			maxSnapDistance: pathOptions.maxSnapDistance,
			slopeBreakEpsilon: pathOptions.slopeBreakEpsilon
		});
		if (res.found && res.waypoints.length > 0) {
			this._waypoints = res.waypoints.slice();
			this._waypointIndex = this._waypoints.length > 1 ? 1 : 0;
			this._hasGoal = true;
		} else {
			this._waypoints = [];
			this._waypointIndex = 0;
			this._hasGoal = false;
		}
		return res;
	}
	stop() {
		this._hasGoal = false;
		this._waypoints = [];
		this._waypointIndex = 0;
		this.velocity[0] = 0;
		this.velocity[1] = 0;
		this.velocity[2] = 0;
	}
	/** Advance agent steering, multi-floor surface snapping & neighbor separation by `dt` seconds. */
	step(dt, neighbors) {
		if (dt <= 0) return this.position;
		let desVx = 0, desVy = 0, desVz = 0;
		if (this._hasGoal && this._waypointIndex < this._waypoints.length) while (this._waypointIndex < this._waypoints.length) {
			const wp = this._waypoints[this._waypointIndex];
			const dx = wp[0] - this.position[0];
			const dy = wp[1] - this.position[1];
			const dz = wp[2] - this.position[2];
			const dist = Math.hypot(dx, dy, dz);
			if (dist <= (this._waypointIndex === this._waypoints.length - 1 ? this.stoppingDistance : Math.max(.12, this.radius * .65))) {
				this._waypointIndex++;
				if (this._waypointIndex >= this._waypoints.length) {
					this._hasGoal = false;
					break;
				}
				continue;
			}
			let spd = this.maxSpeed;
			if (this._waypointIndex === this._waypoints.length - 1 && dist < this.stoppingDistance * 4) spd *= clamp(dist / (this.stoppingDistance * 4), .15, 1);
			desVx = dx / dist * spd;
			desVy = dy / dist * spd;
			desVz = dz / dist * spd;
			break;
		}
		if (neighbors && neighbors.length > 0) {
			for (let i = 0; i < neighbors.length; i++) {
				const other = neighbors[i];
				if (other === this) continue;
				const sx = this.position[0] - other.position[0];
				const sz = this.position[2] - other.position[2];
				const minSep = (this.radius + other.radius) * 1.35;
				const dXZ = Math.hypot(sx, sz);
				const dY = Math.abs(this.position[1] - other.position[1]);
				if (dXZ > 1e-5 && dXZ < minSep && dY < 1.2) {
					const push = (minSep - dXZ) / minSep * this.maxSpeed * 1.15;
					desVx += sx / dXZ * push;
					desVz += sz / dXZ * push;
				}
			}
			const dMag = Math.hypot(desVx, desVy, desVz);
			if (dMag > this.maxSpeed) {
				const sc = this.maxSpeed / dMag;
				desVx *= sc;
				desVy *= sc;
				desVz *= sc;
			}
		}
		const maxDv = this.acceleration * dt;
		const dvx = desVx - this.velocity[0];
		const dvy = desVy - this.velocity[1];
		const dvz = desVz - this.velocity[2];
		const dvLen = Math.hypot(dvx, dvy, dvz);
		if (dvLen <= maxDv || dvLen < 1e-6) {
			this.velocity[0] = desVx;
			this.velocity[1] = desVy;
			this.velocity[2] = desVz;
		} else {
			const k = maxDv / dvLen;
			this.velocity[0] += dvx * k;
			this.velocity[1] += dvy * k;
			this.velocity[2] += dvz * k;
		}
		this.position[0] += this.velocity[0] * dt;
		this.position[1] += this.velocity[1] * dt;
		this.position[2] += this.velocity[2] * dt;
		const snap = this.navMesh.findClosestPoint(this.position, 2);
		if (snap) {
			this.position[0] = snap.point[0];
			this.position[1] = snap.point[1];
			this.position[2] = snap.point[2];
		}
		if (Math.hypot(this.velocity[0], this.velocity[2]) > .05) {
			let diff = Math.atan2(this.velocity[0], this.velocity[2]) - this.yawRad;
			while (diff > Math.PI) diff -= Math.PI * 2;
			while (diff < -Math.PI) diff += Math.PI * 2;
			const maxTurn = this.turnSpeedRad * dt;
			this.yawRad += clamp(diff, -maxTurn, maxTurn);
		}
		if (this.entity) {
			this.entity.transform.setPosition(this.position[0], this.position[1], this.position[2]);
			this.entity.transform.setRotationEuler(0, this.yawRad, 0);
		}
		return this.position;
	}
};
export { BallSocketJoint3D, CharacterMotor3D, NavAgent3D, NavMesh3D, NavMeshHelper3D, PhysicsCollider3D, PhysicsWorld3D, Ragdoll3D, RaycastVehicle3D, RigidBody3D, SpringArmCamera3D, bakeNavMeshFromGeometries3D, bakeNavMeshFromScene3D, createGridHeightfieldShape3D, createHumanoidRagdoll3D, createNavMeshLineGeometry3D };
