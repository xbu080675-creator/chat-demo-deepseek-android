package io.github.xbu080675.chatdemo;

import android.os.Build;
import android.os.StatFs;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Full signed guest bundle; only the fixed credential-free SDK fixture is executable here. */
@CapacitorPlugin(name = "ChatDemoHarness")
public final class ChatDemoHarnessPlugin extends Plugin {
  private static final String ASSET = "harness/rootfs.zip";
  private static final long MAX_BYTES = 8L * 1024 * 1024 * 1024;
  private static final int MAX_ROWS = 200000;
  private volatile String phase = "idle", detail = "";
  private volatile long done, total;
  private volatile boolean running, cancelled;
  private volatile Process process;
  private volatile String result = "not-tested";

  private boolean bundled() {
    if (Build.VERSION.SDK_INT < 26 || !Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a")) return false;
    File lib = new File(getContext().getApplicationInfo().nativeLibraryDir);
    if (!new File(lib, "libproot.so").isFile() || !new File(lib, "libproot-loader.so").isFile()) return false;
    try (InputStream in = getContext().getAssets().open(ASSET)) { return true; }
    catch (IOException e) { return false; }
  }
  private JSObject snapshot() {
    JSObject out = new JSObject();
    JSArray abis = new JSArray();
    for (String abi : Build.SUPPORTED_ABIS) abis.put(abi);
    out.put("abis", abis);
    out.put("sdkInt", Build.VERSION.SDK_INT);
    out.put("runtimeState", bundled() ? phase : "not-packaged");
    out.put("bundled", bundled());
    out.put("canExecute", false);
    out.put("busy", running);
    out.put("completedBytes", done);
    out.put("totalBytes", total);
    out.put("result", result);
    out.put("detail", detail);
    try { out.put("availableBytes", new StatFs(getContext().getFilesDir().getAbsolutePath()).getAvailableBytes()); }
    catch (Exception ignored) {}
    return out;
  }
  @PluginMethod public void platformInfo(PluginCall call) { call.resolve(snapshot()); }
  @PluginMethod public synchronized void installAndCheck(PluginCall call) {
    if (running) { call.reject("Runtime operation already active"); return; }
    if (!bundled()) { call.reject("ARM64 runtime unavailable (Android 8+ required)"); return; }
    running = true; cancelled = false; done = 0; total = 0; phase = "verifying"; detail = ""; result = "not-tested";
    new Thread(this::runFixedCheck, "harness-runtime-check").start();
    call.resolve(snapshot());
  }
  @PluginMethod public synchronized void cancelCheck(PluginCall call) {
    stop(); call.resolve(snapshot());
  }
  private void stop() {
    cancelled = true;
    Process p = process;
    if (p != null) p.destroyForcibly();
  }
  @Override protected void handleOnDestroy() { stop(); super.handleOnDestroy(); }

  private void ensureActive() throws IOException {
    if (cancelled) throw new IOException("cancelled");
  }
  private static String hex(byte[] bytes) {
    StringBuilder out = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) out.append(String.format(Locale.ROOT, "%02x", b & 255));
    return out.toString();
  }
  private static boolean safeName(String s) {
    if (s.isEmpty() || s.startsWith("/") || s.contains("\\") || s.length() > 4096) return false;
    for (int i=0;i<s.length();i++) if (s.charAt(i)<32 || s.charAt(i)==127) return false;
    for (String part : s.split("/", -1)) if (part.isEmpty() || part.equals(".") || part.equals("..")) return false;
    return true;
  }
  private static boolean safeLink(String name, String target) {
    if (target.isEmpty() || target.contains("\\") || target.length()>4096) return false;
    for (int i=0;i<target.length();i++) if (target.charAt(i)<32 || target.charAt(i)==127) return false;
    int depth = target.startsWith("/") ? 0 : name.split("/").length - 1;
    for (String p : target.split("/")) {
      if (p.isEmpty() || p.equals(".")) continue;
      if (p.equals("..")) { if (--depth < 0) return false; } else depth++;
    }
    return true;
  }
  private static void require(boolean ok, String error) throws IOException { if (!ok) throw new IOException(error); }
  private static final class Row {
    final String kind, name, value, hash; final int mode;
    Row(String[] s) { kind=s[0]; mode=Integer.parseInt(s[1],8); name=s[2]; value=s[3]; hash=s[4]; }
  }
  private static void deleteTree(Path p) throws IOException {
    if (!Files.exists(p, LinkOption.NOFOLLOW_LINKS)) return;
    Files.walkFileTree(p, new SimpleFileVisitor<Path>() {
      @Override public FileVisitResult visitFile(Path f, BasicFileAttributes a) throws IOException { Files.delete(f); return FileVisitResult.CONTINUE; }
      @Override public FileVisitResult postVisitDirectory(Path d, IOException e) throws IOException { if (e!=null) throw e; Files.delete(d); return FileVisitResult.CONTINUE; }
    });
  }
  private static void mode(Path p, int m) throws Exception { android.system.Os.chmod(p.toString(), m); }
  private Path install() throws Exception {
    Path base = getContext().getNoBackupFilesDir().toPath().resolve("harness-bundles");
    Files.createDirectories(base);
    Path staging = null;
    try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(getContext().getAssets().open(ASSET)))) {
      ZipEntry first = zip.getNextEntry();
      require(first != null && "__manifest.tsv".equals(first.getName()), "manifest missing");
      // A signed APK is the trust root. This is still strict parsing and per-file verification.
      ByteArrayOutputStream manifest = new ByteArrayOutputStream();
      byte[] buf = new byte[65536]; int n;
      while ((n=zip.read(buf))!=-1) {
        ensureActive(); require(manifest.size()+n <= 64*1024*1024, "manifest too large"); manifest.write(buf,0,n);
      }
      String all = new String(manifest.toByteArray(), StandardCharsets.UTF_8);
      int lf = all.indexOf('\n'); require(lf>0, "invalid manifest header");
      String[] header = all.substring(0,lf).split("\t",-1);
      require(header.length==3 && header[0].equals("chatdemo-rootfs-v1") && header[1].matches("[a-f0-9]{64}"), "invalid manifest schema");
      String body = all.substring(lf+1);
      require(hex(MessageDigest.getInstance("SHA-256").digest(body.getBytes(StandardCharsets.UTF_8))).equals(header[1]), "manifest digest mismatch");
      total = Long.parseLong(header[2]); require(total>0 && total<=MAX_BYTES, "invalid expanded size");
      Map<String, Row> rows = new LinkedHashMap<>();
      long expected = 0;
      try (BufferedReader lines = new BufferedReader(new StringReader(body))) {
        String line;
        while ((line=lines.readLine())!=null) {
          ensureActive(); String[] s=line.split("\t",-1);
          require(s.length==5 && safeName(s[2]) && !s[2].equals("__manifest.tsv"), "invalid manifest row");
          Row row=new Row(s); require(rows.size()<MAX_ROWS && !rows.containsKey(row.name), "duplicate/too many rows");
          switch (row.kind) {
            case "f":
              long size=Long.parseLong(row.value);
              require(size>=0 && size<=2L*1024*1024*1024 && row.hash.matches("[a-f0-9]{64}") && (row.mode==0600 || row.mode==0700), "invalid file metadata");
              expected+=size; require(expected<=MAX_BYTES,"expanded size overflow"); break;
            case "d": require(row.mode==0700 && row.value.isEmpty(), "invalid directory"); break;
            case "s": require(safeLink(row.name,row.value), "invalid symbolic link"); break;
            case "h": require(safeName(row.value), "invalid hard link"); break;
            default: throw new IOException("unknown entry");
          }
          rows.put(row.name,row);
        }
      }
      require(expected==total, "expanded size mismatch");
      for (Row row : rows.values()) {
        Path parent = Paths.get(row.name).getParent();
        while (parent!=null) { Row p=rows.get(parent.toString()); require(p!=null && p.kind.equals("d"), "invalid parent"); parent=parent.getParent(); }
        if (row.kind.equals("h")) { Row target=rows.get(row.value); require(target!=null && target.kind.equals("f"), "invalid hardlink target"); }
      }
      Path installed=base.resolve(header[1]), root=installed.resolve("rootfs"), marker=installed.resolve("complete");
      if (Files.isDirectory(root,LinkOption.NOFOLLOW_LINKS) && Files.isRegularFile(marker,LinkOption.NOFOLLOW_LINKS)
          && new String(Files.readAllBytes(marker),StandardCharsets.UTF_8).equals(header[1])) { done=total; return root; }
      require(!Files.exists(installed,LinkOption.NOFOLLOW_LINKS),"incomplete installed version; app restart required");
      require(new StatFs(base.toString()).getAvailableBytes()>total+128L*1024*1024,"insufficient storage");
      staging=Files.createTempDirectory(base,"staging-");
      Path stageRoot=Files.createDirectory(staging.resolve("rootfs"));
      phase="installing";
      for (Row row : rows.values()) if (row.kind.equals("d")) { ensureActive(); Files.createDirectories(stageRoot.resolve(row.name)); }
      zip.closeEntry();
      Set<String> seen=new HashSet<>(); ZipEntry entry;
      while ((entry=zip.getNextEntry())!=null) {
        ensureActive(); Row row=rows.get(entry.getName());
        require(row!=null && row.kind.equals("f") && seen.add(row.name),"unexpected archive entry");
        Path dest=stageRoot.resolve(row.name);
        long length=Long.parseLong(row.value), written=0;
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try (OutputStream out=new BufferedOutputStream(Files.newOutputStream(dest,StandardOpenOption.CREATE_NEW))) {
          while ((n=zip.read(buf))!=-1) { ensureActive(); written+=n; require(written<=length,"file size mismatch"); out.write(buf,0,n); digest.update(buf,0,n); done+=n; }
        }
        require(written==length && hex(digest.digest()).equals(row.hash),"file integrity failure");
        mode(dest,row.mode); zip.closeEntry();
      }
      for (Row row:rows.values()) {
        ensureActive();
        if (row.kind.equals("f")) require(seen.contains(row.name),"missing archive file");
        if (row.kind.equals("h")) Files.createLink(stageRoot.resolve(row.name),stageRoot.resolve(row.value));
      }
      for (Row row:rows.values()) if (row.kind.equals("s")) { ensureActive(); android.system.Os.symlink(row.value,stageRoot.resolve(row.name).toString()); }
      require(done==total,"incomplete install");
      Files.write(staging.resolve("complete"),header[1].getBytes(StandardCharsets.UTF_8),StandardOpenOption.CREATE_NEW);
      ensureActive(); Files.move(staging,installed,StandardCopyOption.ATOMIC_MOVE); staging=null;
      return root;
    } finally { if (staging!=null) deleteTree(staging); }
  }

  private void runFixedCheck() {
    try {
      Path root=install(); ensureActive(); phase="starting";
      File lib=new File(getContext().getApplicationInfo().nativeLibraryDir);
      File tmp=new File(getContext().getCacheDir(),"harness-proot");
      require(tmp.isDirectory() || tmp.mkdirs(),"temporary directory unavailable");
      String r=root.toString();
      List<String> args=new ArrayList<>(Arrays.asList(
        new File(lib,"libproot.so").getAbsolutePath(),"--kill-on-exit","--link2symlink","-0","-r",r,
        "-b","/dev/null","-b","/dev/urandom","-b","/dev/random",
        "-b","/proc","-b","/proc/self/fd:/dev/fd",
        "-b",r+"/tmp:/dev/shm",
        "-b",r+"/opt/chatdemo/android-check/proc-stat:/proc/stat",
        "-b",r+"/opt/chatdemo/android-check/proc-loadavg:/proc/loadavg",
        "-b",r+"/opt/chatdemo/android-check/proc-uptime:/proc/uptime",
        "-w","/opt/chatdemo/harness","/usr/bin/env","-i","HOME=/tmp","TMPDIR=/tmp","USER=harness",
        "LANG=C.UTF-8","DSH_TELEMETRY_DISABLED=1",
        "PATH=/opt/chatdemo/harness/node_modules/.bin:/usr/local/bin:/usr/bin:/bin",
        "/usr/local/bin/node","/opt/chatdemo/android-check/smoke.mjs","/opt/chatdemo/harness"));
      ProcessBuilder pb=new ProcessBuilder(args).redirectErrorStream(true);
      Map<String,String> env=pb.environment();
      env.clear(); env.put("PATH","/system/bin"); env.put("PROOT_TMP_DIR",tmp.getAbsolutePath());
      env.put("PROOT_LOADER",new File(lib,"libproot-loader.so").getAbsolutePath());
      ensureActive(); Process child=pb.start(); process=child; if(cancelled) child.destroyForcibly();
      phase="sdk-smoke";
      final boolean[] markers=new boolean[2];
      final String[] diagnostic={""};
      Thread reader=new Thread(()->{
        try (InputStream in=child.getInputStream()) {
          // Read bounded lines, never expose keys, raw server output, or host paths to the WebView.
          ByteArrayOutputStream line=new ByteArrayOutputStream();
          int c;
          while ((c=in.read())!=-1) {
            if (c=='\n') {
              String s=new String(line.toByteArray(),StandardCharsets.UTF_8);
              if(s.contains("openai-completions: real upstream SDK / Agent / local SSE round trip PASS")) markers[0]=true;
              if(s.contains("anthropic-messages: real upstream SDK / Agent / local SSE round trip PASS")) markers[1]=true;
              if(s.contains("Permission denied")) diagnostic[0]="permission-denied";
              else if(s.contains("Exec format error")) diagnostic[0]="exec-format";
              else if(s.contains("ptrace")) diagnostic[0]="ptrace";
              else if(s.contains("Cannot find module")) diagnostic[0]="missing-module";
              line.reset();
            } else if(line.size()<8192) line.write(c);
          }
        } catch(IOException ignored) {}
      },"harness-smoke-output");
      reader.setDaemon(true); reader.start();
      if (!child.waitFor(240,TimeUnit.SECONDS)) { child.destroyForcibly(); throw new IOException("SDK smoke timed out"); }
      reader.join(5000); ensureActive();
      require(!reader.isAlive() && child.exitValue()==0 && markers[0] && markers[1],
        "SDK smoke exit "+child.exitValue()+" "+diagnostic[0]+" (OpenAI="+markers[0]+", Anthropic="+markers[1]+")");
      phase="smoke-passed"; result="both-protocols-passed";
    } catch(Exception e) {
      phase=cancelled?"cancelled":"error";
      // Only publish own fixed stage messages or the exception class, not filesystem paths.
      String message=e.getMessage();
      detail=e instanceof IOException && message!=null &&
        (message.startsWith("SDK smoke") || message.equals("insufficient storage") || message.equals("file integrity failure"))
        ? message : e.getClass().getSimpleName();
      result="not-passed";
    } finally {
      Process p=process; if(p!=null && p.isAlive()) p.destroyForcibly(); process=null; running=false;
    }
  }
}
