import * as THREE from 'three';
import { brushMap, cards, treeFocus } from './orchard.js';
import { stylizeMaterial } from './stylize.js';

const tau = Math.PI * 2;
const batches = [];
const stride = 4;
let lastX = Infinity, lastZ = Infinity;

// The forest beyond the boundary keeps its existing distant cards. Scatter
// the walkable side in loose groups with breaks between neighbouring clumps.
export function woodlandSites(trees, edge, heightAt, allowed, rand) {
  const shrubs = [], ferns = [], mushrooms = [];
  function place(list, x, z, scale) {
    const radius = scale * (list === shrubs ? 1.05 : .78);
    if (Math.max(Math.abs(x), Math.abs(z)) + radius > 89.5 || !allowed(x,z,radius)) return;
    const y = heightAt(x,z);
    if (!Number.isFinite(y)) return;
    list.push({ x, y, z, scale, yaw: rand()*tau, shade: rand() });
  }
  function clump(x,z,angle,reach,size) {
    const px = x + reach*Math.cos(angle), pz = z + reach*Math.sin(angle);
    place(shrubs, px,pz,size);
    const side = angle + (rand() < .5 ? -1.35 : 1.35);
    if (rand() < .68) place(shrubs, px+size*Math.cos(side),pz+size*Math.sin(side),size*.68);
    place(ferns, px-size*Math.cos(side),pz-size*Math.sin(side),.8+rand()*.55);
  }
  for (const t of trees) {
    const { x,z } = t;
    if (t.kind === 'rock') {
      // Keep the boulder's face readable, concentrate low plants at its toes.
      clump(x,z,.38+rand()*.48,2.65,1.05+rand()*.44);
      clump(x,z,2.75+rand()*.6,2.32,.85+rand()*.45);
      for (let j=0;j<5;j++) {
        const a = Math.PI + .22 + j*.63 + rand()*.26;
        const r = 1.42 + rand()*.63;
        place(ferns,x+r*Math.cos(a),z+r*Math.sin(a),.79+rand()*.63);
      }
    } else if (t.pivot) {
      const a = rand()*tau;
      clump(x,z,a,1.12*t.scale,.85+rand()*.57);
      if (rand()<.73) clump(x,z,a+2.27,1.73*t.scale,.68+rand()*.42);
      place(ferns,x+Math.sin(a)*.83,z-Math.cos(a)*.83,1.06+rand()*.49);
    }
  }
  for (const {x,z} of edge) {
    if (rand() < .35) continue;
    const a = Math.atan2(-z,-x) + (rand()-.5)*1.26;
    clump(x,z,a,2.05+rand()*1.55,.93+rand()*.65);
  }
  // Small colonies at the margins of a few fern beds, never out in open grass.
  for (const {x,z,yaw,shade} of ferns) {
    if (shade > .78) {
      place(mushrooms,x+.51*Math.cos(yaw),z+.51*Math.sin(yaw),.78+rand()*.45);
    }
  }
  return { shrubs, ferns, mushrooms };
}

export function shrubGeometry(coarse) {
  const brush = cards();
  // A few overlapping lobes, with a dark centre and lighter outward tips.
  const count = coarse ? 9 : 16;
  for (const [x,y,z,r] of [[0,.55,0,.59],[-.48,.34,.1,.42],[.41,.31,-.24,.46]]) {
    for (let i=0;i<count;i++) {
      const a = i*2.4 + x*3;
      const h = (i+.5)/count;
      const radial = Math.sqrt(1-h*h);
      const u = Math.cos(a)*radial, v = Math.sin(a)*radial;
      const size = r*(coarse ? 1.55 : 1.27)*(1.13-.34*h);
      brush.add([x+r*u*.79,y+r*(h-.34),z+r*v*.79],[u,h+.32,v],
        [.058+.25*h*h,.185+.38*h,.081+.029*h],size,size*.81,Math.sin(i*4)*.85);
    }
  }
  return brush.finish();
}

