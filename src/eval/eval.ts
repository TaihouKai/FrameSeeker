// Evaluation A: does the scorer rank the camera a film crew chose above the cameras it could have
// chosen? For each rebuilt reference shot: the reference camera's score, its percentile among valid random cameras
// (the search's own prior, in the reference's format), and whether the search's top 3 contain a camera near it.
import { dist, norm, rng, sub } from '../shared/vec.ts';
import { frame, project, scorer, TERMS, type Cam, type Candidate, type Evaluation, type Objective, type Priors, type Term } from '../camera/index.ts';
import { realize } from '../scene/index.ts';
import { clear } from '../shared/geom.ts';
import { KP } from '../shared/skeleton.ts';
import { rebuild, REF_H, REF_W, type RefFrame } from './refs.ts';

export interface RefResult {
  id: string;
  estimated: string[];
  /** false when the rebuild contradicts the frame (the focus's head hidden): counted apart from the scorer's results */
  rebuild_ok: boolean;
  /** pixels: the rebuilt scene seen by the reference camera against the annotation */
  reprojection_px: number;
  camera: { height: number; pitch_deg: number; focal: number };
  ref: Evaluation;
  /** fraction of valid random cameras scoring below the reference */
  percentile: number;
  valid: number;
  /** the search's top 3: how close each is to the reference (view angle, distance ratio) */
  top: { total: number; angle: number; distance_ratio: number }[];
  near_in_top3: boolean;
  /** per term: the reference's value and the mean over the best 10% of random cameras */
  terms: Partial<Record<Term, { ref: number; top10: number }>>;
  /** what carries the signal: the reference's percentile by part of the score, among part of the random cameras */
  ablation: Record<Pool, Record<Part, number>>;
}

/** The camera priors (measured against the search's own random cameras) and the three of them a camera rig sets alone. */
const PRIORS: Term[] = ['face', 'tilt', 'roll', 'height', 'lead_room'], RIG: Term[] = ['height', 'tilt', 'roll'];
const mean = (e: Evaluation, keep: (t: Term) => boolean) => {
  let s = 0, n = 0;
  for (const t of TERMS) if (keep(t) && e.terms[t] !== undefined) { s += Math.log(Math.max(0.02, e.terms[t]!)); n++; }
  return n ? Math.exp(s / n) : 0;
};
/** Parts of the score (an unweighted geometric mean of the terms kept): is the ranking the priors' doing? */
export const PARTS = {
  full: (e: Evaluation) => e.total,
  rig_priors: (e: Evaluation) => mean(e, (t) => RIG.includes(t)),
  priors: (e: Evaluation) => mean(e, (t) => PRIORS.includes(t)),
  no_priors: (e: Evaluation) => mean(e, (t) => !PRIORS.includes(t)),
};
export type Part = keyof typeof PARTS;
/**
 * The random cameras the reference is ranked among: all valid ones; those a person could hold (REACH, metres above
 * the ground); those within SAME_HEIGHT of the reference's own height (so height decides nothing).
 */
export const POOLS = ['all', 'reach', 'same_height'] as const, REACH = [0.3, 2.5], SAME_HEIGHT = 0.3;
export type Pool = typeof POOLS[number];

/** Near the reference: looking the same way within 20° and at the focus from within ×2 the distance (the search's own "same shot"). */
export const NEAR_ANGLE = 20, NEAR_RATIO = 2;

