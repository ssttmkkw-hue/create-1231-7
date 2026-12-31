// All bricks of one size and material are drawn as a single instanced mesh,
// so a level with hundreds of loose bricks costs a handful of draw calls.
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _c = new THREE.Color();

export class BrickBatch {
  constructor(geometry, material, count) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.n = 0;
    this.dirty = false;
    this.colorDirty = false;
  }

  add(color) {
    const i = this.n++;
    this.mesh.setColorAt(i, _c.set(color));
    this.colorDirty = true;
    return i;
  }

  set(i, p, q) {
    this.mesh.setMatrixAt(i, _m.compose(p, q, ONE));
    this.dirty = true;
  }

  hide(i) {
    this.mesh.setMatrixAt(i, ZERO);
    this.dirty = true;
  }

  tint(i, color) {
    this.mesh.setColorAt(i, _c.set(color));
    this.colorDirty = true;
  }

  flush() {
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }
    if (this.colorDirty && this.mesh.instanceColor) { this.mesh.instanceColor.needsUpdate = true; this.colorDirty = false; }
  }

  dispose() {
    this.mesh.dispose();
  }
}
