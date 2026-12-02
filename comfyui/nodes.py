"""The FrameSeeker nodes: everything FrameSeeker plans for a shot, as outlets; what is drawn from them is up to you.

FrameSeeker Shot           a story / scene / storyboard in → runs the frameseeker binary → the shot's outlets
Load FrameSeeker Export    an export folder made by the binary (or by `npm run frameseeker`) → the same outlets
FrameSeeker Regions        one or more people / things of a shot → their mask and the scene's words for them
FrameSeeker Regional Prompt  your prompt + each person / thing's own text inside its own mask, as one conditioning
"""
from __future__ import annotations

import hashlib
import json
import os

import numpy as np
import torch

from . import frameseeker_bin as fbin
from .frameseeker_export import Shot, load_shot, read_manifest
from .version import VERSION

try:  # inside ComfyUI
    import folder_paths

    def _work_root() -> str:
        return os.path.join(folder_paths.get_output_directory(), "frameseeker")
except ImportError:  # tests
    import tempfile

    def _work_root() -> str:
        return os.path.join(tempfile.gettempdir(), "frameseeker-comfyui")

CATEGORY = "FrameSeeker"
SHOT_TYPE = "FRAMESEEKER_SHOT"

OUTPUTS = (SHOT_TYPE, "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "MASK", "MASK", "POSE_KEYPOINT", "STRING", "STRING", "INT", "INT")
OUTPUT_NAMES = ("shot", "preview", "depth", "lineart", "pose", "hint", "people_mask", "focus_mask", "pose_keypoint", "info", "export_dir", "width", "height")
OUTPUT_TIPS = (
    "the shot, for FrameSeeker Regions",
    "gray-box view of the shot (people in colours)",
    "depth, near = white (for a depth ControlNet)",
    "white lines on black (line art / canny ControlNet)",
    "OpenPose body-18 of everyone in frame (OpenPose ControlNet)",
    "a colour hint where effects (beams, lightning, ...) are; black when none is in frame",
    "every person in frame",
    "the person the shot is about",
    "the planned joints as OpenPose JSON (pixels), for pose editors",
    "the shot as JSON: camera, score terms, regions with boxes and words, people, the scene's place and time",
    "the export folder",
    "the shot's width in pixels: wire it to your empty latent so the picture has the maps' shape",
    "the shot's height in pixels",
)


def _image(a: np.ndarray) -> torch.Tensor:
    return torch.from_numpy(np.ascontiguousarray(a, dtype=np.float32))[None]


def _outlets(s: Shot) -> tuple:
    people = s.select("people")
    focus = s.select("focus")
    info = dict(s.entry)
    info.update(panel=s.panel, place=s.manifest.get("place"), time=s.manifest.get("time"), version=s.manifest.get("version"))
    return (
        s,
        _image(s.image("preview")), _image(s.image("depth")), _image(s.image("lineart")), _image(s.image("pose")), _image(s.image("hint")),
        _image(s.union(people)), _image(s.union(focus)),
        s.pose_keypoints(), json.dumps(info, ensure_ascii=False, indent=1), s.export_dir, s.width, s.height,
    )


def _kind(source: str) -> str:
    """story.txt, scene.json or storyboard.json, by what the text is."""
    t = source.strip()
    if not t:
        raise ValueError("FrameSeeker Shot: the source is empty (a story, or a scene / storyboard JSON)")
    if t.startswith("{"):
        try:
            j = json.loads(t)
        except json.JSONDecodeError as e:
            raise ValueError(f"FrameSeeker Shot: the source starts with {{ but is not valid JSON: {e}") from None
        return "storyboard.json" if "panels" in j else "scene.json"
    return "story.txt"


class FrameSeekerShot:
    DESCRIPTION = ("FrameSeeker on a story, a scene JSON or a storyboard JSON: the cameras it finds, and for the chosen "
                   "panel and camera, every map and mask it plans. A story needs an LLM, configured in ComfyUI's "
                   "environment (FRAMESEEKER_LLM_URL, FRAMESEEKER_LLM_KEY, FRAMESEEKER_LLM_MODEL), never in the workflow. "
                   "Runs are kept in output/frameseeker/; the same inputs reuse the run (a story is not sent to the LLM twice).")
    CATEGORY = CATEGORY
    FUNCTION = "run"
    RETURN_TYPES = OUTPUTS
    RETURN_NAMES = OUTPUT_NAMES
    OUTPUT_TOOLTIPS = OUTPUT_TIPS

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "source": ("STRING", {"multiline": True, "default": "", "tooltip": "a story (plain text), or a scene / storyboard JSON (examples in the repository's scenes/ and storyboards/)"}),
                "seed": ("INT", {"default": 1, "min": 1, "max": 2**31 - 1, "tooltip": "the camera search's seed: the same source and seed give the same shots"}),
                "cameras": ("INT", {"default": 3, "min": 1, "max": 10, "tooltip": "how many different cameras to find per panel"}),
                "panel": ("INT", {"default": 1, "min": 1, "max": 64, "tooltip": "which panel to output (counted from 1)"}),
                "camera": ("INT", {"default": 1, "min": 1, "max": 10, "tooltip": "which of the cameras to output (1 = the best)"}),
            },
            "optional": {
                "panels": ("INT", {"default": 1, "min": 1, "max": 16, "tooltip": "a story: how many pictures tell it"}),
                "intent": ("STRING", {"multiline": True, "default": "", "tooltip": "one panel: what the shot must make the viewer understand, as JSON (examples in intents/); empty: the LLM writes it for a story, none for a scene"}),
                "search": ("INT", {"default": 4000, "min": 200, "max": 50000, "step": 100, "tooltip": "random cameras drawn per panel"}),
            },
        }

    def run(self, source, seed, cameras, panel, camera, panels=1, intent="", search=4000):
        kind = _kind(source)
        if kind != "story.txt" and panels != 1:
            raise ValueError("FrameSeeker Shot: panels is for a story; a scene is one instant, a storyboard has its own panels")
        key = json.dumps([VERSION, source, kind, seed, cameras, panels, intent.strip(), search])
        work = os.path.join(_work_root(), hashlib.sha256(key.encode()).hexdigest()[:16])
        out = os.path.join(work, "export")
        try:
            read_manifest(out)
        except ValueError:
            os.makedirs(work, exist_ok=True)
            src = os.path.join(work, kind)
            with open(src, "w", encoding="utf-8") as f:
                f.write(source)
            args = [src, "--out", out, "--seed", str(seed), "--k", str(cameras), "--n", str(search)]
            if kind == "story.txt" and panels > 1:
                args += ["--panels", str(panels)]
            if intent.strip():
                json.loads(intent)  # a clear error here rather than in the binary
                ip = os.path.join(work, "intent.json")
                with open(ip, "w", encoding="utf-8") as f:
                    f.write(intent)
                args += ["--intent", ip]
            print(f"[FrameSeeker] {fbin.run(args).strip()}", flush=True)
        return _outlets(load_shot(out, panel, camera))


