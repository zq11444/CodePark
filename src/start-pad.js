import * as THREE from 'three';
import { smoothstep } from './terrain.js';

// Start at the road seam and follow each edge back to the common rear tip.
// The tangent at each end of the cubic matches the adjacent road or circle.
function outline(center, radius, exit, side) {
  const angle = 0.765;
  const arcSteps = 46, bendSteps = 22;
  const radial = a => new THREE.Vector2(side * Math.cos(a), Math.sin(a));
  const point = a => radial(a).multiplyScalar(radius).add(center);
  const normal = new THREE.Vector2(-exit.nx * side, -exit.nz * side);
  const seam = new THREE.Vector2(exit.sample.x, exit.sample.z)
    .addScaledVector(normal, exit.sample.halfWidth);
  const tangent = new THREE.Vector2(exit.nz, -exit.nx);
  const bend = new THREE.CubicBezierCurve(
    seam, seam.clone().addScaledVector(tangent, -1.1),
    point(angle).addScaledVector(new THREE.Vector2(-side * Math.sin(angle), Math.cos(angle)), 1.12),
    point(angle)
  );
  const path = [{ point: seam, normal }];
  for (let i = 1; i < bendSteps; i++) {
    const t = i / bendSteps;
    const d = bend.getTangent(t);
    path.push({ point: bend.getPoint(t), normal: new THREE.Vector2(-side * d.y, side * d.x) });
  }
  for (let i = 0; i <= arcSteps; i++) {
    const a = angle - (angle + Math.PI / 2) * i / arcSteps;
    path.push({ point: point(a), normal: radial(a) });
  }
  return path;
}

// Append to the indexed main road, reusing its first cross-section. The painted
// edge, asphalt and gravel are offsets of the same two curves.
export function appendStartPad({ positions, colors, indices }, { center, exit, radius, height, edgeLine, crown, lines }) {
  const origin = new THREE.Vector2(center.x, center.z);
  const right = outline(origin, radius, exit, 1);
  const left = outline(origin, radius, exit, -1);
  const last = right.length - 1;
  const asphalt = [0.069, 0.078, 0.089];
  const vertex = (p, y, color) => {
    colors.push(...color);
    return positions.push(p.x, y, p.y) / 3 - 1;
  };
  // The 9 columns are shoulder, grit, edge, lane, center, then mirrored.
  let previous = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  let paint;
  for (let i = 0; i <= last; i++) {
    const row = [];
    const stripe = [];
    const blend = smoothstep(1.6, 6.4, (right[i].point.y + left[i].point.y) / 2 - center.z);
    const roadY = col => height + (positions[col * 3 + 1] - height) * blend;
    for (const [edge, col, step] of [[right[i], 2, -1], [left[i], 6, 1]]) {
      const offset = d => edge.point.clone().addScaledVector(edge.normal, d);
      const linePoint = d => {
        const p = offset(-d);
        const half = exit.sample.halfWidth;
        return [p.x, roadY(col) + 0.009 + blend * crown(half - d, half), p.y];
      };
      stripe.push([linePoint(edgeLine.inset + edgeLine.width / 2), linePoint(edgeLine.inset - edgeLine.width / 2)]);
      if (i === 0) continue;
      if (i === last && step === 1) {
        // The two sides converge to the same three vertices at the back.
        row[6] = row[2]; row[7] = row[1]; row[8] = row[0];
        continue;
      }
      const grit = 0.23 + 0.04 * Math.sin(i * 2.12);
      const tint = 1 + 0.15 * Math.sin(i * 2.12);
      row[col + step] = vertex(offset(grit), roadY(col + step), [0.26 * tint, 0.19 * tint, 0.105 * tint]);
      row[col + 2 * step] = vertex(offset(exit.sample.shoulder + 0.025 * Math.cos(i * 0.61)),
        positions[(col + 2 * step) * 3 + 1], [0.135, 0.13, 0.048]);
    }
    if (paint) {
      const [[a, b], [c, d]] = stripe, [[e, f], [g, h]] = paint;
      lines.push(...b, ...a, ...f, ...a, ...e, ...f, ...c, ...d, ...g, ...d, ...h, ...g);
    }
    paint = stripe;
    if (i === 0) continue;
    for (const [j, t] of [0, 0.275, 0.5, 0.725, 1].entries()) {
      const col = j + 2;
      if (i === last && j > 0) {
        row[col] = row[2];
      } else {
        const p = right[i].point.clone().lerp(left[i].point, t);
        const color = asphalt.map((value, k) => value + blend * (colors[col * 3 + k] - value));
        row[col] = vertex(p, roadY(col), color);
      }
    }
    for (let j = 0; j < row.length - 1; j++) {
      const a = row[j], b = row[j + 1], c = previous[j], d = previous[j + 1];
      if (a !== b) indices.push(a, b, c);
      indices.push(b, d, c);
    }
    previous = row;
  }
}
