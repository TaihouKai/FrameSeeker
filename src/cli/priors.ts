// npm run priors -- [eval/refs/<episode>.annot.json ...] [--fresh] [--exclude <episode>] [--out <file>]
// Measures the camera priors (src/camera/priors.ts) on the annotated reference shots: for each shot, the director's
// camera's quantities and those of the search sampler's valid random cameras on the same rebuilt scene. The counts of
// each episode are kept in out/priors/<episode>.json (an episode already counted is not counted again unless
// --fresh), so a long run can be done in parts; then every counted episode is summed into src/camera/priors.json.
// --exclude leaves an episode out of the sum (for leave-one-episode-out validation, with --out elsewhere).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rebuild, type RefFrame } from '../eval/index.ts';
import { realize } from '../scene/index.ts';
import { scorer, type Prior, type Priors, type Quantity, type Skip } from '../camera/index.ts';
import { rng } from '../shared/vec.ts';

/** What is measured: every camera quantity the search varies, binned. */
const SPEC: { term: string; quantity: Quantity; edges: number[]; by?: { quantity: Quantity; edges: number[] }; skip: Skip[] }[] = [
  { term: 'tilt', quantity: 'pitch', edges: [-90, -45, -20, -5, 5, 20, 30, 90], skip: [] },
  // the sampler rolls at most ROLL_MAX (15°): a director's steeper roll counts in the last bin
  { term: 'roll', quantity: 'roll', edges: [0, 3, 8, 15], skip: [] },
  { term: 'height', quantity: 'camera_height', edges: [0, 0.6, 1, 1.4, 1.8, 2.5, 4, Infinity], skip: ['scale', 'insert'] },
  { term: 'face', quantity: 'face_angle', edges: [0, 30, 60, 100, 140, 180], skip: ['insert'] },
  { term: 'lead_room', quantity: 'lead', edges: [-Infinity, 0, Infinity], by: { quantity: 'lead_across', edges: [0, 0.8, 1] }, skip: ['insert'] },
];
/**
 * The edges must stay within what the sampler reaches (a value beyond the last edge counts in the last bin): a bin
 * no random camera falls in has no ratio, and is an error here rather than a score.
 */
/** Random cameras per reference shot. */
const PER_SHOT = 1500;

/** Per prior, per stratum and bin: the films' count, the random cameras' count and the sum of their values. */
interface Counts { films: number[][]; random: number[][]; sum: number[][]; byFilms: number[]; byRandom: number[]; bySum: number[] }
interface EpisodeCounts { episode: string; shots: number; counts: Record<string, Counts> }

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const flag = (name: string) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const fresh = flag('fresh'), exclude = opt('exclude'), out = opt('out') ?? 'src/camera/priors.json';
const DIR = 'out/priors';
mkdirSync(DIR, { recursive: true });

const binOf = (edges: number[], x: number) => {
  for (let i = 0; i < edges.length - 1; i++) if (x < edges[i + 1]) return i;
  return edges.length - 2;
};
const zeros = (a: number, b: number) => Array.from({ length: a }, () => new Array(b).fill(0));
const strata = (s: (typeof SPEC)[number]) => (s.by ? s.by.edges.length - 1 : 1);

function count(file: string): EpisodeCounts {
  const episode = file.replace(/^.*[\\/]/, '').replace('.annot.json', '');
  const counts: Record<string, Counts> = Object.fromEntries(SPEC.map((s) => {
    const k = strata(s), n = s.edges.length - 1;
    return [s.term, { films: zeros(k, n), random: zeros(k, n), sum: zeros(k, n), byFilms: new Array(k).fill(0), byRandom: new Array(k).fill(0), bySum: new Array(k).fill(0) }];
  }));
  let shots = 0;
  for (const r of JSON.parse(readFileSync(file, 'utf8')) as RefFrame[]) {
    const b = rebuild(r), w = realize(b.scene), judge = scorer(w);
    const e = judge.evaluate(b.cam);
    if (!e.ok) continue;
    shots++;
    const insert = !!b.scene.moment.part, scale = r.intent === 'scale';
    const next = judge.random(rng(7), ['wide']);
    const rnd = [];
    for (let i = 0; i < PER_SHOT; i++) { const x = judge.evaluate(next()); if (x.ok) rnd.push(x.info); }
    for (const s of SPEC) {
      if ((scale && s.skip.includes('scale')) || (insert && s.skip.includes('insert'))) continue;
      // a clamped value is not a measurement (a camera rebuilt under the ground is put at the lowest height)
      if (s.quantity === 'camera_height' && b.estimated.some((x) => x.startsWith('camera height'))) continue;
      const c = counts[s.term];
      const add = (info: Record<string, number>, films: boolean) => {
        const x = info[s.quantity], y = s.by ? info[s.by.quantity] : 0;
        if (x === undefined || y === undefined) return;
        const k = s.by ? binOf(s.by.edges, y) : 0, j = binOf(s.edges, x);
        if (films) { c.films[k][j]++; c.byFilms[k]++; }
        else { c.random[k][j]++; c.sum[k][j] += x; c.byRandom[k]++; c.bySum[k] += y; }
      };
      add(e.info, true);
      for (const info of rnd) add(info, false);
    }
  }
  return { episode, shots, counts };
}