class FrameSeekerLoadExport:
    DESCRIPTION = ("A FrameSeeker export folder (from the frameseeker binary, `npm run frameseeker`, or FrameSeeker Shot): "
                   "the chosen panel and camera's maps, masks and plan. Needs nothing else installed.")
    CATEGORY = CATEGORY
    FUNCTION = "load"
    RETURN_TYPES = OUTPUTS
    RETURN_NAMES = OUTPUT_NAMES
    OUTPUT_TOOLTIPS = OUTPUT_TIPS

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "export_dir": ("STRING", {"default": "", "tooltip": "the folder that holds frameseeker.json"}),
                "panel": ("INT", {"default": 1, "min": 1, "max": 64}),
                "camera": ("INT", {"default": 1, "min": 1, "max": 10}),
            },
        }

    @classmethod
    def IS_CHANGED(cls, export_dir, panel, camera):
        p = os.path.join(export_dir.strip(), "frameseeker.json")
        return os.path.getmtime(p) if os.path.isfile(p) else float("nan")

    def load(self, export_dir, panel, camera):
        return _outlets(load_shot(export_dir.strip(), panel, camera))


class FrameSeekerRegions:
    DESCRIPTION = ("People or things of a shot: their mask (together) and the scene's own words for them, e.g. to prompt "
                   "each region on its own. select: ids, `focus`, `people`, `all`, or `kind:<person|structure|environment|line|volume|damage>`, comma-separated.")
    CATEGORY = CATEGORY
    FUNCTION = "pick"
    RETURN_TYPES = ("MASK", "STRING", "STRING")
    RETURN_NAMES = ("mask", "words", "ids")
    OUTPUT_TOOLTIPS = ("where they are visible", "the scene's words for them, comma-separated", "the regions picked, comma-separated")

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"shot": (SHOT_TYPE,), "select": ("STRING", {"default": "focus"})}}

    def pick(self, shot: Shot, select):
        regions = shot.select(select)
        words: list[str] = []
        for r in regions:
            words += [w for w in r.get("words", []) if w not in words]
        return (_image(shot.union(regions)), ", ".join(words), ", ".join(r["id"] for r in regions))


