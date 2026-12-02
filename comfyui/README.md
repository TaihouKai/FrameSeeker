# FrameSeeker for ComfyUI

FrameSeeker plans a shot: from a story or a scene it finds where the camera goes and works out what the frame will
hold. These nodes hand you that plan as outlets: depth, line art, OpenPose, a mask and the scene's words for every
person and thing, the camera and its scores. **They stop there.** Which model draws the picture, and how the outlets
feed it (ControlNets, regional prompts, inpainting, img2img, a pose editor), is up to you.

## Install

Copy or clone this folder into `ComfyUI/custom_nodes/` (e.g. as `custom_nodes/comfyui-frameseeker`), or unpack the
`comfyui-frameseeker-<version>.zip` from the [releases page](https://github.com/TaihouKai/FrameSeeker/releases)
there, and restart ComfyUI. It needs only `numpy` and `pillow`, which ComfyUI already has.

**FrameSeeker Shot** runs the `frameseeker` binary. On first use it downloads the one for your computer from the
GitHub release of this version (about 100 MB; Windows, Linux glibc / musl, macOS; x64 and arm64), checks it against
the release's SHA256SUMS and keeps it in `bin/`. To use another copy, set `FRAMESEEKER_BIN` to its path. **Load
FrameSeeker Export** needs no binary.

## The nodes

| Node | In | Out |
|---|---|---|
| **FrameSeeker Shot** | a story (plain text), a scene JSON or a storyboard JSON; seed, cameras per panel, which panel and camera to output; for a story, how many panels; optionally an intent JSON | the outlets below |
| **Load FrameSeeker Export** | an export folder (the one holding `frameseeker.json`), which panel and camera | the same outlets |
| **FrameSeeker Regions** | a shot, and which regions (below) | their mask, their words, their ids |
| **FrameSeeker Regional Prompt** | your CLIP and your positive conditioning, a shot, which regions, how each region's text is written | your conditioning with each region's own text added inside its own mask; the text each region got |

Which regions, wherever a node asks: ids, `focus` (the person the shot is about), `people`, `all`,
`kind:<person | structure | environment | line | volume | damage>`, comma-separated; a leading `-` takes some out
again (`all, -kind:environment` = everyone and everything but the set).

Outlets of both main nodes:

| Outlet | Type | |
|---|---|---|
| `shot` | FRAMESEEKER_SHOT | for FrameSeeker Regions |
| `preview` | IMAGE | gray-box view (people in colours) |
| `depth` | IMAGE | near = white |
| `lineart` | IMAGE | white lines on black |
| `pose` | IMAGE | OpenPose body-18 |
| `hint` | IMAGE | colour where effects are; black when none is in frame |
| `people_mask`, `focus_mask` | MASK | everyone in frame; the person the shot is about |
| `pose_keypoint` | POSE_KEYPOINT | the planned joints as OpenPose JSON, in pixels |
| `info` | STRING | the shot as JSON: camera, scores, regions with boxes and words, people, place and time |
| `export_dir` | STRING | where the export is |
| `width`, `height` | INT | the shot's size: wire them to your empty latent so the picture has the maps' shape |

All images of a shot have the same size (1216 × 832 or 832 × 1216). The export format is described in
[docs/EXPORT.md](../docs/EXPORT.md).

## Into a text-to-image workflow you already have

Nothing of yours is replaced. Grey: a usual text-to-image workflow. Blue: what FrameSeeker adds.

```mermaid
flowchart LR
  ckpt["Load Checkpoint"] --> model(("model"))
  ckpt --> clip(("clip"))
  clip --> pos["CLIP Text Encode<br/>(your prompt)"]
  clip --> neg["CLIP Text Encode<br/>(negative)"]
  fs["FrameSeeker Shot"]:::fs --> rp["FrameSeeker Regional Prompt"]:::fs
  pos --> rp
  clip --> rp
  rp --> cn["Apply ControlNet"]:::fs
  neg --> cn
  cnl["Load ControlNet Model<br/>(depth or OpenPose, for your model)"]:::fs --> cn
  fs -- "depth / pose" --> cn
  fs -- "width, height" --> latent["Empty Latent Image"]
  cn --> ks["KSampler"]
  model --> ks
  latent --> ks
  ks --> dec["VAE Decode"] --> save["Save Image"]
  classDef default fill:#eee,stroke:#999,color:#333;
  classDef fs fill:#dbeafe,stroke:#2563eb,color:#1e3a8a;
```

1. **The least: the camera.** `depth` or `pose` → *Apply ControlNet* between your prompts and your sampler, with a
   ControlNet made for your model (SD 1.5, SDXL, Flux and others have depth and OpenPose ones). `width` and `height`
   → your *Empty Latent Image* (right-click it, convert the two widgets to inputs if your ComfyUI does not show
   them as sockets), so the picture has the maps' shape.
2. **Who is who.** *FrameSeeker Regional Prompt* between your positive prompt and the ControlNet: your prompt still
   covers the whole picture, and each person and thing also gets its own text inside its own mask, so one
   person's hair or clothes do not drift onto another.
3. **Anything else** is yours to wire: `preview` for img2img, `lineart` to a line ControlNet, `hint` for effects, the
   masks for inpainting, `pose_keypoint` to a pose editor.

**Each region's text is yours to shape.** By default a region gets the scene's words for it, as the scene wrote
them (the examples use image-board tags, which suit anime models). Three ways to change that, from light to full:

- `template`: how every selected region's text is written, with `{words}` (the scene's words, joined by
  `separator`), `{id}` and `{kind}`; e.g. `masterpiece, {words}`, or `{words}` with separator `" and "`.
- `texts`: your own text for some regions, one `id: text` per line (`{words}` works there too), e.g. sentences for
  a model that reads sentences: `a: a short boy in a dark school uniform, smiling`. These win over the template.
- Wire anything that makes text (another node, a language model) into `texts` or `template`; or skip this node and
  build your own from *FrameSeeker Regions* (mask and words per region) and ComfyUI's *Conditioning (Set Mask)*.

The `prompts` outlet shows what each region was given.

## Examples

`example_workflows/` (listed in ComfyUI's template browser under this extension): every outlet wired to a preview and
to nothing else, one starting from a scene JSON (runs offline), one from an export folder.

## Stories need an LLM

A scene or a storyboard runs offline. A story is turned into a scene by an OpenAI-compatible chat model, configured
in the environment ComfyUI runs in, never in the workflow (so a shared workflow carries no key):
`FRAMESEEKER_LLM_URL` (e.g. `https://api.openai.com/v1`), `FRAMESEEKER_LLM_KEY`, `FRAMESEEKER_LLM_MODEL`. Runs are
kept in `ComfyUI/output/frameseeker/`, keyed by their inputs: the same story and settings reuse the run instead of
calling the model again, and choosing another panel or camera of a run costs nothing.

## Tests

From the repository, with Node 24 on PATH (or `FRAMESEEKER_BIN` set) and `numpy pillow pytest` (plus `torch` for the
node tests): `python -m pytest comfyui/tests`.

## License

[Apache License 2.0](LICENSE), as the rest of FrameSeeker.
