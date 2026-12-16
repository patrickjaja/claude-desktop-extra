#!/usr/bin/env python3
"""Incremental Nim patch binary cache helper for auto-update CI."""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

CATEGORIES = ("linux", "core", "community")
STATIC_READ_RE = re.compile(r'staticRead\(\s*"([^"]+)"\s*\)')


def get_nim_version(override: str | None) -> str:
    if override is not None:
        return override.strip()
    out = subprocess.check_output(["nim", "--version"], text=True, stderr=subprocess.STDOUT)
    return out.splitlines()[0].strip() if out.strip() else "unknown"


def sha256_file(path: str) -> str:
    if not os.path.isfile(path):
        return "MISSING"
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def parse_makefile(makefile_path: str) -> tuple[str, dict[str, list[str]]]:
    """Return (recipe_signature, {target_rel: [dep_paths_relative_to_patches_dir]})."""
    with open(makefile_path, "r", encoding="utf-8") as f:
        raw_lines = f.read().splitlines()

    # Join backslash-continued lines for dependency parsing.
    joined: list[str] = []
    buf = ""
    for line in raw_lines:
        if buf:
            buf += " " + line.lstrip()
        else:
            buf = line
        if buf.endswith("\\"):
            buf = buf[:-1].rstrip()
        else:
            joined.append(buf)
            buf = ""
    if buf:
        joined.append(buf)

    sig_lines: list[str] = []
    in_pattern_rule = False
    deps: dict[str, list[str]] = {}

    for line in raw_lines:
        stripped = line.strip()
        if stripped.startswith("NIM") and ("=" in stripped):
            sig_lines.append(stripped)
        elif stripped.startswith("%:"):
            in_pattern_rule = True
            sig_lines.append(stripped)
        elif in_pattern_rule:
            if line.startswith("\t"):
                sig_lines.append(line)
            else:
                in_pattern_rule = False

    for line in joined:
        s = line.strip()
        if not s or s.startswith("#") or ":" not in s:
            continue
        if s.startswith("%:") or s.startswith(".PHONY") or s.startswith(".DEFAULT_GOAL"):
            continue
        target, rhs = s.split(":", 1)
        target = target.strip()
        if any(target.startswith(cat + "/") for cat in CATEGORIES) and "=" not in target:
            dep_list = [tok for tok in rhs.split() if tok]
            deps.setdefault(target, []).extend(dep_list)

    return "\n".join(sig_lines), deps


def discover_targets(patches_dir: str) -> list[str]:
    targets: list[str] = []
    for cat in CATEGORIES:
        cat_dir = os.path.join(patches_dir, cat)
        if not os.path.isdir(cat_dir):
            continue
        for name in sorted(os.listdir(cat_dir)):
            if name.endswith(".nim"):
                targets.append(f"{cat}/{name[:-4]}")
    return targets


def compute_hashes(work_dir: str, nim_version: str) -> dict[str, str]:
    patches_dir = os.path.join(work_dir, "patches")
    makefile_path = os.path.join(patches_dir, "Makefile")
    recipe_sig, mk_deps = parse_makefile(makefile_path)
    targets = discover_targets(patches_dir)

    hashes: dict[str, str] = {}
    for rel in targets:
        nim_path = os.path.join(patches_dir, f"{rel}.nim")
        nim_dir = os.path.dirname(nim_path)

        h = hashlib.sha256()
        h.update(nim_version.encode("utf-8"))
        h.update(b"\0")
        h.update(recipe_sig.encode("utf-8"))
        h.update(b"\0")
        h.update(sha256_file(nim_path).encode("utf-8"))
        h.update(b"\0")

        dep_set: list[tuple[str, str]] = []
        for dep in mk_deps.get(rel, []):
            dep_abs = os.path.normpath(os.path.join(patches_dir, dep))
            dep_set.append((f"mk:{dep}", sha256_file(dep_abs)))

        with open(nim_path, "r", encoding="utf-8", errors="replace") as f:
            src_text = f.read()
        for m in STATIC_READ_RE.finditer(src_text):
            sr_rel = m.group(1)
            sr_abs = os.path.normpath(os.path.join(nim_dir, sr_rel))
            dep_set.append((f"sr:{sr_rel}", sha256_file(sr_abs)))

        for key, digest in sorted(set(dep_set)):
            h.update(key.encode("utf-8"))
            h.update(b"=")
            h.update(digest.encode("utf-8"))
            h.update(b"\0")

        hashes[rel] = h.hexdigest()
    return hashes


