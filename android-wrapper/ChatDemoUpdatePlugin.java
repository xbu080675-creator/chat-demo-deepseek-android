package io.github.xbu080675.chatdemo;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import okhttp3.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name="ChatDemoUpdate")
public final class ChatDemoUpdatePlugin extends Plugin {
  private static final String REPO="xbu080675-creator/chat-demo-deepseek-android";
  private static final long MAX=2L*1024*1024*1024;
  private final OkHttpClient http=new OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .retryOnConnectionFailure(false).connectTimeout(20,TimeUnit.SECONDS).readTimeout(45,TimeUnit.SECONDS).build();
  private volatile Call active;
  private volatile boolean cancelled;
  private boolean busy;
  private String state="idle",error="",version="",source="",selectedChannel="";
  private long received,total;
  private Candidate candidate,verified;
  private static final class Candidate {
    final String version,sha,channel;final HttpUrl url;final long size,code;final Set<String> hosts;
    Candidate(String v,String sha,long n,HttpUrl u,String channel,Set<String> hosts)throws IOException{
      this.version=v;this.sha=sha;this.size=n;this.url=u;this.channel=channel;this.hosts=hosts;this.code=versionCode(v);
      if(!sha.matches("[a-f0-9]{64}")||n<=0||n>MAX)throw new IOException("UPDATE_METADATA_INVALID");
    }
  }
  static long versionCode(String v)throws IOException{
    if(v==null||!v.matches("(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,2})\\.(0|[1-9][0-9]{0,2})"))throw new IOException("UPDATE_VERSION_INVALID");
    String[] p=v.split("\\.");long code=Long.parseLong(p[0])*1000000+Long.parseLong(p[1])*1000+Long.parseLong(p[2]);
    if(code<=0||code>Integer.MAX_VALUE)throw new IOException("UPDATE_VERSION_INVALID");return code;
  }
  private long installedCode()throws Exception{
    PackageInfo p=getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),0);
    return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;
  }
  private static HttpUrl https(String raw)throws IOException{
    HttpUrl u=HttpUrl.parse(raw);
    if(u==null||!u.isHttps()||!u.username().isEmpty()||!u.password().isEmpty()||u.fragment()!=null||u.port()!=443)throw new IOException("UPDATE_URL_INVALID");return u;
  }
  private static HttpUrl mirrorBase(String raw)throws IOException{
    HttpUrl u=https(raw);
    if(u.query()!=null||!u.encodedPath().endsWith("/")||raw.length()>1024)throw new IOException("UPDATE_MIRROR_INVALID");
    return u;
  }
  private Response fetch(HttpUrl url,Set<String> hosts)throws IOException{
    for(int i=0;i<6;i++){
      if(cancelled)throw new IOException("UPDATE_CANCELLED");
      if(!url.isHttps()||url.port()!=443||!hosts.contains(url.host())||!url.username().isEmpty()||!url.password().isEmpty())throw new IOException("UPDATE_REDIRECT_BLOCKED");
      Call c=http.newCall(new Request.Builder().url(url).header("Accept-Encoding","identity").header("User-Agent","ChatDemoAndroidUpdater").get().build());
      active=c;if(cancelled)c.cancel();
      Response r=c.execute();
      if(r.isRedirect()){
        String location=r.header("Location");HttpUrl next=location==null?null:url.resolve(location);r.close();
        if(next==null)throw new IOException("UPDATE_REDIRECT_BLOCKED");url=next;continue;
      }
      if(!r.isSuccessful()){r.close();throw new IOException("UPDATE_HTTP_"+r.code());}
      return r;
    }throw new IOException("UPDATE_REDIRECT_LIMIT");
  }
  private String metadata(HttpUrl url,Set<String> hosts)throws Exception{
    try(Response r=fetch(url,hosts)){
      if(r.body()==null)throw new IOException("UPDATE_METADATA_INVALID");
      try(InputStream in=r.body().byteStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
        byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>1024*1024)throw new IOException("UPDATE_METADATA_LIMIT");out.write(buf,0,n);}
        return new String(out.toByteArray(),StandardCharsets.UTF_8);
      }
    }
  }
  private Candidate check(String channel,String mirror)throws Exception{
    long installed=installedCode();
    if(!mirror.isEmpty()){
      HttpUrl base=mirrorBase(mirror);Set<String> hosts=Collections.singleton(base.host());
      JSONObject j=new JSONObject(metadata(base.newBuilder().addPathSegment(channel+".json").build(),hosts));
      if(j.getInt("schema")!=1||!channel.equals(j.getString("channel")))throw new IOException("UPDATE_METADATA_INVALID");
      String v=j.getString("version");if(versionCode(v)<=installed)return null;
      return new Candidate(v,j.getString("sha256"),j.getLong("size"),base.newBuilder().addPathSegment("chat-demo-android-v"+v+".apk").build(),channel,hosts);
    }
    HttpUrl api=https("https://api.github.com/repos/"+REPO+"/releases?per_page=30");
    JSONArray list=new JSONArray(metadata(api,Collections.singleton("api.github.com")));Candidate best=null;
    Set<String> hosts=new HashSet<>(Arrays.asList("github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"));
    for(int i=0;i<list.length();i++){
      JSONObject rel=list.getJSONObject(i);if(rel.optBoolean("draft")||rel.optBoolean("prerelease")!=channel.equals("test"))continue;
      String tag=rel.optString("tag_name");String suffix=channel.equals("test")?"-test":"";
      if(!tag.startsWith("v")||!tag.endsWith(suffix))continue;
      String v=tag.substring(1,tag.length()-suffix.length());long code;
      try{code=versionCode(v);}catch(IOException e){continue;}
      if(code<=installed||best!=null&&code<=best.code)continue;
      JSONArray assets=rel.optJSONArray("assets");if(assets==null)continue;
      for(int k=0;k<assets.length();k++){
        JSONObject asset=assets.getJSONObject(k);String name="chat-demo-android-v"+v+".apk";
        if(!name.equals(asset.optString("name")))continue;
        String sha=asset.optString("digest");if(!sha.matches("sha256:[a-f0-9]{64}"))continue;
        HttpUrl u=https("https://github.com/"+REPO+"/releases/download/"+tag+"/"+name);
        best=new Candidate(v,sha.substring(7),asset.getLong("size"),u,channel,hosts);
      }
    }return best;
  }
  private synchronized JSObject snapshot(){
    JSObject out=new JSObject();out.put("state",state);out.put("busy",busy);out.put("error",error);out.put("version",version);out.put("source",source);out.put("channel",selectedChannel);out.put("received",received);out.put("total",total);return out;
  }
  private synchronized void begin(String s){busy=true;cancelled=false;state=s;error="";}
  private synchronized void finish(String s,String e){state=s;error=e;busy=false;active=null;}
  private String code(Exception e){String s=e.getMessage();return cancelled?"UPDATE_CANCELLED":s!=null&&s.matches("UPDATE_[A-Z0-9_]{1,60}")?s:"UPDATE_FAILED";}
  @PluginMethod public synchronized void checkUpdate(PluginCall call){
    if(busy){call.reject("UPDATE_BUSY");return;}
    String channel=call.getString("channel","stable"),mirror=call.getString("mirror","").trim();
    if(!Arrays.asList("stable","test").contains(channel)){call.reject("UPDATE_CHANNEL_INVALID");return;}
    candidate=null;verified=null;version="";received=total=0;source=mirror.isEmpty()?"github":mirror;selectedChannel=channel;begin("checking");
    new Thread(()->{try{
      Candidate c=check(channel,mirror);
      synchronized(this){candidate=c;if(c!=null){version=c.version;total=c.size;}}
      finish(cancelled?"cancelled":c==null?"current":"available","");
    }catch(Exception e){finish(cancelled?"cancelled":"error",code(e));}},"app-update-check").start();call.resolve(snapshot());
  }
  private File directory()throws IOException{
    File d=new File(getContext().getCacheDir(),"verified-updates");if(!d.isDirectory()&&!d.mkdirs())throw new IOException("UPDATE_STORAGE_FAILED");return d;
  }
  private static String hex(byte[] bytes){StringBuilder b=new StringBuilder();for(byte n:bytes)b.append(String.format(Locale.ROOT,"%02x",n&255));return b.toString();}
  private static Set<String> certs(PackageInfo p)throws Exception{
    Signature[] sig=Build.VERSION.SDK_INT>=28?(p.signingInfo==null?null:p.signingInfo.getApkContentsSigners()):p.signatures;
    if(sig==null||sig.length==0)throw new IOException("UPDATE_SIGNATURE_INVALID");
    Set<String> out=new HashSet<>();for(Signature s:sig)out.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));return out;
  }
  private void verify(File f,Candidate c)throws Exception{
    if(f.length()!=c.size)throw new IOException("UPDATE_SIZE_MISMATCH");
    MessageDigest d=MessageDigest.getInstance("SHA-256");
    try(InputStream in=new BufferedInputStream(new FileInputStream(f))){byte[] b=new byte[65536];int n;while((n=in.read(b))!=-1){if(cancelled)throw new IOException("UPDATE_CANCELLED");d.update(b,0,n);}}
    if(!hex(d.digest()).equals(c.sha))throw new IOException("UPDATE_HASH_MISMATCH");
    PackageManager pm=getContext().getPackageManager();int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
    PackageInfo incoming=pm.getPackageArchiveInfo(f.getAbsolutePath(),flags),current=pm.getPackageInfo(getContext().getPackageName(),flags);
    if(incoming==null||!getContext().getPackageName().equals(incoming.packageName)||!c.version.equals(incoming.versionName))throw new IOException("UPDATE_PACKAGE_MISMATCH");
    long incomingCode=Build.VERSION.SDK_INT>=28?incoming.getLongVersionCode():incoming.versionCode;
    if(incomingCode!=c.code||incomingCode<=installedCode())throw new IOException("UPDATE_VERSION_MISMATCH");
    if(!certs(current).equals(certs(incoming)))throw new IOException("UPDATE_SIGNATURE_INVALID");
  }
  @PluginMethod public synchronized void downloadUpdate(PluginCall call){
    if(busy||candidate==null||!"available".equals(state)){call.reject("UPDATE_NOT_AVAILABLE");return;}
    Candidate c=candidate;verified=null;received=0;total=c.size;begin("downloading");
    new Thread(()->{
      File part=null,apk=null;boolean keep=false;String failure="";
      try{
        File dir=directory();part=new File(dir,"candidate.part");apk=new File(dir,"candidate.apk");
        if(part.exists()&&!part.delete()||apk.exists()&&!apk.delete())throw new IOException("UPDATE_STORAGE_FAILED");
        if(new StatFs(dir.getAbsolutePath()).getAvailableBytes()<c.size+128L*1024*1024)throw new IOException("UPDATE_NO_SPACE");
        try(Response r=fetch(c.url,c.hosts)){
          if(r.body()==null)throw new IOException("UPDATE_DOWNLOAD_FAILED");
          long len=r.body().contentLength();if(len>=0&&len!=c.size)throw new IOException("UPDATE_SIZE_MISMATCH");
          try(InputStream in=r.body().byteStream();FileOutputStream out=new FileOutputStream(part)){
            byte[] buf=new byte[65536];long count=0;int n;
            while((n=in.read(buf))!=-1){if(cancelled)throw new IOException("UPDATE_CANCELLED");count+=n;if(count>c.size)throw new IOException("UPDATE_SIZE_MISMATCH");out.write(buf,0,n);synchronized(this){received=count;}}
            out.getFD().sync();if(count!=c.size)throw new IOException("UPDATE_SIZE_MISMATCH");
          }
        }
        if(!part.renameTo(apk))throw new IOException("UPDATE_STORAGE_FAILED");
        synchronized(this){state="verifying";}
        verify(apk,c);if(cancelled)throw new IOException("UPDATE_CANCELLED");
        keep=true;
      }catch(Exception e){failure=code(e);}
      finally{synchronized(this){
        if(cancelled){keep=false;failure="UPDATE_CANCELLED";}
        if(part!=null)part.delete();if(!keep&&apk!=null)apk.delete();
        verified=keep?c:null;finish(keep?"ready":cancelled?"cancelled":"error",failure);
      }}
    },"app-update-download").start();call.resolve(snapshot());
  }
  @PluginMethod public synchronized void updateStatus(PluginCall call){call.resolve(snapshot());}
  @PluginMethod public synchronized void cancelUpdate(PluginCall call){if(busy){cancelled=true;Call c=active;if(c!=null)c.cancel();}call.resolve(snapshot());}
  @PluginMethod public synchronized void installUpdate(PluginCall call){
    if(busy||verified==null||!"ready".equals(state)){call.reject("UPDATE_NOT_READY");return;}
    if(GenerationForegroundService.hasActiveTasks()||ChatDemoHarnessPlugin.hasActiveWork()){call.reject("UPDATE_TASKS_ACTIVE");return;}
    if(Build.VERSION.SDK_INT>=26&&!getContext().getPackageManager().canRequestPackageInstalls()){
      try{Intent i=new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getContext().getPackageName()));getActivity().startActivity(i);JSObject out=new JSObject();out.put("permissionRequired",true);call.resolve(out);}catch(Exception e){call.reject("UPDATE_PERMISSION_FAILED");}return;
    }
    Candidate c=verified;begin("verifying");
    new Thread(()->{
      try{
        File f=new File(directory(),"candidate.apk");verify(f,c);
        if(cancelled)throw new IOException("UPDATE_CANCELLED");
        Uri uri=FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".updates",f);
        getActivity().runOnUiThread(()->{
          try{
            if(cancelled)throw new IOException("UPDATE_CANCELLED");
            if(GenerationForegroundService.hasActiveTasks()||ChatDemoHarnessPlugin.hasActiveWork())throw new IOException("UPDATE_TASKS_ACTIVE");
            Intent i=new Intent(Intent.ACTION_VIEW);i.setDataAndType(uri,"application/vnd.android.package-archive");i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(i);finish("ready","");JSObject out=new JSObject();out.put("permissionRequired",false);call.resolve(out);
          }catch(Exception e){finish("ready",code(e));call.reject("UPDATE_INSTALLER_FAILED");}
        });
      }catch(Exception e){finish("error",code(e));call.reject("UPDATE_VERIFY_FAILED");}
    },"app-update-install").start();
  }
}
