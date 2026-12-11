"""Build-only, pinned noncommercial art import. No runtime web requests."""
import hashlib,json,pathlib,shutil,sys,urllib.request
root=pathlib.Path(__file__).resolve().parents[1]/"assets"/"mascot"
meta=json.loads((root/"source.json").read_text())
dest=pathlib.Path(sys.argv[1]);dest.mkdir(parents=True,exist_ok=True)
for row in meta["files"]:
    url=f"https://raw.githubusercontent.com/{meta['repository']}/{meta['commit']}/{row['path']}"
    with urllib.request.urlopen(url,timeout=40) as response:
        data=response.read(row["size"]+1)
    digest=hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
    if len(data)!=row["size"] or digest!=row["sha"]:
        raise SystemExit("Mascot asset verification failed: "+row["name"])
    (dest/row["name"]).write_bytes(data)
for name in ("ATTRIBUTION.md","LICENSE.txt","source.json"):
    shutil.copyfile(root/name,dest/name)