/** objective: rank by the full scorer (default) or by the rule-of-thirds baseline, same constraints and cameras */
export function evalRef(r: RefFrame, opts: { n?: number; seed?: number; searchN?: number; objective?: Objective; priors?: Priors } = {}): RefResult {
  const b = rebuild(r);
  const w = realize(b.scene), { solved, world } = w, judge = scorer(w, opts.objective, [], { priors: opts.priors });
  const focus = solved.actors.get(b.scene.moment.focus)!;
  const ref = judge.evaluate(b.cam);
  // the rebuild must agree with the frame: the focus's head is seen there (it was annotated), so if the gray box hides
  // it from the reference camera the rebuild is wrong (people drawn thinner than the gray-box body), not the scorer
  const fr = frame(b.cam);
  const headPts = [focus.head, focus.points[KP.nose], focus.points[KP.rEye], focus.points[KP.lEye]];
  const hidden = headPts.filter((p) => !clear(world, b.cam.pos, p, new Set([focus.id]))).length;
  const rebuild_ok = hidden <= headPts.length / 2;
  // reprojection: crowns and feet of the rebuilt people against the annotation
  const f = fr;
  let se = 0, n = 0;
  for (const p of r.people) {
    const a = solved.actors.get(p.id)!;
    const crown = project(f, [a.head[0], a.head[1] + a.headR, a.head[2]]);
    if (crown) { se += (crown.u * REF_W - p.crown[0]) ** 2 + (crown.v * REF_H - p.crown[1]) ** 2; n++; }
    if (p.feet) {
      const ft = project(f, [(a.points[KP.rAnkle][0] + a.points[KP.lAnkle][0]) / 2, 0, (a.points[KP.rAnkle][2] + a.points[KP.lAnkle][2]) / 2]);
      if (ft) { se += (ft.u * REF_W - p.feet[0]) ** 2 + (ft.v * REF_H - p.feet[1]) ** 2; n++; }
    }
  }
  // random cameras in the reference's format
  const next = judge.random(rng(opts.seed ?? 7), ['wide']);
  const valid: Evaluation[] = [], heights = new Map<Evaluation, number>();
  for (let i = 0; i < (opts.n ?? 3000); i++) { const c = next(), e = judge.evaluate(c); if (e.ok) { valid.push(e); heights.set(e, c.pos[1] - world.groundY); } }
  const refH = b.cam.pos[1] - world.groundY;
  const pools: Record<Pool, Evaluation[]> = {
    all: valid,
    reach: valid.filter((e) => heights.get(e)! >= REACH[0] && heights.get(e)! <= REACH[1]),
    same_height: valid.filter((e) => Math.abs(heights.get(e)! - refH) <= SAME_HEIGHT),
  };
  const ablation = Object.fromEntries(POOLS.map((p) => [p, Object.fromEntries(Object.entries(PARTS).map(([k, f]) =>
    [k, ref.ok && pools[p].length ? pools[p].filter((e) => f(e) < f(ref)).length / pools[p].length : NaN]))])) as RefResult['ablation'];
  const below = valid.filter((e) => e.total < ref.total).length;
  valid.sort((x, y) => y.total - x.total);
  const best = valid.slice(0, Math.max(1, Math.ceil(valid.length / 10)));
  const terms: RefResult['terms'] = {};
  for (const t of TERMS) {
    const xs = best.map((e) => e.terms[t]).filter((x): x is number => x !== undefined);
    if (ref.terms[t] !== undefined || xs.length) terms[t] = { ref: ref.terms[t] ?? NaN, top10: xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN };
  }
  // the search's top 3
  const res = judge.search({ n: opts.searchN ?? 4000, seed: opts.seed ?? 1, k: 3, aspects: ['wide'] });
  const top = res.candidates.map((c) => closeness(c, b.cam, focus.head as [number, number, number]));
  return {
    id: r.id, estimated: b.estimated, rebuild_ok, reprojection_px: n ? Math.sqrt(se / n) : NaN,
    camera: { height: b.cam.pos[1], pitch_deg: Math.atan(b.cam.target[1] - b.cam.pos[1]) * 180 / Math.PI, focal: b.cam.focal },
    ref, percentile: valid.length ? below / valid.length : NaN, valid: valid.length,
    top, near_in_top3: top.some((t) => t.angle < NEAR_ANGLE && t.distance_ratio < NEAR_RATIO), terms, ablation,
  };
}

function closeness(c: Candidate, ref: Cam, focus: [number, number, number]) {
  const d1 = norm(sub(c.cam.target, c.cam.pos)), d2 = norm(sub(ref.target, ref.pos));
  const angle = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]))) * 180 / Math.PI;
  const r1 = dist(c.cam.pos, focus), r2 = dist(ref.pos, focus);
  return { total: +c.ev.total.toFixed(3), angle: +angle.toFixed(1), distance_ratio: +(Math.max(r1, r2) / Math.min(r1, r2)).toFixed(2) };
}
