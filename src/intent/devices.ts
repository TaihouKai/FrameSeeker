// Devices: the ways films convey each kind of intent, as preferences over what a camera shows (camera's View). One
// intent may be served by several devices (a gaze by an over-the-shoulder shot or a point-of-view shot); the
// preference is met when any of them is. Deterministic; each device names where it comes from.
//
// Sources: Mascelli, The Five C's of Cinematography (1965): camera angles (low angle for power, high angle for
// weakness), the close-up for reaction, point-of-view and over-the-shoulder shots; Arijon, Grammar of the Film
// Language (1976): the two-shot, the external reverse; Jhala & Young 2005 (low angle for dominance, close shot for
// an angry speaker); Cutting 2015 for shot scales (MS ≈ 2.1, LS ≈ 0.9 of the person's height over the frame's).
import { BACK_LIFT, INSERT_SIZE, type ActorView, type Preference, type ThingView, type View } from '../camera/index.ts';
import { KINDS, label, type ConveyKind, type ConveyOf, type ShotIntent } from './types.ts';

/** linear from 0 at a to 1 at b (either direction) */
const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));

/** A way films convey one kind of thing: its name, where it comes from, and how well a camera's view meets it. */
export interface Device<K extends ConveyKind = ConveyKind> { name: string; source: string; score(c: ConveyOf<K>, v: View): number }

const actor = (v: View, id: string): ActorView | undefined => v.actors.get(id);
const thing = (v: View, id: string): ThingView | undefined => v.things.get(id);
const seen = (t: ThingView | undefined, k = 0.6) => (t ? ramp(t.seen, 0.2, k) : 0);
/** a person counts as seen when their head is (the shot may be close) */
const head = (a: ActorView | undefined) => (a?.headSeen ? 1 : 0);
/** what someone looks at: an id, or what the scene says they look at */
const target = (v: View, who: string, id: string): { inFrame: number; seen: number } => {
  if (id === 'gaze') { const g = actor(v, who)?.gaze; return g ? { inFrame: +g.inFrame, seen: +g.seen } : { inFrame: 0, seen: 0 }; }
  const t = thing(v, id); return t ? { inFrame: t.inFrame, seen: t.seen } : { inFrame: 0, seen: 0 };
};

