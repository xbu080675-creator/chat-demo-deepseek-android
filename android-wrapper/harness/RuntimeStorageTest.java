package io.github.xbu080675.chatdemo;
import org.junit.Test;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.attribute.FileTime;
import static org.junit.Assert.*;
public class RuntimeStorageTest {
 @Rule public TemporaryFolder temp=new TemporaryFolder();
 private String id(char c){char[] s=new char[64];java.util.Arrays.fill(s,c);return new String(s);}
 private Path bundle(Path base,String name,String id)throws Exception{
   Path p=Files.createDirectory(base.resolve(name));Files.createDirectory(p.resolve("rootfs"));
   Files.write(p.resolve("complete"),id.getBytes(StandardCharsets.UTF_8));Files.write(p.resolve("rootfs/a"),new byte[123]);return p;
 }
 @Test public void protectCurrentAndUnknownAndNeverFollowLinks()throws Exception{
   Path base=temp.newFolder("bundles").toPath(),outside=temp.newFile("outside").toPath();Files.write(outside,new byte[500]);
   String pin=id('a'),old=id('b');Path current=bundle(base,"v2-"+pin,pin),past=bundle(base,"v2-"+old,old);
   Files.createSymbolicLink(past.resolve("rootfs/escape"),outside);
   Files.createDirectory(base.resolve("unknown"));Files.createSymbolicLink(base.resolve("v2-"+id('c')),past);
   long now=System.currentTimeMillis();Path fresh=Files.createDirectory(base.resolve("staging-v2-123")),stale=Files.createDirectory(base.resolve("staging-v2-456"));
   Files.setLastModifiedTime(stale,FileTime.fromMillis(now-172800000));
   java.util.List<RuntimeStorage.Entry> list=RuntimeStorage.list(base,pin,now);
   assertEquals(2,list.stream().filter(e->e.removable).count());
   assertEquals(187,list.stream().filter(e->e.name.equals("v2-"+old)).findFirst().get().bytes);
   for(String name:new String[]{"v2-"+pin,"unknown","../outside","v2-"+id('c'),"staging-v2-123"}){
     try{RuntimeStorage.remove(base,pin,name,now);fail(name);}catch(java.io.IOException expected){}
   }
   RuntimeStorage.remove(base,pin,"v2-"+old,now);RuntimeStorage.remove(base,pin,"staging-v2-456",now);
   assertFalse(Files.exists(past));assertFalse(Files.exists(stale));assertTrue(Files.exists(current));assertTrue(Files.exists(fresh));assertEquals(500,Files.size(outside));
 }
}
