package io.github.xbu080675.chatdemo;

import android.os.Build;
import android.os.StatFs;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Read-only platform facts. No execution or runtime installer in this build. */
@CapacitorPlugin(name = "ChatDemoHarness")
public final class ChatDemoHarnessPlugin extends Plugin {
  @PluginMethod public void platformInfo(PluginCall call) {
    JSObject result = new JSObject();
    JSArray abis = new JSArray();
    for (String abi : Build.SUPPORTED_ABIS) abis.put(abi);
    result.put("abis", abis);
    result.put("sdkInt", Build.VERSION.SDK_INT);
    result.put("runtimeState", "not-packaged");
    result.put("canExecute", false);
    try {
      StatFs fs = new StatFs(getContext().getFilesDir().getAbsolutePath());
      result.put("availableBytes", fs.getAvailableBytes());
    } catch (Exception ignored) {}
    call.resolve(result);
  }
}
