// The intent of a shot: what it must make the viewer understand, separate from how the frame is composed. A small
// structured vocabulary, so that an LLM can write it from a story and code can act on it deterministically.
//
// Each kind of thing to convey is written once, in KINDS: its arguments and what it means. Everything else about a
// kind is read from there: the type, the check of an LLM's answer, the label, what it needs in frame, the vocabulary
// the LLM is shown. How films convey it is in devices.ts, one entry per kind (the compiler holds the two to the same
// kinds). A new kind is a line in each.
import { BODY_PARTS, type BodyPart, type Scene } from '../scene/index.ts';

/**
 * What an argument names: a person (`actor`); people or things (`ids`); a person or thing (`id`), possibly absent
 * (`id?`) or what the panel says they look at (`id|gaze`); a part of the body (`part`: the shot becomes an insert of
 * it). The first argument, `who`, is whom the thing is about.
 */
export type Arg = 'actor' | 'ids' | 'id' | 'id?' | 'id|gaze' | 'part';

export const KINDS = {
  face: { args: { who: 'actor' }, means: 'the viewer must read their face (a reaction, an emotion)' },
  sees: { args: { who: 'actor', target: 'id|gaze' }, means: 'the viewer must see what they look at ("gaze": what the panel says they look at)' },
  power: { args: { who: 'actor', over: 'id?' }, means: 'they hold power (over someone)' },
  vulnerable: { args: { who: 'actor' }, means: 'they are small, weak, overwhelmed' },
  alone: { args: { who: 'actor' }, means: 'they are alone' },
  together: { args: { who: 'ids' }, means: 'these belong together in this moment (a relation, a confrontation)' },
  scale: { args: { who: 'actor', against: 'id' }, means: 'how small they are against something big' },
  detail: { args: { who: 'actor', part: 'part' }, means: 'an insert: the viewer must see this part of them up close (an injured foot, a hand holding something, the eyes); the panel shows the part, not the whole person' },
} as const satisfies Record<string, { args: { who: Arg } & Record<string, Arg>; means: string }>;

export type ConveyKind = keyof typeof KINDS;
type ArgsOf<K extends ConveyKind> = (typeof KINDS)[K]['args'];
type Value<A> = A extends 'ids' ? string[] : A extends 'part' ? BodyPart : string;
type Required<K extends ConveyKind> = { [A in keyof ArgsOf<K> as ArgsOf<K>[A] extends 'id?' ? never : A]: Value<ArgsOf<K>[A]> };
type Optional<K extends ConveyKind> = { [A in keyof ArgsOf<K> as ArgsOf<K>[A] extends 'id?' ? A : never]?: string };
/** One thing the viewer must understand from the shot. */
export type Convey = { [K in ConveyKind]: { what: K } & Required<K> & Optional<K> }[ConveyKind];
export type ConveyOf<K extends ConveyKind> = Extract<Convey, { what: K }>;

const argsOf = (c: Convey): [string, Arg][] => Object.entries(KINDS[c.what].args) as [string, Arg][];

/** A thing to convey as people read it, and as its preference is named: `sees(xue, ken)`, `detail(a, right_foot)`. */
export function label(c: Convey): string {
  const vals = argsOf(c).map(([k]) => (c as Record<string, unknown>)[k]).filter((v) => v !== undefined);
  return `${c.what}(${vals.map((v) => (Array.isArray(v) ? v.join(', ') : String(v))).join(', ')})`;
}

/** The ids a thing to convey needs in frame. */
export function involved(c: Convey): string[] {
  const out: string[] = [];
  for (const [k, a] of argsOf(c)) {
    const v = (c as Record<string, unknown>)[k];
    if (a === 'part' || v === undefined || v === 'gaze' && a === 'id|gaze') continue;
    out.push(...(Array.isArray(v) ? v.map(String) : [String(v)]));
  }
  return out;
}

/** The body part a thing to convey is about, if it has one (the shot is then an insert of it). */
export function partOf(c: Convey): BodyPart | undefined {
  const k = argsOf(c).find(([, a]) => a === 'part')?.[0];
  return k ? (c as Record<string, unknown>)[k] as BodyPart : undefined;
}

/** An LLM's thing to convey, if every argument names what the scene has (only the kind's own fields are kept). */
export function readConvey(raw: unknown, scene: Scene): Convey | null {
  const x = (raw ?? {}) as Record<string, unknown>;
  if (typeof x.what !== 'string' || !(x.what in KINDS)) return null;
  const ids = new Set([...scene.actors.map((a) => a.id), ...scene.structures.map((s) => s.id), ...scene.effects.map((e) => e.id)]);
  const actors = new Set(scene.actors.map((a) => a.id));
  const out: Record<string, unknown> = { what: x.what };
  for (const [k, a] of Object.entries(KINDS[x.what as ConveyKind].args) as [string, Arg][]) {
    const v = x[k];
    const ok = a === 'actor' ? actors.has(String(v))
      : a === 'ids' ? Array.isArray(v) && v.length > 0 && v.every((w) => ids.has(String(w)))
      : a === 'id' ? ids.has(String(v))
      : a === 'id?' ? v === undefined || v === null || ids.has(String(v))
      : a === 'id|gaze' ? v === 'gaze' || ids.has(String(v))
      : (BODY_PARTS as readonly string[]).includes(String(v));
    if (!ok) return null;
    if (v !== undefined && v !== null) out[k] = Array.isArray(v) ? v.map(String) : String(v);
  }
  return out as Convey;
}

/** The vocabulary as the storyboard's LLM is shown it: one line per kind. */
export function conveyVocabulary(): string {
  const shape: Record<Arg, string> = { actor: 'id', ids: '[id,id]', id: 'id', 'id?': 'id?', 'id|gaze': 'id or "gaze"', part: `"${BODY_PARTS.join('|')}"` };
  return (Object.entries(KINDS) as [ConveyKind, (typeof KINDS)[ConveyKind]][]).map(([what, k]) =>
    `{"what":"${what}",${Object.entries(k.args).map(([a, t]) => `"${a}":${shape[t as Arg]}`).join(',')}} ${k.means}`).join('\n');
}

export interface ShotIntent {
  /** the centre of attention: the id the viewer's eye goes to first */
  subject: string;
  /** what the viewer must understand, most important first */
  convey: Convey[];
  /** one sentence: what the shot is for (for people reading the plan) */
  why?: string;
  /**
   * the people who, at this instant, grieve, hold back what they feel, or walk away: films show such a person from
   * behind about twice as often as in everyday talk (still a minority; see BACK_LIFT in the camera's scorer)
   */
  withdrawn?: string[];
}
