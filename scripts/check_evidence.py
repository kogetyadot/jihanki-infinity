#!/usr/bin/env python3
"""Verify that a Three.js game report's evidence actually exists on disk."""
from __future__ import annotations
import argparse
import json
import sys
from pathlib import Path

MEDIA_FLOORS = {
    ".png": 1024,
    ".jpg": 1024,
    ".jpeg": 1024,
    ".webp": 512,
    ".json": 2,
}

def check_file(path: Path) -> tuple[bool, str]:
    if not path.is_file():
        return False, f"missing file: {path}"
    size = path.stat().st_size
    floor = MEDIA_FLOORS.get(path.suffix.lower(), 1)
    if size < floor:
        return False, f"stub file ({size}B < {floor}B): {path}"
    return True, f"{path} ({size:,} bytes)"

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("project")
    parser.add_argument("--manifest", required=True)
    args = parser.parse_args()
    project = Path(args.project).resolve()
    manifest_path = Path(args.manifest)
    if not manifest_path.is_absolute():
        manifest_path = project / manifest_path
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    run_id = manifest["runId"]
    confirmed: list[str] = []
    failures: list[str] = []

    for cap in manifest["captures"]:
        rep = project / cap["report"]
        ok, msg = check_file(rep)
        if not ok:
            failures.append(msg)
            continue
        data = json.loads(rep.read_text(encoding="utf-8"))
        if data.get("runId") != run_id or data.get("appliedState") != cap["state"]:
            failures.append(f"mismatch in {rep}: runId/state")
            continue
        if not data.get("result", {}).get("ok"):
            failures.append(f"non-ok canvas in {rep}")
            continue
        if data.get("consoleErrors") or data.get("pageErrors"):
            failures.append(f"browser errors in {rep}")
            continue
        shot = project / data["screenshotPath"]
        ok_s, msg_s = check_file(shot)
        if not ok_s:
            failures.append(msg_s)
        else:
            confirmed.append(f"{cap['mode']}/{cap['state']}: {msg_s}")

    for art in manifest.get("artifacts", []):
        ok_a, msg_a = check_file(project / art)
        if ok_a:
            confirmed.append(msg_a)
        else:
            failures.append(msg_a)

    for c in confirmed:
        print(f"  ok    {c}")
    for f in failures:
        print(f"  FAIL  {f}")
    return 1 if failures else 0

if __name__ == "__main__":
    raise SystemExit(main())
