package io.github.xbu080675.chatdemo;

import android.content.*;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Explicit UI-only local wireless debugging session. No tool receives a port or code. */
@CapacitorPlugin(name="ChatDemoAdb")
public final class ChatDemoAdbPlugin extends Plugin {
  private final Handler main=new Handler(Looper.getMainLooper());
  private Messenger remote;
  private PluginCall pending;
  private int serial,operation;
  private Bundle args;
  private String status="disconnected";
  private boolean bound;
  private Runnable timeout;
  private final Messenger replies=new Messenger(new Handler(Looper.getMainLooper(),message->{
    if(message.what!=LocalAdbService.REPLY||message.arg1!=serial||pending==null)return true;
    Bundle data=message.getData();
    if(data.containsKey("error")){fail(data.getString("error","ADB_FAILED"));release();return true;}
    status=data.getString("status","disconnected");
    JSObject out=new JSObject();out.put("status",status);
    if(operation==LocalAdbService.DISPLAY){
      out.put("backend",data.getString("backend",""));out.put("displaySize",data.getString("displaySize",""));out.put("displayDensity",data.getString("displayDensity",""));
    }
    PluginCall call=pending;clearPending();call.resolve(out);
    if("disconnected".equals(status))release();
    return true;
  }));
  private final ServiceConnection connection=new ServiceConnection(){
    @Override public void onServiceConnected(ComponentName name,IBinder binder){remote=new Messenger(binder);if(pending!=null)send();}
    @Override public void onServiceDisconnected(ComponentName name){fail("ADB_DISCONNECTED");release();}
    @Override public void onBindingDied(ComponentName name){fail("ADB_DISCONNECTED");release();}
    @Override public void onNullBinding(ComponentName name){fail("ADB_UNAVAILABLE");release();}
  };
  private void clearPending(){if(timeout!=null)main.removeCallbacks(timeout);timeout=null;pending=null;if(args!=null)args.clear();args=null;}
  private void fail(String code){PluginCall call=pending;clearPending();if(call!=null)call.reject(code);}
  private void release(){
    remote=null;status="disconnected";
    if(bound){bound=false;try{getContext().unbindService(connection);}catch(RuntimeException ignored){}}
  }
  private void send(){
    try{
      Message message=Message.obtain(null,operation,serial,0);message.replyTo=replies;
      message.setData(args==null?new Bundle():new Bundle(args));remote.send(message);
      if(args!=null)args.clear();
    }catch(Exception e){fail("ADB_UNAVAILABLE");release();}
  }
  private void begin(PluginCall call,int op,Bundle bundle){
    main.post(()->{
      if(Build.VERSION.SDK_INT<30||pending!=null||!Boolean.TRUE.equals(call.getBoolean("confirmed",false))){bundle.clear();call.reject("ADB_CONFIRM_REQUIRED_OR_BUSY");return;}
      if(op==LocalAdbService.PAIR&&!"disconnected".equals(status)||op==LocalAdbService.CONNECT&&!"paired".equals(status)||op==LocalAdbService.DISPLAY&&!"connected".equals(status)){bundle.clear();call.reject("ADB_STATE_INVALID");return;}
      if(op==LocalAdbService.STOP&&remote==null){bundle.clear();release();JSObject out=new JSObject();out.put("status","disconnected");call.resolve(out);return;}
      pending=call;operation=op;args=bundle;serial++;
      timeout=()->{fail("ADB_TIMEOUT");release();};main.postDelayed(timeout,32000);
      if(remote!=null){send();return;}
      try{
        bound=getContext().bindService(new Intent(getContext(),LocalAdbService.class),connection,Context.BIND_AUTO_CREATE);
        if(!bound){fail("ADB_UNAVAILABLE");release();}
      }catch(RuntimeException e){fail("ADB_UNAVAILABLE");release();}
    });
  }
  private Bundle port(PluginCall call)throws Exception{
    Integer value=call.getInt("port");if(value==null||value<1024||value>65535)throw new IllegalArgumentException();
    Bundle out=new Bundle();out.putInt("port",value);return out;
  }
  @PluginMethod public void status(PluginCall call){main.post(()->{JSObject out=new JSObject();out.put("status",status);out.put("busy",pending!=null);call.resolve(out);});}
  @PluginMethod public void pair(PluginCall call){
    try{Bundle args=port(call);String code=call.getString("code","");call.getData().remove("code");if(!code.matches("[0-9]{6}"))throw new IllegalArgumentException();args.putString("code",code);begin(call,LocalAdbService.PAIR,args);}
    catch(Exception e){call.getData().remove("code");call.reject("ADB_PAIR_INVALID");}
  }
  @PluginMethod public void connect(PluginCall call){try{begin(call,LocalAdbService.CONNECT,port(call));}catch(Exception e){call.reject("ADB_CONNECT_INVALID");}}
  @PluginMethod public void readDisplay(PluginCall call){begin(call,LocalAdbService.DISPLAY,new Bundle());}
  @PluginMethod public void disconnect(PluginCall call){begin(call,LocalAdbService.STOP,new Bundle());}
  @Override protected void handleOnDestroy(){main.post(()->{fail("ADB_DISCONNECTED");release();});super.handleOnDestroy();}
}
