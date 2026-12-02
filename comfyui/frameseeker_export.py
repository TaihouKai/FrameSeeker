"""Reading a FrameSeeker export (docs/EXPORT.md, format frameseeker-export/1) into numpy arrays.

No ComfyUI and no torch here: the nodes (nodes.py) turn these arrays into IMAGE and MASK tensors, and the tests read
exports without either.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field

import numpy as np
from PIL import Image

FORMAT = "frameseeker-export/1"
MANIFEST = "frameseeker.json"


class ExportError(ValueError):
    """The folder is not a FrameSeeker export this reader understands, or the panel / shot / region is not in it."""


def read_manifest(export_dir: str) -> dict:
    path = os.path.join(export_dir, MANIFEST)
    if not os.path.isfile(path):
        raise ExportError(f"no {MANIFEST} in {export_dir!r}: not a FrameSeeker export")
    with open(path, encoding="utf-8") as f:
        m = json.load(f)
    fmt = m.get("format", "")
    if not fmt.startswith("frameseeker-export/"):
        raise ExportError(f"{path}: unknown format {fmt!r}")
    if fmt.split("/")[1] != FORMAT.split("/")[1]:
        raise ExportError(f"{path}: format {fmt!r}, this reader reads {FORMAT!r}; update the nodes")
    return m


@dataclass
class Shot:
    """One shot of an export: its manifest entry and where its files are."""

    export_dir: str
    panel: int
    manifest: dict
    entry: dict
    folder: str = field(init=False)

    def __post_init__(self) -> None:
        self.folder = os.path.join(self.export_dir, *self.entry["dir"].split("/"))

    @property
    def width(self) -> int:
        return int(self.entry["width"])

    @property
    def height(self) -> int:
        return int(self.entry["height"])

    @property
    def regions(self) -> list[dict]:
        return list(self.entry["regions"])

    def _png(self, rel: str) -> np.ndarray:
        with Image.open(os.path.join(self.folder, *rel.split("/"))) as im:
            return np.asarray(im)

    def image(self, name: str) -> np.ndarray:
        """preview, depth, lineart, pose, hint or image as float32 RGB [H, W, 3] in 0..1; a missing hint is black."""
        rel = self.entry["files"].get(name)
        if rel is None:
            if name in ("hint", "image"):
                return np.zeros((self.height, self.width, 3), np.float32)
            raise ExportError(f"{self.entry['dir']}: no {name!r} file")
        a = self._png(rel).astype(np.float32) / 255.0
        if a.ndim == 2:
            a = np.repeat(a[:, :, None], 3, axis=2)
        return a[:, :, :3]

    def mask(self, region_id: str) -> np.ndarray:
        """A region's mask as float32 [H, W], 1 where it is visible."""
        g = next((r for r in self.entry["regions"] if r["id"] == region_id), None)
        if g is None:
            raise ExportError(f"{self.entry['dir']}: no region {region_id!r} (there are {', '.join(r['id'] for r in self.entry['regions'])})")
        a = self._png(g["mask"]).astype(np.float32) / 255.0
        return a if a.ndim == 2 else a[:, :, 0]

    def select(self, spec: str) -> list[dict]:
        """
        The regions a spec names, comma-separated: an id, `focus` (the shot's focus person), `kind:<kind>` (person,
        structure, environment, line, volume, damage), `people` (= kind:person), `all`; a name with a leading `-`
        takes those out again (`all, -kind:environment`: everything but the set). Unknown names are an error; a name
        that matches nothing visible (a person out of frame) gives nothing.
        """
        out: list[dict] = []
        ids = {r["id"] for r in self.entry["regions"]}
        known = ids | {p["id"] for p in self.entry["people"]}
        for part in [p.strip() for p in spec.split(",") if p.strip()]:
            if part.startswith("-"):
                gone = {r["id"] for r in self.select(part[1:])}
                out = [r for r in out if r["id"] not in gone]
                continue
            if part == "all":
                picked = self.regions
            elif part == "people":
                picked = [r for r in self.regions if r["kind"] == "person"]
            elif part == "focus":
                picked = [r for r in self.regions if r["id"] == self.entry["focus"]]
            elif part.startswith("kind:"):
                picked = [r for r in self.regions if r["kind"] == part[5:]]
            elif part in known:
                picked = [r for r in self.regions if r["id"] == part]
            else:
                raise ExportError(f"{self.entry['dir']}: no region {part!r} (ids: {', '.join(sorted(known))}; or focus, people, all, kind:<kind>)")
            out += [r for r in picked if r not in out]
        return out

    def union(self, regions: list[dict]) -> np.ndarray:
        m = np.zeros((self.height, self.width), np.float32)
        for r in regions:
            m = np.maximum(m, self.mask(r["id"]))
        return m

    def pose_keypoints(self) -> list[dict]:
        """The planned joints in the OpenPose JSON shape (pixels; confidence 1 when placed, 0 when hidden)."""
        people = []
        for p in self.entry["people"]:
            flat: list[float] = []
            for j in p["joints"]:
                flat += [j[0] * self.width, j[1] * self.height, 1.0] if j else [0.0, 0.0, 0.0]
            people.append({"pose_keypoints_2d": flat})
        return [{"people": people, "canvas_width": self.width, "canvas_height": self.height}]


def load_shot(export_dir: str, panel: int = 1, shot: int = 1) -> Shot:
    """Panel and shot are counted from 1, as in the export's folder names."""
    m = read_manifest(export_dir)
    panels = m["panels"]
    if not 1 <= panel <= len(panels):
        raise ExportError(f"panel {panel}: the export has {len(panels)} panel(s)")
    shots = panels[panel - 1]["shots"]
    if not 1 <= shot <= len(shots):
        raise ExportError(f"panel {panel}, shot {shot}: that panel has {len(shots)} shot(s)")
    return Shot(export_dir, panel, m, shots[shot - 1])
