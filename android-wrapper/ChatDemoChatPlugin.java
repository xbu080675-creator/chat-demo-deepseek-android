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
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.content.Intent;
import android.util.Base64;
import java.io.InputStream;
import java.io.IOException;
import java.net.URI;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.ConnectException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.ArrayDeque;
import java.util.Arrays;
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
  private final ExecutorService readers = Executors.newFixedThreadPool(MAX_STREAMS);
  private static final int MAX_PENDING = 8 * 1024 * 1024;
  private final AtomicBoolean destroyed = new AtomicBoolean();
  private final Handler main = new Handler(Looper.getMainLooper());
  private final OkHttpClient client = new OkHttpClient.Builder()
      .connectTimeout(30, TimeUnit.SECONDS).readTimeout(300, TimeUnit.SECONDS)
      .writeTimeout(120, TimeUnit.SECONDS).followRedirects(false)
      .followSslRedirects(false).retryOnConnectionFailure(false).build();

  private static class Stream {
    final Call call;
    final AtomicBoolean closed = new AtomicBoolean();
    final AtomicBoolean reading = new AtomicBoolean();
    final ArrayDeque<byte[]> pending = new ArrayDeque<>();
    int pendingBytes;
    boolean finished;
    String terminalError;
    volatile String forcedError;
    Stream(Call call) { this.call = call; }

    synchronized boolean append(byte[] data) {
      if (closed.get() || forcedError != null) return false;
      if (pendingBytes + data.length > MAX_PENDING) {
        forcedError = "BUFFER_LIMIT";
        return false;
      }
      pending.add(data);
      pendingBytes += data.length;
      notifyAll();
      return true;
    }

    synchronized void complete(String error) {
      if (finished) return;
      finished = true;
      terminalError = error;
      notifyAll();
    }

    void interrupt(String error) {
      synchronized (this) {
        if (finished || closed.get()) return;
        forcedError = error;
      }
      call.cancel();
    }

    void cancel() {
      if (closed.compareAndSet(false, true)) {
        synchronized (this) {
          pending.clear();
          pendingBytes = 0;
          notifyAll();
        }
        call.cancel();
      }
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
    GenerationForegroundService.finish(id);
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
    if (!GenerationForegroundService.begin(getContext().getApplicationContext(), id,
        () -> stream.interrupt("BACKGROUND_STOPPED"))) {
      dispose(id, stream);
      call.reject("BACKGROUND_START_FAILED");
      return;
    }

    // The native worker continuously drains the response, even while JS is paused.
    // JS pulls only from a bounded queue; never controls the network read loop.
    try {
      io.execute(() -> {
        boolean opened = false;
        String failure = null;
        try (Response response = stream.call.execute()) {
          if (stream.closed.get()) throw new IOException();
          if (!response.isSuccessful()) {
            failure = "HTTP_" + response.code();
            call.reject(failure);
            return;
          }
          ResponseBody responseBody = response.body();
          if (responseBody == null) throw new IOException();
          JSObject result = new JSObject();
          result.put("contentType", response.header("Content-Type", ""));
          String requestId = response.header("X-Oneapi-Request-Id", response.header("X-New-Api-Request-Id", ""));
          if (requestId.matches("[A-Za-z0-9._:-]{1,256}")) result.put("gatewayRequestId", requestId);
          opened = true;
          call.resolve(result);
          InputStream input = responseBody.byteStream();
          byte[] buffer = new byte[8192];
          int length;
          while (!stream.closed.get() && stream.forcedError == null && (length = input.read(buffer)) != -1) {
            if (length == 0) continue;
            if (!stream.append(Arrays.copyOf(buffer, length))) break;
          }
          if (stream.forcedError != null) failure = stream.forcedError;
          else if (stream.closed.get()) failure = "STREAM_CLOSED";
        } catch (Exception error) {
          failure = stream.forcedError != null ? stream.forcedError :
              stream.closed.get() ? "STREAM_CLOSED" : errorCode(error);
          if (!opened) call.reject(failure);
        } finally {
          stream.complete(failure);
          // Keep foreground protection until JS drains the response, bounded to two minutes.
          if (!opened) dispose(id, stream);
          else main.postDelayed(() -> { if (streams.get(id) == stream) GenerationForegroundService.finish(id); }, 120000L);
        }
      });
    } catch (RejectedExecutionException error) {
      dispose(id, stream);
      call.reject("STREAM_CLOSED");
    }
  }

  @PluginMethod public void readStream(PluginCall call) {
    String id = call.getString("id", "");
    Stream stream = streams.get(id);
    if (stream == null || stream.closed.get()) { call.reject("STREAM_CLOSED"); return; }
    if (!stream.reading.compareAndSet(false, true)) { call.reject("IO"); return; }
    try {
      readers.execute(() -> {
        byte[] data = null;
        String failure = null;
        boolean done = false;
        try {
          synchronized (stream) {
            while (stream.pending.isEmpty() && !stream.finished && !stream.closed.get()) stream.wait();
            if (stream.closed.get()) failure = "STREAM_CLOSED";
            else if (!stream.pending.isEmpty()) {
              data = stream.pending.remove();
              stream.pendingBytes -= data.length;
            } else {
              failure = stream.terminalError;
              done = true;
            }
          }
        } catch (InterruptedException error) {
          Thread.currentThread().interrupt();
          failure = "STREAM_CLOSED";
        } finally {
          stream.reading.set(false);
        }
        if (failure != null) {
          dispose(id, stream);
          call.reject(failure);
          return;
        }
        JSObject result = new JSObject();
        result.put("done", done);
        if (done) dispose(id, stream);
        else if (data != null) result.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
        call.resolve(result);
      });
    } catch (RejectedExecutionException error) {
      stream.reading.set(false);
      dispose(id, stream);
      call.reject("STREAM_CLOSED");
    }
  }

  @PluginMethod public void closeStream(PluginCall call) {
    String id = call.getString("id", "");
    Stream stream = streams.get(id);
    if (stream != null) dispose(id, stream);
    call.resolve();
  }

  @PluginMethod public void backgroundStatus(PluginCall call) {
    JSObject result = new JSObject();
    try {
      PowerManager power = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
      result.put("unrestricted", Build.VERSION.SDK_INT < 23 || power.isIgnoringBatteryOptimizations(getContext().getPackageName()));
      result.put("activeStreams", streams.size());
    } catch (Exception ignored) {}
    call.resolve(result);
  }

  @PluginMethod public void openBatterySettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
      getActivity().startActivity(intent);
      call.resolve();
    } catch (Exception error) { call.reject("UNAVAILABLE"); }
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
      for (String id : streams.keySet()) {
        Stream stream = streams.get(id);
        if (stream != null) dispose(id, stream);
      }
      streams.clear();
      io.shutdown();
      readers.shutdown();
    }
    client.connectionPool().evictAll();
    super.handleOnDestroy();
  }
}
