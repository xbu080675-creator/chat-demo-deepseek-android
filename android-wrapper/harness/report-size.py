#!/usr/bin/env python3
"""Build-only size inventory, does not extract or change signed payloads."""
import collections, json, pathlib, sys, zipfile
def report(apk, guest):
    groups=collections.defaultdict(lambda: {"packedBytes":0,"fileBytes":0,"hardlinkCopyBytes":0,"entries":0})
    def group(name):
        for prefix in ("opt/chatdemo/harness/node_modules","usr/local/lib/node_modules","usr/local/include","usr/local/bin","usr/share/doc","usr/share/man","usr/lib/gcc","usr/lib","usr/bin","var/lib","usr/share","opt/chatdemo"):
            if name==prefix or name.startswith(prefix+"/"):
                return prefix
        return "/".join(name.split("/")[:2])
    with zipfile.ZipFile(guest) as z:
        manifest=z.read("__manifest.tsv").decode("utf-8").splitlines()
        rows=[line.split("\t") for line in manifest[1:]]
        files={name:(int(value),digest) for kind,mode,name,value,digest in rows if kind=="f"}
        hashes=collections.defaultdict(list)
        for kind,mode,name,value,digest in rows:
            g=groups[group(name)];g["entries"]+=1
            if kind=="f":
                entry=z.getinfo(name);g["packedBytes"]+=entry.compress_size;g["fileBytes"]+=int(value)
                hashes[digest].append((name,int(value)))
            elif kind=="h":
                g["hardlinkCopyBytes"]+=files[value][0]
        duplicate=sum((len(v)-1)*v[0][1] for v in hashes.values())
        largest=sorted(({"path":n,"bytes":s} for n,(s,_) in files.items()),key=lambda e:e["bytes"],reverse=True)[:40]
    with zipfile.ZipFile(apk) as z:
        sections=collections.defaultdict(int)
        for e in z.infolist():
            key="guest" if e.filename=="assets/harness/rootfs.zip" else "/".join(e.filename.split("/")[:2]) if e.filename.startswith(("lib/","assets/")) else e.filename.split("/")[0]
            sections[key]+=e.compress_size
    return {"apkBytes":pathlib.Path(apk).stat().st_size,"guestZipBytes":pathlib.Path(guest).stat().st_size,
        "regularBytes":sum(v["fileBytes"] for v in groups.values()),"hardlinkCopyBytes":sum(v["hardlinkCopyBytes"] for v in groups.values()),
        "duplicateRegularContentBytes":duplicate,"guestGroups":dict(sorted(groups.items(),key=lambda p:p[1]["fileBytes"]+p[1]["hardlinkCopyBytes"],reverse=True)),
        "apkSections":dict(sorted(sections.items(),key=lambda p:p[1],reverse=True)),"largestFiles":largest}
if __name__=="__main__":
    data=report(sys.argv[1],sys.argv[2]);pathlib.Path(sys.argv[3]).write_text(json.dumps(data,indent=2)+"\n")
    print(json.dumps(data,indent=2))