/** Each kind's devices; a thing to convey is met by its best one. */
export const DEVICES: { [K in ConveyKind]: Device<K>[] } = {
  face: [{
    name: 'face to the camera, medium shot or closer', source: 'Mascelli: the close-up for reaction',
    score: (c, v) => { const a = actor(v, c.who); return a ? head(a) * ramp(a.faceTo, 75, 30) * ramp(a.scale, 0.9, 2.1) : 0; },
  }],
  sees: [
    { name: 'the one who looks and what they look at, in one frame (over the shoulder, two-shot)', source: 'Mascelli: over-the-shoulder; Arijon: external reverse',
      score: (c, v) => { const a = actor(v, c.who), t = target(v, c.who, c.target); return a ? head(a) * ramp(t.seen, 0.1, 0.5) : 0; } },
    { name: 'point of view: the camera at their eyes, looking where they look', source: 'Mascelli: the point-of-view shot',
      score: (c, v) => { const a = actor(v, c.who), t = target(v, c.who, c.target); return a ? ramp(a.distance, 1.5, 0.6) * ramp(t.seen, 0.1, 0.5) : 0; } },
  ],
  power: [{
    name: 'low angle: the camera below their eyes, looking up', source: 'Mascelli: camera angles; Jhala & Young 2005',
    score: (c, v) => { const a = actor(v, c.who); return a ? head(a) * ramp(a.above, 0.1, -0.5) * ramp(v.pitchDeg, -2, 8) : 0; },
  }],
  vulnerable: [{
    name: 'high angle: the camera above them, looking down', source: 'Mascelli: camera angles',
    score: (c, v) => { const a = actor(v, c.who); return a ? head(a) * ramp(a.above, 0.3, 1.2) * ramp(v.pitchDeg, -5, -20) : 0; },
  }],
  alone: [{
    name: 'nobody else in frame, the person small in it', source: 'Mascelli: composition (space around a figure)',
    score: (c, v) => {
      const a = actor(v, c.who); if (!a) return 0;
      const others = [...v.actors.values()].filter((o) => o.id !== c.who).reduce((m, o) => Math.max(m, o.inFrame), 0);
      return head(a) * ramp(others, 0.4, 0) * ramp(a.scale, 1.6, 0.6);
    },
  }],
  together: [{
    name: 'all of them in one frame, at sizes alike (two-shot)', source: 'Arijon: the two-shot',
    score: (c, v) => {
      const as = c.who.map((id) => actor(v, id) ?? thing(v, id));
      if (as.some((a) => !a)) return 0;
      const sizes = as.map((a) => Math.max(1e-3, 'scale' in a! ? (a as ActorView).scale : a!.size));
      const isSeen = (a: ThingView) => ('headSeen' in a ? head(a as ActorView) : seen(a, 0.5));
      return Math.min(...as.map((a) => isSeen(a!))) * ramp(Math.max(...sizes) / Math.min(...sizes), 3, 1.5);
    },
  }],
  scale: [{
    name: 'what is big in frame, the person a fraction of it', source: 'Mascelli: size relations; FrameSeeker scale shot',
    score: (c, v) => { const a = actor(v, c.who), t = thing(v, c.against); return a && t ? head(a) * ramp(t.inFrame, 0.3, 0.7) * ramp(t.size / Math.max(1e-3, Math.min(1, a.scale)), 1.5, 4) : 0; },
  }],
  detail: [{
    name: 'insert: the part fills a good share of the frame', source: 'Katz, Film Directing Shot by Shot: the insert; Mascelli: the cut-in',
    score: (c, v) => { const t = thing(v, `${c.who}.${c.part}`); if (!t) return 0; const [a, b, , d] = INSERT_SIZE; return seen(t) * Math.min(ramp(t.size, a, b), ramp(t.size, 1.4 * d, d)); },
  }],
};

/**
 * How much each thing to convey weighs against the whole composition score (which counts 1). A first choice, not
 * measured: tune it in frameseeker.config.json ("intent"), as testing shows.
 */
export interface IntentWeights {
  /** each kind's weight */
  kinds: Record<ConveyKind, number>;
  /** the first (most important) thing to convey is weighed this many times more */
  first: number;
  /**
   * how much of the measured lift of backs (BACK_LIFT) a withdrawn subject gets: 1 the measured share, 0 none (the
   * face table as for anyone), in between a part of it (the lift is raised to this power)
   */
  back: number;
}
export const DEFAULT_WEIGHTS: IntentWeights = {
  kinds: Object.fromEntries(Object.keys(KINDS).map((k) => [k, 1])) as Record<ConveyKind, number>,
  first: 1.5,
  back: 1,
};

/** How many times as often the shot's subject may be seen from behind (1: the face table as it is). */
export function backLift(intent: ShotIntent, weights: Partial<IntentWeights> = {}): number {
  return intent.withdrawn?.includes(intent.subject) ? BACK_LIFT ** (weights.back ?? DEFAULT_WEIGHTS.back) : 1;
}

/** The intent as preferences for the camera search: one per thing to convey, met by its best device. */
export function preferences(intent: ShotIntent, weights: Partial<IntentWeights> = {}): Preference[] {
  const kinds = { ...DEFAULT_WEIGHTS.kinds, ...weights.kinds }, first = weights.first ?? DEFAULT_WEIGHTS.first;
  return intent.convey.map((c, i) => {
    const ds = DEVICES[c.what] as Device[];
    return { name: label(c), weight: (kinds[c.what] ?? 1) * (i === 0 ? first : 1), score: (v: View) => Math.max(...ds.map((d) => d.score(c as never, v))) };
  });
}
