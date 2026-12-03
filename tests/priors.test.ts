import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { binScores, PRIORS, priorScore, priorTerms, type Prior, type Quantity } from '../src/camera/priors.ts';
import { ROLL_MAX, sampler } from '../src/camera/search.ts';
import { context, evaluate } from '../src/camera/score.ts';
import { realize, type Scene } from '../src/scene/index.ts';
import { rng } from '../src/shared/vec.ts';

const prior = (term: string) => PRIORS.priors.find((p) => p.term === term) as Prior;

/**
 * Every field of a camera the search's sampler draws, and what judges each quantity it sets. A quantity with no
 * measured prior must say why here: a choice nothing judges drifts wherever the other terms push it (the roll did,
 * until it had a prior).
 */
const JUDGED: Record<string, Record<string, { prior: Quantity } | { by: string }>> = {
  pos: {
    height: { prior: 'camera_height' },
    'side (around the focus)': { prior: 'face_angle' },
    distance: { by: 'shot scale: Cutting 2015, frequencies from films (subject_size)' },
  },
  target: {
    'tilt (vertically)': { prior: 'pitch' },
    'across (where the head sits)': { prior: 'lead' },
  },
  roll: { roll: { prior: 'roll' } },
  focal: { 'focal length': { by: 'not measured: the focal length of every reference shot is assumed (35 mm), none recovered from vanishing points; foreshortening and subject size judge its effects' } },
  aspect: { aspect: { by: 'the aspect term (what is big, what crosses the frame)' } },
};

describe('camera priors: one rule for every quantity the search varies', () => {
  it('PR1 a bin as common among films as among random cameras scores as the best; a rarer one lower, in proportion √', () => {
    expect(binScores({ centres: [0, 1], films: [50, 50], random: [1000, 1000] })).toEqual([1, 1]);
    const [a, b] = binScores({ centres: [0, 1], films: [80, 20], random: [1000, 1000] });
    expect(a).toBe(1);
    expect(b).toBeCloseTo(Math.sqrt(20.5 / 50.5) / Math.sqrt(80.5 / 50.5), 9);
  });

  it('PR2 piecewise linear between bin centres, flat beyond; a quantity not measured on a shot scores 1', () => {
    const p: Prior = { term: 't', quantity: 'pitch', edges: [-90, 0, 90], skip: [], note: '', strata: [{ centres: [-10, 10], films: [10, 40], random: [100, 100] }] };
    const lo = binScores(p.strata[0])[0];
    expect(priorScore(p, { pitch: -50 })).toBeCloseTo(lo, 9);
    expect(priorScore(p, { pitch: 50 })).toBe(1);
    expect(priorScore(p, { pitch: 0 })).toBeCloseTo((lo + 1) / 2, 9);
    expect(priorScore(p, {})).toBe(1);
  });

  it('PR3 every quantity the sampler varies is judged: by a measured prior, or a stated reason', () => {
    const w = realize(JSON.parse(readFileSync('scenes/classroom-talk.json', 'utf8')) as Scene);
    const cam = sampler(context(w.solved, w.world), rng(1))();
    expect(Object.keys(cam).sort()).toEqual(Object.keys(JUDGED).sort());
    const quantities = new Set(PRIORS.priors.map((p) => p.quantity));
    for (const field of Object.values(JUDGED)) for (const [name, j] of Object.entries(field)) if ('prior' in j) expect(quantities, name).toContain(j.prior);
  });

  it('PR4 the measured tables are over bins the sampler reaches, and say what they were counted on', () => {
    for (const p of PRIORS.priors) {
      expect(p.note).toMatch(/reference shots against \d+ valid random cameras/);
      for (const s of p.strata) {
        expect(s.films.length).toBe(p.edges.length - 1);
        for (const r of s.random) expect(r).toBeGreaterThan(0);
      }
    }
    expect(prior('roll').edges[prior('roll').edges.length - 1]).toBeCloseTo(ROLL_MAX * 180 / Math.PI, 6);
  });

  it('PR5 films keep the horizon level: a rolled camera scores well below a level one', () => {
    expect(priorScore(prior('roll'), { roll: 0 })).toBe(1);
    expect(priorScore(prior('roll'), { roll: 10 })).toBeLessThan(0.5);
  });

  it('PR6 each shot gets the priors its kind takes: no height for a scale shot, only tilt and roll for an insert', () => {
    const info = { pitch: 0, roll: 0, camera_height: 1.2, face_angle: 10 };
    expect(Object.keys(priorTerms(PRIORS, info, { scale: true, insert: false }))).not.toContain('height');
    expect(Object.keys(priorTerms(PRIORS, info, { scale: false, insert: true })).sort()).toEqual(['roll', 'tilt']);
  });

  it('PR7 the scorer takes its priors from outside when given (validation leaves an episode out of them)', () => {
    const w = realize(JSON.parse(readFileSync('scenes/classroom-talk.json', 'utf8')) as Scene);
    const flat = { measured: 'none', priors: [] };
    const next = sampler(context(w.solved, w.world), rng(3));
    for (let i = 0; i < 200; i++) {
      const cam = next(), e = evaluate(context(w.solved, w.world, { priors: flat }), cam);
      if (!e.ok) continue;
      expect(e.terms.roll).toBeUndefined();
      expect(evaluate(context(w.solved, w.world), cam).terms.roll).toBeDefined();
      return;
    }
    throw new Error('no valid camera');
  });
});
