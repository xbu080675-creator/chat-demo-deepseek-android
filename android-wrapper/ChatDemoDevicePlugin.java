package io.github.xbu080675.chatdemo;

import android.content.pm.PackageManager;
import android.content.ComponentName;
import android.content.ServiceConnection;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.IBinder;
import android.os.Parcel;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import java.util.concurrent.atomic.AtomicBoolean;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import rikka.shizuku.Shizuku;

/** Fixed, user-invoked device diagnostics. Battery uses public Android APIs; display uses optional Shizuku. */
@CapacitorPlugin(name = "ChatDemoDevice")
public final class ChatDemoDevicePlugin extends Plugin {
  private static final int REQUEST = 7013;
  private boolean pending;
  private final AtomicBoolean reading=new AtomicBoolean();
  private final Handler main=new Handler(Looper.getMainLooper());
  private final Shizuku.OnRequestPermissionResultListener listener = (request, grant) -> {
    if (request != REQUEST) return;
    if (getActivity() == null) return;
    getActivity().runOnUiThread(() -> {
      pending = false;
      notifyListeners("permissionChanged", state());
    });
  };
  @Override public void load() {
    Shizuku.addRequestPermissionResultListener(listener);
  }
  @Override protected void handleOnDestroy() {
    Shizuku.removeRequestPermissionResultListener(listener);
    super.handleOnDestroy();
  }
  private JSObject state() {
    JSObject out = new JSObject();
    out.put("backend", "shizuku");
    String status = "disconnected";
    try {
      if (Shizuku.pingBinder()) {
        if (Shizuku.isPreV11()) status = "unsupported";
        else if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
          status = "authorized";
          out.put("serviceUid", Shizuku.getUid());
        } else status = Shizuku.shouldShowRequestPermissionRationale() ? "denied" : "permission-required";
      }
    } catch (RuntimeException e) { status = "disconnected"; }
    if ("disconnected".equals(status)) pending = false;
    out.put("status", status);
    out.put("canExecute", false);
    return out;
  }
  @PluginMethod public void status(PluginCall call) {
    getActivity().runOnUiThread(() -> call.resolve(state()));
  }
  @PluginMethod public void openDeveloperOptions(PluginCall call){
    try{getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS));call.resolve();}
    catch(RuntimeException e){call.reject("DEVELOPER_OPTIONS_UNAVAILABLE");}
  }
  @PluginMethod public void readBattery(PluginCall call){
    if(!Boolean.TRUE.equals(call.getBoolean("confirmed",false))){call.reject("DEVICE_CONFIRM_REQUIRED");return;}
    try{
      Intent battery=getContext().registerReceiver(null,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
      if(battery==null)throw new IllegalStateException();
      int level=battery.getIntExtra(BatteryManager.EXTRA_LEVEL,-1),scale=battery.getIntExtra(BatteryManager.EXTRA_SCALE,-1);
      if(level<0||scale<=0||level>scale)throw new IllegalStateException();
      JSObject out=new JSObject();out.put("backend","android-battery");out.put("percent",Math.round(100.0*level/scale));
      int temperature=battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE,Integer.MIN_VALUE);
      if(temperature>=-500&&temperature<=1500)out.put("temperatureC",temperature/10.0);
      int status=battery.getIntExtra(BatteryManager.EXTRA_STATUS,BatteryManager.BATTERY_STATUS_UNKNOWN);
      switch(status){
        case BatteryManager.BATTERY_STATUS_CHARGING:out.put("status","charging");break;
        case BatteryManager.BATTERY_STATUS_DISCHARGING:out.put("status","discharging");break;
        case BatteryManager.BATTERY_STATUS_NOT_CHARGING:out.put("status","not-charging");break;
        case BatteryManager.BATTERY_STATUS_FULL:out.put("status","full");break;
        default:out.put("status","unknown");
      }
      int health=battery.getIntExtra(BatteryManager.EXTRA_HEALTH,BatteryManager.BATTERY_HEALTH_UNKNOWN);
      out.put("health",health==BatteryManager.BATTERY_HEALTH_GOOD?"good":health==BatteryManager.BATTERY_HEALTH_OVERHEAT?"overheat":health==BatteryManager.BATTERY_HEALTH_COLD?"cold":health==BatteryManager.BATTERY_HEALTH_DEAD?"dead":health==BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE?"over-voltage":health==BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE?"failure":"unknown");
      call.resolve(out);
    }catch(Exception e){call.reject("BATTERY_QUERY_UNAVAILABLE");}
  }
  @PluginMethod public void readDisplay(PluginCall call){
    main.post(()->{
      if(!Boolean.TRUE.equals(call.getBoolean("confirmed",false))||!reading.compareAndSet(false,true)){call.reject("DEVICE_CONFIRM_REQUIRED_OR_BUSY");return;}
      try{
        if(!Shizuku.pingBinder()||Shizuku.isPreV11()||Shizuku.checkSelfPermission()!=PackageManager.PERMISSION_GRANTED)throw new SecurityException();
        Shizuku.UserServiceArgs args=new Shizuku.UserServiceArgs(new ComponentName(getContext().getPackageName(),DeviceReadService.class.getName()))
          .processNameSuffix("display_query").daemon(false).version(1);
        final AtomicBoolean complete=new AtomicBoolean();
        final ServiceConnection[] connection=new ServiceConnection[1];
        java.util.function.BiConsumer<JSObject,String> finish=(value,error)->main.post(()->{
          if(!complete.compareAndSet(false,true))return;
          try{Shizuku.unbindUserService(args,connection[0],true);}catch(RuntimeException ignored){}
          reading.set(false);
          if(error!=null)call.reject(error);else call.resolve(value);
        });
        connection[0]=new ServiceConnection(){
          @Override public void onServiceConnected(ComponentName name,IBinder binder){
            if(complete.get())return;
            new Thread(()->{
              Parcel data=Parcel.obtain(),reply=Parcel.obtain();
              try{
                if(!Shizuku.pingBinder()||Shizuku.checkSelfPermission()!=PackageManager.PERMISSION_GRANTED)throw new SecurityException();
                data.writeInterfaceToken(DeviceReadService.DESCRIPTOR);
                if(!binder.transact(DeviceReadService.QUERY,data,reply,0))throw new IllegalStateException();
                reply.readException();String raw=reply.readString();
                if(raw==null||raw.length()>8192)throw new IllegalStateException();
                finish.accept(new JSObject(raw),null);
              }catch(Exception e){finish.accept(null,"DEVICE_QUERY_FAILED");}
              finally{reply.recycle();data.recycle();}
            },"shizuku-display-query").start();
          }
          @Override public void onServiceDisconnected(ComponentName name){finish.accept(null,"DEVICE_DISCONNECTED");}
        };
        main.postDelayed(()->finish.accept(null,"DEVICE_QUERY_TIMEOUT"),18000);
        try{Shizuku.bindUserService(args,connection[0]);}
        catch(RuntimeException e){finish.accept(null,"DEVICE_BIND_FAILED");}
      }catch(Exception e){reading.set(false);call.reject("SHIZUKU_PERMISSION_REQUIRED");}
    });
  }
  @PluginMethod public void requestAccess(PluginCall call) {
    getActivity().runOnUiThread(() -> {
      try {
        if (!pending && Shizuku.pingBinder() && !Shizuku.isPreV11()
            && Shizuku.checkSelfPermission() != PackageManager.PERMISSION_GRANTED
            && !Shizuku.shouldShowRequestPermissionRationale()) {
          pending = true;
          try { Shizuku.requestPermission(REQUEST); }
          catch (RuntimeException e) { pending = false; throw e; }
        }
        call.resolve(state());
      } catch (RuntimeException e) { call.reject("Shizuku unavailable"); }
    });
  }
}
