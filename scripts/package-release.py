#!/usr/bin/env python3
"""Package the built extension into dist/ chromium + firefox .xpi archives.

Both targets are emitted as .xpi (a zip container by another name): Firefox installs
the file as-is, and the Chromium package unzips to the same load-unpacked folder.

The bundled grunt-contrib-compress/archiver (0.11) writes corrupt entries for
files larger than 64 KiB on modern Node, so packaging is done here with the
stdlib zipfile module, using the same layout as `grunt release`:

  * everything under omega-target-chromium-extension/build/
  * plus manifest.json generated from overlay/manifest.json (chromium) or
    overlay/manifest-firefox.json (firefox), with the "downloads" permission
    stripped, exactly like the `manifest` grunt task.

Usage:  python scripts/package-release.py
"""

import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, "omega-target-chromium-extension")
BUILD = os.path.join(EXT, "build")
DIST = os.path.join(ROOT, "dist")

TARGETS = [
    ("chromium", os.path.join(EXT, "overlay", "manifest.json"), "chromium-release.xpi"),
    ("firefox", os.path.join(EXT, "overlay", "manifest-firefox.json"), "firefox-release.xpi"),
]


def manifest_for(source):
    with open(source, encoding="utf-8") as f:
        manifest = json.load(f)
    manifest["permissions"] = [p for p in manifest.get("permissions", []) if p != "downloads"]
    return json.dumps(manifest, separators=(",", ":")).encode("utf-8")


def package(target_dir, manifest_path, archive):
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(BUILD):
            dirnames.sort()
            for name in sorted(filenames):
                if name in ("manifest.json", "manifest-firefox.json"):
                    continue
                full = os.path.join(dirpath, name)
                arc = os.path.relpath(full, BUILD).replace(os.sep, "/")
                zf.write(full, arc)
        zf.writestr("manifest.json", manifest_for(manifest_path))
    return archive


def main():
    if not os.path.isdir(BUILD) or not os.listdir(BUILD):
        print("build/ is empty - run the grunt build first", file=sys.stderr)
        return 1
    os.makedirs(DIST, exist_ok=True)
    for target_dir, manifest_path, name in TARGETS:
        archive = package(target_dir, manifest_path, os.path.join(DIST, name))
        with zipfile.ZipFile(archive) as zf:
            bad = zf.testzip()
            count = len(zf.namelist())
        print("%-22s %d entries, %s" % (name, count, "OK" if bad is None else "CORRUPT: " + bad))
        if bad is not None:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
