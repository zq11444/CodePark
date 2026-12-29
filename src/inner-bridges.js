import { smoothstep } from './terrain.js';

// Two drivable timber bridges replacing the inner-loop river fords at x≈±160.
// Each bridge crosses the river along world Z; cross-sections run along world X.
export const INNER_DECK_HALF_WIDTH = 3.3;
export const INNER_RAIL_OFFSET = 3.04;
export const INNER_BRIDGE_HALF_LENGTH = 10;
export const INNER_DECK_END_Y = 1.2;
export const INNER_DECK_RISE = 0.64;

// Shared analytic offset of trailDistance's east/west loop legs. Keeping the
// exact warp and sin/cos expression preserves the original loop and bends.
export function trailLegOffset(z) {
  const warp = smoothstep(0,60,Math.abs(z+78));
  return warp * (9*Math.sin(z*.038) + 5*Math.cos(z*.061));
}

// Centre x of the inner loop leg on side (-1 west, +1 east) at world z.
export function innerLegX(side, z) {
  return side*160 - trailLegOffset(z);
}

// Bridge cross-section centre world x at longitudinal offset t = worldZ - b.z.
export function bridgeX(b, t) {
  return innerLegX(b.side ?? Math.sign(b.x), b.z + t);
}

// Integer-metre knots of the gentle timber arch: 1.20 m at t=±10, ~1.84 m crown.
// Linear interpolation between integer knots keeps 0.5 m samples and wheels exact.
const DECK_KNOTS = (() => {
  const knots = new Float64Array(INNER_BRIDGE_HALF_LENGTH*2 + 1);
  for (let i = 0; i < knots.length; i++) {
    const t = i - INNER_BRIDGE_HALF_LENGTH;
    knots[i] = INNER_DECK_END_Y + INNER_DECK_RISE*Math.cos(t*Math.PI/20)**2;
  }
  return knots;
})();

export function deckY(t) {
  if (t <= -INNER_BRIDGE_HALF_LENGTH) return DECK_KNOTS[0];
  if (t >= INNER_BRIDGE_HALF_LENGTH) return DECK_KNOTS[DECK_KNOTS.length-1];
  const u = t + INNER_BRIDGE_HALF_LENGTH;
  const i = Math.floor(u), f = u - i;
  return DECK_KNOTS[i] + (DECK_KNOTS[i+1] - DECK_KNOTS[i])*f;
}

// Local approach embankment on the integer terrain grid. The river channel and
// inner banks keep their natural bed; both bridge heads meet the 1.20 m deck end
// flush without poking above deckY inside the span, then ease back to nature.
export function innerBridgeGround(x, z, natural) {
  for (let i = 0; i < INNER_BRIDGES.length; i++) {
    const b = INNER_BRIDGES[i], t = z - b.z, a = Math.abs(t);
    if (a >= 26) continue;
    const dx = Math.abs(x - bridgeX(b, t));
    if (dx >= 9.5) continue;
    const target = a < 10
      ? natural + (INNER_DECK_END_Y - natural)*smoothstep(6.5,9,a)
      : INNER_DECK_END_Y + (natural - INNER_DECK_END_Y)*smoothstep(11,26,a);
    const lateral = 1 - smoothstep(4.5,9.5,dx);
    return natural + (target - natural)*lateral;
  }
  return natural;
}

// b.x / b.z are the world centre of the span and the river centreline crossing.
// Fixed-point intersections of innerLegX with riverPlan.visualSamples.
export const INNER_BRIDGES = [
  { x: innerLegX(-1,-65.891258), z: -65.891258, side: -1 },
  { x: innerLegX(1,-71.147193), z: -71.147193, side: 1 },
];

const INNER_BRIDGE_Z_MIN = Math.min(...INNER_BRIDGES.map(b => b.z)) - INNER_BRIDGE_HALF_LENGTH - 1;
const INNER_BRIDGE_Z_MAX = Math.max(...INNER_BRIDGES.map(b => b.z)) + INNER_BRIDGE_HALF_LENGTH + 1;
const INNER_BRIDGE_X_PAD = INNER_DECK_HALF_WIDTH + INNER_BRIDGE_HALF_LENGTH;
const INNER_BRIDGE_X_MIN = Math.min(...INNER_BRIDGES.map(b => b.x)) - INNER_BRIDGE_X_PAD;
const INNER_BRIDGE_X_MAX = Math.max(...INNER_BRIDGES.map(b => b.x)) + INNER_BRIDGE_X_PAD;

// Shared full-deck footprint used by driveHeight and road surface queries.
// Returns the bridge descriptor while (x, z) is on timber, otherwise null.
export function innerBridgeDeckAt(x, z) {
  if (x <= INNER_BRIDGE_X_MIN || x >= INNER_BRIDGE_X_MAX || z <= INNER_BRIDGE_Z_MIN || z >= INNER_BRIDGE_Z_MAX) return null;
  for (let i = 0; i < INNER_BRIDGES.length; i++) {
    const b = INNER_BRIDGES[i], t = z - b.z;
    if (t >= -INNER_BRIDGE_HALF_LENGTH && t <= INNER_BRIDGE_HALF_LENGTH
      && Math.abs(x - bridgeX(b, t)) <= INNER_DECK_HALF_WIDTH + 1e-4) return b;
  }
  return null;
}
