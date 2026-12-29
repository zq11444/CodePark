import * as THREE from 'three';
import { stylizeMaterial } from './stylize.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const PAL = {
  stone: [0x9b9686, 0xb4aa94, 0x87867c, 0xc3b69c, 0x777b76],
  wood: [0x765036, 0x94663f, 0x5c3d2b, 0xac7b4b],
  darkWood: 0x4b3326, iron: 0x333b3d, rope: 0xbba276,
  terra: [0xc85e38, 0xd97748, 0xa9462e, 0xe08b56], terraLight: 0xe89a66,
  cream: 0xf2e7cc, red: 0xc84735, green: 0x4f7d62, blue: 0x537d91,
  leaf: [0x4f7f38, 0x6b9a43, 0x355f35], bloom: [0xf4c44e, 0xe46b58, 0xf3e5cf, 0xb88ad9],
};

function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[(r() * arr.length) | 0];

// Small static mesh builder: every piece is baked into world space with vertex color.
class Batch {
  constructor() { this.pos = []; this.col = []; this.m = new THREE.Matrix4(); this.stack = []; this.v = new THREE.Vector3(); this.c = new THREE.Color(); }
  scope(x, y, z, ry, fn) {
    this.stack.push(this.m.clone());
    this.m.multiply(new THREE.Matrix4().makeRotationY(ry)).setPosition(x, y, z);
    fn(); this.m = this.stack.pop();
  }
  local(x, y, z, rx, ry, rz, fn) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    this.stack.push(this.m.clone()); this.m.multiply(m); fn(); this.m = this.stack.pop();
  }
  tri(a, b, c, color) {
    this.c.set(color);
    for (const p of [a, b, c]) {
      this.v.set(p[0], p[1], p[2]).applyMatrix4(this.m);
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  box(x, y, z, sx, sy, sz, color, rz = 0, rx = 0) {
    this.local(x, y, z, rx, 0, rz, () => {
      const x0 = -sx / 2, x1 = sx / 2, y0 = -sy / 2, y1 = sy / 2, z0 = -sz / 2, z1 = sz / 2;
      this.quad([x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],color);
      this.quad([x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],color);
      this.quad([x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],color);
      this.quad([x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],color);
      this.quad([x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0],color);
      this.quad([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],color);
    });
  }
  between(a, b, fn) {
    const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(dx/len,dy/len,dz/len));
    const e = new THREE.Euler().setFromQuaternion(q);
    this.local((a[0]+b[0])/2, (a[1]+b[1])/2, (a[2]+b[2])/2, e.x, e.y, e.z, () => fn(len));
  }
  beam(a, b, r, color, sides = 6, r2 = r) {
    this.between(a, b, len => this.cyl(0, -len/2, 0, len, r, r2, sides, color, false));
  }
  strut(a, b, sx, sy, color) {
    this.between(a, b, len => this.box(0, 0, 0, sx, len, sy, color));
  }
  cyl(x, y, z, h, r0, r1, sides, color, caps = false) {
    const ring = [];
    for (let i=0;i<=sides;i++) { const a = i/sides*TAU; ring.push([Math.cos(a), Math.sin(a)]); }
    for (let i=0;i<sides;i++) {
      const [c0,s0]=ring[i], [c1,s1]=ring[i+1], col = Array.isArray(color) ? color[i%color.length] : color;
      this.quad([x+c0*r0,y,z+s0*r0],[x+c0*r1,y+h,z+s0*r1],[x+c1*r1,y+h,z+s1*r1],[x+c1*r0,y,z+s1*r0],col);
      if (caps) {
        this.tri([x,y,z],[x+c0*r0,y,z+s0*r0],[x+c1*r0,y,z+s1*r0],col);
        this.tri([x,y+h,z],[x+c1*r1,y+h,z+s1*r1],[x+c0*r1,y+h,z+s0*r1],col);
      }
    }
  }
  ball(x, y, z, r, color, sy = 1) {
    const seg = 6, rows = [[-1,0],[0,1],[1,0]];
    const pt = (k, i) => { const a=i/seg*TAU, yy=rows[k][0], rr=rows[k][1]*r; return [x+Math.cos(a)*rr, y+yy*r*sy, z+Math.sin(a)*rr]; };
    for (let k=0;k<2;k++) for (let i=0;i<seg;i++) {
      if (!k) this.tri(pt(0,0),pt(1,i),pt(1,i+1),color);
      else this.tri(pt(k,i),pt(k+1,0),pt(k,i+1),color);
    }
  }
  finish(parent, material) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'VillageProps'; mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh); return mesh;
  }
}

