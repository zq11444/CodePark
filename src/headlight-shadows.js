// Horizontal light-space fan. Each column tracks the steepest elevation
// encountered so far. R and G hold independent left and right sightlines.
// B and A hold continuous object coverage, independent of terrain slope.
export const COLUMNS = 96;
export const ROWS = 48;
const STEP = .5;
const FAN = 1;

export function createBeamShadows(THREE, height, trees, posts, blocks, nearby = () => trees) {
  const data = new Uint8Array(COLUMNS * ROWS * 4);
  const map = new THREE.DataTexture(data, COLUMNS, ROWS);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  const peaks = new Float32Array(COLUMNS);
  const ground = new Float32Array(COLUMNS * ROWS);
  let fx, fz;

  // Filter silhouettes in metres. Rounding even one side to a whole texel
  // makes every receiver farther down that ray flash when the car turns.
  function cast(light, obj, radius, channel, top = Infinity) {
    const dx = obj.x - light.x, dz = obj.z - light.z;
    const ahead = dx * fx + dz * fz, side = dx * fz - dz * fx;
    if (ahead <= 0 || ahead >= 22 || Math.abs(side) > ahead * FAN + 2 * radius + 1) return;
    const nearFade = Math.min(1, ahead / .35);
    const rise = top - light.y;
    const pitch = 2 * FAN * ahead / COLUMNS;
    const edge = .055 + pitch * 1.15;
    const extent = (radius + edge) * Math.SQRT2;
    const start = Math.max(0, Math.floor((side - extent) / pitch + COLUMNS / 2));
    const end = Math.min(COLUMNS, Math.ceil((side + extent) / pitch + COLUMNS / 2));
    const firstRow = Math.max(0, Math.floor(ahead / STEP));
    for (let i = start; i < end; i++) {
      const angle = ((i + .5) * 2 / COLUMNS - 1) * FAN;
      const distance = Math.abs(side - ahead * angle) / Math.sqrt(1 + angle * angle);
      // Integrate a soft footprint across both edges, including thin poles.
      const coverage = nearFade * Math.max(0, Math.min(1, radius / edge, (radius + edge - distance) / (2 * edge)));
      if (!coverage) continue;
      for (let j = firstRow; j < ROWS; j++) {
        const depth = (j + .5) * STEP;
        const behind = Math.max(0, Math.min(1, (depth - ahead) / .65));
        const cell = j * COLUMNS + i;
        // Compare the top to the ray from the bulb to the receiving slope.
        // Low objects cast a finite shadow that ends softly, even uphill.
        const clearance = rise - (ground[cell] - light.y) * (ahead / depth);
        const vertical = Math.max(0, Math.min(1, .5 + clearance / (.12 + .018 * ahead)));
        const index = 4 * cell + channel + 2;
        data[index] = Math.max(data[index], Math.round(255 * coverage * behind * vertical));
      }
    }
  }

  function trace(light, channel) {
    peaks.fill(-1);

    for (let j = 0; j < ROWS; j++) {
      const depth = (j + .5) * STEP;
      const x = light.x + depth * fx, z = light.z + depth * fz;
      for (let i = 0; i < COLUMNS; i++) {
        const index = j * COLUMNS + i;
        // Store before advancing so the surface cannot shadow itself.
        data[4 * index + channel] = Math.round(127.5 * (1 + Math.min(1, peaks[i])));
        const side = ((i + .5) * 2 / COLUMNS - 1) * depth * FAN;
        const y = height(x + side * fz, z - side * fx);
        ground[index] = y;
        peaks[i] = Math.max(peaks[i], (y - light.y) / depth);
      }
    }
    for (const t of nearby(light.x,light.z)) {
      if (t.kind === 'windmill') cast(light, t, t.radius, channel);
      else if (t.pivot || t.kind === 'grove') cast(light, t, t.radius * .72, channel);
      else if (t.kind === 'rock') cast(light, t, t.radius * .8, channel, height(t.x, t.z) + t.radius);
    }
    for (const p of posts) cast(light, p, .11, channel);
    for (const b of blocks) cast(light, b, Math.min(b.w, b.d) * .5, channel, b.maxY);
  }

  const previous = new Float64Array(8).fill(Infinity);
  let cached = new Float64Array(0);
  return function update(left, right, dir) {
    const inv = 1 / Math.hypot(dir.x, dir.z);
    fx = dir.x * inv;
    fz = dir.z * inv;
    let changed = cached.length !== blocks.length * 5;
    if (changed) cached = new Float64Array(blocks.length * 5);
    let i = 0;
    for (const b of blocks) {
      if (cached[i] !== b.x || cached[i+1] !== b.z || cached[i+2] !== b.maxY ||
          cached[i+3] !== b.w || cached[i+4] !== b.d) {
        cached[i] = b.x;
        cached[i+1] = b.z;
        cached[i+2] = b.maxY;
        cached[i+3] = b.w;
        cached[i+4] = b.d;
        changed = true;
      }
      i += 5;
    }
    // Skip both the height queries and the upload while parked.
    if (!changed &&
        Math.abs(previous[0]-left.x) + Math.abs(previous[1]-left.y) + Math.abs(previous[2]-left.z) +
        Math.abs(previous[3]-right.x) + Math.abs(previous[4]-right.y) + Math.abs(previous[5]-right.z) < .0001 &&
        Math.abs(previous[6]-fx) + Math.abs(previous[7]-fz) < .00001) return map;
    left.toArray(previous, 0);
    right.toArray(previous, 3);
    previous[6] = fx;
    previous[7] = fz;
    data.fill(0);
    trace(left, 0);
    trace(right, 1);
    map.needsUpdate = true;
    return map;
  };
}
