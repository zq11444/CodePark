import { PLAY_LIMIT } from './terrain.js';

// Distances are from the car, matching uTreeFocus. Instance streaming must
// finish before the shader begins to expand any geometry.
const stride = .65;
export function forestDetailRange(coarse) {
  const inner = coarse ? 32 : 44;
  const outer = coarse ? 49 : 65;
  const load = outer + stride + .1;
  return { inner, outer, load, unload: load + 1, limit: PLAY_LIMIT + load };
}

// Only inspect trees in the nine buckets adjacent to the driver. The
// previous active set is checked even when the car teleports across the map.
export function detailUpdater(groups,range,repack) {
  let lastX=Infinity,lastZ=Infinity;
  const cell=range.unload, bin=v=>Math.floor(v/cell);
  const index=groups.map(group=>{
    const buckets=new Map();
    for(const tree of group.candidates) {
      const key=bin(tree.x)+1024*bin(tree.z);
      if(!buckets.has(key)) buckets.set(key,[]);
      buckets.get(key).push(tree);
    }
    return {group,buckets,active:new Set()};
  });
  return ({x,z})=>{
    if (Math.abs(x-lastX)+Math.abs(z-lastZ)<stride) return;
    lastX=x;
    lastZ=z;
    const i=bin(x),j=bin(z);
    for (const {group,buckets,active} of index) {
      let dirty=false;
      for (const tree of active) {
        if ((x-tree.x)**2+(z-tree.z)**2>=range.unload**2) {
          active.delete(tree);
          tree.active=false;
          dirty=true;
        }
      }
      for(let a=i-1;a<=i+1;a++) for(let b=j-1;b<=j+1;b++) {
        const bucket=buckets.get(a+1024*b);
        if (!bucket) continue;
        for (const tree of bucket) {
          if (tree.active || (x-tree.x)**2+(z-tree.z)**2>=range.load**2) continue;
          active.add(tree);
          tree.active=true;
          dirty=true;
        }
      }
      if (dirty) repack(group,active);
    }
  };
}
