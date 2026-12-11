package io.github.xbu080675.chatdemo;
import java.io.IOException;
import java.nio.file.*;
import java.util.concurrent.atomic.AtomicLong;

public final class RuntimeFilesTest {
  private static final String ABC="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  private static void check(boolean ok) { if(!ok) throw new AssertionError(); }
  public static void main(String[] args) throws Exception {
    Path dir=Files.createTempDirectory("guest-copy-test");
    Path source=dir.resolve("source"), dest=dir.resolve("copy");
    try {
      Files.write(source,new byte[]{97,98,99});
      AtomicLong bytes=new AtomicLong();
      RuntimeFiles.copyVerified(source,dest,3,ABC,()->false,bytes::addAndGet);
      check(bytes.get()==3 && !Files.isSameFile(source,dest));
      check(java.util.Arrays.equals(Files.readAllBytes(source),Files.readAllBytes(dest)));
      try { RuntimeFiles.copyVerified(source,dest,3,ABC,()->false,n->{}); throw new AssertionError("overwrote existing file"); } catch(FileAlreadyExistsException expected) {}
      check(Files.size(dest)==3); Files.delete(dest);
      for(int test=0;test<3;test++) {
        final int scenario=test;
        try { RuntimeFiles.copyVerified(source,dest,test==1?2:3,test==0?"bad":ABC,()->scenario==2,n->{}); throw new AssertionError("expected copy rejection"); } catch(IOException expected) {}
        check(!Files.exists(dest,LinkOption.NOFOLLOW_LINKS));
      }
      Path link=dir.resolve("link");
      Files.createSymbolicLink(link,source);
      try { RuntimeFiles.copyVerified(link,dest,3,ABC,()->false,n->{}); throw new AssertionError("followed symbolic link"); } catch(IOException expected) {}
      Files.delete(link);
      System.out.println("RuntimeFiles: copy, size, digest, no overwrite, cancellation, no symlink PASS");
    } finally {
      try(java.util.stream.Stream<Path> entries=Files.list(dir)) {
        for(Path p:entries.toArray(Path[]::new)) Files.deleteIfExists(p);
      }
      Files.deleteIfExists(dir);
    }
  }
}
