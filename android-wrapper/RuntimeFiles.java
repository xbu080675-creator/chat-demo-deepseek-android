package io.github.xbu080675.chatdemo;

import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.function.BooleanSupplier;
import java.util.function.LongConsumer;

/** Host-testable extraction primitive. No Android APIs or link creation. */
public final class RuntimeFiles {
  private RuntimeFiles() {}
  public static void copyVerified(Path source, Path destination, long size, String sha256,
      BooleanSupplier cancelled, LongConsumer progress) throws IOException, NoSuchAlgorithmException {
    if (!Files.isRegularFile(source, LinkOption.NOFOLLOW_LINKS)) throw new IOException("copy source not regular");
    MessageDigest digest=MessageDigest.getInstance("SHA-256");
    long count=0;
    boolean created=false, complete=false;
    try (InputStream in=new BufferedInputStream(Files.newInputStream(source, LinkOption.NOFOLLOW_LINKS))) {
      OutputStream raw=Files.newOutputStream(destination,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE);
      created=true;
      try(OutputStream out=new BufferedOutputStream(raw)) {
        byte[] bytes=new byte[65536];
        int n;
        while ((n=in.read(bytes))!=-1) {
          if(cancelled.getAsBoolean()) throw new IOException("cancelled");
          count+=n;
          if(count>size) throw new IOException("copy integrity failure");
          out.write(bytes,0,n); digest.update(bytes,0,n); progress.accept(n);
        }
        if(cancelled.getAsBoolean()) throw new IOException("cancelled");
        byte[] actual=digest.digest();
        StringBuilder hex=new StringBuilder(64);
        for(byte value:actual) { hex.append(Character.forDigit((value>>>4)&15,16)); hex.append(Character.forDigit(value&15,16)); }
        if(count!=size || !sha256.contentEquals(hex)) throw new IOException("copy integrity failure");
      }
      complete=true;
    } finally {
      if(created && !complete) try { Files.deleteIfExists(destination); } catch(IOException ignored) {}
    }
  }
}
