#!/usr/bin/env python3
"""Recompress a frozen guest without changing its manifest or any file content."""
import hashlib, pathlib, shutil, sys, zipfile
def digest(stream):
    return hashlib.file_digest(stream,"sha256").hexdigest()
def recompress(source,dest):
    source,dest=pathlib.Path(source),pathlib.Path(dest)
    assert source.resolve()!=dest.resolve()
    with zipfile.ZipFile(source) as old:
        names=old.namelist()
        assert len(names)==len(set(names)) and names[0]=="__manifest.tsv"
        manifest=old.read("__manifest.tsv")
        header,body=manifest.split(b"\n",1)
        assert hashlib.sha256(body).hexdigest().encode()==header.split(b"\t")[1]
        rows=[line.split("\t") for line in body.decode("utf-8").splitlines()]
        files={name:(int(value),sha) for kind,mode,name,value,sha in rows if kind=="f"}
        assert set(names)==set(files)|{"__manifest.tsv"}
        with zipfile.ZipFile(dest,"x",compression=zipfile.ZIP_DEFLATED,compresslevel=9,allowZip64=True) as new:
            new.writestr("__manifest.tsv",manifest)
            for name in names[1:]:
                with old.open(name) as src,new.open(name,"w",force_zip64=old.getinfo(name).file_size>=2**31-1) as dst:
                    shutil.copyfileobj(src,dst,1024*1024)
    with zipfile.ZipFile(dest) as new:
        assert new.namelist()==names and new.read("__manifest.tsv")==manifest
        for name,(size,sha) in files.items():
            assert new.getinfo(name).file_size==size
            with new.open(name) as f: assert digest(f)==sha,name
    before,after=source.stat().st_size,dest.stat().st_size
    if after>=before:
        dest.unlink();shutil.copyfile(source,dest);after=before
    print(f"Verified lossless rootfs compression: {before} -> {after} bytes; saved {before-after} bytes")
if __name__=="__main__":
    recompress(sys.argv[1],sys.argv[2])
