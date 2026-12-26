import * as THREE from 'three';
import { skyClock, skyWeights, stylizeMaterial } from './stylize.js';

const TAU = 2 * Math.PI;

// Bake the static bank into one mesh. UV.y controls reed bending, zero for rocks.
function batch() {
  const xyz = [], rgb = [], uv = [], indices = [];
  const color = new THREE.Color();
  function point(x, y, z, tint, bend = 0) {
    xyz.push(x, y, z);
    color.set(tint);
    rgb.push(color.r, color.g, color.b);
    uv.push(0, bend);
    return xyz.length / 3 - 1;
  }
  function strip(a, b) {
    indices.push(a, a + 1, b, b, a + 1, b + 1);
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }
  return { point, strip, indices, geometry };
}

function plantReeds(mesh, random, x, y, z, height) {
  const { point, strip, indices } = mesh;
  const phase = TAU * random();
  for (let i = 0; i < 10; i++) {
    const angle = phase + i * 2.4, u = Math.cos(angle), v = Math.sin(angle);
    const stalk = i === 0 && random() < .52;
    const h = height * (stalk ? 1.18 : .44 + .54 * random());
    const lean = h * (stalk ? .09 : .22 + .56 * random());
    const width = stalk ? .013 : .027 + .024 * random();
    const green = random() < .5 ? 0x86b747 : 0x62a452;
    function pair(t, w, tint) {
      const offset = lean * t * t + .035;
      const px = x + offset * u, pz = z + offset * v;
      const r = point(px - v*w, y + t*h, pz + u*w, tint, t*t*h);
      point(px + v*w, y + t*h, pz - u*w, tint, t*t*h);
      return r;
    }
    const base = pair(0, width, 0x225e49);
    const mid = pair(.55, width, green);
    strip(base, mid);
    if (stalk) {
      strip(mid, pair(.79, width, 0xc9c364));
      const lower = pair(.78, .026, 0x88452c);
      const upper = pair(.98, .033, 0xca7031);
      strip(lower, upper);
      strip(upper, pair(1.01, .012, 0xffb957));
    } else {
      const tip = point(x + u*(lean+.035), y+h, z + v*(lean+.035), 0xd4e773, h);
      indices.push(mid, mid+1, tip);
    }
  }
}

function pebble(mesh, random, x, y, z, radius) {
  const { point, strip, indices } = mesh;
  const rotation = TAU * random(), squash = .58 + .35 * random();
  const tint = random() < .5 ? 0x9aa294 : 0xb4aa91;
  const top = point(x, y+radius*.63, z, tint);
  for (let i = 0; i < 7; i++) {
    const a = rotation + TAU * i / 7;
    const u = radius * Math.cos(a), v = radius * Math.sin(a) * squash;
    const k = point(x+u, y-radius*.53, z+v, 0x434f52);
    point(x+u*.82, y+radius*(.19 + random()*.23), z+v*.82, 0x79847e);
    const next = top + 1 + 2*((i+1)%7);
    strip(k, next);
    indices.push(top, next+1, k+1);
  }
}

// Local +Y is the water normal. Both prototypes share a one-metre leaf radius.
function lily(bloom) {
  const { point, indices, geometry } = batch();
  const center = point(0, .018, 0, 0x28794e);
  for (let i = 0; i <= 15; i++) {
    const a = i * (TAU-.38) / 15;
    const edge = point(Math.cos(a), .035 + .035*Math.sin(3*a), .9*Math.sin(a), i%3 ? 0x70ae48 : 0x86bb57);
    if (i) indices.push(center, edge, edge-1);
  }
  if (bloom) {
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4, u = Math.cos(a), v = Math.sin(a);
      const inner = i >= 8;
      const r = inner ? .34 : .65, h = inner ? .72 : .47;
      const root = point(0, .09, 0, 0xffba56);
      const left = point(u*r*.6-v*.16, h*.54, v*r*.6+u*.16, 0xff5590);
      const right = point(u*r*.6+v*.16, h*.54, v*r*.6-u*.16, 0xff84ae);
      const tip = point(u*r, h, v*r, 0xfff7eb);
      indices.push(root,left,right, right,left,tip);
    }
  }
  return geometry();
}

function fireflies(positions) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { clock: skyClock, mood: { value: skyWeights } },
    vertexShader: `
      uniform float clock;
      uniform vec3 mood;
      varying float power;
      void main() {
        float seed = position.x*12.7 + position.z*7.1;
        float t = clock * (.74+.19*sin(seed)) + seed;
        vec3 p = position + vec3(.36*cos(t), .22*sin(t*1.3), .26*sin(t));
        vec4 mv = modelViewMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz);
        gl_PointSize = clamp(212./max(d,1.), 3., 36.);
        power = (mood.z+.32*mood.y) * (1.-smoothstep(18.,42.,d))
              * (.13+.87*pow(.5+.5*sin(t*2.6), 2.));
      }`,
    fragmentShader: `
      varying float power;
      void main() {
        float r = length(gl_PointCoord-.5)*2.;
        float glow = (1.-smoothstep(.055,.23,r)) + .35*max(0.,1.-r)*exp(-r*3.);
        gl_FragColor = vec4(1.45,1.25,.30,glow*power);
        #include <colorspace_fragment>
      }`
  });
  const lights = new THREE.Points(geometry, material);
  lights.name = 'River_Fireflies';
  lights.renderOrder = 4;
  return lights;
}

