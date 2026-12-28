import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { TIMELINE_NODES } from '../src/projects.js';

const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
const { mountBlogSign } = await import('../src/blog-sign.js');
const { BOARD_HALF_W, BOARD_BACK, BOARD_CLEAR_HALF_D, PARK_HALF_D } = await import('../src/showcase.js');
hook.deregister();

const bytes = readFileSync(new URL('../assets/environment/codepark-blog.glb', import.meta.url));
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
const asset = { scene };
const blog = TIMELINE_NODES[0];

test('blog sign keeps the full 16:10 preview upright and faces the parking bay', () => {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ map: new THREE.Texture() });
  const lamp = mountBlogSign(asset, blog, group, material);
  assert.equal(lamp, group.getObjectByName('Blog_Lantern').material);
  assert.ok(group.getObjectByName('Blog_Fittings').isMesh);
  assert.equal(group.getObjectByName('Blog_Cabinet').material.map, null);
  assert.equal(group.getObjectByName('Blog_Canvas').material.side, THREE.DoubleSide);
  assert.ok(!scene.children.some(part => /Garden|Grass|Flower|Meadow|Hills/i.test(part.name)));
  const screen = group.getObjectByName('Blog_Screen');
  assert.equal(screen.material, material);
  assert.equal(material.map.flipY, false);
  const { position, uv, normal } = screen.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.abs(position.getX(i) + 2.515 - (uv.getX(i) - .5) * 4.87) < .0001);
    assert.ok(Math.abs(position.getY(i) - 3.01 - (.5 - uv.getY(i)) * 4.87 / 1.6) < .0001);
    assert.ok(normal.getZ(i) > .99);
  }
  const box = new THREE.Box3().setFromObject(group);
  assert.ok(box.min.z > -BOARD_CLEAR_HALF_D && box.max.z < BOARD_CLEAR_HALF_D);
  assert.ok(box.min.y <= 0 && box.max.y < 7.7);
});

test('each station shares the structure but has its own matching title, caption and screen', () => {
  const groups = TIMELINE_NODES.map((node, i) => {
    const group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({ map: new THREE.Texture() });
    assert.ok(mountBlogSign(asset, node, group, material));
    const parts = group.children[0].children;
    assert.equal(parts.filter(p => p.name.startsWith('Blog_Name')).length, 1);
    assert.equal(parts.filter(p => p.name.startsWith('Blog_Caption')).length, 1);
    const title = group.getObjectByName('Blog_Name' + i);
    assert.equal(title.userData.stationTitle, node.title.replace(/（筹备中）$/, ''));
    assert.ok(group.getObjectByName('Blog_Caption' + i));
    assert.equal(group.getObjectByName('Blog_Screen').material, material);
    assert.equal(material.map.flipY, false);
    assert.ok(material.polygonOffset && material.polygonOffsetUnits < 0);
    assert.ok(material.depthTest && material.depthWrite);
    assert.equal(group.getObjectByName('Blog_Cabinet').material.polygonOffset, false);
    group.position.set(node.x, 0, node.z + BOARD_BACK);
    group.rotation.y = Math.PI;
    const box = new THREE.Box3().setFromObject(group);
    assert.ok(box.min.z > node.z + PARK_HALF_D && box.max.z < node.z + BOARD_BACK + BOARD_CLEAR_HALF_D);
    assert.ok(box.min.x > node.x - BOARD_HALF_W && box.max.x < node.x + BOARD_HALF_W);
    return group;
  });
  for (const name of ['Blog_Paint', 'Blog_Canvas']) {
    const panels = groups.map(group => group.getObjectByName(name));
    assert.equal(new Set(panels.map(mesh => mesh.geometry)).size, 1);
    assert.equal(new Set(panels.map(mesh => mesh.material.color.getHex())).size, groups.length);
  }
  for (const group of groups.slice(1)) {
    assert.equal(group.getObjectByName('Blog_Roof').geometry, groups[0].getObjectByName('Blog_Roof').geometry);
    assert.notEqual(group.getObjectByName('Blog_Screen').material, groups[0].getObjectByName('Blog_Screen').material);
  }
});

test('coach detail atlas preserves each station colour and stays off the lettering and screen', () => {
  const detail = new THREE.Texture();
  for (const [i, node] of TIMELINE_NODES.entries()) {
    const group = new THREE.Group();
    const poster = new THREE.Texture();
    assert.ok(mountBlogSign({ scene, detail }, node, group, new THREE.MeshBasicMaterial({ map: poster })));
    const part = name => group.getObjectByName('Blog_' + name);
    for (const name of ['Cabinet', 'Trim', 'Roof', 'Fittings', 'Chassis', 'Paint', 'Canvas']) {
      const { geometry, material } = part(name);
      assert.equal(geometry.attributes.uv.count, geometry.attributes.position.count);
      assert.equal(material.map, detail);
      assert.equal(material.vertexColors, name !== 'Paint');
    }
    const title = part('Name' + i);
    for (const [name, key] of [['Paint', 'enamel'], ['Canvas', 'stripe']]) {
      const base = new THREE.Color('#' + title.userData[key]);
      assert.ok(part(name).material.color.equals(base.multiplyScalar(2)));
    }
    assert.equal(part('Screen').material.map, poster);
    assert.equal(title.material.map, null);
    assert.equal(part('Caption' + i).material.map, null);
    for (const name of ['Joinery', 'TravelTrim']) {
      assert.ok(part(name).geometry.attributes.color);
      assert.equal(part(name).material.vertexColors, true);
      assert.equal(part(name).material.side, THREE.DoubleSide);
    }
  }
});

test('unknown titles, changed blog URLs and missing assets leave the standard board untouched', () => {
  const group = new THREE.Group();
  for (const node of [{ ...blog, title: 'Demo' }, { ...blog, url: './demo.html' }]) {
    assert.equal(mountBlogSign(asset, node, group, null), null);
  }
  assert.equal(mountBlogSign(null, blog, group, null), null);
  assert.equal(group.children.length, 0);
});
