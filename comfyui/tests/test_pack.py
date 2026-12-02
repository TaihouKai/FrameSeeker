import hashlib
import importlib
import json
import os

import numpy as np
import pytest

from conftest import PACK, REPO


def sub(pack, name):
    return importlib.import_module(f"comfyui_frameseeker.{name}")


# --- reading an export (no torch) -------------------------------------------------------------------------------

def test_shot_maps_and_masks_match_the_manifest(pack, scene_export):
    fx = sub(pack, "frameseeker_export")
    m = fx.read_manifest(scene_export)
    assert m["format"] == fx.FORMAT
    s = fx.load_shot(scene_export, 1, 2)
    assert s.entry["dir"] == "panel-1/shot-2"
    for name in ("preview", "depth", "lineart", "pose", "hint"):
        a = s.image(name)
        assert a.shape == (s.height, s.width, 3) and a.dtype == np.float32
        assert 0.0 <= a.min() and a.max() <= 1.0
    assert s.image("hint").max() == 0.0  # no effect in this scene: black
    assert s.image("depth").max() > 0.5
    for r in s.regions:
        mk = s.mask(r["id"])
        assert mk.shape == (s.height, s.width) and mk.max() == 1.0


def test_select_names_regions_by_id_focus_kind_people_all(pack, scene_export):
    s = sub(pack, "frameseeker_export").load_shot(scene_export)
    kinds = {r["id"]: r["kind"] for r in s.regions}
    assert [r["id"] for r in s.select("focus")] == [s.entry["focus"]]
    assert {r["id"] for r in s.select("people")} == {i for i, k in kinds.items() if k == "person"}
    assert {r["id"] for r in s.select("kind:environment")} == {i for i, k in kinds.items() if k == "environment"}
    assert len(s.select("all")) == len(s.regions)
    # duplicates collapse, order kept
    both = s.select("a, b, a")
    assert [r["id"] for r in both] == ["a", "b"]
    union = s.union(both)
    assert np.array_equal(union, np.maximum(s.mask("a"), s.mask("b")))


def test_unknown_names_panels_and_shots_are_clear_errors(pack, scene_export, tmp_path):
    fx = sub(pack, "frameseeker_export")
    s = fx.load_shot(scene_export)
    with pytest.raises(fx.ExportError, match="no region 'nobody'"):
        s.select("nobody")
    with pytest.raises(fx.ExportError, match="1 panel"):
        fx.load_shot(scene_export, 2, 1)
    with pytest.raises(fx.ExportError, match="2 shot"):
        fx.load_shot(scene_export, 1, 3)
    with pytest.raises(fx.ExportError, match="not a FrameSeeker export"):
        fx.read_manifest(str(tmp_path))
    (tmp_path / "frameseeker.json").write_text(json.dumps({"format": "frameseeker-export/2"}))
    with pytest.raises(fx.ExportError, match="update the nodes"):
        fx.read_manifest(str(tmp_path))


def test_pose_keypoints_are_openpose_json_in_pixels(pack, scene_export):
    s = sub(pack, "frameseeker_export").load_shot(scene_export)
    kp = s.pose_keypoints()[0]
    assert (kp["canvas_width"], kp["canvas_height"]) == (s.width, s.height)
    assert len(kp["people"]) == len(s.entry["people"])
    for person, planned in zip(kp["people"], s.entry["people"]):
        flat = person["pose_keypoints_2d"]
        assert len(flat) == 18 * 3
        for j, (x, y, c) in zip(planned["joints"], zip(flat[0::3], flat[1::3], flat[2::3])):
            if j is None:
                assert c == 0
            else:
                assert c == 1 and abs(x - j[0] * s.width) < 1e-6 and abs(y - j[1] * s.height) < 1e-6


def test_a_strip_has_one_entry_per_panel(pack, strip_export):
    fx = sub(pack, "frameseeker_export")
    m = fx.read_manifest(strip_export)
    assert len(m["panels"]) == 4 and m.get("strip") == "strip.png"
    for p in range(1, 5):
        assert fx.load_shot(strip_export, p, 1).entry["dir"] == f"panel-{p}/shot-1"


# --- the binary ---------------------------------------------------------------------------------------------------

