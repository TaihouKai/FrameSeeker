# The nodes are tested as the package ComfyUI loads (comfyui/ imported as `comfyui_frameseeker`), against an export
# made by the pipeline in this repository (Node 24 on PATH), or by the binary in FRAMESEEKER_BIN when that is set.
import importlib.util
import os
import subprocess
import sys

import pytest

PACK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(PACK)


def _load_pack():
    spec = importlib.util.spec_from_file_location("comfyui_frameseeker", os.path.join(PACK, "__init__.py"), submodule_search_locations=[PACK])
    mod = importlib.util.module_from_spec(spec)
    sys.modules["comfyui_frameseeker"] = mod
    return mod


@pytest.fixture(scope="session")
def pack():
    """The package without importing nodes.py (which needs torch): its submodules are imported by the tests."""
    if "comfyui_frameseeker" not in sys.modules:
        mod = _load_pack()
        mod.__path__ = [PACK]
    return sys.modules["comfyui_frameseeker"]


def run_pipeline(source: str, out: str, *args: str) -> None:
    exe = os.environ.get("FRAMESEEKER_BIN")
    cmd = [exe] if exe else ["node", os.path.join(REPO, "src", "cli", "run.ts")]
    subprocess.run([*cmd, source, "--out", out, *args], check=True, cwd=REPO, capture_output=True)


@pytest.fixture(scope="session")
def scene_export(tmp_path_factory):
    out = str(tmp_path_factory.mktemp("scene") / "export")
    run_pipeline(os.path.join(REPO, "scenes", "classroom-talk.json"), out, "--k", "2", "--n", "400")
    return out


@pytest.fixture(scope="session")
def strip_export(tmp_path_factory):
    out = str(tmp_path_factory.mktemp("strip") / "export")
    run_pipeline(os.path.join(REPO, "storyboards", "sprain.json"), out, "--n", "400")
    return out
