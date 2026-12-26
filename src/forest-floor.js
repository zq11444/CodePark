import { smoothstep, terrainMeshSampler } from './terrain.js';

// Extend the edge vertices of the playable square into a single forest floor.
// Keep the river corridor fine, then progressively coarsen the distant ridge.
export function forestFloor(geometry, size, samples, ridge) {
  const half = size / 2;
  const inner = terrainMeshSampler(geometry, size);
  const segments = Math.sqrt(geometry.attributes.position.count) - 1;
  const step = size / segments;
  const axis = Array.from({length: segments+1}, (_,i) => i*step-half);
  const outside = [];
  for (let x=half+step; x<=205; x+=x<98 ? step : x<144 ? 4.5 : 10) outside.push(x);
  const xs = [...outside.map(x=>-x).reverse(), ...axis, ...outside];
  const n = xs.length;
  const heights = new Float32Array(n*n);
  const ids = new Int32Array(n*n);
  const positions = [], colors = [], uvs = [], indices = [];

  // The visual river is monotone in X. Project onto its local segment rather
  // than using the distance to the last playable sample at both outlets.
  function bankDistance(x,z) {
    let lo=0, hi=samples.length-1;
    while (hi-lo>1) {
      const mid=(lo+hi)>>1;
      if (samples[mid].x<x) lo=mid;
      else hi=mid;
    }
    const a=samples[lo], b=samples[hi];
    const dx=b.x-a.x, dz=b.z-a.z;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)));
    return Math.hypot(x-a.x-t*dx,z-a.z-t*dz);
  }
  for (let j=0; j<n; j++) {
    const z=xs[j];
    for (let i=0; i<n; i++) {
      const x=xs[i], k=j*n+i;
      const edge=Math.max(Math.abs(x),Math.abs(z))-half;
      if (edge<0) continue;
      const radius=Math.hypot(x,z);
      const ripple=Math.sin(x*.15+z*.08)+.65*Math.cos(z*.23-x*.04);
      const shoulder=(3.2+1.24*ripple)*smoothstep(0,23,edge)*(1-smoothstep(122,158,radius));
      const hills=shoulder+ridge(radius,Math.atan2(z,x))-.04;
      const d=bankDistance(x,z);
      const channel=-.95+1.25*smoothstep(3.1,5.15,d);
      const valley=smoothstep(5,14,d);
      const relief=channel+(hills-channel)*valley;
      const seam=inner(Math.max(-half,Math.min(half,x)),Math.max(-half,Math.min(half,z)));
      const blend=smoothstep(0,3+12*valley,edge);
      const y=seam+(relief-seam)*blend;
      heights[k]=y;
      ids[k]=positions.length/3;
      positions.push(x,y,z);
      const shade=.74-(.49+.05*ripple)*smoothstep(0,8,edge);
      colors.push(shade*.86,shade,shade*.88);
      uvs.push(x/size+.5,z/size+.5);
    }
  }
  for (let j=0; j<n-1; j++) {
    for (let i=0; i<n-1; i++) {
      if (xs[i]>=-half && xs[i]<half && xs[j]>=-half && xs[j]<half) continue;
      const k=j*n+i;
      indices.push(ids[k],ids[k+n],ids[k+1],ids[k+1],ids[k+n],ids[k+n+1]);
    }
  }
  function cell(x) {
    let lo=0, hi=n-1;
    while (hi-lo>1) {
      const m=(lo+hi)>>1;
      if (xs[m]<=x) lo=m;
      else hi=m;
    }
    return lo;
  }
  // Use the same diagonal as the index buffer so roots sit on the mesh.
  function heightAt(x,z) {
    const edge=Math.max(Math.abs(x),Math.abs(z));
    if (edge<=half) return inner(x,z);
    if (edge>xs[n-1]) return -.04;
    const i=cell(x), j=cell(z), k=j*n+i;
    const u=(x-xs[i])/(xs[i+1]-xs[i]), v=(z-xs[j])/(xs[j+1]-xs[j]);
    const b=heights[k+1], c=heights[k+n];
    return u+v<=1 ? heights[k]*(1-u-v)+b*u+c*v
      : heights[k+n+1]*(u+v-1)+b*(1-v)+c*(1-u);
  }
  // The two meshes have separate indices along the same rim. Match their
  // smooth normals before sampling the grass roots on the playable side.
  function joinNormals(outer) {
    const inner = geometry.attributes.normal;
    function join(i,j) {
      const a=j*(segments+1)+i, b=ids[(j+outside.length)*n+i+outside.length];
      const x=inner.getX(a)+outer.getX(b);
      const y=inner.getY(a)+outer.getY(b);
      const z=inner.getZ(a)+outer.getZ(b);
      const scale=1/Math.hypot(x,y,z);
      inner.setXYZ(a,x*scale,y*scale,z*scale);
      outer.setXYZ(b,x*scale,y*scale,z*scale);
    }
    for (let i=0; i<segments; i++) {
      join(i,0);
      join(segments,i);
      join(segments-i,segments);
      join(0,segments-i);
    }
  }
  return {positions,colors,uvs,indices,heightAt,bankDistance,joinNormals};
}