def test_platform_and_asset_names_match_the_build_script(pack):
    fb = sub(pack, "frameseeker_bin")
    with open(os.path.join(REPO, "scripts", "build-bin.ts"), encoding="utf-8") as f:
        script = f.read()
    for plat in ("windows-x64", "windows-arm64", "linux-x64", "linux-arm64", "linux-x64-musl", "linux-arm64-musl", "macos-x64", "macos-arm64"):
        assert f"'{plat}'" in script
        name = fb.asset_name("9.9.9", plat)
        assert name == f"frameseeker-9.9.9-{plat}" + (".exe" if plat.startswith("windows") else "")
    assert fb.platform_name() in script


def test_a_download_is_kept_only_when_it_matches_sha256sums(pack, tmp_path, monkeypatch):
    fb = sub(pack, "frameseeker_bin")
    good = b"binary"
    name = fb.asset_name("1.2.3")
    files = {"SHA256SUMS": f"{hashlib.sha256(good).hexdigest()}  {name}\n".encode(), name: good}
    monkeypatch.setattr(fb, "_get", lambda url: files[url.rsplit("/", 1)[1]])
    path = fb.download("1.2.3", str(tmp_path))
    assert open(path, "rb").read() == good
    files[name] = b"tampered"
    os.remove(path)
    with pytest.raises(fb.BinaryError, match="does not match"):
        fb.download("1.2.3", str(tmp_path))
    assert not os.path.exists(path) and not os.path.exists(path + ".part")


def test_the_pack_version_is_the_repository_version(pack):
    with open(os.path.join(REPO, "package.json"), encoding="utf-8") as f:
        v = json.load(f)["version"]
    assert sub(pack, "version").VERSION == v
    with open(os.path.join(PACK, "pyproject.toml"), encoding="utf-8") as f:
        assert f'version = "{v}"' in f.read()


# --- the nodes (torch) --------------------------------------------------------------------------------------------

def test_load_node_outlets(pack, scene_export):
    pytest.importorskip("torch")
    nodes = sub(pack, "nodes")
    out = nodes.FrameSeekerLoadExport().load(scene_export, 1, 1)
    assert len(out) == len(nodes.OUTPUTS) == len(nodes.OUTPUT_NAMES) == len(nodes.OUTPUT_TIPS)
    shot, preview, depth, lineart, pose, hint, people, focus, kp, info, d = out
    h, w = shot.height, shot.width
    for img in (preview, depth, lineart, pose, hint):
        assert tuple(img.shape) == (1, h, w, 3)
    for mk in (people, focus):
        assert tuple(mk.shape) == (1, h, w)
    assert float(focus.max()) == 1.0 and float((people - focus).min()) >= 0  # the focus is one of the people
    assert json.loads(info)["focus"] == shot.entry["focus"] and d == scene_export
    mask, words, ids = nodes.FrameSeekerRegions().pick(shot, "focus")
    assert ids == shot.entry["focus"] and words and tuple(mask.shape) == (1, h, w)


def test_shot_node_runs_the_pipeline_once_per_input(pack, tmp_path, monkeypatch):
    pytest.importorskip("torch")
    nodes = sub(pack, "nodes")
    fb = sub(pack, "frameseeker_bin")
    calls = []

    def counting(args, timeout=900):
        calls.append(args)
        from conftest import run_pipeline
        i = args.index("--out")
        run_pipeline(args[0], args[i + 1], *[a for k, a in enumerate(args[1:], 1) if k not in (i, i + 1)])
        return "ok"

    monkeypatch.setattr(fb, "run", counting)
    monkeypatch.setattr(nodes, "_work_root", lambda: str(tmp_path))
    scene = open(os.path.join(REPO, "scenes", "classroom-talk.json"), encoding="utf-8").read()
    node = nodes.FrameSeekerShot()
    a = node.run(scene, 3, 2, 1, 1, search=400)
    b = node.run(scene, 3, 2, 1, 2, search=400)  # another camera of the same run: no new run
    assert len(calls) == 1 and a[0].entry["dir"] == "panel-1/shot-1" and b[0].entry["dir"] == "panel-1/shot-2"
    assert "--seed" in calls[0] and calls[0][calls[0].index("--seed") + 1] == "3"
    with pytest.raises(ValueError, match="panels is for a story"):
        node.run(scene, 3, 2, 1, 1, panels=2)
    with pytest.raises(ValueError, match="not valid JSON"):
        node.run("{ nope", 1, 1, 1, 1)