def _overrides(text: str) -> dict[str, str]:
    """`id: text` per line (blank lines and lines starting with # ignored); a later line for the same id wins."""
    out: dict[str, str] = {}
    for n, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            raise ValueError(f"FrameSeeker Regional Prompt: texts line {n} {line!r} is not `id: text`")
        rid, t = line.split(":", 1)
        out[rid.strip()] = t.strip()
    return out


def region_texts(shot: Shot, select: str, template: str, texts: str, separator: str = ", ") -> list[tuple[dict, str]]:
    """
    Each selected region and the text it gets: its line in `texts` if there is one, else `template`; in both,
    {words} is the scene's words for it (joined by `separator`), {id} its id, {kind} its kind. A region whose text
    comes out empty is left out (a set part with no words, say).
    """
    own = _overrides(texts)
    known = {r["id"] for r in shot.regions} | {p["id"] for p in shot.entry["people"]}
    unknown = [k for k in own if k not in known]
    if unknown:
        raise ValueError(f"FrameSeeker Regional Prompt: no region {', '.join(map(repr, unknown))} in this shot (ids: {', '.join(sorted(known))})")
    out = []
    for r in shot.select(select):
        t = own.get(r["id"], template)
        t = t.replace("{words}", separator.join(r.get("words", []))).replace("{id}", r["id"]).replace("{kind}", r["kind"]).strip(" ,")
        if t:
            out.append((r, t))
    return out


class FrameSeekerRegionalPrompt:
    DESCRIPTION = ("Your prompt for the whole picture, plus each person or thing's own text inside its own mask, as one "
                   "conditioning for your sampler: so one person's hair or clothes do not drift onto another. By default "
                   "each region's text is the scene's words for it; `template` shapes it ({words}, {id}, {kind}) and "
                   "`texts` replaces it per region (`id: text` lines, e.g. sentences for a model that reads sentences). "
                   "Uses ComfyUI's own text encoding and masked conditioning.")
    CATEGORY = CATEGORY
    FUNCTION = "build"
    RETURN_TYPES = ("CONDITIONING", "STRING")
    RETURN_NAMES = ("conditioning", "prompts")
    OUTPUT_TOOLTIPS = ("your conditioning with every region's own added: wire it to the sampler's positive",
                       "what each region was given, one `id: text` line each, to check")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP",),
                "conditioning": ("CONDITIONING", {"tooltip": "your positive prompt for the whole picture"}),
                "shot": (SHOT_TYPE,),
                "select": ("STRING", {"default": "all, -kind:environment", "tooltip": "which regions get their own text: ids, focus, people, all, kind:<kind>; a leading - takes some out"}),
                "template": ("STRING", {"default": "{words}", "multiline": True, "tooltip": "each region's text: {words} = the scene's words for it, {id}, {kind}"}),
                "texts": ("STRING", {"default": "", "multiline": True, "tooltip": "your own text for some regions, one `id: text` per line ({words} works here too); these win over the template"}),
                "strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 10.0, "step": 0.01, "tooltip": "how strongly each region's text holds inside its mask"}),
                "set_cond_area": (["default", "mask bounds"], {"tooltip": "as ComfyUI's Conditioning (Set Mask)"}),
            },
            "optional": {
                "separator": ("STRING", {"default": ", ", "tooltip": "between the scene's words in {words}"}),
            },
        }

    def build(self, clip, conditioning, shot: Shot, select, template, texts, strength, set_cond_area, separator=", "):
        import nodes as comfy_nodes  # ComfyUI's own nodes module

        encode = comfy_nodes.CLIPTextEncode().encode
        set_mask = comfy_nodes.ConditioningSetMask().append
        combine = comfy_nodes.ConditioningCombine().combine
        out, lines = conditioning, []
        for r, text in region_texts(shot, select, template, texts, separator):
            (c,) = encode(clip, text)
            (c,) = set_mask(c, _image(shot.mask(r["id"])), set_cond_area, strength)
            (out,) = combine(out, c)
            lines.append(f"{r['id']}: {text}")
        return (out, "\n".join(lines))


NODE_CLASS_MAPPINGS = {
    "FrameSeekerShot": FrameSeekerShot,
    "FrameSeekerLoadExport": FrameSeekerLoadExport,
    "FrameSeekerRegions": FrameSeekerRegions,
    "FrameSeekerRegionalPrompt": FrameSeekerRegionalPrompt,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FrameSeekerShot": "FrameSeeker Shot",
    "FrameSeekerLoadExport": "Load FrameSeeker Export",
    "FrameSeekerRegions": "FrameSeeker Regions",
    "FrameSeekerRegionalPrompt": "FrameSeeker Regional Prompt",
}
