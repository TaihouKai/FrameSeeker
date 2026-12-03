// The camera priors: how directors set each camera quantity, against how the search's own random cameras set it.
//
// One rule for every quantity the search varies (the camera's height, tilt, roll, which side of the face it sees,
// where the head sits against the way it faces): bin the quantity; count the directors' reference shots in each
// bin and the search sampler's valid random cameras on the same rebuilt scenes; score a bin by the ratio of the two
// frequencies (half a count added to each), square-rooted (the quantities are correlated with the other terms, and
// the raw ratios counted that twice), over the best bin. Piecewise linear between the bins' centres, flat beyond.
// A quantity can be split by another one (where the head sits, by how near profile the face is); a stratum is then
// a table of its own and the score is interpolated between strata the same way.
//
// So the search keeps to what directors usually do on every axis it moves along, and a rare choice (a camera on the
// ground, a tilted horizon, a back) is rare in its shots as in films; reaching for one on purpose is the intent
// layer's job. The counts are measured, not written: `npm run priors` (src/cli/priors.ts) writes priors.json from
// the annotated reference shots. A quantity the search varies with no table here is a bug (tests/priors.test.ts).
import table from './priors.json' with { type: 'json' };

/** The evaluation's measurements a prior can be over (Evaluation.info keys). */
export type Quantity = 'pitch' | 'roll' | 'camera_height' | 'face_angle' | 'lead' | 'lead_across';
/** The kind of shot a prior is left out of: a scale shot has its own height rule; an insert is judged on a part. */
export type Skip = 'scale' | 'insert';

export interface Stratum {
  /** the stratifying quantity's centre for this stratum (absent when the prior is not split) */
  at?: number;
  /** each bin's centre: the median of the random cameras' values in it */
  centres: number[];
  films: number[];
  random: number[];
}
export interface Prior {
  term: string;
  quantity: Quantity;
  /** bin edges, ascending; ±Infinity allowed at the ends */
  edges: number[];
  by?: { quantity: Quantity; edges: number[] };
  skip: Skip[];
  /** the shots and the random cameras the counts are over, and anything left out */
  note: string;
  strata: Stratum[];
}
export interface Priors { measured: string; priors: Prior[] }

export const PRIORS = table as Priors;

/** Raise one bin's share among the directors' shots `lift` times (the others shrink to keep the total). */
export interface Lift { quantity: Quantity; at: number; factor: number }

const binOf = (edges: number[], x: number) => {
  for (let i = 0; i < edges.length - 1; i++) if (x < edges[i + 1]) return i;
  return edges.length - 2;
};

/** Each bin's score in [0, 1]: √(films' frequency / random cameras' frequency), over the best bin. */
export function binScores(s: Stratum, lift?: { bin: number; factor: number }): number[] {
  let films = s.films;
  if (lift && lift.factor !== 1) {
    const n = films.reduce((a, b) => a + b, 0), raised = Math.min(films[lift.bin] * lift.factor, 0.99 * n);
    const k = (n - raised) / Math.max(1e-9, n - films[lift.bin]);
    films = films.map((f, i) => (i === lift.bin ? raised : f * k));
  }
  const n = films.reduce((a, b) => a + b, 0), m = s.random.reduce((a, b) => a + b, 0);
  const r = films.map((f, i) => Math.sqrt((f + 0.5) / ((s.random[i] / m) * n + 0.5)));
  const top = Math.max(...r);
  return r.map((x) => x / top);
}

function along(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
}

/** A prior's score for a camera's measurements; 1 when its quantity is not measured on this shot. */
export function priorScore(p: Prior, info: Record<string, number | undefined>, lift?: Lift): number {
  const x = info[p.quantity];
  if (x === undefined || Number.isNaN(x)) return 1;
  const l = lift && lift.quantity === p.quantity ? { bin: binOf(p.edges, lift.at), factor: lift.factor } : undefined;
  const per = p.strata.map((s) => along(s.centres, binScores(s, l), x));
  if (!p.by || per.length === 1) return per[0];
  const y = info[p.by.quantity];
  if (y === undefined) return Math.min(...per);
  return along(p.strata.map((s) => s.at!), per, y);
}

/** The priors' terms on a shot: each prior the shot's kind does not skip. */
export function priorTerms(priors: Priors, info: Record<string, number | undefined>, kind: { scale: boolean; insert: boolean }, lift?: Lift): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of priors.priors) {
    if ((kind.scale && p.skip.includes('scale')) || (kind.insert && p.skip.includes('insert'))) continue;
    out[p.term] = priorScore(p, info, lift);
  }
  return out;
}