const files = args.length ? args : readdirSync('eval/refs').filter((f) => f.endsWith('.annot.json')).map((f) => join('eval/refs', f));
for (const f of files) {
  const episode = f.replace(/^.*[\\/]/, '').replace('.annot.json', ''), path = join(DIR, episode + '.json');
  if (existsSync(path) && !fresh) continue;
  const t = performance.now();
  const c = count(f);
  writeFileSync(path, JSON.stringify(c));
  console.log(`${episode}: ${c.shots} shots, ${((performance.now() - t) / 1000).toFixed(0)} s`);
}

// the sum over every counted episode (but the excluded one)
const eps = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as EpisodeCounts)
  .filter((e) => e.episode !== exclude);
const priors: Prior[] = SPEC.map((s) => {
  const k = strata(s), n = s.edges.length - 1;
  const tot = { films: zeros(k, n), random: zeros(k, n), sum: zeros(k, n), byRandom: new Array(k).fill(0), bySum: new Array(k).fill(0) };
  for (const e of eps) {
    const c = e.counts[s.term];
    for (let a = 0; a < k; a++) {
      tot.byRandom[a] += c.byRandom[a]; tot.bySum[a] += c.bySum[a];
      for (let j = 0; j < n; j++) { tot.films[a][j] += c.films[a][j]; tot.random[a][j] += c.random[a][j]; tot.sum[a][j] += c.sum[a][j]; }
    }
  }
  const films = tot.films.flat().reduce((x, y) => x + y, 0), random = tot.random.flat().reduce((x, y) => x + y, 0);
  tot.random.forEach((r, a) => r.forEach((c, j) => { if (!c) throw new Error(`${s.term}: no random camera in bin ${j}${s.by ? ` of stratum ${a}` : ''} (${s.edges[j]}…${s.edges[j + 1]}): keep the edges within the sampler's range`); }));
  return {
    term: s.term, quantity: s.quantity, edges: s.edges, ...(s.by ? { by: s.by } : {}), skip: s.skip,
    note: `${films} reference shots against ${random} valid random cameras of the search's sampler on the same rebuilt scenes`,
    strata: tot.films.map((f, a) => ({
      ...(s.by ? { at: +(tot.bySum[a] / Math.max(1, tot.byRandom[a])).toFixed(4) } : {}),
      // a bin with no random camera: its edges' midpoint (or its finite edge)
      centres: f.map((_, j) => +(tot.random[a][j] ? tot.sum[a][j] / tot.random[a][j] : Number.isFinite(s.edges[j] + s.edges[j + 1]) ? (s.edges[j] + s.edges[j + 1]) / 2 : Number.isFinite(s.edges[j]) ? s.edges[j] : s.edges[j + 1]).toFixed(4)),
      films: f, random: tot.random[a],
    })),
  };
});
const result: Priors = { measured: `${eps.length} episodes, ${eps.reduce((a, e) => a + e.shots, 0)} reference shots${exclude ? ` (without ${exclude})` : ''}`, priors };
writeFileSync(out, JSON.stringify(result, (_, v) => (v === Infinity ? 1e9 : v === -Infinity ? -1e9 : v), 1) + '\n');
console.log(`${out}: ${result.measured}`);
for (const p of priors) for (const s of p.strata) console.log(`  ${p.term}${s.at !== undefined ? ` (${p.by!.quantity} ≈ ${s.at})` : ''}: films ${s.films.join(' ')} | random ${s.random.join(' ')}`);