// Paired leaflets on curved stems. Each plant is a single indexed geometry.
function fernGeometry(coarse) {
  const pos=[], colors=[], indices=[];
  const count = coarse ? 4 : 6;
  for (let i=0;i<count;i++) {
    const a=i*2.4, u=Math.cos(a), v=Math.sin(a);
    const reach=.44+.36*(i/count), rise=.93-.39*(i/count);
    function point(t, side, bright) {
      const f = reach*t*t;
      const y = rise*(1.72*t-.80*t*t) - .16*t*t*t;
      pos.push(f*u-side*v,y+Math.abs(side)*.30,f*v+side*u);
      colors.push(.038+.30*bright*bright,.22+.40*bright,.078+.054*bright);
      return pos.length/3-1;
    }
    let last = point(0,-.014,0);
    point(0,.014,0);
    const pairs = coarse ? 4 : 6;
    for (let j=0;j<=pairs;j++) {
      const t=.29+.71*j/pairs;
      const mid=point(t,-.011,t);
      point(t,.011,t);
      indices.push(last,last+1,mid,last+1,mid+1,mid);
      if (j<pairs) {
        for (const sign of [-1,1]) {
          const tip=point(t+.13,sign*(.065+.088*Math.sin(t*3.8)),t+.14);
          const base=point(t+.105,0,t);
          if (sign>0) indices.push(mid+1,tip,base);
          else indices.push(mid,base,tip);
        }
      }
      last=mid;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

function mushroomGeometry(coarse) {
  const pos=[], colors=[], indices=[];
  const steps = coarse ? 6 : 9;
  // Separate the warm cap rim from the shadowed gills with a hard edge.
  for (const [x,z,s,tilt] of [[0,0,1,.13],[.27,.12,.76,-.21],[-.18,.24,.57,.23]]) {
    function rings(rows) {
      for (let j=0; j<rows.length; j++) {
        const [y,r,hex] = rows[j];
        const color = new THREE.Color(hex);
        const start = pos.length/3;
        for (let i=0; i<steps; i++) {
          const a=i*tau/steps, dx=r*Math.cos(a);
          pos.push(x+s*(dx+tilt*y),s*(y-tilt*dx),z+s*r*Math.sin(a));
          colors.push(color.r,color.g,color.b);
          if (!j) continue;
          const b=start+i, c=start+(i+1)%steps;
          indices.push(b-steps,b,c-steps);
          if (r>0) indices.push(c-steps,b,c);
        }
      }
    }
    rings([[0,.058,0x996546],[.43,.038,0xffe6af],[.42,.19,0xe4ac67]]);
    rings([[.42,.19,0xffb841],[.55,.135,0xf3762f],[.61,0,0xff9944]]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

function batch(scene, name, geometry, sites, range) {
  if (!sites.length) return;
  const brush = name === 'Shrubs';
  const mat = new THREE.MeshStandardMaterial({
    vertexColors:true, roughness:1,
    ...(brush ? {map:brushMap(false),alphaTest:.48} : {side:THREE.DoubleSide})
  });
  mat.defines.WOODLAND = 1;
  if (brush) mat.defines.LEAF_BRUSH = 1;
  if (name === 'Ferns') mat.defines.FERN = 1;
  stylizeMaterial(mat);
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = shader => {
    compile(shader);
    shader.uniforms.uTreeFocus = { value:treeFocus };
    shader.uniforms.uPlantRange = { value:range };
  };
  const mesh = new THREE.InstancedMesh(geometry,mat,sites.length);
  mesh.name = 'Woodland_' + name;
  mesh.receiveShadow = true;
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  sites.forEach(({ x,y,z,scale,yaw,shade },i) => {
    dummy.position.set(x,y-.047*scale,z);
    dummy.scale.setScalar(scale);
    dummy.rotation.y = yaw;
    dummy.updateMatrix();
    sites[i].matrix = dummy.matrix.clone();
    sites[i].tint = name === 'Mushrooms' ? new THREE.Color(1,.76+.24*shade,.79)
      : tint.setRGB(.38+.65*shade,.64+.32*shade,1.13-.57*shade).clone();
    mesh.setMatrixAt(i,sites[i].matrix);
    mesh.setColorAt(i,sites[i].tint);
  });
  mesh.computeBoundingSphere();
  mesh.boundingSphere.radius += 1.4;
  scene.add(mesh);
  batches.push({mesh,sites,reach:range.y+stride});
}

// Repack only when membership changes. The extra stride covers movement
// between checks, even if the camera jumps to a showcase or resets.
export function updateWoodland({x,z}) {
  if ((x-lastX)**2+(z-lastZ)**2 < stride*stride) return;
  lastX=x;
  lastZ=z;
  for (const {mesh,sites,reach} of batches) {
    let dirty = false;
    for (const site of sites) {
      const active = (site.x-x)**2+(site.z-z)**2 <= reach*reach;
      if (active !== site.active) dirty = true;
      site.active = active;
    }
    if (!dirty) continue;
    mesh.count = 0;
    for (const site of sites) {
      if (!site.active) continue;
      mesh.setMatrixAt(mesh.count,site.matrix);
      mesh.setColorAt(mesh.count++,site.tint);
    }
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }
}

export function addForestPlants(scene,ferns,mushrooms,coarse) {
  batch(scene,'Ferns',fernGeometry(coarse),ferns,new THREE.Vector2(34,54));
  batch(scene,'Mushrooms',mushroomGeometry(coarse),mushrooms,new THREE.Vector2(22,37));
}

export function buildWoodland(scene, trees, edge, heightAt, allowed, rand, coarse) {
  batches.length = 0;
  lastX = lastZ = Infinity;
  const {shrubs,ferns,mushrooms} = woodlandSites(trees,edge,heightAt,allowed,rand);
  batch(scene,'Shrubs',shrubGeometry(coarse),shrubs,new THREE.Vector2(65,92));
  addForestPlants(scene,ferns,mushrooms,coarse);
  return shrubs.map(({x,z,scale})=>({ x,z,radius:1.48*scale,strength:.36 }));
}