// Closed wedge stones (outer/inner/top/end faces wound outward) over a mortar core.
function ringBlocks(b, r0, r1, y, h, n, colors, rand, phase = 0) {
  for (let i=0;i<n;i++) {
    const a0 = phase + i/n*TAU + .012, a1 = phase + (i+1)/n*TAU - .012, hh = h*(.92+rand()*.14);
    const p = (r,a,yy)=>[Math.cos(a)*r,yy,Math.sin(a)*r], col = colors[(i*3+Math.floor(rand()*3))%colors.length];
    const y0=y, y1=y+hh;
    b.quad(p(r1,a0,y0),p(r1,a0,y1),p(r1,a1,y1),p(r1,a1,y0),col);
    b.quad(p(r0,a1,y0),p(r0,a1,y1),p(r0,a0,y1),p(r0,a0,y0),col);
    b.quad(p(r0,a0,y1),p(r0,a1,y1),p(r1,a1,y1),p(r1,a0,y1),col);
    b.quad(p(r0,a0,y0),p(r0,a0,y1),p(r1,a0,y1),p(r1,a0,y0),col);
    b.quad(p(r0,a1,y0),p(r1,a1,y0),p(r1,a1,y1),p(r0,a1,y1),col);
  }
}

function pot(b, x, z, r, h, rand, flowers = true) {
  const col = pick(rand, PAL.terra);
  b.cyl(x, 0, z, h-.01, r*.68, r, 10, col, true);
  b.cyl(x, h-.06, z, .075, r*1.08, r*1.11, 10, PAL.terraLight, true);
  b.cyl(x, h+.012, z, .005, r*.91, r*.91, 10, 0x4b3628, true);
  for (let i=0;i<7;i++) {
    const a = i*2.399 + rand()*.3, reach = r*(.65+rand()*.35), rise = .21+rand()*.2;
    const sx = x+Math.cos(a)*r*.2, sz = z+Math.sin(a)*r*.2;
    const tx = x+Math.cos(a)*(r*.2+reach), tz = z+Math.sin(a)*(r*.2+reach), ty = h+rise;
    b.beam([sx,h,sz],[tx,ty,tz],.011,PAL.leaf[0],4);
    const mx = (sx+tx)*.5, mz = (sz+tz)*.5, my = h+rise*.52;
    b.quad([mx-Math.sin(a)*.03,my,mz+Math.cos(a)*.03],[mx+Math.sin(a)*.03,my,mz-Math.cos(a)*.03],
      [tx-Math.sin(a)*.022,ty-.02,tz+Math.cos(a)*.022],[tx+Math.sin(a)*.022,ty-.02,tz-Math.cos(a)*.022],PAL.leaf[i%3]);
    b.quad([sx,h+rise*.2,sz],[sx+Math.cos(a+1.3)*.08,h+rise*.55,sz+Math.sin(a+1.3)*.08],
      [sx+Math.cos(a+1.3)*.12,h+rise*.72,sz+Math.sin(a+1.3)*.12],[sx+Math.cos(a+1.3)*.04,h+rise*.45,sz+Math.sin(a+1.3)*.04],PAL.leaf[(i+1)%3]);
    if (flowers && i%2===0) {
      const bc = PAL.bloom[(i+(rand()*4|0))%4];
      b.ball(tx, ty+.02, tz, .05, bc, .7);
      b.ball(tx, ty+.05, tz, .022, 0xe59b2e, .6);
    }
  }
}

// Open slatted crate resting on a horizontal surface at y0.
function crate(b, cx, y0, cz, w, d, h, wood) {
  const dark = PAL.wood[2];
  for (let i=0;i<4;i++) b.box(cx-w/2+(i+.5)*(w/4), y0+.015, cz, w/4-.012, .03, d-.02, wood);
  for (const sx of [-1,1]) for (const sz of [-1,1])
    b.box(cx+sx*(w/2-.025), y0+h/2, cz+sz*(d/2-.025), .05, h, .05, dark);
  for (const yy of [y0+.055, y0+h-.042]) {
    const col = yy > y0+.1 ? wood : PAL.wood[0];
    for (const sz of [-1,1]) b.box(cx, yy, cz+sz*(d/2-.014), w, .05, .028, col);
    for (const sx of [-1,1]) b.box(cx+sx*(w/2-.014), yy, cz, .028, .05, d-.05, col);
  }
}

