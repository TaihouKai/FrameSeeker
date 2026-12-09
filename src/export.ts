// A run written to disk in a fixed, versioned layout (docs/EXPORT.md): everything the pipeline knows about each shot
// before a picture is made, as PNGs and JSON any tool can read (the ComfyUI nodes in comfyui/ do). The layout:
//
//   frameseeker.json                      the manifest (EXPORT_FORMAT): input, notes, every panel and shot
//   scene.json, storyboard.json           the set and the strip, when the run started from a story
//   strip.png                             the panels' first shots side by side (several panels)
//   panel-<p>/shot-<s>/preview.png        gray-box view (people in colours)
//                      depth.png          depth, near = white
//                      lineart.png        white lines on black
//                      pose.png           OpenPose body-18 on black
//                      hint.png           a colour hint where effects are (only when one is in frame)
//                      mask/<region>.png  white where that region is visible (person, effect, structure, set part)
//                      image.png          the picture, only when a renderer ran
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RunResult, Storyboard } from './pipeline.ts';
import type { Scene } from './scene/index.ts';
import { hstack, toPng } from './shared/image.ts';
import { layout } from './camera/index.ts';

export const EXPORT_FORMAT = 'frameseeker-export/1';

/** What the manifest says about one region of a shot. */
export interface ExportRegion {
  id: string;
  kind: 'person' | 'line' | 'volume' | 'damage' | 'environment' | 'structure';
  /** see-through (a tank, a window): the region is where it is, in front of whatever is behind */
  glass?: boolean;
  /** the mask, relative to the shot's folder */
  mask: string;
  /** visible area as a fraction of the frame */
  area: number;
  /** [u0, v0, u1, v1], 0..1, origin at the top left */
  box: number[];
  centre: number[];
  /** the scene's own words for it (a person's look, outfit and expression at this panel; an effect's or a thing's prompt) */
  words: string[];
}
export interface ExportShot {
  name: string;
  /** the shot's folder, relative to the export */
  dir: string;
  width: number;
  height: number;
  /** files in the shot's folder (hint and image only when written) */
  files: { preview: string; depth: string; lineart: string; pose: string; hint?: string; image?: string };
  /** the score in [0, 1], its terms, and the intent's devices when the panel had an intent */
  total: number;
  terms: Record<string, number>;
  intent: Record<string, number> | null;
  /** position, target, roll (radians), focal length (mm, full-frame equivalent), aspect; metres, y up */
  camera: { pos: number[]; target: number[]; roll: number; focal: number; aspect: string };
  /** measurements: camera height, pitch, subject size, face angle, ... */
  info: Record<string, number>;
  focus: string;
  regions: ExportRegion[];
  /** each person as planned: OpenPose body-18 joints in 0..1 of the frame (null: hidden or out of frame), facing */
  people: { id: string; face_angle: number; joints: (number[] | null)[] }[];
  note?: string;
}
/** layout: the stage in 3D with each shot's camera (glTF 2.0), relative to the export */
export interface ExportPanel { panel: number; beat: unknown; intent: unknown; notes: string[]; layout?: string; shots: ExportShot[] }
export interface ExportManifest {
  format: typeof EXPORT_FORMAT;
  /** the FrameSeeker version that wrote it */
  version: string;
  input: string;
  story?: string;
  place?: string;
  time?: Scene['time'];
  notes: string[];
  staging: { winner: string; plans: { name: string; total: number; accepted: number; dropped: number; refused: number }[] } | null;
  /** US dollars spent on the LLM (0 offline) */
  usd: number;
  seconds: number;
  strip?: string;
  panels: ExportPanel[];
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const roundAll = (o: Record<string, number | undefined>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)).map(([k, v]) => [k, r3(v!)]));
/** a region id as a file name (ids are the scene's own: letters, digits, - and _; anything else becomes _) */
export const fileId = (id: string) => id.replace(/[^A-Za-z0-9_.-]/g, '_');

/** The scene's own words for each thing a region can be, at one panel. */
function wordsIn(scene: Scene): (id: string) => string[] {
  const m = new Map<string, string[]>();
  for (const a of scene.actors ?? []) m.set(a.id, [...(a.prompt?.look ?? []), ...(a.prompt?.outfit ?? []), ...(a.prompt?.expression ?? [])]);
  for (const s of scene.structures ?? []) m.set(s.id, [...(s.prompt ?? [])]);
  for (const e of scene.effects ?? []) m.set(e.id, [...(e.prompt ?? [])]);
  return (id) => m.get(id) ?? (id.startsWith('env-') ? [id.slice(4).replace(/[-_]/g, ' ')] : []);
}

