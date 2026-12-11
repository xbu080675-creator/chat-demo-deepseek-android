package io.github.xbu080675.chatdemo;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Atomic, device-bound encrypted profile record. Never recreate a lost key over ciphertext. */
final class ApiKeyVault {
  private static final String ALIAS="chatdemo.api.profiles.aes.v1";
  private static final byte[] AAD="io.github.xbu080675.chatdemo:api-profiles:v1".getBytes(StandardCharsets.UTF_8);
  private static final int MAX=8*1024*1024;
  private static final int MAGIC=0x43445631;
  private final AtomicFile file;
  ApiKeyVault(Context context) { file=new AtomicFile(new File(context.getNoBackupFilesDir(),"api-profiles.v1.enc")); }

  private SecretKey key(boolean create) throws Exception {
    KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null);
    if(store.containsAlias(ALIAS)) {
      java.security.Key found=store.getKey(ALIAS,null);
      if(!(found instanceof SecretKey)) throw new IOException("KEY_UNAVAILABLE");
      return (SecretKey)found;
    }
    if(!create) throw new IOException("KEY_UNAVAILABLE");
    KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
    generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setRandomizedEncryptionRequired(true).setUserAuthenticationRequired(false).build());
    return generator.generateKey();
  }
  private byte[] readCiphertext() throws IOException {
    try(InputStream in=file.openRead(); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
      byte[] buf=new byte[16384]; int n;
      while((n=in.read(buf))!=-1) { if(out.size()+n>MAX+128) throw new IOException("VAULT_TOO_LARGE"); out.write(buf,0,n); }
      return out.toByteArray();
    } catch(FileNotFoundException e) {
      File base=file.getBaseFile();
      if(base.exists()||new File(base.getPath()+".bak").exists()||new File(base.getPath()+".new").exists()) throw e;
      return null;
    }
  }
  private byte[] decrypt(byte[] blob) throws Exception {
    if(blob==null) return null;
    try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(blob))) {
      if(in.readInt()!=MAGIC || in.readUnsignedByte()!=12 || blob.length<33) throw new IOException("INVALID_VAULT");
      byte[] iv=new byte[12]; in.readFully(iv);
      byte[] enc=new byte[in.available()]; in.readFully(enc);
      Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,iv)); cipher.updateAAD(AAD);
      return cipher.doFinal(enc);
    }
  }
  static JSONObject validate(String record) throws Exception {
    if(record==null || record.length()>MAX) throw new IOException("INVALID_RECORD");
    JSONObject obj=new JSONObject(record);
    JSONArray rows=obj.getJSONArray("profiles");
    String active=obj.getString("activeProfileId");
    if(rows.length()<1||rows.length()>100) throw new IOException("INVALID_RECORD");
    java.util.HashSet<String> ids=new java.util.HashSet<>();
    for(int i=0;i<rows.length();i++){
      JSONObject row=rows.getJSONObject(i); String id=row.getString("id");
      if(!id.matches("[A-Za-z0-9_-]{1,64}")||!ids.add(id)) throw new IOException("INVALID_RECORD");
      JSONObject provider=row.getJSONObject("provider");
      String mode=provider.getString("mode"), base=provider.getString("baseUrl");
      java.net.URI uri=new java.net.URI(base);
      if(!("openai".equals(mode)||"anthropic".equals(mode)||"deepseek".equals(mode)) ||
        !"https".equals(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null) throw new IOException("INVALID_ENDPOINT");
      if(!row.isNull("apiKey") && !(row.get("apiKey") instanceof String)) throw new IOException("INVALID_RECORD");
    }
    if(!ids.contains(active)) throw new IOException("INVALID_RECORD");
    return obj;
  }
  String load() throws Exception {
    synchronized(ApiKeyVault.class){
      byte[] plain=decrypt(readCiphertext());
      if(plain==null) return null;
      try { String record=new String(plain,StandardCharsets.UTF_8); validate(record); return record; }
      finally { Arrays.fill(plain,(byte)0); }
    }
  }
  void store(String record) throws Exception {
    synchronized(ApiKeyVault.class){
      validate(record);
      byte[] plain=record.getBytes(StandardCharsets.UTF_8);
      if(plain.length>MAX) throw new IOException("VAULT_TOO_LARGE");
      byte[] prior=readCiphertext();
      try {
        if(prior!=null) { byte[] verified=decrypt(prior); Arrays.fill(verified,(byte)0); }
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key(prior==null)); cipher.updateAAD(AAD);
        byte[] iv=cipher.getIV(), enc=cipher.doFinal(plain);
        if(iv.length!=12) throw new IOException("INVALID_IV");
        ByteArrayOutputStream buffer=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(buffer)){out.writeInt(MAGIC);out.writeByte(iv.length);out.write(iv);out.write(enc);}
        byte[] blob=buffer.toByteArray();
        // Authenticate and compare before committing; verify the committed ciphertext again.
        byte[] check=decrypt(blob);
        try { if(!Arrays.equals(plain,check)) throw new IOException("VAULT_VERIFY"); } finally {Arrays.fill(check,(byte)0);}
        FileOutputStream output=null;
        try { output=file.startWrite(); output.write(blob); output.getFD().sync(); file.finishWrite(output); output=null; }
        finally { if(output!=null) file.failWrite(output); }
        byte[] persisted=decrypt(readCiphertext());
        try { if(!Arrays.equals(plain,persisted)) throw new IOException("VAULT_VERIFY"); }
        finally { if(persisted!=null) Arrays.fill(persisted,(byte)0); }
      } finally { Arrays.fill(plain,(byte)0); }
    }
  }
  JSONObject activeProfile(String expectedId) throws Exception {
    String record=load(); if(record==null) throw new IOException("VAULT_EMPTY");
    JSONObject obj=validate(record); String active=obj.getString("activeProfileId");
    if(!active.equals(expectedId)) throw new IOException("PROFILE_CHANGED");
    JSONArray rows=obj.getJSONArray("profiles");
    for(int i=0;i<rows.length();i++){JSONObject p=rows.getJSONObject(i);if(active.equals(p.getString("id"))) return p;}
    throw new IOException("PROFILE_CHANGED");
  }
}
