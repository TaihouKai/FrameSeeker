import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cast, rayPrim, type Hit, type World } from '../src/shared/geom.ts';
import { realize, type Scene } from '../src/scene/index.ts';
import { norm, rng, type V3 } from '../src/shared/vec.ts';

/** Every prim tested in order: what cast must agree with. */
function castAll(w: World, o: V3, d: V3, maxT = Infinity, skip?: ReadonlySet<string>): Hit | null {
  let best: Hit | null = null;
  if (d[1] < -1e-6) {
    const t = (w.groundY - o[1]) / d[1];
    if (t > 1e-6 && t < maxT) best = { t, prim: null, normal: [0, 1, 0] };
  }
  for (const p of w.prims) {
    if (p.glass || (skip && skip.has(p.owner))) continue;
    const h = rayPrim(o, d, p);
    if (h && h.t < (best ? best.t : maxT)) best = { t: h.t, prim: p, normal: h.normal };
  }
  return best;
}

describe('ray casting', () => {
  it('GE1 the hierarchy finds the same first hit as testing every prim: the same distance, prim and normal', () => {
    for (const name of ['classroom-talk', 'beam-clash', 'lab-tanks', 'ward-pods']) {
      const w = realize(JSON.parse(readFileSync(`scenes/${name}.json`, 'utf8')) as Scene).world;
      expect(w.prims.length).toBeGreaterThan(16);
      const rand = rng(5);
      const skip = new Set([w.prims[0].owner]);
      for (let i = 0; i < 3000; i++) {
        const o: V3 = [(rand() - 0.5) * 30, rand() * 8, (rand() - 0.5) * 30];
        // some rays along the axes (a zero direction component), the rest anywhere
        const d: V3 = i % 10 === 0 ? [[1, 0, 0], [0, -1, 0], [0, 0, 1]][i % 3] as V3 : norm([rand() - 0.5, rand() - 0.6, rand() - 0.5]);
        const maxT = i % 3 === 0 ? 5 : Infinity, sk = i % 4 === 0 ? skip : undefined;
        const a = cast(w, o, d, maxT, sk), b = castAll(w, o, d, maxT, sk);
        expect(a?.t).toBe(b?.t);
        expect(a?.prim).toBe(b?.prim);
        expect(a?.normal).toEqual(b?.normal);
      }
    }
  });
});
