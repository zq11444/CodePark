import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';

const src=readFileSync(new URL('../src/wildlife.js',import.meta.url),'utf8')
  .replace("'three'",JSON.stringify(new URL('../vendor/three.module.js',import.meta.url).href));
const { habitats, buildWildlife }=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));

function options(coarse=false) {
  let seed=23;
  return {
    coarse,random:()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296,
    ground:(x,z)=>x*.06+z*.02, allowed:(x,z,r)=>x>r,
    trees:[{x:8,z:5,scale:1,pivot:{}},{x:11,z:3,kind:'rock'}],
    edge:[{x:88,z:1,scale:1.4}], shrubs:[{x:18,z:7}],
    bank:[1,.7,3,4,.8,5],clock:{value:0},mood:new THREE.Vector3(1,0,0)
  };
}

test('flower cells respect clearance, share landing sites and sample slope height',()=>{
  const flowers=new THREE.InstancedMesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial(),12);
  for (const [i,x] of [[0,-8],[3,9],[6,9.1],[9,30]]) {
    flowers.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x,0,1));
  }
  const sites=habitats(flowers,options());
  assert.deepEqual(sites,habitats(flowers,options()));
  assert.equal(sites.butterflies.length,8);
  for (let i=0;i<8;i+=4) {
    const [x,y,z]=sites.butterflies.slice(i,i+3);
    assert.ok(x>2);
    assert.equal(y,options().ground(x,z));
  }
  assert.deepEqual(sites.lights.slice(-6),options().bank);
  assert.equal(sites.leaves.length,(9+4)*4);
});

test('fallback habitat has bounded densities and reduces work on touch',()=>{
  const full=habitats(null,options()), small=habitats(null,options(true));
  for (const name of ['butterflies','lights','leaves']) {
    assert.ok(small[name].length>0 && small[name].length<full[name].length);
    assert.ok(full[name].every(Number.isFinite));
  }
  assert.ok(full.butterflies.length<=23*23*4);
});

test('mood transitions reuse four buffers and the shared sky clock',()=>{
  const scene=new THREE.Scene(), config=options();
  const tick=buildWildlife(scene,config);
  const geometry=scene.children.map(mesh=>mesh.geometry);
  assert.equal(geometry.length,4);
  const car=new THREE.Vector3(10,2,34);
  for (const [weights,count] of [[[1,0,0],3],[[0,1,0],4],[[0,.5,.5],4],[[0,0,1],2],[[1,0,0],3]]) {
    config.mood.fromArray(weights);
    tick(car,720);
    assert.equal(scene.children.filter(o=>o.visible).length,count);
    scene.children.forEach((mesh,i)=>{
      assert.equal(mesh.geometry,geometry[i]);
      assert.equal(mesh.material.uniforms.clock,config.clock);
      assert.equal(mesh.material.uniforms.mood.value,config.mood);
      assert.ok(mesh.material.uniforms.car.value.equals(car));
      assert.equal(mesh.material.uniforms.viewportHeight.value,720);
    });
  }
});
