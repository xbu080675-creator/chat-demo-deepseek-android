#!/usr/bin/env python3
"""Transform the complete tested Linux candidate into a signed-APK asset.
No package pruning or guest execution; only host-specific paths are excluded.
The APK signature authenticates the asset; each regular file has a SHA-256.
"""
import argparse
import hashlib
import io
import posixpath
import tarfile
import zipfile
from pathlib import Path

LIMIT = 200_000
MAX_BYTES = 8 * 1024**3
MAX_FILE = 2 * 1024**3
HERE = Path(__file__).resolve().parent

def path_of(raw):
    if not raw or raw.startswith("/") or "\\" in raw or any(ord(c) < 32 or ord(c) == 127 for c in raw):
        raise ValueError(f"invalid path: {raw!r}")
    parts = raw.split("/")
    if ".." in parts:
        raise ValueError(f"invalid path: {raw!r}")
    return "/".join(p for p in parts if p not in ("", "."))

def virtual_link(name, target):
    if not target or "\\" in target or any(ord(c) < 32 or ord(c) == 127 for c in target):
        raise ValueError(f"invalid link: {name!r}")
    parts = [] if target.startswith("/") else name.split("/")[:-1]
    for p in target.split("/"):
        if p in ("", "."):
            continue
        if p == "..":
            if not parts:
                raise ValueError(f"link outside guest root: {name!r}")
            parts.pop()
        else:
            parts.append(p)
    return "/".join(parts)

def excluded(name):
    return name in (".dockerenv", "etc/hostname", "etc/hosts", "etc/resolv.conf") or any(
        name.startswith(prefix + "/") for prefix in ("dev", "proc", "sys", "home/harness/.npm"))

def pack(source, dest):
    rows, extra, total = {}, {}, 0
    with tarfile.open(source, "r|gz") as t:
        for i, m in enumerate(t, 1):
            if i > LIMIT:
                raise ValueError("too many entries")
            name = path_of(m.name)
            if not name:
                if not m.isdir():
                    raise ValueError("invalid root")
                continue
            if excluded(name):
                continue
            if name in rows or name == "__manifest.tsv":
                raise ValueError("duplicate or reserved entry: " + name)
            if getattr(m, "sparse", None):
                raise ValueError("sparse entry: " + name)
            # Remove special permission bits; files belong to the Android app.
            mode = 0o700 if m.isdir() else (0o700 if m.mode & 0o111 else 0o600)
            if m.isreg():
                if not 0 <= m.size <= MAX_FILE:
                    raise ValueError("file size limit")
                total += m.size
                if total > MAX_BYTES:
                    raise ValueError("expanded size limit")
                with t.extractfile(m) as f:
                    digest = hashlib.file_digest(f, "sha256").hexdigest()
                rows[name] = ("f", mode, str(m.size), digest)
            elif m.isdir():
                rows[name] = ("d", mode, "", "")
            elif m.issym():
                virtual_link(name, m.linkname)
                rows[name] = ("s", 0, m.linkname, "")
            elif m.islnk():
                rows[name] = ("h", 0, path_of(m.linkname), "")
            else:
                raise ValueError("unexpected special file: " + name)
    def add(name, data):
        nonlocal total
        if name in rows:
            raise ValueError("extra path collision: " + name)
        rows[name] = ("f", 0o600, str(len(data)), hashlib.sha256(data).hexdigest())
        extra[name] = data
        total += len(data)
    add("opt/chatdemo/android-check/smoke.mjs", (HERE/"smoke.mjs").read_bytes())
    add("opt/chatdemo/android-check/run-user-text.mjs", (HERE/"run-user-text.mjs").read_bytes())
    add("opt/chatdemo/android-check/upstream.json", (HERE/"upstream.json").read_bytes())
    add("opt/chatdemo/android-check/proc-stat", ("cpu 1 0 1 1 0 0 0 0 0 0\n"+"".join(f"cpu{i} 1 0 1 1 0 0 0 0 0 0\n" for i in range(8))).encode())
    add("opt/chatdemo/android-check/proc-loadavg", b"0.00 0.00 0.00 1/1 1\n")
    add("opt/chatdemo/android-check/proc-uptime", b"1.00 1.00\n")
    add("etc/hosts", b"127.0.0.1 localhost\n::1 localhost\n")
    add("etc/resolv.conf", b"# Offline smoke only\n")
    for name in ("dev", "proc", "sys", "tmp", "dev/shm", "dev/fd"):
        rows.setdefault(name, ("d", 0o700, "", ""))
    for name in ("dev/null", "dev/urandom", "dev/random", "proc/stat", "proc/loadavg", "proc/uptime"):
        if name not in rows:
            add(name, b"")
    for name in list(rows):
        parent = posixpath.dirname(name)
        while parent:
            row = rows.setdefault(parent, ("d", 0o700, "", ""))
            if row[0] != "d":
                raise ValueError("non-directory parent: " + name)
            parent = posixpath.dirname(parent)
        row = rows[name]
        if row[0] == "h" and rows.get(row[2], ("",))[0] != "f":
            raise ValueError("unresolved hardlink: " + name)
    if len(rows) > LIMIT or total > MAX_BYTES:
        raise ValueError("manifest limit")
    manifest = "".join(f"{k}\t{mode:o}\t{name}\t{value}\t{digest}\n"
                       for name, (k, mode, value, digest) in sorted(rows.items())).encode()
    identity = hashlib.sha256(manifest).hexdigest()
    with zipfile.ZipFile(dest, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=1, allowZip64=True) as z:
        z.writestr("__manifest.tsv", f"chatdemo-rootfs-v1\t{identity}\t{total}\n".encode()+manifest)
        with tarfile.open(source, "r|gz") as t:
            for m in t:
                name = path_of(m.name)
                if not name or excluded(name) or not m.isreg():
                    continue
                with t.extractfile(m) as f, z.open(name, "w", force_zip64=m.size>=2**31-1) as out:
                    while chunk := f.read(1024*1024):
                        out.write(chunk)
        for name, data in extra.items():
            z.writestr(name, data)
    print(f"Complete guest asset: {len(rows)} entries, {total} bytes expanded, manifest {identity}")

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    pack(args.source, args.output)
