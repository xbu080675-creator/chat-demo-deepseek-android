package io.github.xbu080675.chatdemo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.os.Build;
import android.util.Base64;
import java.io.InputStream;
import java.io.IOException;
import java.net.URI;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.ConnectException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.SSLException;
import okhttp3.Call;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "ChatDemoChat")
public class ChatDemoChatPlugin extends Plugin {
  private static final int MAX_STREAMS = 8;
  private static final int MAX_REQUEST = 64 * 1024 * 1024;
  private final ConcurrentHashMap<String, Stream> streams = new ConcurrentHashMap<>();
  private final ExecutorService io = Executors.newFixedThreadPool(MAX_STREAMS);
  private final AtomicBoolean destroyed = new AtomicBoolean();
  private final OkHttpClient client = new OkHttpClient.Builder()
      .connectTimeout(30, TimeUnit.SECONDS).readTimeout(300, TimeUnit.SECONDS)
      .writeTimeout(120, TimeUnit.SECONDS).followRedirects(false)
      .followSslRedirects(false).retryOnConnectionFailure(false).build();

  private static class Stream {
    final Call call;
    final AtomicBoolean closed = new AtomicBoolean();
    final AtomicBoolean reading = new AtomicBoolean();
    volatile Response response;
    volatile InputStream input;
    Stream(Call call) { this.call = call; }
    void cancel() {
      if (closed.compareAndSet(false, true)) call.cancel();
    }
    synchronized void release() {
      Response res = response;
      response = null;
      input = null;
      if (res != null) try { res.close(); } catch (RuntimeException ignored) {}
    }
  }

  private static String errorCode(Exception error) {
    if (error instanceof UnknownHostException) return "DNS";
    if (error instanceof SSLException) return "TLS";
    if (error instanceof SocketTimeoutException) return "TIMEOUT";
    if (error instanceof ConnectException) return "CONNECT";
    return "IO";
  }

  private void dispose(String id, Stream stream) {
    streams.remove(id, stream);
    stream.cancel();
    stream.release();
  }
  private void submit(PluginCall call, String id, Stream stream, Runnable task) {
    try { io.execute(task); }
    catch (RejectedExecutionException error) {
      dispose(id, stream);
      call.reject("STREAM_CLOSED");
    }
  }

  @PluginMethod public void openStream(PluginCall call) {
    String id = call.getString("id", "");
    String raw = call.getString("url", "");
    String key = call.getString("key", "");
    String body = call.getString("body", "");
    boolean anthropic = Boolean.TRUE.equals(call.getBoolean("anthropic", false));
    if (destroyed.get()) { call.reject("STREAM_CLOSED"); return; }
    if (id.isEmpty() || id.length() > 128 || body.isEmpty()) { call.reject("INVALID_BODY"); return; }
    if (key.isEmpty() || !key.matches("[!-~]+")) { call.reject("INVALID_KEY"); return; }
    if (body.length() > MAX_REQUEST) { call.reject("REQUEST_TOO_LARGE"); return; }
    try {
      URI uri = new URI(raw);
      String suffix = anthropic ? "/messages" : "/chat/completions";
      if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null ||
          uri.getUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null ||
          uri.getPath() == null || !uri.getPath().endsWith(suffix)) {
        call.reject("INVALID_URL"); return;
      }
    } catch (Exception error) { call.reject("INVALID_URL"); return; }
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > MAX_REQUEST) { call.reject("REQUEST_TOO_LARGE"); return; }
    Request request;
    try {
      Request.Builder builder = new Request.Builder().url(raw)
          .header("Accept", "text/event-stream, application/json")
          .header("Cache-Control", "no-cache")
          .header("Accept-Encoding", "identity")
          .post(RequestBody.create(bytes, MediaType.get("application/json")));
      if (anthropic) builder.header("x-api-key", key).header("anthropic-version", "2023-06-01");
      else builder.header("Authorization", "Bearer " + key);
      request = builder.build();
    } catch (Exception error) { call.reject("INVALID_BODY"); return; }
    Stream stream = new Stream(client.newCall(request));
    synchronized (streams) {
      if (destroyed.get() || streams.size() >= MAX_STREAMS || streams.putIfAbsent(id, stream) != null) {
        stream.cancel(); call.reject("TOO_MANY_STREAMS"); return;
      }
    }
    submit(call, id, stream, () -> {
      try {
        Response response = stream.call.execute();
        synchronized (stream) {
          stream.response = response;
          if (stream.closed.get()) throw new IOException();
          if (!response.isSuccessful()) {
            int status = response.code();
            dispose(id, stream);
            call.reject("HTTP_" + status); return;
          }
          ResponseBody responseBody = response.body();
          if (responseBody == null) throw new IOException();
          stream.input = responseBody.byteStream();
        }
        JSObject result = new JSObject();
        result.put("contentType", response.header("Content-Type", ""));
        call.resolve(result);
      } catch (Exception error) {
        String code = stream.closed.get() ? "STREAM_CLOSED" : errorCode(error);
        dispose(id, stream);
        call.reject(code);
      }
    });
  }

  @PluginMethod public void readStream(PluginCall call) {
    String id = call.getString("id", "");
    Stream stream = streams.get(id);
    if (stream == null || stream.closed.get() || stream.input == null) { call.reject("STREAM_CLOSED"); return; }
    if (!stream.reading.compareAndSet(false, true)) { call.reject("IO"); return; }
    submit(call, id, stream, () -> {
      try {
        InputStream input = stream.input;
        if (input == null || stream.closed.get()) throw new IOException();
        byte[] bytes = new byte[8192];
        int length;
        do { length = input.read(bytes); } while (length == 0 && !stream.closed.get());
        if (stream.closed.get()) throw new IOException();
        JSObject result = new JSObject();
        if (length < 0) {
          dispose(id, stream);
          result.put("done", true);
        } else {
          result.put("done", false);
          result.put("data", Base64.encodeToString(bytes, 0, length, Base64.NO_WRAP));
        }
        stream.reading.set(false);
        call.resolve(result);
      } catch (Exception error) {
        String code = stream.closed.get() ? "STREAM_CLOSED" : errorCode(error);
        stream.reading.set(false);
        dispose(id, stream);
        call.reject(code);
      }
    });
  }

  @PluginMethod public void closeStream(PluginCall call) {
    Stream stream = streams.remove(call.getString("id", ""));
    if (stream != null) {
      stream.cancel();
      try { io.execute(stream::release); }
      catch (RejectedExecutionException ignored) { stream.release(); }
    }
    call.resolve();
  }

  // Android's historical exit reason contains no chat text, endpoint or credential.
  @PluginMethod public void lastExit(PluginCall call) {
    JSObject result = new JSObject();
    try {
      if (Build.VERSION.SDK_INT >= 30) {
        ActivityManager manager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        List<ApplicationExitInfo> exits = manager.getHistoricalProcessExitReasons(getContext().getPackageName(), 0, 10);
        for (ApplicationExitInfo exit : exits) {
          if (!getContext().getPackageName().equals(exit.getProcessName())) continue;
          result.put("reason", exit.getReason());
          result.put("timestamp", exit.getTimestamp());
          break;
        }
      }
    } catch (Exception ignored) {}
    call.resolve(result);
  }

  @Override protected void handleOnDestroy() {
    destroyed.set(true);
    synchronized (streams) {
      for (Stream stream : streams.values()) {
        stream.cancel();
        try { io.execute(stream::release); }
        catch (RejectedExecutionException ignored) { stream.release(); }
      }
      streams.clear();
      io.shutdown();
    }
    client.connectionPool().evictAll();
    super.handleOnDestroy();
  }
}
