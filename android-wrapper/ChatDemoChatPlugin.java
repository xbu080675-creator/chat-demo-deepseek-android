package io.github.xbu080675.chatdemo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import android.util.Base64;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.URL;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.ConnectException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

@CapacitorPlugin(name = "ChatDemoChat")
public class ChatDemoChatPlugin extends Plugin {
  private static final int MAX_STREAMS = 8;
  private static final int MAX_REQUEST = 64 * 1024 * 1024;
  private final ConcurrentHashMap<String, Stream> streams = new ConcurrentHashMap<>();
  private final ExecutorService io = Executors.newCachedThreadPool();
  private static class Stream {
    volatile HttpsURLConnection connection;
    volatile InputStream input;
    final AtomicBoolean closed = new AtomicBoolean();
    final AtomicBoolean reading = new AtomicBoolean();
    void close() {
      closed.set(true);
      HttpsURLConnection c = connection;
      if (c != null) c.disconnect();
      InputStream s = input;
      if (s != null) try { s.close(); } catch (IOException ignored) {}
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
    stream.close();
  }

  @PluginMethod public void openStream(PluginCall call) {
    String id = call.getString("id", "");
    String raw = call.getString("url", "");
    String key = call.getString("key", "");
    String body = call.getString("body", "");
    boolean anthropic = Boolean.TRUE.equals(call.getBoolean("anthropic", false));
    if (id.isEmpty() || id.length() > 128) { call.reject("INVALID_BODY"); return; }
    if (key.isEmpty() || !key.matches("[!-~]+")) { call.reject("INVALID_KEY"); return; }
    if (body.isEmpty()) { call.reject("INVALID_BODY"); return; }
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
    Stream stream = new Stream();
    synchronized (streams) {
      if (streams.size() >= MAX_STREAMS || streams.putIfAbsent(id, stream) != null) {
        call.reject("TOO_MANY_STREAMS"); return;
      }
    }
    io.execute(() -> {
      try {
        if (stream.closed.get()) throw new IOException();
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_REQUEST) { dispose(id, stream); call.reject("REQUEST_TOO_LARGE"); return; }
        HttpsURLConnection c = (HttpsURLConnection) new URL(raw).openConnection();
        stream.connection = c;
        if (stream.closed.get()) throw new IOException();
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(30000);
        c.setReadTimeout(120000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(bytes.length);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("Accept", "text/event-stream");
        if (anthropic) {
          c.setRequestProperty("x-api-key", key);
          c.setRequestProperty("anthropic-version", "2023-06-01");
        } else c.setRequestProperty("Authorization", "Bearer " + key);
        try (OutputStream output = c.getOutputStream()) { output.write(bytes); }
        if (stream.closed.get()) throw new IOException();
        int status = c.getResponseCode();
        if (status < 200 || status >= 300) {
          dispose(id, stream);
          call.reject("HTTP_" + status); return;
        }
        stream.input = c.getInputStream();
        if (stream.closed.get()) throw new IOException();
        JSObject result = new JSObject();
        result.put("contentType", c.getContentType() == null ? "" : c.getContentType());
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
    io.execute(() -> {
      try {
        byte[] bytes = new byte[8192];
        int length;
        do { length = stream.input.read(bytes); } while (length == 0 && !stream.closed.get());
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
      stream.closed.set(true);
      io.execute(stream::close);
    }
    call.resolve();
  }

  @Override protected void handleOnDestroy() {
    for (Stream stream : streams.values()) {
      stream.closed.set(true);
      io.execute(stream::close);
    }
    streams.clear();
    io.shutdown();
    super.handleOnDestroy();
  }
}
