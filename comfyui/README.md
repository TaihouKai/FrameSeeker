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
| **FrameSeeker Regions** | a shot, and which regions: ids, `focus`, `people`, `all`, `kind:<person \| structure \| environment \| line \| volume \| damage>`, comma-separated | their mask, their words, their ids |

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

All images of a shot have the same size (1216 × 832 or 832 × 1216). The export format is described in
[docs/EXPORT.md](../docs/EXPORT.md).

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
