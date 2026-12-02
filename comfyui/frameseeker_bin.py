"""Finding (or fetching) the frameseeker binary and running it.

Order: the FRAMESEEKER_BIN environment variable; a binary already in this folder's bin/; else the one for this
platform from the GitHub release of this version, checked against the release's SHA256SUMS before it is kept.
"""
from __future__ import annotations

import glob
import hashlib
import os
import platform
import stat
import subprocess
import sys
import urllib.request

from .version import VERSION

REPO = "TaihouKai/FrameSeeker"
HERE = os.path.dirname(os.path.abspath(__file__))
BIN_DIR = os.path.join(HERE, "bin")


class BinaryError(RuntimeError):
    pass


def platform_name() -> str:
    """os-arch as the release names it: windows-x64, linux-arm64-musl, macos-arm64, ..."""
    machine = platform.machine().lower()
    arch = {"x86_64": "x64", "amd64": "x64", "x64": "x64", "aarch64": "arm64", "arm64": "arm64"}.get(machine)
    if arch is None:
        raise BinaryError(f"no frameseeker binary for the processor {machine!r} (x64 and arm64 are built)")
    if sys.platform.startswith("win"):
        return f"windows-{arch}"
    if sys.platform == "darwin":
        return f"macos-{arch}"
    if sys.platform.startswith("linux"):
        musl = bool(glob.glob("/lib/ld-musl-*"))
        return f"linux-{arch}" + ("-musl" if musl else "")
    raise BinaryError(f"no frameseeker binary for {sys.platform!r} (Windows, Linux and macOS are built)")


def asset_name(version: str = VERSION, plat: str | None = None) -> str:
    plat = plat or platform_name()
    return f"frameseeker-{version}-{plat}" + (".exe" if plat.startswith("windows") else "")


def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "comfyui-frameseeker"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def download(version: str = VERSION, dest_dir: str = BIN_DIR) -> str:
    name = asset_name(version)
    base = f"https://github.com/{REPO}/releases/download/v{version}"
    sums = {}
    for line in _get(f"{base}/SHA256SUMS").decode().splitlines():
        if line.strip():
            digest, file = line.split(maxsplit=1)
            sums[file.strip().lstrip("*")] = digest
    if name not in sums:
        raise BinaryError(f"release v{version} has no {name}")
    print(f"[FrameSeeker] downloading {name} (about 100 MB) from {base} ...", flush=True)
    data = _get(f"{base}/{name}")
    if hashlib.sha256(data).hexdigest() != sums[name]:
        raise BinaryError(f"{name}: the download does not match SHA256SUMS; not kept")
    os.makedirs(dest_dir, exist_ok=True)
    path = os.path.join(dest_dir, name)
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(data)
    os.chmod(tmp, os.stat(tmp).st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    os.replace(tmp, path)
    return path


def find_binary(fetch: bool = True) -> str:
    env = os.environ.get("FRAMESEEKER_BIN")
    if env:
        if not os.path.isfile(env):
            raise BinaryError(f"FRAMESEEKER_BIN={env!r} is not a file")
        return env
    local = os.path.join(BIN_DIR, asset_name())
    if os.path.isfile(local):
        return local
    if not fetch:
        raise BinaryError(f"no frameseeker binary: set FRAMESEEKER_BIN, or put {asset_name()} in {BIN_DIR}")
    return download()


def run(args: list[str], timeout: float = 900) -> str:
    """Runs the binary; its output on success, its error message (stderr) as the exception otherwise."""
    exe = find_binary()
    p = subprocess.run([exe, *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if p.returncode != 0:
        raise BinaryError((p.stderr or p.stdout).strip() or f"frameseeker exited with {p.returncode}")
    return p.stdout
