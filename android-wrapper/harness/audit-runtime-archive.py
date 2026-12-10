#!/usr/bin/env python3
"""Offline candidate audit; never extracts, executes, installs or certifies Android."""
import argparse
import hashlib
import json
import os
import posixpath
import re
import tarfile
import tempfile
from pathlib import Path
import io
import unittest

LIMIT = 200_000
MAX_BYTES = 8 * 1024**3
MAX_FILE = 2 * 1024**3

def clean_name(raw):
    if not raw or raw.startswith("/") or "\\" in raw or any(ord(c) < 32 for c in raw):
        raise ValueError(f"invalid archive path: {raw!r}")
    parts = raw.split("/")
    if ".." in parts:
        raise ValueError(f"parent traversal: {raw!r}")
    return "/".join(p for p in parts if p not in ("", "."))

def link_target(name, raw, hard=False):
    if not raw or "\\" in raw or any(ord(c) < 32 for c in raw):
        raise ValueError(f"invalid link: {name!r}")
    if hard:
        target = clean_name(raw)
        if not target:
            raise ValueError("empty hard link")
        return target
    # Absolute symbolic targets are virtual-root paths, NOT host paths.
    # Reject relative traversal above the virtual root, even if a kernel
    # would clamp it. Future extraction must never dereference these links.
    parts = [] if raw.startswith("/") else name.split("/")[:-1]
    for p in raw.split("/"):
        if p in ("", "."):
            continue
        if p == "..":
            if not parts:
                raise ValueError(f"link escapes virtual root: {name!r}")
            parts.pop()
        else:
            parts.append(p)
    return "/".join(parts)

def audit(path):
    entries = {}
    total = 0
    with open(path, "rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
        source.seek(0)
        with tarfile.open(fileobj=source, mode="r|gz") as archive:
            for index, member in enumerate(archive, 1):
                if index > LIMIT:
                    raise ValueError("entry limit exceeded")
                name = clean_name(member.name)
                if not name:
                    if not member.isdir():
                        raise ValueError("non-directory root")
                    continue
                if name in entries:
                    raise ValueError(f"duplicate entry: {name}")
                if member.mode & 0o6000:
                    raise ValueError(f"setuid/setgid requires removal/review: {name}")
                if getattr(member, "sparse", None) or any(k.startswith("GNU.sparse") for k in member.pax_headers):
                    raise ValueError(f"sparse entry not supported: {name}")
                row = {"mode": member.mode & 0o777, "size": member.size}
                if member.isreg():
                    if not 0 <= member.size <= MAX_FILE:
                        raise ValueError(f"file size limit: {name}")
                    total += member.size
                    if total > MAX_BYTES:
                        raise ValueError("expanded size limit exceeded")
                    row["type"] = "file"
                    handle = archive.extractfile(member)
                    if handle is None:
                        raise ValueError(f"unreadable member: {name}")
                    with handle:
                        row["sha256"] = hashlib.file_digest(handle, "sha256").hexdigest()
                elif member.isdir():
                    row["type"] = "directory"
                elif member.issym() or member.islnk():
                    hard = member.islnk()
                    row.update(type="hardlink" if hard else "symlink", target=member.linkname,
                               virtualTarget=link_target(name, member.linkname, hard))
                else:
                    raise ValueError(f"unsupported special entry: {name}")
                entries[name] = row
    for name, row in entries.items():
        parent = posixpath.dirname(name)
        while parent:
            if parent in entries and entries[parent]["type"] != "directory":
                raise ValueError(f"entry below non-directory: {name}")
            parent = posixpath.dirname(parent)
        if row["type"] == "hardlink" and entries.get(row["virtualTarget"], {}).get("type") != "file":
            raise ValueError(f"hardlink must reference a regular file: {name}")
    if not entries:
        raise ValueError("empty archive")
    return {"schema": 1, "purpose": "host-candidate-audit-only",
            "androidRunnable": False, "archiveSha256": digest,
            "expandedRegularBytes": total, "entryCount": len(entries),
            "entries": [{"path": k, **v} for k, v in sorted(entries.items())]}

class AuditTests(unittest.TestCase):
    def run_fixture(self, rows):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "fixture.tar.gz"
            with tarfile.open(p, "w:gz") as t:
                for name, kind, target in rows:
                    item = tarfile.TarInfo(name)
                    item.type = kind
                    item.linkname = target
                    payload = b"hello" if kind == tarfile.REGTYPE else b""
                    item.size = len(payload)
                    t.addfile(item, io.BytesIO(payload) if payload else None)
            return audit(p)
    def test_regular_and_link(self):
        r = self.run_fixture([("usr/bin/node", tarfile.REGTYPE, ""),
                              ("bin", tarfile.SYMTYPE, "usr/bin")])
        self.assertFalse(r["androidRunnable"])
        self.assertEqual(r["expandedRegularBytes"], 5)
        self.assertEqual(r["entryCount"], 2)
    def test_rejects_path_escape(self):
        for name in ("../outside", "/outside", "a/../../outside"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.run_fixture([(name, tarfile.REGTYPE, "")])
    def test_rejects_link_escape(self):
        with self.assertRaises(ValueError):
            self.run_fixture([("a", tarfile.SYMTYPE, "../outside")])
    def test_rejects_link_parent(self):
        with self.assertRaises(ValueError):
            self.run_fixture([("a", tarfile.SYMTYPE, "/usr"), ("a/file", tarfile.REGTYPE, "")])
    def test_rejects_special_and_duplicate(self):
        for rows in [[("fifo", tarfile.FIFOTYPE, "")],
                     [("a", tarfile.REGTYPE, ""), ("./a", tarfile.REGTYPE, "")]]:
            with self.assertRaises(ValueError):
                self.run_fixture(rows)
    def test_hardlink(self):
        self.assertEqual(self.run_fixture([("a", tarfile.REGTYPE, ""), ("b", tarfile.LNKTYPE, "a")])["entryCount"], 2)
        with self.assertRaises(ValueError):
            self.run_fixture([("b", tarfile.LNKTYPE, "missing")])

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", nargs="?", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(AuditTests)
        raise SystemExit(0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1)
    if not args.archive or not args.output:
        parser.error("archive and --output are required")
    if args.archive.resolve() == args.output.resolve():
        parser.error("output must differ from archive")
    try:
        result = audit(args.archive)
        # Exclusive create: do not replace a previously reviewed manifest.
        with args.output.open("x", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=True, indent=2)
            f.write("\n")
    except (ValueError, OSError, tarfile.TarError) as exc:
        parser.exit(1, f"audit rejected: {exc}\n")

if __name__ == "__main__":
    main()
