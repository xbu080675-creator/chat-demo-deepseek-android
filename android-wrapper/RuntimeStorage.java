package io.github.xbu080675.chatdemo;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;

/** Private runtime inventory: logical bytes, never follow guest links. */
public final class RuntimeStorage {
  private RuntimeStorage(){}
  public static final class Entry {
    public final String name,kind; public final long bytes; public final boolean removable;
    Entry(String name,String kind,long bytes){this.name=name;this.kind=kind;this.bytes=bytes;this.removable=kind.equals("old")||kind.equals("staging");}
  }
  private static boolean dir(Path p){return Files.isDirectory(p,LinkOption.NOFOLLOW_LINKS);}
  public static long bytes(Path p)throws IOException{
    if(!Files.exists(p,LinkOption.NOFOLLOW_LINKS))return 0;
    final long[] size={0};final int[] count={0};
    Files.walkFileTree(p,new SimpleFileVisitor<Path>(){
      private void tick()throws IOException{if(++count[0]>1000000)throw new IOException("STORAGE_SCAN_LIMIT");}
      @Override public FileVisitResult preVisitDirectory(Path d,BasicFileAttributes a)throws IOException{tick();return FileVisitResult.CONTINUE;}
      @Override public FileVisitResult visitFile(Path f,BasicFileAttributes a)throws IOException{
        tick();if(a.isRegularFile())size[0]=Math.addExact(size[0],a.size());return FileVisitResult.CONTINUE;
      }
    });return size[0];
  }
  private static String kind(Path p,String pin,long now)throws IOException{
    String name=p.getFileName().toString();
    if(name.equals("v2-"+pin))return "current";
    if(!dir(p))return "unknown";
    if(name.matches("v[12]-[a-f0-9]{64}")){
      String id=name.substring(3);
      if(id.equals(pin))return "retained";
      Path marker=p.resolve("complete");
      if(dir(p.resolve("rootfs"))&&Files.isRegularFile(marker,LinkOption.NOFOLLOW_LINKS)&&Files.size(marker)==64&&id.equals(new String(Files.readAllBytes(marker),StandardCharsets.UTF_8)))return "old";
    }
    if(name.matches("staging-v[12]-[0-9]+")&&now-Files.getLastModifiedTime(p,LinkOption.NOFOLLOW_LINKS).toMillis()>=86400000L)return "staging";
    return "unknown";
  }
  private static void checkPin(String pin)throws IOException{if(pin==null||!pin.matches("[a-f0-9]{64}"))throw new IOException("STORAGE_PIN_INVALID");}
  public static List<Entry> list(Path base,String pin,long now)throws IOException{
    checkPin(pin);List<Entry> result=new ArrayList<>();
    if(!Files.exists(base,LinkOption.NOFOLLOW_LINKS))return result;
    if(!dir(base))throw new IOException("STORAGE_ROOT_INVALID");
    try(DirectoryStream<Path> entries=Files.newDirectoryStream(base)){
      for(Path p:entries){
        if(result.size()>=128)throw new IOException("STORAGE_SCAN_LIMIT");
        String k=kind(p,pin,now),name=p.getFileName().toString();
        if(!name.matches("v[12]-[a-f0-9]{64}|staging-v[12]-[0-9]+"))name="";
        result.add(new Entry(name,k,bytes(p)));
      }
    }
    result.sort(Comparator.comparing(e->e.name));return result;
  }
  public static void remove(Path base,String pin,String name,long now)throws IOException{
    checkPin(pin);
    if(!dir(base)||name==null||!name.matches("v[12]-[a-f0-9]{64}|staging-v[12]-[0-9]+"))throw new IOException("STORAGE_TARGET_INVALID");
    Path p=base.resolve(name);String k=kind(p,pin,now);
    if(!k.equals("old")&&!k.equals("staging"))throw new IOException("STORAGE_TARGET_PROTECTED");
    Files.walkFileTree(p,new SimpleFileVisitor<Path>(){
      @Override public FileVisitResult visitFile(Path f,BasicFileAttributes a)throws IOException{Files.delete(f);return FileVisitResult.CONTINUE;}
      @Override public FileVisitResult postVisitDirectory(Path d,IOException e)throws IOException{if(e!=null)throw e;Files.delete(d);return FileVisitResult.CONTINUE;}
    });
  }
}