function build(b, p) {
  const r = rng(p.seed || 1);
  b.scope(p.x, p.y, p.z, p.yaw || 0, () => {
    if (p.kind === 'well') {
      b.cyl(0, .01, 0, .71, .84, .84, 16, 0x868277);
      b.cyl(0, .04, 0, .67, .605, .605, 16, 0x62645c);
      ringBlocks(b, .6, .88, 0, .36, 13, PAL.stone, r);
      ringBlocks(b, .61, .89, .36, .36, 12, PAL.stone, r, .13);
      ringBlocks(b, .56, .98, .71, .14, 12, PAL.stone, r, .04);
      // Sealed water surface plus restrained brush highlights.
      b.cyl(0, .38, 0, .04, .61, .61, 20, [0x244f58,0x2d646b,0x2a5e66], true);
      for (const [hx,hz,hw,hr] of [[-.26,.16,.3,.3],[.22,-.2,.26,-.25],[-.05,-.3,.2,.15],[.32,.14,.18,.4]]) {
        b.local(hx, .421, hz, 0, hr, 0, () => b.quad([-hw/2,0,-.012],[hw/2,0,-.012],[hw/2,0,.012],[-hw/2,0,.012],0x74b0ad));
      }
      // Posts, tie beams, sloped rafters and triangular braces meeting the roof underside.
      for (const x of [-.93, .93]) {
        b.box(x, 1.15, 0, .14, 2.3, .15, PAL.darkWood);
        b.box(x, 2.32, 0, .14, .11, 1.08, PAL.wood[0]);
        b.box(x, 2.61, 0, .09, .48, .09, PAL.darkWood);
        for (const s of [-1, 1]) {
          b.strut([x,2.87,0],[x,2.03,s*1.0],.1,.12,PAL.wood[0]);
          b.strut([x,1.8,0],[x,2.3,s*.5],.065,.065,PAL.wood[2]);
          b.box(x, 2.12, s*.62, .11, .09, .14, PAL.wood[1]);
        }
        b.strut([x,1.84,0],[x-Math.sign(x)*.34,2.27,0],.06,.06,PAL.darkWood);
      }
      b.box(0, 2.28, 0, 2.12, .11, .12, PAL.darkWood);
      b.box(0, 2.85, 0, 2.46, .1, .1, PAL.darkWood);
      for (const s of [-1, 1]) b.box(0, 2.33, s*.54, 2.1, .07, .07, PAL.wood[1]);
      // Windlass, rope wraps and hanging bucket connected by an arched bail.
      b.box(0, 1.44, 0, 2.12, .085, .085, PAL.wood[0]);
      b.local(0, 1.44, 0, 0, 0, Math.PI/2, () => {
        b.cyl(0, -.32, 0, .64, .13, .13, 10, PAL.wood[1]);
        for (let i=0;i<5;i++) b.cyl(0, -.14+i*.042, 0, .03, .134, .134, 10, PAL.rope);
      });
      b.beam([1.04,1.44,0],[1.04,1.2,.24],.025,PAL.iron,5);
      b.beam([.04,1.44,.1],[.04,1.17,.1],.015,PAL.rope,5);
      b.cyl(.04, .8, .1, .25, .14, .185, 10, [PAL.wood[0],PAL.wood[1],PAL.wood[3]]);
      b.cyl(.04, .8, .1, .018, .14, .14, 10, PAL.darkWood, true);
      b.cyl(.04, .93, .1, .03, .175, .18, 10, PAL.iron);
      b.cyl(.04, 1.04, .1, .02, .186, .19, 10, PAL.darkWood);
      b.cyl(.04, 1.045, .1, .005, .165, .165, 10, 0x3d2b20, true);
      b.beam([-.14,1.05,.1],[.04,1.17,.1],.011,PAL.iron,4);
      b.beam([.22,1.05,.1],[.04,1.17,.1],.011,PAL.iron,4);
      // Gabled terracotta roof: dark sheathing plus overlapping thick tile courses.
      const pitch = Math.atan2(.93, .98), yRoof = z => 2.95 - (Math.abs(z)/.98)*.93;
      for (const s of [-1, 1]) {
        if (s > 0) b.quad([-1.23,2.92,0],[-1.23,2.01,1.01],[1.23,2.01,1.01],[1.23,2.92,0],0x7e3322);
        else b.quad([-1.23,2.92,0],[1.23,2.92,0],[1.23,2.01,-1.01],[-1.23,2.01,-1.01],0x7e3322);
        for (let row=0;row<4;row++) {
          const z0 = row*.235, z1 = Math.min(1, (row+1)*.235+.035), zm = s*(z0+z1)/2;
          const len = Math.hypot(z1-z0, (yRoof(z0)-yRoof(z1))) + .025;
          for (let i=0;i<8;i++) {
            const col = PAL.terra[(i*2+row+(s>0?1:0))%4];
            b.box(-1.05+i*.3, yRoof(zm)+.032, zm, .286, .036, len, col, 0, s*pitch);
          }
        }
        b.box(0, 2.04, s*1.01, 2.46, .08, .07, PAL.darkWood);
      }
      b.beam([-1.24,2.955,0],[1.24,2.955,0],.064,PAL.terra[1],8);
    } else if (p.kind === 'market') {
      const stripe = r() < .5 ? PAL.red : PAL.green, wood = pick(r, PAL.wood);
      const yCan = z => 2.3 + .48*Math.cos(Math.min(1, Math.abs(z)/.79)*Math.PI/2);
      // Four corner posts reach the eave beams; curved rafters tie eaves to the ridge bar.
      for (const x of [-1.42,1.42]) for (const z of [-.74,.74]) {
        const h = 2.35;
        b.box(x,h/2,z,.085,h,.085,PAL.darkWood);
        b.strut([x,1.92,z],[x-Math.sign(x)*.32,2.33,z],.055,.055,PAL.wood[0]);
      }
      for (const s of [-1,1]) {
        b.box(0,2.35,s*.74,3.04,.09,.08,PAL.darkWood);
        for (const x of [-1.42,0,1.42]) for (const [za,zb] of [[0,.27],[.27,.54],[.54,.79]])
          b.strut([x,yCan(za)-.04,s*za],[x,yCan(zb)-.04,s*zb],.05,.05,PAL.wood[0]);
      }
      b.box(0,2.735,0,3.2,.06,.06,PAL.darkWood);
      b.box(0,.78,0,2.84,.08,1.12,wood);
      for (const x of [-1.25,1.25]) for (const z of [-.46,.46]) b.box(x,.38,z,.08,.76,.08,PAL.darkWood);
      for (const z of [-.53,.53]) b.box(0,.66,z,2.62,.18,.04,wood);
      // Curved striped canopy in slope strips with shaded eave courses and scalloped valances.
      const n = 12, w = 3.2/n, segs = 5;
      for (let i=0;i<n;i++) {
        const x0=-1.6+i*w, x1=x0+w-.002, base=i%2?PAL.cream:stripe;
        for (const s of [-1,1]) {
          for (let j=0;j<segs;j++) {
            const z0=s*(j/segs*.79), z1=s*((j+1)/segs*.79), y0=yCan(z0), y1=yCan(z1);
            const col = j===segs-1 && i%2 ? 0xe2d4b6 : base;
            if (s>0) b.quad([x0,y0,z0],[x0,y1,z1],[x1,y1,z1],[x1,y0,z0],col);
            else b.quad([x0,y0,z0],[x1,y0,z0],[x1,y1,z1],[x0,y1,z1],col);
          }
          const ze=s*.8, colV = i%2 ? 0xe2d4b6 : base;
          if (s>0) b.quad([x0,yCan(.79),ze],[x0+.02,2.08,ze],[x1-.02,2.08,ze],[x1,yCan(.79),ze],colV);
          else b.quad([x0,yCan(.79),ze],[x1,yCan(.79),ze],[x1-.02,2.08,ze],[x0+.02,2.08,ze],colV);
        }
        b.tri([x0+.02,2.08,.8],[(x0+x1)/2,2.01,.805],[x1-.02,2.08,.8],base);
        b.tri([x0+.02,2.08,-.8],[x1-.02,2.08,-.8],[(x0+x1)/2,2.01,-.805],base);
      }
      // Slatted crates of color-separated produce nestled inside the rims.
      const kinds = [[0xc93f32,0xd94f38,0xb7342b],[0xe58b2c,0xf09b36,0xd27622],[0x78a844,0x8fbd52,0x5f8f38]];
      for (let k=0;k<3;k++) {
        const cx=-.95+k*.95, cols=kinds[k], cr=.088;
        crate(b,cx,.82,.04,.78,.64,.25,PAL.wood[1]);
        for (let i=0;i<12;i++) {
          const fx=cx-.27+(i%4)*.18+(r()-.5)*.025, fz=-.14+Math.floor(i/4)*.16+(r()-.5)*.02;
          b.ball(fx,.82+.03+cr*.88,fz,cr*(.94+r()*.14),cols[i%3],.88);
        }
        for (let i=0;i<6;i++) {
          const fx=cx-.19+(i%3)*.19, fz=-.06+Math.floor(i/3)*.17;
          b.ball(fx,1.0,fz,cr*.96,cols[(i+1)%3],.9);
        }
      }
      // Small woven stave basket on the ground, clear of the table legs.
      b.cyl(.12,.01,.6,.26,.16,.205,12,[PAL.wood[1],PAL.wood[3],PAL.rope,PAL.wood[1]]);
      b.cyl(.12,.25,.6,.03,.215,.215,12,PAL.wood[2]);
      for (let i=0;i<5;i++) {
        const a=i*1.26;
        b.ball(.12+Math.cos(a)*.08,.27,.6+Math.sin(a)*.08,.072,i%2?0x8fbd52:0xe58b2c,.85);
      }
    } else if (p.kind === 'bench') {
      const wood = pick(r, PAL.wood);
      for (let i=0;i<3;i++) b.box(0,.46,-.24+i*.22,2.12,.06,.19,wood);
      for (let i=0;i<2;i++) b.box(0,.71+i*.19,-.34-i*.025,2.12,.15,.055,wood,0,-.12);
      for (const x of [-.88,.88]) {
        b.box(x,.23,.22,.075,.46,.075,PAL.iron);
        b.box(x,.36,-.3,.075,.72,.075,PAL.iron,0,-.12);
        b.beam([x,.67,.28],[x,.72,-.27],.032,PAL.iron,6);
        b.beam([x,.46,.24],[x,.67,.28],.026,PAL.iron,6);
        b.beam([x,.23,.25],[x,.23,-.31],.03,PAL.iron,6);
      }
      b.beam([-.9,.24,0],[.9,.24,0],.025,PAL.iron,5);
    } else if (p.kind === 'cart') {
      const wood = pick(r, PAL.wood);
      b.box(0,.56,-.06,1.32,.09,1.05,wood);
      for (const x of [-.65,.65]) {
        b.box(x,.78,-.06,.06,.42,1.08,wood);
        b.box(x,.66,-.06,.075,.06,1.1,PAL.darkWood);
      }
      for (const z of [-.58,.46]) b.box(0,.78,z,1.34,.4,.06,wood);
      // Grounded wheels (rim outer edge at y=0), axle and chassis joined to the bed.
      for (const x of [-.76,.76]) {
        const wheel = (a)=>[x,.464+Math.cos(a)*.428,-.02+Math.sin(a)*.428];
        for (let i=0;i<12;i++) {
          const a=i/12*TAU, c=(i+1)/12*TAU;
          b.beam(wheel(a),wheel(c),.04,PAL.darkWood,5);
          if (i%2===0) b.beam([x,.47,-.02],wheel(a),.018,PAL.wood[2],4);
        }
        b.beam([x-.055,.47,-.02],[x+.055,.47,-.02],.07,PAL.iron,8);
      }
      b.beam([-.8,.47,-.02],[.8,.47,-.02],.042,PAL.iron,6);
      for (const x of [-.44,.44]) {
        b.box(x,.49,.02,.085,.09,1.14,PAL.darkWood);
        b.strut([x,.49,.52],[x*.86,.65,.67],.05,.05,wood);
      }
      b.box(0,.49,-.02,1.5,.08,.08,PAL.darkWood);
      // Cargo bottoms rest on the bed (top y=.605) or sit inside the basket rim.
      b.cyl(.2,.605,.2,.32,.18,.23,10,[PAL.rope,PAL.wood[3]]);
      b.cyl(.2,.91,.2,.025,.24,.24,10,PAL.wood[2]);
      b.ball(.2,.9,.2,.19,PAL.cream,.78);
      b.ball(-.26,.785,-.14,.24,0xd8862f,.8);
      b.ball(.22,.775,-.22,.2,0xc86d2b,.85);
      b.ball(-.27,.73,.22,.17,0xb9a27b,.88);
    } else if (p.kind === 'laundry') {
      for (const x of [-1.55,1.55]) {
        b.box(x,1.07,0,.1,2.14,.1,PAL.wood[1]);
        b.beam([x,0,0],[x+(x<0?.18:-.18),.42,0],.03,PAL.darkWood,4);
      }
      const ropeY = x => 2.1 - .15*(1-(x/1.55)**2);
      for (let i=0;i<12;i++) {
        const x0=-1.55+i*(3.1/12), x1=x0+3.1/12;
        b.beam([x0,ropeY(x0),0],[x1,ropeY(x1),0],.013,PAL.rope,4);
      }
      // Garments billow toward +Z; per-cell stripes/borders and natural side folds.
      const cloth = (cx, w, len, colorFn, sleeves, skew) => {
        const cols = 8, rows = 12, pt = (i,j) => {
          const u = i/cols-.5, v = j/rows;
          const edgeFold = (i===0 || i===cols) ? -.035*Math.sin(v*Math.PI) : 0;
          const wave = Math.sin(u*8+skew)*.03 + Math.sin(v*Math.PI)*(.14+skew*.03) + edgeFold;
          const hem = j===rows ? Math.sin(u*12+skew)*.04 : 0;
          return [cx+u*w*(1+v*.1)+skew*.03*v, ropeY(cx)-v*len+hem, wave];
        };
        for (let j=0;j<rows;j++) for (let i=0;i<cols;i++)
          b.quad(pt(i,j),pt(i,j+1),pt(i+1,j+1),pt(i+1,j),colorFn(i,j));
        if (sleeves) for (const s of [-1,1]) {
          const a=[cx+s*w*.47,ropeY(cx)-.05,.02], bpt=[cx+s*w*.47,ropeY(cx)-.36,.06];
          const c=[cx+s*(w*.5+.24),ropeY(cx)-.42,.14], d=[cx+s*(w*.5+.25),ropeY(cx)-.12,.11];
          if (s>0) b.quad(a,bpt,c,d,PAL.cream); else b.quad(a,d,c,bpt,PAL.cream);
        }
        for (const s of [-1,1]) b.box(cx+s*w*.38,ropeY(cx)-.01,.015,.035,.12,.04,PAL.wood[3],s*.12);
      };
      cloth(-.92,.62,.92,(i,j)=>j%3===1?0xd8d2c2:PAL.cream,true,.4);
      cloth(.02,.64,.76,(i,j)=>j===3||j===4?0x7d95a8:0xe9efe9,false,1.7);
      cloth(.9,.58,1.02,(i,j)=>j===1||j===10?0xe9cfa9:0xbc4b36,false,2.6);
    } else if (p.kind === 'pots') {
      pot(b,-.29,.07,.19,.33,r); pot(b,.05,-.05,.23,.45,r);
      pot(b,.32,.09,.16,.28,r); pot(b,-.03,.17,.14,.23,r,false);
      pot(b,-.34,-.13,.13,.21,r); pot(b,.25,-.17,.13,.24,r,false);
    } else if (p.kind === 'mailbox') {
      b.box(0,.52,-.04,.085,1.04,.085,PAL.darkWood);
      b.box(0,.22,-.04,.14,.44,.14,PAL.stone[0]);
      b.box(0,.94,.02,.32,.06,.4,PAL.wood[1]);
      b.box(0,1.1,0,.36,.28,.46,PAL.red);
      const seg=8;
      for (let i=0;i<seg;i++) {
        const a0=i/seg*Math.PI, a1=(i+1)/seg*Math.PI;
        const p0=[Math.cos(a0)*.18,1.24+Math.sin(a0)*.18], p1=[Math.cos(a1)*.18,1.24+Math.sin(a1)*.18];
        b.quad([p0[0],p0[1],-.23],[p1[0],p1[1],-.23],[p1[0],p1[1],.23],[p0[0],p0[1],.23],PAL.red);
        b.tri([0,1.24,-.231],[p1[0],p1[1],-.231],[p0[0],p0[1],-.231],PAL.red);
        b.tri([0,1.24,.231],[p0[0],p0[1],.231],[p1[0],p1[1],.231],0xb83b2e);
      }
      b.box(0,1.17,.236,.24,.025,.012,PAL.darkWood);
      b.box(0,1.02,.238,.3,.018,.012,0x8f2c23);
      b.box(.205,1.29,.05,.03,.32,.045,0xe8b83f);
      b.box(.21,1.43,.09,.035,.1,.16,PAL.red);
      b.ball(.2,1.13,.05,.028,PAL.iron,.8);
    }
  });
}

export function addVillageProps(town, props, driver) {
  if (!town || !Array.isArray(props) || !props.length) return;
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .93, metalness: 0, side: THREE.DoubleSide,
  });
  stylizeMaterial(material);
  material.defines = material.defines || {};
  material.defines.GARAGE_SIGHTLINE = 1;
  material.userData.driverFocus = driver;
  const batch = new Batch();
  for (const p of props) build(batch, p);
  batch.finish(town, material);
}
