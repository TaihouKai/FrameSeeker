// npm run frameseeker -- <story.txt | scene.json | storyboard.json> [options]   (the compiled binary: frameseeker ...)
// The whole pipeline. A .txt goes through all phases (phases 1–2 and the storyboard call an LLM, configured from the
// environment: see envChat). --panels N draws the story as N pictures, each one instant with its own intent (a
// strip); with one, the LLM writes the shot's intent unless --intent gives one or --no-intent skips it. A story's run
// saves storyboard.json (the set, each panel's beat and intent); given back, it replays the strip from phase 3, no
// LLM. A .json scene starts at phase 3 (one panel). The output is an export folder (src/export.ts, docs/EXPORT.md).
import { readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { runScene, runStoryboard, runText, type Storyboard } from '../pipeline.ts';
import { writeExport } from '../export.ts';
import { VERSION } from '../version.ts';
import { envChat, type Scene } from '../scene/index.ts';
import { GENERATORS } from '../generate/index.ts';
import type { ShotIntent } from '../intent/index.ts';
import { loadConfig } from './config.ts';

const USAGE = `frameseeker ${VERSION}: a story, a scene or a storyboard → cameras and the structure maps of each shot

usage: frameseeker <story.txt | scene.json | storyboard.json> [options]

  --out <dir>          the export folder (default out/run-<input name>)
  --k <n>              cameras kept per panel (default 3 for one panel, 1 for several)
  --seed <n>           the camera search's seed (default 1); the same input and seed give the same shots
  --n <n>              random cameras the search draws per panel (default 4000)
  --panels <n>         a story drawn as n pictures (default 1)
  --focus "<who>"      a story: whom the picture is about
  --people <file>      a story: [{ "name", "description" }] for the people in it
  --intent <file>      one panel: what the shot must make the viewer understand (examples in intents/)
  --no-intent          a story, one panel: no intent, composition alone
  --generator <name>   phase 6, a renderer (none built in)
  --version, --help

A story needs an OpenAI-compatible LLM, from the environment: FRAMESEEKER_LLM_URL, FRAMESEEKER_LLM_KEY,
FRAMESEEKER_LLM_MODEL (or VENICE_API_KEY). A scene or a storyboard runs offline.`;

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const fail = (msg: string): never => { console.error(msg); process.exit(2); };
if (flag('version')) { console.log(VERSION); process.exit(0); }
if (flag('help') || flag('h')) { console.log(USAGE); process.exit(0); }
const noIntent = flag('no-intent');
const focus = opt('focus'), peopleFile = opt('people'), kOpt = opt('k'), genName = opt('generator'), outOpt = opt('out'), intentFile = opt('intent');
const panels = Number(opt('panels') ?? 1), seedOpt = opt('seed'), nOpt = opt('n');
const num = (v: string | undefined, name: string) => v === undefined ? undefined : Number.isInteger(Number(v)) && Number(v) >= 1 ? Number(v) : fail(`--${name} must be a whole number ≥ 1`);
const k = num(kOpt, 'k'), seed = num(seedOpt, 'seed'), n = num(nOpt, 'n');
const file = args[0];
if (args.some((a) => a.startsWith('--'))) fail(`unknown option ${args.find((a) => a.startsWith('--'))} (see --help)`);
if (!file || args.length > 1 || !(Number.isInteger(panels) && panels >= 1)) fail(USAGE);
if (panels > 1 && intentFile) fail('--intent is for one panel; with several, the storyboard writes each panel\'s intent');
const generator = genName ? GENERATORS[genName] : undefined;
if (genName && !generator) fail(`unknown generator "${genName}" (available: ${Object.keys(GENERATORS).join(', ') || 'none: phase 6 is archived, see src/generate/index.ts'})`);
const intent = intentFile ? JSON.parse(readFileSync(intentFile, 'utf8')) as ShotIntent : undefined, intentWeights = loadConfig().intent;

const out = outOpt ?? join('out', 'run-' + basename(file, extname(file)));
const t0 = Date.now();
const isText = extname(file).toLowerCase() === '.txt';
if (!isText && panels > 1) fail('--panels needs a story text: a scene JSON is one instant, a storyboard has its own panels');
const chat = isText ? envChat() : null;
const json = isText ? null : JSON.parse(readFileSync(file, 'utf8')) as Scene | Storyboard;
const isBoard = !!json && 'panels' in json;
if (isBoard && intent) fail('--intent is for a scene: a storyboard gives each panel its intent');
const story = isText ? readFileSync(file, 'utf8') : undefined;
const search = { ...(seed !== undefined ? { seed } : {}), ...(n !== undefined ? { n } : {}) };
const r = story !== undefined
  ? await runText(story, { chat: chat!, focus, people: peopleFile ? JSON.parse(readFileSync(peopleFile, 'utf8')) : [], k, search, generator, intent, intentWeights, panels, withIntent: !noIntent })
  : isBoard ? await runStoryboard(json as Storyboard, { k, search, generator, intentWeights })
  : await runScene(json as Scene, { k, search, generator, intent, intentWeights });

const m = writeExport(r, out, { version: VERSION, input: basename(file), story, usd: chat ? chat.spent() : 0, seconds: (Date.now() - t0) / 1000 });
console.log(`${file}: ${m.panels.length} panel(s) in ${m.seconds.toFixed(1)} s -> ${out}${m.staging ? `  (staging: ${m.staging.winner}, $${m.usd.toFixed(4)})` : ''}`);
for (const note of m.notes) console.log(`  note: ${note}`);
for (const p of m.panels) {
  const intentOf = p.intent as ShotIntent | null, what = (p.beat as { what?: string } | null)?.what;
  if (m.panels.length > 1 || intentOf) console.log(`  panel ${p.panel}${what ? `: ${what}` : ''}${intentOf ? `\n    intent: ${intentOf.subject} ← ${JSON.stringify(intentOf.convey)}` : ''}`);
  for (const s of p.shots) console.log(`    ${s.dir}: ${s.total}  h=${s.info.camera_height?.toFixed(2)} m pitch=${s.info.pitch_deg?.toFixed(0)}° ${s.camera.focal}mm ${s.camera.aspect}${s.intent ? '  ' + Object.entries(s.intent).map(([key, v]) => `${key}=${v.toFixed(2)}`).join(' ') : ''}${s.note ? '  [' + s.note + ']' : ''}`);
}
