# FrameSeeker

**A shot planner: from a story to the pictures that tell it. For each picture, where the camera stands, what the
shot is for, and the structure maps (depth, line art, pose, a mask per person) any image model can follow.**

![left: the camera FrameSeeker chose, on a gray-box stage; right: an image model drawing that shot from its structure maps](docs/rendered/classroom-talk-1.jpg)

*Left: the camera FrameSeeker chose, on a gray-box stage it built from the scene. Right: an image model drawing that
shot from the maps.*

> [!NOTE]
> **FrameSeeker does not draw the picture.** It decides the shot (camera position, height, lens, who falls where in
> the frame) and hands that decision over as maps. Which model draws it is up to you.

How it decides, and how well it matches what directors do, is in the research write-up:
**[docs/RESEARCH.md](docs/RESEARCH.md)**. In short: on reference shots from ten held-out anime episodes, the
director's own camera lands in FrameSeeker's top 5% for 58% of shots, against 13% for a published composition score
and 5% by chance.

**[Read it as a page, and try the scorer in your browser →](https://taihoukai.github.io/FrameSeeker/)**
(English · 中文 · 日本語; move a camera on a gray-box stage and watch every term of the score change.)

## What you get

For every picture of a story (or every camera of a scene):

| | |
|---|---|
| `preview` | the gray-box view, people in colours |
| `depth` | near = white, for a depth ControlNet |
| `lineart` | the set's edges, white on black |
| `pose` | OpenPose body-18 of everyone in frame |
| `hint` | a colour hint where effects (beams, glows) are |
| masks | one per person, thing and part of the set, with the scene's words for it |
| `pose_keypoint` | the planned joints as OpenPose JSON |
| the camera | position, target, lens, and every score |

All images of a shot have the same size, 1216 × 832 or 832 × 1216.

## Quick start: ComfyUI

1. Download `comfyui-frameseeker-<version>.zip` from the
   [latest release](https://github.com/TaihouKai/FrameSeeker/releases/latest), unpack it into
   `ComfyUI/custom_nodes/`, restart ComfyUI. It needs only `numpy` and `pillow`, which ComfyUI already has.
2. Open a template: **Templates → comfyui-frameseeker → frameseeker-shot**. It starts from a scene, runs offline, and
   wires every outlet to a preview. Press Run. On the first run the node downloads the `frameseeker` program for your
   computer (about 100 MB) from the same release and checks it against the release's checksums.
3. Wire the outlets you want into your own workflow.

**Into a text-to-image workflow you already have**, nothing of yours is replaced:

- `depth` or `pose` → *Apply ControlNet* (with a ControlNet made for your model), between your prompts and your
  sampler: the picture gets FrameSeeker's camera.
- `width`, `height` → your *Empty Latent Image*: the picture gets the maps' shape.
- *FrameSeeker Regional Prompt* between your positive prompt and the ControlNet: each person gets their own words
  inside their own mask, so one person's hair or clothes do not drift onto another. How each region's text is
  written is yours to shape (a template, your own text per person, or text from any other node).

The nodes, every outlet, the region syntax and a diagram of the splice: **[comfyui/README.md](comfyui/README.md)**.

## Quick start: command line

Download the program for your computer from the [latest release](https://github.com/TaihouKai/FrameSeeker/releases/latest):

| Computer | File |
|---|---|
| Windows | `frameseeker-<version>-windows-x64.exe` (or `-windows-arm64.exe`) |
| macOS | `frameseeker-<version>-macos-arm64` (Apple silicon) or `-macos-x64` (Intel) |
| Linux | `frameseeker-<version>-linux-x64` or `-linux-arm64`; `-musl` variants for Alpine |

It is self-contained (no Node, nothing to install). Check it against `SHA256SUMS` from the same release. On Linux
and macOS, `chmod +x` it; on macOS, a file downloaded with a browser may be stopped as unsigned:
`xattr -d com.apple.quarantine <file>` lets it run.

```
frameseeker scenes/classroom-talk.json --out my-shot        # one instant from a scene: offline
frameseeker storyboards/sprain.json --out my-strip          # a saved strip of 4 panels: offline
frameseeker my-story.txt --panels 4 --out my-story          # a story as 4 pictures: needs an LLM (below)
frameseeker --help                                          # every option
```

The example scenes and storyboards are in this repository's [`scenes/`](scenes/) and [`storyboards/`](storyboards/);
example stories in [`stories/`](stories/).

**A story needs a language model** to write the set, the cast and the storyboard. Any OpenAI-compatible chat endpoint,
set in the environment (so a key never sits in a command line or a saved workflow):

```
FRAMESEEKER_LLM_URL=https://api.openai.com/v1
FRAMESEEKER_LLM_KEY=...
FRAMESEEKER_LLM_MODEL=...
```

Everything after the language model is deterministic: a run from a story saves its `storyboard.json`, and running
that file again gives the same pictures with no model at all.

**What a run writes** is an export folder: for each panel and camera a folder with the maps and masks, and
`frameseeker.json` with every camera, score, region and planned joint. Each panel also has `layout.gltf`: its
stage in 3D with the chosen cameras in place, to open in Blender and draw over. The format is documented in
[docs/EXPORT.md](docs/EXPORT.md), for use from any tool or script.

From a checkout with Node ≥ 24, `npm install` and then `npm run frameseeker -- <same arguments>` does the same.

## Documentation

| | |
|---|---|
| [docs/RESEARCH.md](docs/RESEARCH.md) ([中文](docs/RESEARCH_CH.md), [日本語](docs/RESEARCH_JP.md); all three as [one page](https://taihoukai.github.io/FrameSeeker/), where the scorer also runs in the browser) | the method and its evaluation against films: the camera score, composition and intent, results, limitations, references |
| [comfyui/README.md](comfyui/README.md) | the ComfyUI nodes |
| [docs/EXPORT.md](docs/EXPORT.md) | the export format |
| [docs/INTENT.md](docs/INTENT.md) | the intent layer in depth: what a shot is for, and how films convey it |
| [docs/DEVELOPING.md](docs/DEVELOPING.md) | architecture, commands, tests, releases |

## Status

The planning (story → set → storyboard → cameras → maps) works end to end and is deterministic after the language
model. Rendering is left to the image model of your choice; the ComfyUI nodes are the way in. The research questions
still open are listed in [RESEARCH.md §6](docs/RESEARCH.md#6-limitations-and-open-questions).

## License

[Apache License 2.0](LICENSE), copyright 2026 Pengfei Wang: use, change and redistribute it, also commercially, keeping
the notice; it includes a patent grant. Film frames and papers used in the research are not part of the repository
and not covered.
