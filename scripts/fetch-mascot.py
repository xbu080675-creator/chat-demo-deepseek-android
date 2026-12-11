"""Build-only import; pinned transparent WebM to DSH Go-style sprite pack."""
import hashlib,json,math,pathlib,shutil,subprocess,sys,tempfile,urllib.request,urllib.parse
from PIL import Image
root=pathlib.Path(__file__).resolve().parents[1]/"assets"/"mascot"
meta=json.loads((root/"source.json").read_text())
dest=pathlib.Path(sys.argv[1]);dest.mkdir(parents=True,exist_ok=True)
animations={}
for row in meta["files"]:
    url=f"https://raw.githubusercontent.com/{meta['repository']}/{meta['commit']}/"+urllib.parse.quote(row["path"])
    with urllib.request.urlopen(url,timeout=40) as response:data=response.read(row["size"]+1)
    digest=hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
    if len(data)!=row["size"] or digest!=row["sha"]:raise SystemExit("Mascot verification failed: "+row["name"])
    with tempfile.TemporaryDirectory() as temp:
        path=pathlib.Path(temp);source=path/"source.webm";source.write_bytes(data)
        codec=subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-show_entries","stream=codec_name","-of","default=nw=1:nk=1",str(source)],text=True).strip()
        decoder={"vp8":"libvpx","vp9":"libvpx-vp9"}[codec]
        subprocess.run(["ffmpeg","-v","error","-c:v",decoder,"-i",str(source),"-vf","fps=12,scale=288:288:force_original_aspect_ratio=decrease,format=rgba,pad=288:288:(ow-iw)/2:oh-ih:color=black@0","-frames:v","240","-c:v","png","-threads","1",str(path/"frame-%04d.png")],check=True)
        frames=[]
        for frame in sorted(path.glob("frame-*.png")):
            with Image.open(frame) as im:
                image=im.convert("RGBA")
                alpha=image.getchannel("A")
                if alpha.getextrema()[0]==255 or alpha.getextrema()[1]==0:raise SystemExit("Expected transparent visible single-character frame: "+row["name"])
                # Reject opaque white outer corners; never remove white character details.
                if any(image.getpixel(p)[3]>20 for p in [(0,0),(287,0),(0,287),(287,287)]):raise SystemExit("Unexpected opaque corner: "+row["name"])
                frames.append(image)
        if not frames:raise SystemExit("No animation frames")
        cols=min(12,len(frames));sheet=Image.new("RGBA",(288*cols,288*math.ceil(len(frames)/cols)))
        for i,im in enumerate(frames):sheet.alpha_composite(im,((i%cols)*288,(i//cols)*288))
        key=row["name"];filename=key+".png";sheet.save(dest/filename,optimize=True)
        animations[key]={"sheet":filename,"frameW":288,"frameH":288,"cols":cols,"box":{"x":0,"y":0,"w":288,"h":288},"loop":True,"ms":83*len(frames),"frames":[{"i":i,"ms":83} for i in range(len(frames))]}
pack={"schema":1,"id":"community-whale-girl","name":"大肥鱼","author":"上善无形 / ZipZipPipe / PC2005-cloud","license":"CC BY-NC-SA 4.0","source":"https://github.com/PC2005-cloud/dsh-pet","pixelArt":False,"scale":1,"canvas":{"w":288,"h":288},"anchor":{"x":144,"baseline":288},"contentBox":{"x":0,"y":0,"w":288,"h":288},"animations":animations}
(dest/"pack.json").write_text(json.dumps(pack,ensure_ascii=False),encoding="utf8")
for name in ("ATTRIBUTION.md","LICENSE.txt","source.json"):shutil.copyfile(root/name,dest/name)
