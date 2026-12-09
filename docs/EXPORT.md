# The export format (`frameseeker-export/1`)

What FrameSeeker writes for a run: every panel's chosen cameras and, for each, what the shot is planned to look like,
before any picture is made. It is plain PNGs and JSON so that any image tool can use it; the
[ComfyUI nodes](../comfyui/README.md) read it, and so can a script. Written by `src/export.ts`, by both
`npm run frameseeker` and the `frameseeker` binary.

## Layout

```
<export>/
  frameseeker.json            the manifest (below)
  scene.json                  the set and cast, when the run started from a story
  storyboard.json             the strip (set, each panel's beat and intent): give it back to replay with no LLM
  strip.png                   the panels' first shots side by side (only with several panels)
  panel-<p>/layout.gltf       the panel's stage in 3D with every shot's camera (glTF 2.0, below)
  panel-<p>/shot-<s>/         p from 1; s from 1 = the best camera for that panel
    preview.png               gray-box view: the set in grey, each person in a colour (RGB)
    depth.png                 depth, near = white, far = black (grey, 8 bit)
    lineart.png               white edges on black: silhouettes, creases, the set's edges (grey)
    pose.png                  OpenPose body-18 of everyone in frame, the standard colours on black (RGB)
    hint.png                  a colour hint where effects (beams, lightning, glows) are; only when one is in frame (RGB)
    mask/<region>.png         white where that region is visible, black elsewhere (grey); one per region
    image.png                 the picture, only when a renderer ran (phase 6)
```

Every image of a shot has the same size (`width` × `height` in the manifest: 1216 × 832 landscape, 832 × 1216 portrait).
Region file names are the region ids with any character other than letters, digits, `.`, `-` and `_` replaced by `_`.

## The manifest

```jsonc
{
  "format": "frameseeker-export/1",   // a reader checks the number after the slash; new fields may be added within 1
  "version": "0.2.0",                 // the FrameSeeker that wrote it
  "input": "classroom-talk.json",     // the file the run started from
  "story": "...",                     // the story text, when it started from one
  "place": "school classroom after class, evening light through the windows", "time": { "of_day": "afternoon", "weather": "clear" },
  "notes": [],                        // what the pipeline could not do as asked (e.g. an intent's item that did not fit)
  "staging": null,                    // from a story: which set-dressing plan won, each plan's score
  "usd": 0, "seconds": 5.6,           // LLM spending and run time
  "strip": "strip.png",               // with several panels
  "panels": [ {
    "panel": 1,
    "beat": null,                     // the instant (who is where, what happens), from a storyboard
    "intent": null,                   // what the shot must make the viewer understand
    "notes": [],                      // the solver's notes for this panel
    "layout": "panel-1/layout.gltf",  // the stage in 3D with each shot's camera
    "shots": [ {
      "name": "shot-1", "dir": "panel-1/shot-1", "width": 1216, "height": 832,
      "files": { "preview": "preview.png", "depth": "depth.png", "lineart": "lineart.png", "pose": "pose.png" },
      "total": 0.948,                 // the score in [0, 1]
      "terms": { "composition": 0.956, "subject_size": 0.821, "face": 1, ... },
      "intent": null,                 // each intent device's score, when the panel had an intent
      "camera": { "pos": [-0.48, 1.30, 2.39], "target": [0.11, 1.51, 0.02], "roll": -0.008, "focal": 50, "aspect": "landscape" },
      "info": { "camera_height": 1.3, "pitch_deg": 5.1, "subject_size": 1.46, "face_angle": 12, ... },
      "focus": "a",                   // the person the shot is about
      "regions": [ {
        "id": "a", "kind": "person",  // person | structure | environment (env-<part>) | line | volume | damage
        "mask": "mask/a.png",
        "area": 0.089,                // visible fraction of the frame
        "box": [0.24, 0.37, 0.56, 1], // [u0, v0, u1, v1], 0..1 from the top left
        "centre": [0.38, 0.71],
        "words": ["1boy", "short hair", "black hair", "school uniform", "smile"]
      } ],
      "people": [ { "id": "a", "face_angle": 12, "joints": [[0.38, 0.45], null, ...] } ]
    } ]
  } ]
}
```

- **Units.** Metres, y up; the ground is at the world's floor height. `focal` is in millimetres, full-frame
  equivalent. `roll` in radians. Angles in `info` and `people` are in degrees.
- **`words`** are the scene's own words for the region: a person's look, outfit and expression at this panel; an
  effect's or a structure's prompt; for a set part (`env-wall`), its name. They are in whatever vocabulary the scene
  was written in (the examples use image-board tags); FrameSeeker does not turn them into a prompt for a particular
  model, which is the renderer's business.
- **`people[].joints`**: OpenPose body-18 order (nose, neck, right shoulder, elbow, wrist, left shoulder, elbow, wrist,
  right hip, knee, ankle, left hip, knee, ankle, right eye, left eye, right ear, left ear), each `[u, v]` in 0..1 of
  the frame, `null` when hidden or out of frame (the nose and eyes of someone facing away). `face_angle`: 0 = facing
  the camera, 180 = their back to it.
- A person can be in `people` (planned) but have no region (not visible in this shot).

## The 3D layout (`panel-<p>/layout.gltf`)

The panel's gray-box stage as one self-contained glTF 2.0 file (JSON with the buffer embedded), to open in a 3D tool
and draw over: in Blender, File > Import > glTF 2.0. It is the same geometry the cameras were scored against, as
triangles, not a model of the people: each person is capsules and spheres.

- Metres, Y up, the scene's own coordinates (Blender turns Y up into its Z up on import).
- One mesh per thing, named by its id: a person (`a`), a structure, a piece of the set (`<owner>-<label>`: the walls,
  a desk). People have the preview's colours (the focus red); glass is see-through.
- One camera per shot, named `shot-<s>` as in the manifest, at the shot's position, direction and roll, with its
  vertical field of view and aspect ratio: looking through `shot-1` gives `shot-1/preview.png`'s framing.
- Effects (beams, glows, damage) are not in it.

## Making one

```
frameseeker scenes/classroom-talk.json --out my-export          # a scene: offline
frameseeker storyboards/sprain.json --out my-strip              # a saved strip: offline
frameseeker my-story.txt --panels 4 --out my-story              # a story: needs an LLM (below)
```

`frameseeker --help` lists the options. The binaries are on the
[releases page](https://github.com/TaihouKai/FrameSeeker/releases) for Windows, Linux (glibc and musl) and macOS,
x64 and arm64; from a checkout, `npm run frameseeker -- <same arguments>` does the same.

A story needs an OpenAI-compatible chat endpoint, read from the environment so that a key never sits in a command
line or a saved workflow: `FRAMESEEKER_LLM_URL` (e.g. `https://api.openai.com/v1`), `FRAMESEEKER_LLM_KEY`,
`FRAMESEEKER_LLM_MODEL`; or `VENICE_API_KEY` for Venice.
