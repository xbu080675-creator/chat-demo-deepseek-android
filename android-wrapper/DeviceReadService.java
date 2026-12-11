package io.github.xbu080675.chatdemo;

import android.content.Context;
import android.os.Binder;
import android.os.Parcel;
import android.os.RemoteException;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** Shizuku UserService: two fixed display queries only; no arbitrary command IPC. */
public final class DeviceReadService extends Binder {
  static final String DESCRIPTOR="io.github.xbu080675.chatdemo.DeviceReadService";
  static final int QUERY=IBinderCode.FIRST, DESTROY=16777115;
  private static final class IBinderCode { static final int FIRST=android.os.IBinder.FIRST_CALL_TRANSACTION; }
  private final int appUid;
  public DeviceReadService(Context context){appUid=context.getApplicationInfo().uid;attachInterface(null,DESCRIPTOR);}
  private static String readFixed(String property)throws Exception{
    // The arguments are selected in this privileged process, not passed over IPC.
    if(!"size".equals(property)&&!"density".equals(property))throw new SecurityException();
    Process child=new ProcessBuilder("/system/bin/wm",property).redirectErrorStream(true).start();
    try{
      if(!child.waitFor(4,TimeUnit.SECONDS))throw new IOException("DEVICE_QUERY_TIMEOUT");
      if(child.exitValue()!=0)throw new IOException("DEVICE_QUERY_FAILED");
      try(InputStream in=child.getInputStream()){
        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[256];int n;
        while((n=in.read(buf))!=-1){if(out.size()+n>2048)throw new IOException("DEVICE_QUERY_LIMIT");out.write(buf,0,n);}
        return new String(out.toByteArray(),StandardCharsets.UTF_8).trim();
      }
    }finally{if(child.isAlive())child.destroyForcibly();}
  }
  @Override protected boolean onTransact(int code,Parcel data,Parcel reply,int flags)throws RemoteException{
    if(code==INTERFACE_TRANSACTION){reply.writeString(DESCRIPTOR);return true;}
    int caller=Binder.getCallingUid();
    if(code==DESTROY){
      if(caller!=0&&caller!=2000&&caller!=appUid)throw new SecurityException("Unauthorized destroy");
      if(reply!=null)reply.writeNoException();new Thread(()->System.exit(0)).start();return true;
    }
    if(code!=QUERY)return super.onTransact(code,data,reply,flags);
    data.enforceInterface(DESCRIPTOR);
    if(caller!=appUid||data.dataAvail()!=0)throw new SecurityException("Unauthorized device query");
    try{
      int uid=android.os.Process.myUid();if(uid!=0&&uid!=2000)throw new SecurityException("Unexpected service UID");
      JSONObject result=new JSONObject().put("backend","shizuku").put("serviceUid",uid)
        .put("displaySize",readFixed("size")).put("displayDensity",readFixed("density"));
      reply.writeNoException();reply.writeString(result.toString());return true;
    }catch(Exception error){reply.writeException(new IllegalStateException("DEVICE_QUERY_FAILED"));return true;}
  }
}
