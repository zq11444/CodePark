// 矢量字形测试：直接从 statues.js 提取真实字形表与 Shape 构造函数，
// 验证 A-Z 全部生成可挤出的 Shape，且 N/R/A/D/V 使用真实斜线而非像素台阶。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, '..', 'statues.js'), 'utf8');

function extractBlock(startIdx) {
  let depth = 0, inStr = null, lineC = false, blockC = false;
  for (let i = startIdx; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (lineC) { if (c === '\n') lineC = false; continue; }
    if (blockC) { if (c === '*' && n === '/') { blockC = false; i++; } continue; }
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '/' && n === '/') { lineC = true; i++; continue; }
    if (c === '/' && n === '*') { blockC = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  throw new Error('Unbalanced braces');
}

function fn(name) {
  const m = new RegExp(`\\bfunction\\s+${name}\\s*\\(`).exec(src);
  if (!m) throw new Error(`missing function: ${name}`);
  const b = src.indexOf('{', m.index);
  return src.slice(m.index, b) + extractBlock(b);
}

const i0 = src.indexOf('export const VECTOR_GLYPHS = {');
const i1 = src.indexOf('\n// 折线加宽成闭合多边形', i0);
if (i0 < 0 || i1 < 0) throw new Error('missing VECTOR_GLYPHS');
const glyphConst = src.slice(i0, i1).replace('export const', 'const');

class FakeShape {
  constructor() { this.holes = []; this.pts = []; }
  moveTo(x, y) { this.pts.push([x, y]); }
  lineTo(x, y) { this.pts.push([x, y]); }
  absellipse(cx, cy, rx, ry) {
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      this.pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
  }
  closePath() {}
}

(0, eval)(
  `const THREE = { Shape: ${FakeShape.toString()}, Path: ${FakeShape.toString()} };\n` +
  'const STROKE = 1.85;\n' +
  glyphConst + '\n' +
  ['strokeShape', 'ringShape', 'glyphShapes', 'glyphHasInk'].map(fn).join('\n') + '\n' +
  'globalThis.__glyphApi = { VECTOR_GLYPHS, strokeShape, ringShape, glyphShapes, glyphHasInk };'
);
const api = globalThis.__glyphApi;

let pass = 0;
let fail = 0;
const lines = [];
function check(name, cond) {
  if (cond) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
}

const letters = Object.keys(api.VECTOR_GLYPHS).filter((c) => c !== ' ');
check('glyph table covers A-Z', letters.length === 26);

function hasTrueDiagonal(strokes) {
  for (const stroke of strokes || []) {
    for (let i = 1; i < stroke.length; i++) {
      const dx = stroke[i][0] - stroke[i - 1][0];
      const dy = stroke[i][1] - stroke[i - 1][1];
      if (Math.abs(dx) > 0.2 && Math.abs(dy) > 0.2) return true;
    }
  }
  return false;
}

for (const ch of letters) {
  const g = api.VECTOR_GLYPHS[ch];
  const shapes = api.glyphShapes(ch, 0.3);
  check(`${ch}: produces extrudable shape`, shapes.length >= 1 && shapes.every((s) => s.pts.length >= 3));
}
for (const ch of ['A', 'D', 'N', 'R', 'V', 'W', 'X', 'Y', 'Z']) {
  check(`${ch}: uses true vector diagonal (no pixel stairs)`,
    hasTrueDiagonal(api.VECTOR_GLYPHS[ch].strokes));
}
for (const ch of ['O', 'Q']) {
  const shapes = api.glyphShapes(ch, 1);
  check(`${ch}: ring has counter hole`, shapes.some((s) => s.holes.length === 1));
}
check('space is blank', !api.glyphHasInk(' '));
check('scale applied to vector coordinates',
  Math.abs(api.glyphShapes('L', 0.5)[0].pts[0][0] - api.glyphShapes('L', 1)[0].pts[0][0] * 0.5) < 1e-9);

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
const out = lines.concat(summary).join('\n') + '\n';
console.log(out);
if (fail > 0) process.exitCode = 1;