export function buildRiverbank(scene, ground, size, river, random) {
  const bank = batch(), sparks = [], pads = [];
  river.bankOccluders = [];
  const { positionAttr: water, colCount, rowCount, rowSpacing } = river;
  const vertex = i => new THREE.Vector3().fromBufferAttribute(water, i);
  for (const side of [-1, 1]) {
    for (let row = 1; row < rowCount-1; row += 2 + Math.floor(random()*3)) {
      const mid = row*colCount + (colCount-1)/2;
      const center = vertex(mid);
      if (Math.abs(center.x) > size/2 + 25) continue;
      const outward = vertex(mid+side).sub(center).normalize();
      const along = vertex(mid+colCount).sub(vertex(mid-colCount)).normalize();
      const at = (s, d) => center.clone().addScaledVector(along,s).addScaledVector(outward,d);
      // Find the actual bank on the rendered terrain, not the river reserve.
      let edge = 3;
      for (; edge < 5.4; edge += .1) {
        const p = at(0,edge);
        if (ground(p.x,p.z) > .05) break;
      }
      const rocky = random() < .38;
      const height = .68 + random()*.54;
      for (let i = 0; i < 10; i++) {
        const p = at((random()-.5)*2.6, edge + random()*.85-.24);
        const y = ground(p.x,p.z);
        if (y < -.33 || y > .65) continue;
        river.bankOccluders.push({x:p.x, z:p.z, radius:1.28, strength:.11});
        if (i < (rocky ? 8 : 2)) pebble(bank,random,p.x,y,p.z,.13+random()*(rocky ? .43 : .18));
        else plantReeds(bank,random,p.x,y-.09,p.z,height*(.68+.42*random()));
      }
      for (let i = 0; i < 5; i++) {
        const p = at(random()*4-2,edge + random()*2-1.5);
        sparks.push(p.x,.55+random()*1.05,p.z);
      }
      if (random() < .36) continue;
      // Vary the spacing without changing the random sequence of later banks.
      const count = 3 + row%3;
      for (let i = 0; i < count; i++) {
        const r = row + ((i-2)*.51 + .13*Math.sin(row*1.61+i*4))/rowSpacing;
        const c = (colCount-1)/2 + side*(i%2 ? .84 : 1.16) + (random()-.5)*.24;
        const u = r%1, v = c%1;
        const first = Math.floor(r)*colCount+Math.floor(c);
        // Match the exact a-b-d / b-e-d split of the moving water mesh.
        const reverse = u+v > 1;
        const a = reverse ? first+colCount+1 : first;
        const b = a + (reverse ? -colCount : colCount), d = a + (reverse ? -1 : 1);
        const s = reverse ? 1-u : u, t = reverse ? 1-v : v;
        const origin = vertex(a).multiplyScalar(1-s-t).addScaledVector(vertex(b),s).addScaledVector(vertex(d),t);
        if (ground(origin.x,origin.z) > -.42) continue;
        pads.push({ a,b,d,s,t,origin, radius: .16 + random()*.18, yaw: random()*TAU, bloom: i===2 || random()<.12 });
      }
    }
  }
  const material = () => stylizeMaterial(new THREE.MeshStandardMaterial({ vertexColors:true, side:THREE.DoubleSide }));
  const plants = new THREE.Mesh(bank.geometry(),material());
  plants.name = 'River_ReedsAndStones';
  plants.material.defines.RIVER_REEDS = 1;
  plants.receiveShadow = true;
  scene.add(plants);
  const lights = fireflies(sparks);
  scene.add(lights);
  const groups = [false,true].map(bloom => {
    const items = pads.filter(p => p.bloom === bloom);
    const mesh = new THREE.InstancedMesh(lily(bloom),material(),items.length);
    mesh.name = bloom ? 'River_WaterLilies' : 'River_LilyPads';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return { mesh,items };
  });
  const up = new THREE.Vector3(0,1,0), normal = new THREE.Vector3(), tangent = new THREE.Vector3();
  const dummy = new THREE.Object3D(), corner = new THREE.Vector3();
  return function updateBank() {
    lights.visible = skyWeights.y + skyWeights.z > .001;
    for (const { mesh,items } of groups) {
      for (let i=0; i<items.length; i++) {
        const {a,b,d,s,t,origin,radius,yaw} = items[i];
        const y = water.getY(a);
        origin.y = y + (water.getY(b)-y)*s + (water.getY(d)-y)*t;
        corner.fromBufferAttribute(water,a);
        normal.fromBufferAttribute(water,b).sub(corner);
        tangent.fromBufferAttribute(water,d).sub(corner);
        normal.cross(tangent).normalize();
        if (normal.y < 0) normal.negate();
        dummy.position.copy(origin);
        dummy.position.y += .021;
        dummy.quaternion.setFromUnitVectors(up,normal);
        dummy.rotateY(yaw);
        dummy.scale.setScalar(radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (!mesh.boundingSphere) {
        mesh.computeBoundingSphere();
        mesh.boundingSphere.radius += .6;
      }
    }
  };
}
