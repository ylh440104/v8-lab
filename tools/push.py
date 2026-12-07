#!/usr/bin/env python3
"""Tiny GitHub Contents-API pusher (the SD card's FUSE fs cannot host .git).

Usage: GH=<token> python3 tools/push.py [file ...]   (defaults to all tracked files)
"""
import base64
import json
import os
import subprocess
import sys

TOKEN = os.environ["GH"]
OWNER, REPO = "ylh440104", "v8-lab"
ROOT = "/sdcard/v8-lab"
DEFAULT_FILES = [
    ".github/workflows/build-v8.yml",
    ".github/workflows/test.yml",
    "README.md",
    "pocs/smoke.js",
    "tools/push.py",
]


def api(path, method="GET", body=None):
    cmd = [
        "curl", "-sS", "-X", method,
        "-H", "Authorization: Bearer " + TOKEN,
        "-H", "Accept: application/vnd.github+json",
        "https://api.github.com" + path,
    ]
    if body is not None:
        cmd += ["-H", "Content-Type: application/json", "-d", json.dumps(body)]
    out = subprocess.run(cmd, capture_output=True, text=True).stdout
    try:
        return json.loads(out)
    except Exception:
        return {"raw": out}


def push(path):
    full = os.path.join(ROOT, path)
    with open(full, "rb") as f:
        data = f.read()
    cur = api(f"/repos/{OWNER}/{REPO}/contents/{path}")
    body = {"message": "update " + path, "content": base64.b64encode(data).decode()}
    if isinstance(cur, dict) and cur.get("sha"):
        body["sha"] = cur["sha"]
    res = api(f"/repos/{OWNER}/{REPO}/contents/{path}", "PUT", body)
    if isinstance(res, dict) and res.get("commit"):
        print(f"{path}: {res['commit']['sha'][:9]}")
    else:
        print(f"{path}: FAILED {str(res)[:300]}")


if __name__ == "__main__":
    for p in (sys.argv[1:] or DEFAULT_FILES):
        push(p)
