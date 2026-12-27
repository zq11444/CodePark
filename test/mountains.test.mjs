import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';

const source = readFileSync(new URL('../src/mountains.js', import.meta.url), 'utf8')
  .replace("'three'", JSON.stringify(new URL('../vendor/three.module.js', import.meta.url).href));
const { mountainRange } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

for (const coarse of [false,true]) {
  test('mountain rings close at the seam and share the sky transition on ' + (coarse ? 'touch' : 'desktop'), () => {
    const weights = new THREE.Vector3(0,1,0), clock = {value:0};
    const mesh = mountainRange(weights, clock, coarse);
    const { geometry, material } = mesh;
    assert.equal(material.uniforms.uWeights.value, weights);
    assert.equal(material.uniforms.uClock, clock);
    assert.ok(!mesh.castShadow && !material.transparent);
    assert.ok(geometry.index.count/3 <= (coarse ? 4800 : 9600));
    const { position, profile } = geometry.attributes;
    const stride = position.count/3;
    for (let layer=0; layer<3; layer++) {
      const start = layer*stride;
      for (const a of [start,start+1]) {
        const b = a+stride-2;
        assert.deepEqual(new THREE.Vector3().fromBufferAttribute(position,a),
          new THREE.Vector3().fromBufferAttribute(position,b));
        assert.equal(profile.getZ(a),profile.getZ(b));
        assert.equal(profile.getX(b)-profile.getX(a),1);
      }
      for (let i=start+1; i<start+stride; i+=2) {
        const v = new THREE.Vector3().fromBufferAttribute(position,i);
        assert.ok(v.length()+150 < 800 && v.y > 0);
        const angle = Math.atan2(v.x,v.z);
        if (Math.abs(Math.abs(angle)-.38)<.03) assert.ok(profile.getY(i)<.114);
      }
    }
  });
}
