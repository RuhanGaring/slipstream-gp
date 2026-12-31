// The driver's arms: gloved hands closed round the steering wheel, and the race suit's sleeves.
// Each car's hold is worked out off line and baked into js/assets/glove.js: the glove as it lies on that
// wheel's own grips at a few turns of the wheel, with the light every point loses to the wheel and to the
// other fingers. Here the hand stays locked to its grip however far the wheel is turned. The elbow follows a
// path worked out for each car, which keeps the wrist inside what a wrist can do and the arm clear of the
// cockpit. One mesh and one material (js/r3-glove-cloth.js) an arm.
// Everything is worked out for the right arm; the left is its mirror image in the car's middle.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  const BODY_SCALE = 1.12; // (the base mesh is a small adult)
  const SHOULDER = new THREE.Vector3(0.3, 0.57, 0.115); // low in the tub, just in front of the seat's back
  const UPPER_GIVE = 0.05; // the share of its length by which the upper arm may look longer or shorter
  const BAKED_STEP = 15; // degrees of wheel between the baked places of hand and elbow, from -180
  const HOLD_STEP = 0.15; // degrees of wheel below which the glove's shape is left as it is
  const FOREARM_TWIST = 0.55; // the share of the hand's roll that the forearm's second bone takes
  const FALLBACK_CAR = 'sf26'; // whose hold a car without its own takes
  const SAME_WHEEL = { mis26: 'amr26', tes26: 'rb22' }; // a repainted car is held as the car it was made from
  // the bones; the three from WRIST on share out the bend of the wrist, HALF_TWIST stands between the
  // forearm's two, or the sleeve would be wrung thin where they meet
  const UPPER_ROOT = 0, UPPER = 1, FOREARM = 2, TWIST = 3, HAND = 4, WRIST = 5, WRIST_BONES = 3, HALF_TWIST = 8, BONES = 9;

  const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const degrees = THREE.MathUtils.radToDeg;

  // ---------- the baked arm ----------
  function bytes(base64) {
    const text = atob(base64), out = new Uint8Array(text.length);
    for (let i = 0; i < out.length; i++) out[i] = text.charCodeAt(i);
    return out.buffer;
  }

  let _arm;
  function bakedArm() {
    if (_arm) return _arm;
    const A = F1.Assets.glove;
    // the base mesh faces +z with y up and its right arm toward -x; the car faces +x with +z right
    const place = v => vec(v[2], v[1], -v[0]).multiplyScalar(BODY_SCALE);
    const direction = v => vec(v[2], v[1], -v[0]).normalize();
    const across = direction(A.hand.x);
    const along = direction(A.hand.y);
    along.addScaledVector(across, -along.dot(across)).normalize();
    const hand = new THREE.Matrix4().makeBasis(across, along, vec().crossVectors(across, along)).setPosition(place(A.hand.c));
    const shoulder = place(A.joints.shoulder), elbow = place(A.joints.elbow), wrist = place(A.joints.wrist);
    const upperDir = elbow.clone().sub(shoulder), foreDir = wrist.clone().sub(elbow);
    _arm = {
      points: A.n, glovePoints: A.ng,
      origin: A.org, gloveStep: A.q, sleeveStep: A.sq,
      faces: new Uint16Array(bytes(A.ix)), lightFaces: new Uint16Array(bytes(A.lo)),
      sleeve: new Int16Array(bytes(A.sp)), sleeveNormals: new Int8Array(bytes(A.sn)),
      uv: new THREE.BufferAttribute(new Uint16Array(bytes(A.uv)), 2, true),
      zones: new THREE.BufferAttribute(new Uint8Array(bytes(A.g)), 4, true),
      boneIndex: new THREE.BufferAttribute(new Uint8Array(bytes(A.si)), 4),
      boneWeight: new THREE.BufferAttribute(new Uint8Array(bytes(A.sw)), 4, true),
      elbow, wrist, twist: place(A.joints.fore2), handInverse: hand.invert(),
      upperLength: upperDir.length(), foreLength: foreDir.length(),
      hinge: vec().crossVectors(upperDir, foreDir).normalize(),
      upperDir: upperDir.normalize(), foreDir: foreDir.normalize(),
      holds: A.cars, prints: A.prints,
    };
    return _arm;
  }

  // points and normals as they are stored, in metres on the given side
  function unpack(points, normals, step, side) {
    const { origin } = bakedArm();
    const p = Float32Array.from(points), n = Float32Array.from(normals);
    for (let i = 0; i < p.length; i++) {
      const axis = i % 3, sign = axis === 2 ? side : 1;
      p[i] = (origin[axis] + p[i] * step) * sign;
      n[i] *= sign;
    }
    return { p, n };
  }
  function unpackHold(hold, k, side) {
    return unpack(new Int16Array(bytes(hold.p[k])), new Int8Array(bytes(hold.n[k])), bakedArm().gloveStep, side);
  }
  // the hold nearest to a straight wheel
  function straightest(turns) {
    return turns.reduce((best, turn, k) => (Math.abs(turn) < Math.abs(turns[best]) ? k : best), 0);
  }

  // One geometry a side and car, and its light version: the same points, half the triangles.
  const _geometries = {};
  function geometries(side, carId) {
    const key = side + carId;
    if (_geometries[key]) return _geometries[key];
    const A = bakedArm(), hold = A.holds[carId];
    const glove = unpackHold(hold, straightest(hold.a), side);
    const sleeve = unpack(A.sleeve, A.sleeveNormals, A.sleeveStep, side);
    const position = new Float32Array(A.points * 3), normal = new Int8Array(A.points * 4);
    position.set(glove.p);
    position.set(sleeve.p, A.glovePoints * 3);
    writeNormals(normal, glove.n, 0);
    writeNormals(normal, sleeve.n, A.glovePoints);
    const attributes = {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(normal, 4, true),
      uv: A.uv, aGl: A.zones, skinIndex: A.boneIndex, skinWeight: A.boneWeight,
      aAO: new THREE.BufferAttribute(new Uint8Array(bytes(hold.ao)), 1, true),
    };
    return (_geometries[key] = {
      full: geometry(attributes, facesOf(A.faces, side)),
      light: geometry(attributes, facesOf(A.lightFaces, side)),
    });
  }
  function writeNormals(out, normals, from) {
    for (let i = 0, o = from * 4; i < normals.length; i += 3, o += 4) {
      out[o] = normals[i];
      out[o + 1] = normals[i + 1];
      out[o + 2] = normals[i + 2];
    }
  }
  function facesOf(faces, side) {
    if (side > 0) return new THREE.BufferAttribute(faces, 1);
    const turned = faces.slice(); // (a mirrored face runs the other way round)
    for (let t = 0; t < turned.length; t += 3) {
      turned[t + 1] = faces[t + 2];
      turned[t + 2] = faces[t + 1];
    }
    return new THREE.BufferAttribute(turned, 1);
  }
  function geometry(attributes, index) {
    const g = new THREE.BufferGeometry();
    for (const name in attributes) g.setAttribute(name, attributes[name]);
    g.setIndex(index);
    return g;
  }

  // ---------- the glove's shape as the wheel turns ----------
  // The hand rolls on the handle as the wheel turns, and its fingers give a little with it. The glove is
  // mixed from the two nearest holds, in the arm's own copy of the points, made at its first turn.
  const _holds = {};
  function unpackedHolds(side, carId) {
    const key = side + carId, hold = bakedArm().holds[carId];
    return _holds[key] || (_holds[key] = hold.a.map((_, k) => unpackHold(hold, k, side)));
  }
  // The holds of every arm made so far, one glove a step. Run behind the loading screen: left to the first
  // turn of the wheels, all the cars' gloves were unpacked in the one picture in which the lights went out.
  const _made = new Map();
  function* holdsG() {
    for (const { side, carId } of _made.values()) {
      if (_holds[side + carId]) continue;
      unpackedHolds(side, carId);
      yield 'gloves';
    }
  }
  function ownShape(arm) {
    const { full, light } = geometries(arm.side, arm.carId), wasLight = arm.mesh.geometry === light;
    const position = full.attributes.position.clone().setUsage(THREE.DynamicDrawUsage);
    const normal = full.attributes.normal.clone().setUsage(THREE.DynamicDrawUsage);
    const attributes = { ...full.attributes, position, normal };
    const ownFull = geometry(attributes, full.index), ownLight = geometry(attributes, light.index);
    arm.mesh.geometry = wasLight ? ownLight : ownFull;
    arm.mesh.userData.lite = [ownFull, () => ownLight];
    return { position, normal };
  }
  function shapeGlove(arm, turn) {
    const turns = arm.hold.a, last = turns.length - 1;
    const at = THREE.MathUtils.clamp(turn, turns[0], turns[last]);
    if (!last || Math.abs(at - arm.shapedAt) < HOLD_STEP) return;
    arm.shapedAt = at;
    let k = 0;
    while (k < last - 1 && at > turns[k + 1]) k++;
    const f = (at - turns[k]) / (turns[k + 1] - turns[k]);
    const holds = unpackedHolds(arm.side, arm.carId), a = holds[k], b = holds[k + 1];
    if (!arm.shape) arm.shape = ownShape(arm);
    const p = arm.shape.position.array, n = arm.shape.normal.array;
    for (let i = 0, o = 0; i < a.p.length; i += 3, o += 4) {
      for (let c = 0; c < 3; c++) {
        p[i + c] = a.p[i + c] + (b.p[i + c] - a.p[i + c]) * f;
        n[o + c] = a.n[i + c] + (b.n[i + c] - a.n[i + c]) * f;
      }
    }
    arm.shape.position.needsUpdate = true;
    arm.shape.normal.needsUpdate = true;
  }

  // ---------- one arm ----------
  function makeSkeleton() {
    const bones = Array.from({ length: BONES }, () => {
      const bone = new THREE.Bone();
      bone.matrixAutoUpdate = false;
      bone.matrixWorldAutoUpdate = false;
      return bone;
    });
    const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    // (three uploads a skeleton's bone texture every frame it is drawn: here only when poseArm has moved it)
    skeleton.moved = true;
    skeleton.update = function () {
      if (!this.moved && this.boneTexture) return;
      this.moved = false;
      THREE.Skeleton.prototype.update.call(this);
    };
    return skeleton;
  }
  function vectors(numbers) {
    return Array.from({ length: numbers.length / 3 }, (_, i) => vec().fromArray(numbers, i * 3));
  }
  // side: 1 right, -1 left; fabric: the suit's scanned cloth; number: the driver's
  function makeArm(side, team, modelId, fabric, number) {
    const { holds, prints } = bakedArm(), wheelOf = SAME_WHEEL[modelId] || modelId;
    const carId = holds[wheelOf] ? wheelOf : FALLBACK_CAR, hold = holds[carId];
    const { full, light } = geometries(side, carId), skeleton = makeSkeleton();
    _made.set(side + carId, { side, carId });
    const mesh = new THREE.SkinnedMesh(full, F1.R3GloveCloth.material(team, side, fabric, number, prints));
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.userData.lite = [full, () => light]; // (for the lighter pictures)
    return {
      side, mesh, carId, hold, bones: skeleton.bones,
      handPlaces: vectors(hold.off), elbowPath: vectors(hold.el),
      shape: null, shapedAt: hold.a[straightest(hold.a)],
    };
  }

  // ---------- posing ----------
  const _wrist = vec(), _elbow = vec(), _upper = vec(), _fore = vec(), _hinge = vec(), _twistAt = vec();
  const _side = vec(), _moved = vec(), _offset = vec(), ONE = vec(1, 1, 1);
  const _from = new THREE.Matrix4(), _to = new THREE.Matrix4(), _stretch = new THREE.Matrix4();
  const _hand = new THREE.Matrix4(), _step = new THREE.Matrix4(), MIRROR = new THREE.Matrix4().makeScale(1, 1, -1);
  const _foreTurn = new THREE.Quaternion(), _handTurn = new THREE.Quaternion(), _bend = new THREE.Quaternion();
  const _roll = new THREE.Quaternion(), _twistTurn = new THREE.Quaternion(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
  const _pose = Array.from({ length: BONES }, () => new THREE.Matrix4());

  // shifts a transform so that it takes one point onto another
  function pin(matrix, from, to) {
    matrix.setPosition(0, 0, 0);
    _moved.copy(from).applyMatrix4(matrix);
    return matrix.setPosition(to.x - _moved.x, to.y - _moved.y, to.z - _moved.z);
  }
  // the transform that takes a limb's direction and hinge onto new ones, and its joint onto a point
  function moveLimb(out, dir0, hinge0, dir, hinge, joint, to) {
    _from.makeBasis(dir0, hinge0, _side.crossVectors(dir0, hinge0)).transpose();
    _to.makeBasis(dir, hinge, _side.crossVectors(dir, hinge));
    return pin(out.multiplyMatrices(_to, _from), joint, to);
  }
  // a stretch along one direction
  function stretchAlong(out, d, factor) {
    const k = factor - 1;
    return out.set(
      1 + k * d.x * d.x, k * d.x * d.y, k * d.x * d.z, 0,
      k * d.y * d.x, 1 + k * d.y * d.y, k * d.y * d.z, 0,
      k * d.z * d.x, k * d.z * d.y, 1 + k * d.z * d.z, 0,
      0, 0, 0, 1);
  }
  // where a turn of the wheel (degrees) falls among the baked places
  function bakedPlace(turn, count) {
    return THREE.MathUtils.clamp((turn + 180) / BAKED_STEP, 0, count - 1);
  }
  // the hand's rest on the grip, in the grip's own frame
  function handOnGrip(arm, turn, out) {
    const places = arm.handPlaces, x = bakedPlace(turn, places.length);
    const i = Math.min(places.length - 2, Math.floor(x)), f = x - i;
    _q0.fromArray(arm.hold.rot, i * 4).normalize();
    _q1.fromArray(arm.hold.rot, i * 4 + 4).normalize();
    return out.compose(_offset.lerpVectors(places[i], places[i + 1], f), _q0.slerp(_q1, f), ONE);
  }
  // the elbow, on a smooth curve through its baked places
  function elbowOnPath(path, turn, out) {
    const last = path.length - 1, x = bakedPlace(turn, path.length);
    const i = Math.min(last - 1, Math.floor(x)), t = x - i, t2 = t * t, t3 = t2 * t;
    return out.set(0, 0, 0)
      .addScaledVector(path[Math.max(0, i - 1)], (-t3 + 2 * t2 - t) / 2)
      .addScaledVector(path[i], (3 * t3 - 5 * t2 + 2) / 2)
      .addScaledVector(path[i + 1], (-3 * t3 + 4 * t2 + t) / 2)
      .addScaledVector(path[Math.min(last, i + 2)], (t3 - t2) / 2);
  }
  // The hand's roll about the forearm goes partly into the forearm's second bone; the rest of the way to the
  // hand goes over the three bones in the wrist.
  function spreadWrist(A, out) {
    _foreTurn.setFromRotationMatrix(out[FOREARM]);
    _handTurn.setFromRotationMatrix(out[HAND]);
    _bend.copy(_foreTurn).invert().multiply(_handTurn);
    const along = A.foreDir.x * _bend.x + A.foreDir.y * _bend.y + A.foreDir.z * _bend.z;
    const sign = _bend.w < 0 ? -1 : 1; // (the short way round)
    _roll.set(A.foreDir.x * along * sign, A.foreDir.y * along * sign, A.foreDir.z * along * sign, _bend.w * sign).normalize();
    _twistAt.copy(A.twist).applyMatrix4(out[FOREARM]);
    _bend.identity().slerp(_roll, FOREARM_TWIST / 2).premultiply(_foreTurn);
    pin(out[HALF_TWIST].makeRotationFromQuaternion(_bend), A.twist, _twistAt);
    _twistTurn.identity().slerp(_roll, FOREARM_TWIST).premultiply(_foreTurn);
    pin(out[TWIST].makeRotationFromQuaternion(_twistTurn), A.twist, _twistAt);
    for (let k = 0; k < WRIST_BONES; k++) {
      _bend.copy(_twistTurn).slerp(_handTurn, (k + 1) / (WRIST_BONES + 1));
      pin(out[WRIST + k].makeRotationFromQuaternion(_bend), A.wrist, _wrist);
    }
  }
  // Every bone's transform for the hand's frame in the car.
  function solveArm(hand, elbowPath, turn, out) {
    const A = bakedArm();
    out[HAND].multiplyMatrices(hand, A.handInverse);
    _wrist.copy(A.wrist).applyMatrix4(out[HAND]);
    // the elbow lies toward its path, at the forearm's length from the wrist
    _fore.subVectors(_wrist, elbowOnPath(elbowPath, turn, _elbow)).normalize();
    _elbow.copy(_wrist).addScaledVector(_fore, -A.foreLength);
    // an upper arm keeps its length but for a little give: the shoulder follows the elbow for the rest of the way
    _upper.subVectors(_elbow, SHOULDER);
    const stretch = THREE.MathUtils.clamp(_upper.length() / A.upperLength, 1 - UPPER_GIVE, 1 + UPPER_GIVE);
    _upper.normalize();
    // upper arm and forearm share the elbow's hinge
    _hinge.crossVectors(_upper, _fore).normalize();
    moveLimb(out[UPPER], A.upperDir, A.hinge, _upper, _hinge, A.elbow, _elbow);
    pin(out[UPPER].multiply(stretchAlong(_stretch, A.upperDir, stretch)), A.elbow, _elbow);
    out[UPPER_ROOT].copy(out[UPPER]);
    moveLimb(out[FOREARM], A.foreDir, A.hinge, _fore, _hinge, A.elbow, _elbow);
    spreadWrist(A, out);
  }

  // Places one arm for the wheel's present turn. grip: the right grip in the wheel's frame.
  function poseArm(arm, cockpit, grip) {
    const spin = cockpit.spin.rotation.z * arm.side, turn = degrees(spin);
    _hand.multiplyMatrices(cockpit.pivot.matrix, _step.makeRotationZ(spin)).multiply(grip);
    _hand.multiply(handOnGrip(arm, turn, _step));
    shapeGlove(arm, turn);
    solveArm(_hand, arm.elbowPath, turn, _pose);
    for (let k = 0; k < BONES; k++) {
      const world = arm.bones[k].matrixWorld;
      if (arm.side > 0) world.copy(_pose[k]);
      else world.multiplyMatrices(MIRROR, _pose[k]).multiply(MIRROR);
    }
    arm.mesh.skeleton.moved = true;
  }

  F1.R3Glove = { makeArm, poseArm, holdsG };
})(typeof window !== 'undefined' ? window : globalThis);
