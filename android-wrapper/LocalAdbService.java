package io.github.xbu080675.chatdemo;

import android.app.Service;
import android.content.Intent;
import android.os.*;
import java.io.*;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.util.Date;
import java.util.concurrent.TimeUnit;
import io.github.muntashirakon.adb.AbsAdbConnectionManager;
import io.github.muntashirakon.adb.AdbStream;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;

/**
 * Non-exported, dedicated app process. No ADB server, listener, host parameter,
 * arbitrary shell, file transfer, or model-accessible pairing credentials.
 * Kill this process on a blocked library call; the WebView is never the ADB host.
 */
public final class LocalAdbService extends Service {
  static final int PAIR=1, CONNECT=2, DISPLAY=3, STOP=4, REPLY=5;
  static final String HOST="127.0.0.1";
  private HandlerThread worker;
  private Handler work,main;
  private Messenger inbox;
  private LocalManager manager;
  private boolean busy,paired,connected;
  private static final class LocalManager extends AbsAdbConnectionManager {
    private final PrivateKey key;
    private final Certificate cert;
    LocalManager()throws Exception{
      setApi(Build.VERSION.SDK_INT);setHostAddress(HOST);setTimeout(10,TimeUnit.SECONDS);
      setThrowOnUnauthorised(true);
      KeyPairGenerator generator=KeyPairGenerator.getInstance("RSA");
      generator.initialize(2048,new SecureRandom());java.security.KeyPair pair=generator.generateKeyPair();
      key=pair.getPrivate();
      long now=System.currentTimeMillis();
      X500Name subject=new X500Name("CN=ChatDemo Local Debugging");
      byte[] encoded=new JcaX509v3CertificateBuilder(subject,new BigInteger(128,new SecureRandom()).add(BigInteger.ONE),
        new Date(now-60000),new Date(now+30L*86400000),subject,pair.getPublic())
        .build(new JcaContentSignerBuilder("SHA256withRSA").build(key)).getEncoded();
      cert=CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(encoded));
    }
    @Override protected PrivateKey getPrivateKey(){return key;}
    @Override protected Certificate getCertificate(){return cert;}
    @Override protected String getDeviceName(){return "ChatDemo local debugging";}
  }
  @Override public void onCreate(){
    super.onCreate();main=new Handler(Looper.getMainLooper());
    worker=new HandlerThread("local-adb-worker");worker.start();work=new Handler(worker.getLooper());
    inbox=new Messenger(new Handler(Looper.getMainLooper(),this::receive));
  }
  @Override public IBinder onBind(Intent intent){return inbox.getBinder();}
  @Override public boolean onUnbind(Intent intent){main.post(()->android.os.Process.killProcess(android.os.Process.myPid()));return false;}
  private static void answer(Messenger reply,int request,Bundle data){
    try{Message msg=Message.obtain(null,REPLY,request,0);msg.setData(data);reply.send(msg);}catch(RemoteException ignored){}
  }
  private boolean receive(Message message){
    if(message.sendingUid!=android.os.Process.myUid()||message.replyTo==null)return true;
    final Messenger reply=message.replyTo;final int operation=message.what,request=message.arg1;
    if(operation==STOP){
      Bundle out=new Bundle();out.putString("status","disconnected");answer(reply,request,out);
      main.post(()->android.os.Process.killProcess(android.os.Process.myPid()));return true;
    }
    if(busy||Build.VERSION.SDK_INT<30||!(operation==PAIR||operation==CONNECT||operation==DISPLAY)){
      Bundle out=new Bundle();out.putString("error","ADB_UNAVAILABLE_OR_BUSY");answer(reply,request,out);return true;
    }
    busy=true;Bundle args=new Bundle(message.getData());message.getData().clear();
    Runnable timeout=()->{Bundle out=new Bundle();out.putString("error","ADB_TIMEOUT");answer(reply,request,out);android.os.Process.killProcess(android.os.Process.myPid());};
    main.postDelayed(timeout,25000);
    work.post(()->{
      Bundle out=new Bundle();
      try{
        if(operation==PAIR){
          int port=args.getInt("port");String code=args.getString("code","");args.clear();
          if(paired||port<1024||port>65535||!code.matches("[0-9]{6}"))throw new IOException("ADB_PAIR_INVALID");
          if(manager==null)manager=new LocalManager();
          if(!manager.pair(HOST,port,code))throw new IOException("ADB_PAIR_FAILED");
          paired=true;out.putString("status","paired");
        }else if(operation==CONNECT){
          int port=args.getInt("port");args.clear();
          if(!paired||connected||manager==null||port<1024||port>65535)throw new IOException("ADB_CONNECT_INVALID");
          if(!manager.connect(HOST,port)||!manager.isConnected())throw new IOException("ADB_CONNECT_FAILED");
          connected=true;out.putString("status","connected");
        }else{
          if(!connected||manager==null||!manager.isConnected())throw new IOException("ADB_NOT_CONNECTED");
          out.putString("status","connected");out.putString("backend","adb");
          out.putString("displaySize",query("size"));out.putString("displayDensity",query("density"));
        }
      }catch(Throwable error){
        // Do not propagate library messages, pairing data, remote output or paths.
        out.clear();out.putString("error",operation==PAIR?"ADB_PAIR_FAILED":operation==CONNECT?"ADB_CONNECT_FAILED":"ADB_QUERY_FAILED");
      }finally{args.clear();}
      main.post(()->{
        main.removeCallbacks(timeout);busy=false;answer(reply,request,out);
        // A failed connect may destroy the library's key; require a new session.
        if(out.containsKey("error"))android.os.Process.killProcess(android.os.Process.myPid());
      });
    });
    return true;
  }
  private String query(String kind)throws Exception{
    if(!"size".equals(kind)&&!"density".equals(kind))throw new SecurityException();
    try(AdbStream stream=manager.openStream("shell:wm "+kind);InputStream in=stream.openInputStream()){
      ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[256];int n;
      while((n=in.read(buf))!=-1){if(out.size()+n>2048)throw new IOException("ADB_QUERY_LIMIT");out.write(buf,0,n);}
      String result=new String(out.toByteArray(),StandardCharsets.UTF_8).trim();
      if(result.isEmpty())throw new IOException("ADB_QUERY_EMPTY");
      return result;
    }
  }
}
