package io.github.xbu080675.chatdemo;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name="ChatDemoVault")
public final class ChatDemoVaultPlugin extends Plugin {
  private final ExecutorService worker=Executors.newSingleThreadExecutor();
  @PluginMethod public void loadProfiles(PluginCall call) {
    worker.execute(()->{
      try {
        String record=new ApiKeyVault(getContext()).load();
        JSObject result=new JSObject(); result.put("exists",record!=null);
        if(record!=null) result.put("record",record);
        call.resolve(result);
      } catch(Exception e) { call.reject("VAULT_READ_FAILED"); }
    });
  }
  @PluginMethod public void storeProfiles(PluginCall call) {
    String record=call.getString("record");
    worker.execute(()->{
      try { new ApiKeyVault(getContext()).store(record); JSObject result=new JSObject(); result.put("verified",true); call.resolve(result); }
      catch(Exception e) { call.reject("VAULT_WRITE_FAILED"); }
    });
  }
  @Override protected void handleOnDestroy(){worker.shutdown();super.handleOnDestroy();}
}
