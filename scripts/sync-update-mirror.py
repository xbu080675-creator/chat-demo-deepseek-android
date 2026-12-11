#!/usr/bin/env python3
"""Sync a selected public signed release to an HTTPS static mirror. No credentials."""
import argparse, hashlib, json, os, pathlib, re, tempfile, urllib.request
from urllib.parse import urlparse
REPO="xbu080675-creator/chat-demo-deepseek-android"
HOSTS={"github.com","api.github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"}
MAX=2*1024**3
class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u=urlparse(newurl)
        if u.scheme!="https" or u.hostname not in HOSTS or u.username or u.password or u.port not in (None,443):
            raise ValueError("Unexpected redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)
OPENER=urllib.request.build_opener(Redirect())
def get(url):
    return OPENER.open(urllib.request.Request(url,headers={"User-Agent":"ChatDemoUpdateMirror","Accept-Encoding":"identity"}),timeout=60)
def write_atomic(path,data):
    fd,tmp=tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd,"wb") as f:
            f.write(data);f.flush();os.fsync(f.fileno())
        os.chmod(tmp,0o644);os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
def sync(version,channel,dest):
    if not re.fullmatch(r"(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})",version):raise ValueError("Invalid version")
    tag="v"+version+("-test" if channel=="test" else "")
    with get("https://api.github.com/repos/"+REPO+"/releases/tags/"+tag) as res:
        raw=res.read(1024*1024+1)
    if len(raw)>1024*1024:raise ValueError("Metadata limit")
    release=json.loads(raw)
    if release["tag_name"]!=tag or release["draft"] or release["prerelease"]!=(channel=="test"):raise ValueError("Wrong release channel")
    name="chat-demo-android-v"+version+".apk"
    asset=next(x for x in release["assets"] if x["name"]==name)
    digest=asset.get("digest","")
    if not re.fullmatch(r"sha256:[a-f0-9]{64}",digest) or not 0<asset["size"]<=MAX:raise ValueError("Invalid asset metadata")
    dest.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(dir=dest)
    try:
        with os.fdopen(fd,"wb") as out,get("https://github.com/"+REPO+"/releases/download/"+tag+"/"+name) as res:
            h=hashlib.sha256();n=0
            while chunk:=res.read(1024*1024):
                n+=len(chunk)
                if n>asset["size"]:raise ValueError("Size mismatch")
                h.update(chunk);out.write(chunk)
            if n!=asset["size"] or h.hexdigest()!=digest[7:]:raise ValueError("Hash mismatch")
            out.flush();os.fsync(out.fileno())
        os.chmod(tmp,0o644);os.replace(tmp,dest/name)
        write_atomic(dest/(channel+".json"),(json.dumps({"schema":1,"channel":channel,"version":version,"sha256":digest[7:],"size":n},indent=2)+"\n").encode())
        print(f"Synced {name}: {n} bytes")
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("version");p.add_argument("channel",choices=["stable","test"]);p.add_argument("destination",type=pathlib.Path);a=p.parse_args();sync(a.version,a.channel,a.destination)
