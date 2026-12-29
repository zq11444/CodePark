import { baseTerrainHeight, smoothstep, terrainMeshSampler, TERRAIN_HALF, WORLD_SIZE } from './terrain.js';

import { pavedDistance, roadbed } from './pass.js';
import { districtRoad, regionalHeight } from './regions.js';
import { trailLegOffset, innerBridgeGround } from './inner-bridges.js';

// Keep the original 3×3 centre in the Blender grid.
export const TILE = TERRAIN_HALF * 2 / 3;
export const EXTENT = Math.ceil((WORLD_SIZE / 2 - TERRAIN_HALF) / TILE) * TILE + TERRAIN_HALF;
const edgeOf = (x,z) => Math.max(Math.abs(x), Math.abs(z));
const mix = (a,b,t) => a + (b-a)*t;

// A rounded loop and a spur continuing north from the last cinema.
// East and west legs bend with trailLegOffset and cross the river on timber bridges.
export function trailDistance(x,z) {
  const dx = Math.abs(x + trailLegOffset(z)) - 115;
  const dz = Math.abs(z + 9*Math.sin(x*.036)) - 127;
  const loop = Math.hypot(Math.max(dx,0),Math.max(dz,0)) + Math.min(0,Math.max(dx,dz)) - 45;
  const spur = Math.hypot(x+74-8*(1-Math.cos(Math.max(0,z-93)*.058)), Math.max(0,86-z,z-178));
  const inner=Math.min(Math.abs(loop), spur, pavedDistance(x,z));
  return Math.max(Math.abs(x),Math.abs(z))>130 ? Math.min(inner,districtRoad(x,z)) : inner;
}

export function forestFloor(geometry, size, samples) {
  const half = size / 2;
  const inner = terrainMeshSampler(geometry, size);
  // Heights are shared by navigation, light beams, vegetation and both LODs.
  // Only scalar samples persist after a mesh is evicted (~4 MiB).
  const stride = 2*EXTENT+1;
  const heights = new Float32Array(stride*stride).fill(NaN);
  // Occlusion at the bases of static groves survives LOD changes.
  const shade = new Uint8Array(stride*stride);
  function shadeTree(x,z,r) {
    for(let j=Math.floor(z-r);j<=z+r;j++) for(let i=Math.floor(x-r);i<=x+r;i++) {
      if (edgeOf(i,j)>EXTENT) continue;
      const k=(j+EXTENT)*stride+i+EXTENT;
      const falloff=1-smoothstep(0,r,Math.hypot(i-x,j-z));
      shade[k]=Math.max(shade[k],Math.round(132*falloff));
    }
  }
  const lightAt=(x,z)=>1-shade[(z+EXTENT)*stride+x+EXTENT]/255;
  const clamp = x => Math.min(half,Math.max(-half,x));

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

  function vertex(x,z) {
    const edge = edgeOf(x,z);
    if (edge<=half) return inner(x,z);
    if (edge>EXTENT) return 0;
    const k = (z+EXTENT)*stride+x+EXTENT;
    if (!Number.isNaN(heights[k])) return heights[k];
    const d = bankDistance(x,z);
    const ripple = Math.sin(x*.056+z*.018) + .76*Math.cos(z*.071-x*.024);
    const upland = smoothstep(128,244,edge);
    const hill = 4.7 + ripple*2.1 + upland*(5 + 4*Math.sin(z*.032+x*.04))
      + .38*Math.sin(x*.14)*Math.cos(z*.12);
    const ridge = smoothstep(WORLD_SIZE/2-36,EXTENT,edge)*(14+3*ripple);
    const land = edge>200 ? regionalHeight(x,z,hill) : hill;
    const bed = -.95+1.25*smoothstep(3.1,5.15,d);
    const relief = innerBridgeGround(x,z,roadbed(x,z,mix(bed,land+ridge,smoothstep(5,48,d))));
    // Continue the authored hills at the current coordinates instead of extruding
    // the square edge. The sampled boundary still anchors roads and river banks.
    const seam = edge<half+48
      ? inner(clamp(x),clamp(z)) + baseTerrainHeight(x,z) - baseTerrainHeight(clamp(x),clamp(z))
      : 0;
    heights[k] = mix(seam,relief,smoothstep(0,3+45*smoothstep(5,14,d),edge-half));
    return heights[k];
  }

  function normalAt(x,z,out) {
    if (edgeOf(x,z)===half) {
      inner(x,z,out);
      return out;
    }
    return out.set(vertex(x-1,z)-vertex(x+1,z),2,vertex(x,z-1)-vertex(x,z+1)).normalize();
  }

  function heightAt(x,z,normal) {
    if (edgeOf(x,z)<=half) return inner(x,z,normal);
    const i=Math.floor(x), j=Math.floor(z), u=x-i, v=z-j;
    const b=vertex(i+1,j), c=vertex(i,j+1);
    const lower=u+v<=1, a=lower ? vertex(i,j) : vertex(i+1,j+1);
    if (normal) normal.set(lower?a-b:c-a,1,lower?a-c:b-a).normalize();
    return lower ? a*(1-u-v)+b*u+c*v : a*(u+v-1)+b*(1-v)+c*(1-u);
  }
  return {heightAt,bankDistance,normalAt,vertex,shadeTree,lightAt};
}