/** Writes a run to `dir` (created) and returns its manifest. */
export function writeExport(r: RunResult, dir: string, meta: { version: string; input: string; story?: string; usd?: number; seconds?: number }): ExportManifest {
  mkdirSync(dir, { recursive: true });
  const panels: ExportPanel[] = r.panels.map((p, pi) => {
    const words = wordsIn(p.world.scene);
    const shots = p.shots.map((s, si): ExportShot => {
      const rel = `panel-${pi + 1}/shot-${si + 1}`, at = join(dir, rel);
      mkdirSync(join(at, 'mask'), { recursive: true });
      const m = s.maps;
      const files: ExportShot['files'] = { preview: 'preview.png', depth: 'depth.png', lineart: 'lineart.png', pose: 'pose.png' };
      writeFileSync(join(at, files.preview), toPng(m.preview));
      writeFileSync(join(at, files.depth), toPng(m.depth));
      writeFileSync(join(at, files.lineart), toPng(m.lineart));
      writeFileSync(join(at, files.pose), toPng(m.pose));
      if (m.hint) writeFileSync(join(at, files.hint = 'hint.png'), toPng(m.hint));
      if (s.image) writeFileSync(join(at, files.image = 'image.png'), toPng(s.image));
      const regions = m.regions.map((g): ExportRegion => {
        const mask = `mask/${fileId(g.id)}.png`;
        writeFileSync(join(at, mask), toPng(g.mask));
        return { id: g.id, kind: g.kind, ...(g.glass ? { glass: true } : {}), mask, area: r3(g.area), box: g.box.map(r3), centre: g.centre.map(r3), words: words(g.id) };
      });
      const c = s.shot.cam;
      return {
        name: `shot-${si + 1}`, dir: rel, width: m.depth.width, height: m.depth.height, files,
        total: r3(s.shot.total), terms: roundAll(s.shot.terms), intent: s.shot.prefs ? roundAll(s.shot.prefs) : null,
        camera: { pos: c.pos.map(r3), target: c.target.map(r3), roll: r3(c.roll), focal: c.focal, aspect: c.aspect },
        info: roundAll(s.shot.info), focus: p.world.scene.moment.focus, regions,
        people: m.people.map((x) => ({ id: x.id, face_angle: r3(x.faceAngle), joints: x.joints.map((j) => (j ? j.map(r3) : null)) })),
        ...(s.note ? { note: s.note } : {}),
      };
    });
    // the panel's stage in 3D with every shot's camera, for drawing over in a 3D tool
    const layout3d = p.shots.length ? `panel-${pi + 1}/layout.gltf` : undefined;
    if (layout3d) writeFileSync(join(dir, layout3d), layout(p.world, p.shots.map((s, si) => ({ name: `shot-${si + 1}`, cam: s.shot.cam }))));
    return { panel: pi + 1, beat: p.beat ?? null, intent: p.intent ?? null, notes: p.world.solved.notes, ...(layout3d ? { layout: layout3d } : {}), shots };
  });

  let strip: string | undefined;
  if (r.panels.length > 1) {
    const firsts = r.panels.map((p) => p.shots[0]?.maps.preview).filter((x) => !!x);
    if (firsts.length) writeFileSync(join(dir, strip = 'strip.png'), toPng(hstack(firsts, 480, 12)));
  }
  if (r.built) {
    const scene = r.built.winner.scene;
    writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene, null, 1));
    const board: Storyboard = { version: 1, story: meta.story, scene, panels: r.panels.map((p) => ({ ...(p.beat ? { beat: p.beat } : {}), ...(p.intent ? { intent: p.intent } : {}) })) };
    writeFileSync(join(dir, 'storyboard.json'), JSON.stringify(board, null, 1));
  }
  const first = r.panels[0]?.world.scene;
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT, version: meta.version, input: meta.input, ...(meta.story !== undefined ? { story: meta.story } : {}),
    place: first?.place?.description, time: first?.time, notes: r.notes,
    staging: r.built ? { winner: r.built.winner.name, plans: r.built.stagings.map((s) => ({ name: s.name, total: r3(s.rating.total), accepted: s.accepted.length, dropped: s.dropped.length, refused: s.refused.length })) } : null,
    usd: r3(meta.usd ?? 0), seconds: r3(meta.seconds ?? 0), ...(strip ? { strip } : {}), panels,
  };
  writeFileSync(join(dir, 'frameseeker.json'), JSON.stringify(manifest, null, 1));
  return manifest;
}
