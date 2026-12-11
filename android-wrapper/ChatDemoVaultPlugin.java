package io.github.xbu080675.chatdemo;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The API profile document is encrypted at rest. No plaintext fallback on Android. */
@CapacitorPlugin(name="ChatDemoVault")
public final class ChatDemoVaultPlugin extends Plugin {
  private static final Object LOCK = new Object();
  private static final String ALIAS="chatdemo.api-profiles.aes.v1";
  private static final byte[] AAD="io.github.xbu080675.chatdemo/api-profiles/v1".getBytes(StandardCharsets.UTF_8);
  private static final int MAX=16*1024*1024;
  private AtomicFile vault() {
    return new AtomicFile(new File(getContext().getNoBackupFilesDir(),"api-profiles.v1.enc"));
  }
  private static SecretKey key(boolean create) throws Exception {
    KeyStore ks=KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
    java.security.Key existing=ks.getKey(ALIAS,null);
    if(existing instanceof SecretKey) return (SecretKey)existing;
    if(!create || ks.containsAlias(ALIAS)) throw new IOException("KEY_UNAVAILABLE");
    KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
    gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setRandomizedEncryptionRequired(true).build());
    return gen.generateKey();
  }
  private byte[] readEnvelope() throws IOException {
    try(InputStream in=vault().openRead(); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
      byte[] buf=new byte[65536]; int n;
      while((n=in.read(buf))!=-1) {
        if(out.size()+n>MAX+64) throw new IOException("VAULT_TOO_LARGE");
        out.write(buf,0,n);
      }
      return out.toByteArray();
    } catch(FileNotFoundException e) {
      File base=vault().getBaseFile();
      if(base.exists() || new File(base.getPath()+".bak").exists() || new File(base.getPath()+".new").exists()) throw e;
      return null;
    }
  }
  private static byte[] decrypt(byte[] envelope, SecretKey secret) throws Exception {
    if(envelope.length<30 || envelope[0]!=1 || envelope[1]!=12) throw new IOException("VAULT_FORMAT");
    Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.DECRYPT_MODE,secret,new GCMParameterSpec(128,envelope,2,12)); c.updateAAD(AAD);
    return c.doFinal(envelope,14,envelope.length-14);
  }
  private static byte[] encrypt(byte[] data, SecretKey secret) throws Exception {
    Cipher c=Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE,secret); c.updateAAD(AAD);
    byte[] iv=c.getIV(); if(iv.length!=12) throw new IOException("VAULT_IV");
    byte[] ciphertext=c.doFinal(data);
    ByteArrayOutputStream out=new ByteArrayOutputStream(); out.write(1); out.write(iv.length); out.write(iv); out.write(ciphertext);
    return out.toByteArray();
  }
  private static String errorCode(Exception e) {
    if(e instanceof android.security.keystore.KeyPermanentlyInvalidatedException) return "VAULT_KEY_INVALIDATED";
    if(e instanceof javax.crypto.AEADBadTagException) return "VAULT_INTEGRITY_FAILED";
    return "VAULT_UNAVAILABLE";
  }
  @PluginMethod public void read(PluginCall call) {
    synchronized(LOCK) {
      byte[] plain=null;
      try {
        byte[] envelope=readEnvelope();
        JSObject out=new JSObject(); out.put("exists",envelope!=null);
        if(envelope!=null) {
          plain=decrypt(envelope,key(false));
          out.put("document",new String(plain,StandardCharsets.UTF_8));
        }
        call.resolve(out);
      } catch(Exception e) { call.reject(errorCode(e)); }
      finally { if(plain!=null) Arrays.fill(plain,(byte)0); }
    }
  }
  @PluginMethod public void write(PluginCall call) {
    synchronized(LOCK) {
      byte[] plain=null, verified=null, old=null;
      try {
        String document=call.getString("document");
        if(document==null || document.length()>MAX) { call.reject("VAULT_INVALID_DOCUMENT"); return; }
        plain=document.getBytes(StandardCharsets.UTF_8);
        if(plain.length==0 || plain.length>MAX) { call.reject("VAULT_INVALID_DOCUMENT"); return; }
        org.json.JSONObject json=new org.json.JSONObject(document);
        if(json.optJSONArray("profiles")==null || json.optString("activeProfileId").isEmpty()) { call.reject("VAULT_INVALID_DOCUMENT"); return; }
        byte[] previous=readEnvelope();
        // Never overwrite a vault that cannot be authenticated.
        SecretKey secret=key(previous==null);
        if(previous!=null) old=decrypt(previous,secret);
        if(Boolean.TRUE.equals(call.getBoolean("createOnly",false)) && previous!=null) { call.reject("VAULT_ALREADY_EXISTS"); return; }
        byte[] envelope=encrypt(plain,secret);
        verified=decrypt(envelope,secret);
        if(!Arrays.equals(plain,verified)) throw new IOException("VAULT_VERIFY");
        AtomicFile file=vault(); FileOutputStream stream=file.startWrite();
        try { stream.write(envelope); stream.getFD().sync(); file.finishWrite(stream); }
        catch(Exception e) { file.failWrite(stream); throw e; }
        byte[] actual=readEnvelope();
        if(!Arrays.equals(envelope,actual)) throw new IOException("VAULT_WRITE_FAILED");
        JSObject out=new JSObject(); out.put("saved",true); call.resolve(out);
      } catch(Exception e) { call.reject(errorCode(e)); }
      finally {
        if(plain!=null) Arrays.fill(plain,(byte)0);
        if(verified!=null) Arrays.fill(verified,(byte)0);
        if(old!=null) Arrays.fill(old,(byte)0);
      }
    }
  }
}
