// The gray-box world and its chosen cameras as one glTF 2.0 file: the 3D layout an artist opens in Blender (File >
// Import > glTF) to draw over, with each shot's camera in place. One mesh per thing (a person, a desk, the walls),
// people in the preview's colours, glass see-through; metres, Y up, as in the scene. Nothing here is rendered or
// scored: it is the same geometry the ray caster sees, as triangles.
import { add, cross, mul, norm, rotY, sub, type V3 } from '../shared/vec.ts';
import type { Prim, World } from '../shared/geom.ts';
import type { Solved } from '../scene/index.ts';
import { frame, type Cam } from './camera.ts';
import { ACTOR_COLOURS } from './render.ts';

interface Mesh { pos: number[]; idx: number[] }
const SEG = 16, RINGS = 8;

function box(m: Mesh, p: Extract<Prim, { kind: 'box' }>) {
  const o = m.pos.length / 3;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) m.pos.push(...add(p.c, rotY([sx * p.half[0], sy * p.half[1], sz * p.half[2]], p.yaw)));
  // corners are numbered x*4 + y*2 + z; each face counter-clockwise from outside
  for (const q of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) m.idx.push(o + q[0], o + q[1], o + q[2], o + q[0], o + q[2], o + q[3]);
}

/** A ring of SEG points of radius r around c, in the plane of u and v. */
function ring(m: Mesh, c: V3, u: V3, v: V3, r: number): number {
  const o = m.pos.length / 3;
  for (let i = 0; i < SEG; i++) { const a = 2 * Math.PI * i / SEG; m.pos.push(...add(c, add(mul(u, r * Math.cos(a)), mul(v, r * Math.sin(a))))); }
  return o;
}
const band = (m: Mesh, a: number, b: number) => { for (let i = 0; i < SEG; i++) { const j = (i + 1) % SEG; m.idx.push(a + i, a + j, b + j, a + i, b + j, b + i); } };
const fan = (m: Mesh, r: number, tip: V3, flip: boolean) => {
  const t = m.pos.length / 3; m.pos.push(...tip);
  for (let i = 0; i < SEG; i++) { const j = (i + 1) % SEG; m.idx.push(...(flip ? [t, r + j, r + i] : [t, r + i, r + j])); }
};

/** A capsule from a to b (round caps, or flat discs); a sphere is a capsule of no length. */
function capsule(m: Mesh, a: V3, b: V3, r: number, flat = false) {
  const d = sub(b, a), len = Math.hypot(...d), w: V3 = len > 1e-9 ? mul(d, 1 / len) : [0, 1, 0];
  const u = norm(cross(w, Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(w, u);
  const rings: number[] = [];
  if (!flat) for (let k = RINGS / 2 - 1; k >= 1; k--) { const t = Math.PI / 2 * k / (RINGS / 2); rings.push(ring(m, sub(a, mul(w, r * Math.sin(t))), u, v, r * Math.cos(t))); }
  rings.push(ring(m, a, u, v, r), ring(m, b, u, v, r));
  if (!flat) for (let k = 1; k < RINGS / 2; k++) { const t = Math.PI / 2 * k / (RINGS / 2); rings.push(ring(m, add(b, mul(w, r * Math.sin(t))), u, v, r * Math.cos(t))); }
  for (let i = 0; i + 1 < rings.length; i++) band(m, rings[i], rings[i + 1]);
  fan(m, rings[0], flat ? a : sub(a, mul(w, r)), true);
  fan(m, rings[rings.length - 1], flat ? b : add(b, mul(w, r)), false);
}

function quat(R: V3, U: V3, B: V3): [number, number, number, number] {
  // the rotation whose columns are R (x), U (y), B (z)
  const [m00, m10, m20] = R, [m01, m11, m21] = U, [m02, m12, m22] = B, t = m00 + m11 + m22;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}

/** The world and the named cameras as a self-contained .gltf (JSON, the buffer embedded). */
export function layout3d(s: Solved, w: World, cams: { name: string; cam: Cam }[]): string {
  const order = [s.scene.moment.focus, ...s.scene.actors.map((a) => a.id).filter((id) => id !== s.scene.moment.focus)];
  const owners = new Map<string, { prims: Prim[]; material: number }>();
  const materials: unknown[] = [], matOf = new Map<string, number>();
  const material = (key: string, rgb: number[], alpha = 1) => {
    if (!matOf.has(key)) {
      matOf.set(key, materials.length);
      materials.push({ name: key, pbrMetallicRoughness: { baseColorFactor: [...rgb.map((x) => +(x / 255).toFixed(3)), alpha], metallicFactor: 0, roughnessFactor: 1 }, ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}) });
    }
    return matOf.get(key)!;
  };
  for (const p of w.prims) {
    const name = p.role === 'dressing' && p.label ? `${p.owner}-${p.label}` : p.owner, key = name + (p.glass ? ' (glass)' : '');
    const mat = p.glass ? material('glass', [170, 210, 230], 0.25)
      : p.role === 'actor' ? material(p.owner, ACTOR_COLOURS[Math.max(0, order.indexOf(p.owner)) % ACTOR_COLOURS.length])
      : p.role === 'structure' ? material('structure', [200, 200, 200]) : material('set', [130, 130, 135]);
    if (!owners.has(key)) owners.set(key, { prims: [], material: mat });
    owners.get(key)!.prims.push(p);
  }
  const chunks: Buffer[] = [], views: unknown[] = [], accessors: unknown[] = [], meshes: unknown[] = [], nodes: unknown[] = [];
  let offset = 0;
  const push = (data: Buffer, target: number) => {
    const pad = (4 - data.length % 4) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target });
    chunks.push(data, Buffer.alloc(pad)); offset += data.length + pad;
    return views.length - 1;
  };
  for (const [name, o] of owners) {
    const m: Mesh = { pos: [], idx: [] };
    for (const p of o.prims) {
      if (p.kind === 'box') box(m, p);
      else if (p.kind === 'sphere') capsule(m, p.c, p.c, p.r);
      else capsule(m, p.a, p.b, p.r, p.flat);
    }
    const pos = new Float32Array(m.pos), idx = new Uint32Array(m.idx);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
    accessors.push({ bufferView: push(Buffer.from(pos.buffer), 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min: lo, max: hi });
    accessors.push({ bufferView: push(Buffer.from(idx.buffer), 34963), componentType: 5125, count: idx.length, type: 'SCALAR' });
    meshes.push({ name, primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1, material: o.material }] });
    nodes.push({ name, mesh: meshes.length - 1 });
  }
  const cameras = cams.map(({ name, cam }) => {
    const f = frame(cam);
    // a glTF camera looks along its −Z with +Y up
    nodes.push({ name, camera: nodes.length - meshes.length, translation: cam.pos, rotation: quat(f.R, f.U, mul(f.F, -1)).map((x) => +x.toFixed(6)) });
    return { name, type: 'perspective', perspective: { yfov: +(2 * Math.atan(1 / (2 * f.k))).toFixed(6), aspectRatio: +(1 / f.ar).toFixed(6), znear: 0.05, zfar: 1000 } };
  });
  const buffer = Buffer.concat(chunks);
  return JSON.stringify({
    asset: { version: '2.0', generator: 'FrameSeeker' },
    scene: 0, scenes: [{ name: 'layout', nodes: nodes.map((_, i) => i) }],
    nodes, meshes, materials, cameras, accessors, bufferViews: views,
    buffers: [{ byteLength: buffer.length, uri: 'data:application/octet-stream;base64,' + buffer.toString('base64') }],
  });
}
