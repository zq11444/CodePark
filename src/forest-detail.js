import { PLAY_LIMIT } from './terrain.js';

// Distances are from the car, matching uTreeFocus. Instance streaming must
// finish before the shader begins to expand any geometry.
const stride = .65;
export function forestDetailRange(coarse) {
  const inner = coarse ? 5 : 6;
  const outer = coarse ? 15 : 18;
  const load = outer + stride + .1;
  return { inner, outer, load, unload: load + 1, limit: PLAY_LIMIT + load };
}

// Repack a variant only if its detail set changes. Far crowns never leave
// their static instance buffer, even for a teleport or a dense corner.
export function detailUpdater(groups, range, repack) {
  let lastX = Infinity, lastZ = Infinity;
  return ({x,z}) => {
    if (Math.abs(x-lastX) + Math.abs(z-lastZ) < stride) return;
    lastX = x;
    lastZ = z;
    for (const group of groups) {
      let dirty = false;
      for (const tree of group.candidates) {
        const dx = x-tree.x, dz = z-tree.z;
        const radius = tree.active ? range.unload : range.load;
        const active = dx*dx + dz*dz < radius*radius;
        if (tree.active !== active) dirty = true;
        tree.active = active;
      }
      if (dirty) repack(group);
    }
  };
}
