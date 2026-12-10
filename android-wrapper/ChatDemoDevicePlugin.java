package io.github.xbu080675.chatdemo;

import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import rikka.shizuku.Shizuku;

/** Optional privilege broker. No command execution or model-callable privileged tools. */
@CapacitorPlugin(name = "ChatDemoDevice")
public final class ChatDemoDevicePlugin extends Plugin {
  private static final int REQUEST = 7013;
  private boolean pending;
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
