#!/usr/bin/env python3
"""Package the built extension into dist/ chromium (.zip) + firefox (.xpi) archives.

Firefox installs an .xpi directly; Chromium only accepts .zip (load unpacked) or
.crx, never .xpi, so the two targets keep their own extension.

The bundled grunt-contrib-compress/archiver (0.11) writes corrupt entries for
files larger than 64 KiB on modern Node, so packaging is done here with the
stdlib zipfile module, using the same layout as `grunt release`:

  * everything under omega-target-chromium-extension/build/
  * plus manifest.json generated from overlay/manifest.json (chromium) or
    overlay/manifest-firefox.json (firefox), with the "downloads" permission
    stripped, exactly like the `manifest` grunt task.

Each target is written twice in one run under a single version (both overlay
manifests must agree): under its versioned name
(ZeroOmega-Chromium-<version>.zip / ZeroOmega-Firefox-<version>.xpi - the name
the CI release publishes and the one handed to the user, so a build file always
says which version it is) and under the legacy version-agnostic alias
(chromium-release.zip / firefox-release.xpi) that .github/workflows/release.yml
copies into release-assets/.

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

# (label, overlay manifest, legacy alias name, versioned name template)
TARGETS = [
    ("chromium", os.path.join(EXT, "overlay", "manifest.json"), "chromium-release.zip",
     "ZeroOmega-Chromium-{version}.zip"),
    ("firefox", os.path.join(EXT, "overlay", "manifest-firefox.json"), "firefox-release.xpi",
     "ZeroOmega-Firefox-{version}.xpi"),
]


def read_manifest(source):
    with open(source, encoding="utf-8-sig") as f:
        return json.load(f)


def manifest_for(source):
    manifest = read_manifest(source)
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

    versions = {read_manifest(m)["version"] for _, m, _, _ in TARGETS}
    if len(versions) != 1:
        print("overlay manifests disagree on the version: %s" % sorted(versions), file=sys.stderr)
        return 1
    version = versions.pop()

    # dist/ holds the current build pair only: drop versioned archives of older builds.
    for name in os.listdir(DIST):
        if name.startswith("ZeroOmega-") and name.endswith((".zip", ".xpi")):
            try:
                os.remove(os.path.join(DIST, name))
            except OSError as exc:
                print("could not remove stale %s: %s" % (name, exc), file=sys.stderr)

    for target_dir, manifest_path, alias, versioned in TARGETS:
        vname = versioned.format(version=version)
        archive = package(target_dir, manifest_path, os.path.join(DIST, vname))
        with open(archive, "rb") as src:
            data = src.read()
        with open(os.path.join(DIST, alias), "wb") as dst:
            dst.write(data)
        with zipfile.ZipFile(archive) as zf:
            bad = zf.testzip()
            count = len(zf.namelist())
            inner = json.loads(zf.read("manifest.json").decode("utf-8"))["version"]
        ok = bad is None and inner == version
        print("%-32s %d bytes  %d entries, v%s, %s" % (
            vname, os.path.getsize(archive), count, inner,
            "OK" if ok else "CORRUPT: %r" % (bad,)))
        if not ok:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