def remove_stale_binaries(patches_dir: str, valid_targets: set[str]) -> None:
    for cat in CATEGORIES:
        cat_dir = os.path.join(patches_dir, cat)
        if not os.path.isdir(cat_dir):
            continue
        for name in os.listdir(cat_dir):
            if name.endswith(".nim") or name.startswith("."):
                continue
            rel = f"{cat}/{name}"
            full = os.path.join(cat_dir, name)
            if os.path.isfile(full) and rel not in valid_targets:
                os.remove(full)


def cmd_restore(cache_dir: str, work_dir: str, nim_version: str) -> int:
    patches_dir = os.path.join(work_dir, "patches")
    current_hashes = compute_hashes(work_dir, nim_version)
    remove_stale_binaries(patches_dir, set(current_hashes))

    manifest_path = os.path.join(cache_dir, "manifest.json")
    if not os.path.isfile(manifest_path):
        print(f"nim-cache restore: no manifest in {cache_dir}; building all {len(current_hashes)} target(s)")
        return 0

    try:
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"nim-cache restore: unreadable manifest ({exc}); building all {len(current_hashes)} target(s)")
        return 0

    if manifest.get("nim_version") != nim_version:
        print(
            f"nim-cache restore: nim version mismatch "
            f"(cached={manifest.get('nim_version')!r}, current={nim_version!r}); "
            f"building all {len(current_hashes)} target(s)"
        )
        return 0

    cached_targets = manifest.get("targets") or {}
    restored = 0
    to_build = 0
    for rel, expected_hash in current_hashes.items():
        dst = os.path.join(patches_dir, rel)
        src = os.path.join(cache_dir, "bins", rel)
        if (
            cached_targets.get(rel) == expected_hash
            and os.path.isfile(src)
            and os.access(src, os.X_OK)
        ):
            shutil.copy2(src, dst)
            os.chmod(dst, 0o755)
            os.utime(dst, None)
            restored += 1
        else:
            if os.path.exists(dst):
                os.remove(dst)
            to_build += 1

    print(f"nim-cache restore: {restored} restored, {to_build} to build (nim {nim_version})")
    return 0


def cmd_save(cache_dir: str, work_dir: str, nim_version: str) -> int:
    patches_dir = os.path.join(work_dir, "patches")
    current_hashes = compute_hashes(work_dir, nim_version)
    os.makedirs(cache_dir, exist_ok=True)

    bins_dir = os.path.join(cache_dir, "bins")
    bins_tmp = os.path.join(cache_dir, "bins.tmp")
    if os.path.exists(bins_tmp):
        shutil.rmtree(bins_tmp)
    os.makedirs(bins_tmp, exist_ok=True)

    saved_targets: dict[str, str] = {}
    for rel, digest in current_hashes.items():
        src = os.path.join(patches_dir, rel)
        if os.path.isfile(src) and os.access(src, os.X_OK):
            dst = os.path.join(bins_tmp, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            os.chmod(dst, 0o755)
            saved_targets[rel] = digest

    if os.path.exists(bins_dir):
        shutil.rmtree(bins_dir)
    os.replace(bins_tmp, bins_dir)

    manifest_path = os.path.join(cache_dir, "manifest.json")
    fd, tmp_manifest = tempfile.mkstemp(prefix="manifest.", suffix=".json", dir=cache_dir)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"nim_version": nim_version, "targets": saved_targets}, f, indent=2, sort_keys=True)
            f.write("\n")
        os.replace(tmp_manifest, manifest_path)
    finally:
        if os.path.exists(tmp_manifest):
            os.remove(tmp_manifest)

    print(f"nim-cache save: {len(saved_targets)} binary(ies) cached (nim {nim_version})")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Incremental Nim patch binary cache helper")
    parser.add_argument("action", choices=("restore", "save"))
    parser.add_argument("cache_dir")
    parser.add_argument("work_dir")
    parser.add_argument("--nim-version", default=None)
    args = parser.parse_args()

    nim_ver = get_nim_version(args.nim_version)
    if args.action == "restore":
        return cmd_restore(args.cache_dir, args.work_dir, nim_ver)
    return cmd_save(args.cache_dir, args.work_dir, nim_ver)


if __name__ == "__main__":
    sys.exit(main())
