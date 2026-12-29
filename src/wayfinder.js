import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';
import { SIGNS } from './regions.js';
import { skyWeights } from './stylize.js';

export async function loadWayfinder() {
  try {
    const url = new URL('../assets/environment/wayfinder.glb', import.meta.url);
    const { scene } = await new GLTFLoader().loadAsync(url.href);
    const frame = scene.getObjectByName('Wayfinder_Frame').geometry;
    const glass = scene.getObjectByName('Wayfinder_Glass').geometry;
    const ivy = scene.getObjectByName('Wayfinder_Ivy').geometry;
    if (!frame.attributes.color || !glass.attributes.color || !ivy.attributes.color || !ivy.attributes.uv) {
      throw new Error('Missing sign pigments');
    }
    return { frame, glass, ivy };
  } catch (error) {
    console.warn('[CodePark] Using plain trail signs', error);
    return null;
  }
}

// Draw one slab of cedar. Lay the fibres around the knots, then glaze the
// darker edge that sits beneath the projecting wooden lip.
function cedar() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  let seed = 841;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const knots = [[112,218,26], [822,37,30], [956,191,16], [424,74,13]];
  const base = ctx.createLinearGradient(0,0,0,256);
  base.addColorStop(0,'#ac744a');
  base.addColorStop(.09,'#e0ac70');
  base.addColorStop(.27,'#f3d59e');
  base.addColorStop(.6,'#f9dfaa');
  base.addColorStop(.92,'#ecc187');
  base.addColorStop(1,'#b47848');
  ctx.fillStyle = base;
  ctx.fillRect(0,0,1024,256);
  for (let i=0; i<280; ++i) {
    const y = random()*256;
    const start = i<65 ? 0 : random()*1024;
    const length = i<65 ? 1024 : 10 + 370*random();
    ctx.beginPath();
    for (let x=start; x<=start+length; x+=6) {
      let v = y + 2.6*Math.sin(x*.019 + y*.04) + 1.1*Math.cos(x*.048-y*.1);
      for (const [u,w,r] of knots) {
        const falloff = ((x-u)/(r*2))**2 + ((y-w)/r)**2;
        if (falloff < 5) v += Math.sign(y-w)*r*.5*Math.exp(-falloff);
      }
      ctx.lineTo(x, v + random()*.9);
    }
    ctx.lineWidth = .35 + random()**3 * 3;
    ctx.strokeStyle = i%3 ? '#8b46151a' : '#fffaeb66';
    ctx.stroke();
  }
  for (const [x,y,r] of knots) {
    for (const scale of [1,.68,.35]) {
      ctx.beginPath();
      ctx.ellipse(x,y,r*scale,r*scale*.36,-.04,0,2*Math.PI);
      ctx.fillStyle = '#a65a251e';
      ctx.fill();
      ctx.strokeStyle = '#84412035';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  for (let i=0; i<3600; ++i) {
    ctx.fillStyle = i%3 ? '#7d3e1718' : '#fffbd54a';
    ctx.fillRect(random()*1024, random()*256, 1+18*random()**4, .6+random());
  }
  return canvas;
}

function arrow(ctx, direction, x, size) {
  ctx.save();
  ctx.translate(x,128);
  ctx.scale(size,size);
  ctx.rotate(direction === '←' ? -Math.PI/2 : direction === '→' ? Math.PI/2 : 0);
  ctx.beginPath();
  for (const [u,v] of [[-2,-65],[61,-5],[43,14],[13,-12],[11,56],[-15,59],[-14,-12],[-44,17],[-60,-2]]) {
    ctx.lineTo(u,v);
  }
  ctx.closePath();
  ctx.fillStyle = '#a5391c';
  ctx.strokeStyle = '#803317';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

export function paintWayfinder(label, grain = cedar()) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(grain,0,0);

  // Only multi-direction labels use wide spaces between separate routes.
  const directions = label.match(/[↑←→]/g) || [];
  const text = directions.length > 1 ? label.trim().replace(/ {2,}/g,'|') : label.trim().replace(/ +/g,' ');
  const width = 885;
  const pieces = text.split(/([↑←→ |])/).filter(Boolean);
  function units(str) {
    return [...str].reduce((n, c) => n + (c === ' ' ? .13 : c === '|' ? .6 : 1), 0);
  }
  const count = units(text);
  const size = Math.min(157, width/count);
  let x = 512 - count * size/2;
  ctx.font = 'bold ' + size + 'px "KaiTi","STKaiti","Kaiti SC","Microsoft YaHei",serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.shadowColor = '#fff0c4';
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = '#41261c';
  for (const part of pieces) {
    const span = units(part) * size;
    if (/[↑←→]/.test(part)) arrow(ctx, part, x + span/2, size/143);
    else if (part === '|') {
      ctx.save();
      ctx.fillStyle = '#af6d39';
      ctx.fillRect(x + span/2 - 2, 73, 4, 110);
      ctx.restore();
    } else if (part !== ' ') {
      ctx.fillText(part, x + span/2, 131, span);
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#2e1b14';
      ctx.fillText(part, x + span/2, 128, span);
      ctx.restore();
    }
    x += span;
  }
  return canvas;
}

export function wayfinding(ctx, ground) {
  const signs = [];
  const frame = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:.86});
  frame.defines.PAINTED_TIMBER = 1;
  const lamp = new THREE.MeshStandardMaterial({vertexColors:true, emissive:0xffa342});
  const map = ctx.garageModel?.ivy || null;
  const ivy = new THREE.MeshStandardMaterial({map,vertexColors:true,side:THREE.DoubleSide});
  if (map) ivy.color.setScalar(2);
  const grain = cedar();
  const face = new THREE.PlaneGeometry(3.48,.87,12,4);
  const vertices = face.attributes.position;
  const light = new THREE.BufferAttribute(new Float32Array(vertices.count*3),3);
  face.setAttribute('color',light);
  const materials = new Map();
  const oak = new THREE.MeshStandardMaterial({color:0x89522e});
  const post = new THREE.BoxGeometry(.22,2.55,.22);
  const panel = new THREE.BoxGeometry(3.76,1.09,.24);

  for (const [x,z,yaw,label] of SIGNS) {
    const group = new THREE.Group();
    group.name = 'Wayfinder_' + label;
    group.position.set(x, ground(x,z), z);
    group.rotation.y = yaw;
    if (ctx.wayfinder) {
      const body = new THREE.Mesh(ctx.wayfinder.frame, frame);
      body.castShadow = body.receiveShadow = true;
      group.add(body, new THREE.Mesh(ctx.wayfinder.glass, lamp));
    } else {
      const slab = new THREE.Mesh(panel, oak);
      const pillar = new THREE.Mesh(post, oak);
      slab.position.y = 2.12;
      pillar.position.y = 1.23;
      group.add(slab, pillar);
    }
    if (!materials.has(label)) {
      const map = new THREE.CanvasTexture(paintWayfinder(label,grain));
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      // At driving distances the 2 mm gap to the wood is below depth-buffer
      // precision. Bias only the lettering plane, independent of viewing angle.
      materials.set(label, new THREE.MeshBasicMaterial({
        map, vertexColors: true, polygonOffset: true, polygonOffsetUnits: -4
      }));
    }
    const lettering = new THREE.Mesh(face, materials.get(label));
    lettering.position.set(0, 2.12, ctx.wayfinder ? .177 : .124);
    group.add(lettering);
    if (ctx.wayfinder) {
      const vines = new THREE.Mesh(ctx.wayfinder.ivy,ivy);
      vines.castShadow = vines.receiveShadow = true;
      group.add(vines);
    }
    ctx.scene.add(group);
    ctx.registerStaticPedestal(x,z,.15,'sign');
    signs.push(group);
  }
  // All signs share one small lighting gradient. Only update it on mood changes.
  let lastDusk, lastNight;
  return position => {
    for (const group of signs) group.visible = group.position.distanceToSquared(position) < 110*110;
    const {y:dusk, z:night} = skyWeights;
    if (dusk === lastDusk && night === lastNight) return;
    lastDusk = dusk;
    lastNight = night;
    lamp.emissiveIntensity = .09 + .85*dusk + 1.9*night;
    for (let i=0; i<vertices.count; ++i) {
      const x = vertices.getX(i), y = vertices.getY(i);
      const shade = 1 - .22 * Math.max(0,y*2.3);
      const ambient = (.85 - .32*dusk - .715*night) * shade;
      const distance2 = (x+1.427)**2 + (y+1.04)**2;
      const glow = ctx.wayfinder ? (.14*dusk + .28*night) / (.35 + distance2) : 0;
      light.setXYZ(i, ambient + glow, ambient + glow*.59, ambient*(1+.54*night) + glow*.21);
    }
    light.needsUpdate = true;
  };
}
