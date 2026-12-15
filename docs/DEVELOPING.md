# Developing FrameSeeker

How the code is organised and how to work on it. What the project does and why is in [RESEARCH.md](RESEARCH.md);
how to use it, in the [README](../README.md).

## Setup

Node ≥ 24 (it runs TypeScript directly, no build step); no runtime dependencies.

```
npm install
npm test             # the tests, including the architecture check below
npm run typecheck
```

The ComfyUI pack has its own tests: `python -m pytest comfyui/tests`, with `numpy pillow pytest` (and `torch` for the
node tests).

## Commands

| Command | Phases | For |
|---|---|---|
| `npm run frameseeker -- <story.txt \| scene.json \| storyboard.json>` | 1–5 from a story, 3–5 from a file; 6 with `--generator` | the whole pipeline, the same as the `frameseeker` binary (`--help` lists the options) |
| `npm run stage -- <story.txt>` | 1–3 | inspecting extraction and staging |
| `npm run shot -- <scene.json> [--intent intent.json]` | 3–5 | inspecting the camera search: previews, maps, every score term (and the intent's devices; examples in `intents/`) |
| `npm run gallery -- <scene.json [intent.json ...] \| storyboard.json ...> [--poses]` | 3–5 | the figures in `docs/gallery/`: a scene's top shots and maps (and, with intents after it, its best shot for each), a storyboard's strip, the pose sheet |
| `npm run build:bin [-- target ...]` | — | the self-contained binaries, with Bun (`dist/`, SHA256SUMS) |
| `npm run priors [-- --exclude <episode> --out <file>]` | — | measures the camera priors on the annotated film frames (local data) into `src/camera/priors.json`; with `--exclude`, without one episode |
| `npm run eval [-- --objective liu\|thirds] [--priors <file>]` | — | the scorer (or a baseline) against the annotated film frames (local data, not in the repository); `--priors` scores with other priors (leave one episode out: measured with `--exclude`) |
| `npm run refs:select` | — | sampling reference frames by the fixed rules (local data) |
| `npm run docs [-- --check]` | — | the research report's result tables, rewritten in all three languages from `docs/data/heldout.json`; then checks that the three reports agree |

Example stories are in `stories/`, scenes in `scenes/`, saved strips in `storyboards/`, intents in `intents/`.

The research report is one report in three files (`RESEARCH.md`, `RESEARCH_CH.md`, `RESEARCH_JP.md`; English
governs). A change goes into all three: the tests (`tests/docs.test.ts`) fail when the files differ in structure
(blocks, headings, figures, formulas, table shapes) or when a block's numbers differ between languages. The held-out
results are written once, in `docs/data/heldout.json`; the tables between `<!-- gen:… -->` markers are generated from
it by `npm run docs` and are not edited by hand. `npm run site` builds the reading page from the three files
(`site/`, not committed: one page with a language switch, the held-out results as charts down to each shot, and
the scorer itself to try, `src/camera` bundled for the browser by `scripts/site/demo.ts`); a push to `main`
publishes it to GitHub Pages (`.github/workflows/pages.yml`).

## Releases

`.github/workflows/release.yml` runs the tests, builds the binaries for 8 platforms (Windows, Linux glibc and musl,
macOS; x64 and arm64) and the ComfyUI pack, runs each binary on its own platform, and on a tag `v<version>` publishes
them with SHA256SUMS. Run by hand (`gh workflow run release.yml`) it does everything but publish. The version is in
`package.json`, `src/version.ts`, `comfyui/version.py` and `comfyui/pyproject.toml`; a test keeps them equal, and the
tag must match.

## Architecture

### Modules and what each may use

```mermaid
flowchart BT
  shared["shared/<br/>vectors · ray casting · images · skeleton format"]
  scene["scene/<br/>phases 1–3"]
  camera["camera/<br/>phases 4–5"]
  intent["intent/<br/>what a shot is for"]
  generate["generate/<br/>phase 6"]
  evalm["eval/<br/>scorer vs. films"]
  pipeline["pipeline.ts<br/>wires 1 → 6, panel by panel"]
  cli["cli/<br/>commands"]
  scene --> shared
  camera --> scene
  camera --> shared
  intent --> camera
  intent --> scene
  generate --> camera
  generate --> scene
  evalm --> camera
  evalm --> scene
  pipeline --> generate
  pipeline --> intent
  pipeline --> camera
  pipeline --> scene
  cli --> pipeline
  cli --> evalm
```

An arrow means "uses". Two rules, checked by `tests/architecture.test.ts` on every test run:

1. **A module is used only through its `index.ts`.** Everything else in it is private and can be rewritten freely,
   so one module can be improved (or replaced) without touching the others. (`shared/` is a library of independent
   files and may be imported file by file.)
2. **Dependencies point down only.** The scene never knows the camera exists; the camera never knows how its maps
   are rendered, nor that intents exist: it measures what a camera shows and takes preferences from outside.

The one place the scene needs the camera, staging (phase 2 asks "does this set piece make a better shot?"), the
camera's `rate` is passed in as a function by the pipeline, so the dependency still points down.

### What crosses each boundary

| From → to | What | Type (defined in) |
|---|---|---|
| story → scene | the text, an optional focus ("draw the moment when…"), people's descriptions, the number of panels | `extractScene(text, …)` |
| story + scene → intent | the text and the extracted set and cast → each panel's beat and intent | `storyboard(text, scene, chat, n)` → `Panel[]` (intent/storyboard.ts) |
| panel → scene | one instant on the set: who is present, where, pose, expression; the set's structures stay where they were solved | `Beat` (scene/types.ts), `atBeat(scene, beat)` |
| scene → camera | the solved world: the scene JSON, its exact geometry (actors' joints, structures, beams, blasts, damage), the ray-castable primitives | `World3D` (scene/index.ts) |
| camera → scene, staging only | the best shot's score and terms, through an injected function | `Rating` (scene/index.ts) |
| camera → intent | what a camera shows, measured: each person's and thing's share in frame and seen, place, size; each person's face angle, the camera's height against their eyes, whether what they look at is in frame | `View` (camera/view.ts) |
| intent → camera | the shot's intent as preferences, each folded into the score with a weight | `Preference` (camera/view.ts), from `preferences(intent)` |
| camera → generate | a shot (camera, score, measurements) and its maps (images, region masks, planned people) | `Shot`, `ShotMaps` (camera/index.ts) |
| generate → caller | the picture and whatever the renderer reports | `GenerateResult` (generate/types.ts) |
| pipeline → files | a run as an export folder | `writeExport` (export.ts), the format in [EXPORT.md](EXPORT.md) |
| scene, camera → eval | `realize`; `scorer(world, objective)`: score a camera, draw the search's random cameras, search; camera geometry | camera/index.ts |

### Inside each module

**`shared/`**: no dependencies.
`vec.ts` 3D vectors · `geom.ts` primitives (box, capsule / cylinder, sphere; glass) and ray casting · `skeleton.ts`
the OpenPose body-18 format every module speaks · `image.ts`, `png.ts` raw images and PNG.

**`scene/`**: phases 1–3. Public: `extractScene`, `stageScene` (or both as `buildScenes`), `realize`, `atBeat`, the
scene and world types, the pose library, the body parts, the chat clients.
`types.ts` the scene JSON and beats · `llm/` extraction (`extract.ts`), staging proposals (`stage.ts`), the
vocabulary shown to the LLM, written from the code (`vocab.ts`), the chat clients (`chat.ts`) · `judge.ts` keeps a
staging operation only where it measurably helps · `solve.ts` relations → exact geometry, the room's walls ·
`beat.ts` one instant of a strip on the same set · `poses.ts` the pose library and the builder that writes a pose
from directions · `parts.ts` hands, feet and the parts an insert can be about · `attention.ts` what draws the eye to
the focus (a pointing hand, a gaze) · `dress.ts` dressing by the kind of place (streets of buildings, a room's
shell, a classroom's blackboard and desks).

**`camera/`**: phases 4–5. Public: `shoot`, `rate`, `rateCamera`, `scorer`, `measure`, `maps`, `preview`, `layout`, the
continuity gates, camera geometry. `camera.ts` the pinhole camera and projection · `search.ts` sampling and local
refinement · `score.ts` hard constraints and score terms · `priors.ts` the camera priors, one rule for every quantity the search varies, over the counts in `priors.json` ·
`composition2d.ts` picture-plane composition (Liu et al. 2010) · `view.ts` what a camera shows, and preferences from
outside · `continuity.ts` the 180° and 30° rules between shots · `maps.ts` the structure maps (one ray pass) ·
`render.ts` the gray-box preview for people, read off the same ray pass · `layout3d.ts` the stage and its cameras as glTF.

**`intent/`**: what a shot is for. Public: `storyboard`, `review`, `checkIntent`, `preferences`, `backLift`,
`applyIntent`, the vocabulary. `types.ts` the vocabulary: each kind of thing to convey written once (its arguments and what it means), and everything read from it (the check of an LLM's answer, labels, what it needs in frame, the LLM's vocabulary) · `devices.ts` the ways films convey each kind, one entry per kind, as preferences, with
sources · `storyboard.ts` the panels from a story (LLM: each a beat and an intent, checked against the scene) ·
`review.ts` the panels tried with the camera (conflicts, things no camera can show, repeats) · `apply.ts` the intent
as the scene's moment.

**`generate/`**: phase 6. Public: the renderer contract (`Generator`, `GenerateInput`, `GenerateResult`).

**`eval/`**: the scorer against films. Public: `evalRef`, `rebuild`.
`refs.ts` rebuilds an annotated film frame as a gray-box scene and its camera · `eval.ts` ranks that camera.

**`pipeline.ts`**: `runText` (phases 1–6, one panel or a strip), `runStoryboard` (3–6 from a saved storyboard) and
`runScene` (3–6, one instant). **`export.ts`**: a run as an export folder. **`cli/`**: the commands above.

**`comfyui/`**: the ComfyUI node pack (Python), which runs the binary and reads export folders; see its
[README](../comfyui/README.md).
