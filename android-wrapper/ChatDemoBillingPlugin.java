package io.github.xbu080675.chatdemo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URI;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "ChatDemoBilling")
public class ChatDemoBillingPlugin extends Plugin {
  private static final int LIMIT = 4 * 1024 * 1024;
  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private final OkHttpClient client = new OkHttpClient.Builder()
    .connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS)
    .callTimeout(25, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false)
    .retryOnConnectionFailure(false).build();

  @PluginMethod public void query(PluginCall call) {
    String base = call.getString("base", "");
    String route = call.getString("route", "");
    String key = call.getString("key", "");
    String id = call.getString("generationId", "");
    String path;
    boolean publicStatus = route.equals("newapi-status");
    switch (route) {
      case "newapi-logs": path = "/api/log/token"; break;
      case "newapi-quota": path = "/api/usage/token/"; break;
      case "newapi-status": path = "/api/status"; break;
      case "openrouter-generation":
        if (!id.matches("gen-[A-Za-z0-9-]{1,124}")) { call.reject("INVALID_GENERATION"); return; }
        path = "/api/v1/generation?id=" + id; break;
      default: call.reject("INVALID_ROUTE"); return;
    }
    final Request request;
    try {
      URI uri = new URI(base);
      if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null ||
          uri.getUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) {
        call.reject("INVALID_ORIGIN"); return;
      }
      if (route.equals("openrouter-generation") && (!"openrouter.ai".equalsIgnoreCase(uri.getHost()) ||
          (uri.getPort() != -1 && uri.getPort() != 443))) { call.reject("INVALID_ORIGIN"); return; }
      if (!publicStatus && (key.isEmpty() || !key.matches("[!-~]+"))) { call.reject("INVALID_KEY"); return; }
      Request.Builder builder = new Request.Builder().url("https://" + uri.getRawAuthority() + path)
        .header("Accept", "application/json").header("Cache-Control", "no-cache").get();
      if (!publicStatus) builder.header("Authorization", "Bearer " + key);
      request = builder.build();
    } catch (Exception error) { call.reject("INVALID_ORIGIN"); return; }
    try {
      worker.execute(() -> {
        try (Response response = client.newCall(request).execute()) {
          if (!response.isSuccessful()) { call.reject("HTTP_" + response.code()); return; }
          ResponseBody body = response.body();
          if (body == null || body.contentLength() > LIMIT) { call.reject("INVALID_RESPONSE"); return; }
          ByteArrayOutputStream out = new ByteArrayOutputStream();
          try (InputStream in = body.byteStream()) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) != -1) {
              if (out.size() + n > LIMIT) { call.reject("TOO_LARGE"); return; }
              out.write(buffer, 0, n);
            }
          }
          JSObject result = new JSObject();
          result.put("body", new String(out.toByteArray(), StandardCharsets.UTF_8));
          call.resolve(result);
        } catch (Exception error) { call.reject("NETWORK"); }
      });
    } catch (RejectedExecutionException error) { call.reject("NETWORK"); }
  }

  @Override protected void handleOnDestroy() {
    client.dispatcher().cancelAll();
    worker.shutdownNow();
    client.connectionPool().evictAll();
    super.handleOnDestroy();
  }
}
