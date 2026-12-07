package io.github.xbu080675.chatdemo;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.TreeSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ChatDemoModels")
public class ChatDemoModelsPlugin extends Plugin {
  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private static final int LIMIT = 4 * 1024 * 1024;

  @PluginMethod public void fetchModels(PluginCall call) {
    String raw = call.getString("url", "");
    String key = call.getString("key", "");
    boolean anthropic = Boolean.TRUE.equals(call.getBoolean("anthropic", false));
    worker.execute(() -> {
      HttpsURLConnection connection = null;
      try {
        URI uri = new URI(raw);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null ||
            uri.getUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null ||
            uri.getPath() == null || !uri.getPath().endsWith("/models")) {
          call.reject("INVALID_URL"); return;
        }
        if (key.isEmpty() || !key.matches("[!-~]+")) { call.reject("INVALID_KEY"); return; }
        connection = (HttpsURLConnection) new URL(raw).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(15000);
        connection.setRequestMethod("GET");
        connection.setRequestProperty("Accept", "application/json");
        if (anthropic) {
          connection.setRequestProperty("x-api-key", key);
          connection.setRequestProperty("anthropic-version", "2023-06-01");
        } else connection.setRequestProperty("Authorization", "Bearer " + key);
        long deadline = System.nanoTime() + 35000000000L;
        int status = connection.getResponseCode();
        if (status < 200 || status >= 300) { call.reject("HTTP_" + status); return; }
        if (connection.getContentLengthLong() > LIMIT) { call.reject("TOO_LARGE"); return; }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (InputStream input = connection.getInputStream()) {
          byte[] buffer = new byte[8192];
          int n;
          while ((n = input.read(buffer)) != -1) {
            if (System.nanoTime() > deadline) { call.reject("TIMEOUT"); return; }
            if (output.size() + n > LIMIT) { call.reject("TOO_LARGE"); return; }
            output.write(buffer, 0, n);
          }
        }
        JSONArray data;
        try { data = new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8)).optJSONArray("data"); }
        catch (Exception error) { call.reject("INVALID_RESPONSE"); return; }
        if (data == null) { call.reject("INVALID_RESPONSE"); return; }
        TreeSet<String> ids = new TreeSet<>();
        for (int i = 0; i < data.length(); i++) {
          JSONObject item = data.optJSONObject(i);
          Object id = item == null ? null : item.opt("id");
          if (id instanceof String && !((String)id).trim().isEmpty() && ((String)id).length() <= 256) ids.add((String)id);
        }
        JSArray result = new JSArray();
        for (String id : ids) { if (result.length() >= 10000) break; result.put(id); }
        JSObject response = new JSObject();
        response.put("ids", result);
        call.resolve(response);
      } catch (Exception error) {
        // Never echo upstream response text, credentials or request URLs to logs.
        call.reject("NETWORK");
      } finally { if (connection != null) connection.disconnect(); }
    });
  }

  @Override protected void handleOnDestroy() {
    worker.shutdownNow();
    super.handleOnDestroy();
  }
}
