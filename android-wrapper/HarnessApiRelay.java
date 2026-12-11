package io.github.xbu080675.chatdemo;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.*;
import org.json.*;

/** A single, explicit text-only SDK turn. The guest receives only a random loopback token. */
final class HarnessApiRelay implements AutoCloseable {
  private static final int MAX_REQUEST=2*1024*1024, MAX_RESPONSE=16*1024*1024;
  private final ChatDemoVaultPlugin.Route route;
  private final ServerSocket listener;
  private final AtomicBoolean forwarded=new AtomicBoolean();
  private final OkHttpClient http=new OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .retryOnConnectionFailure(false).connectTimeout(30,TimeUnit.SECONDS)
    .readTimeout(120,TimeUnit.SECONDS).callTimeout(180,TimeUnit.SECONDS).build();
  private volatile Call active;
  private volatile Socket socket;
  private volatile boolean closed;
  private volatile String status="awaiting-sdk";
  final String token, base;
  private final boolean anthropic;
  HarnessApiRelay(ChatDemoVaultPlugin.Route route) throws IOException {
    this.route=route; anthropic=route.mode.equals("anthropic");
    byte[] random=new byte[32]; new SecureRandom().nextBytes(random);
    token=android.util.Base64.encodeToString(random,android.util.Base64.NO_WRAP|android.util.Base64.URL_SAFE|android.util.Base64.NO_PADDING);
    listener=new ServerSocket();
    listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0),4);
    listener.setSoTimeout(100000);
    base="http://127.0.0.1:"+listener.getLocalPort()+(anthropic?"":"/v1");
  }
  String status() { return status; }
  boolean sent() { return forwarded.get(); }
  void start() {
    Thread t=new Thread(this::serve,"harness-api-relay");
    t.setDaemon(true); t.start();
  }
  private static String line(InputStream in,int max) throws IOException {
    ByteArrayOutputStream out=new ByteArrayOutputStream();
    while(out.size()<max) {
      int c=in.read(); if(c<0) throw new EOFException();
      if(c=='\n') {
        byte[] a=out.toByteArray();
        if(a.length==0||a[a.length-1]!='\r') throw new IOException("bad header");
        return new String(a,0,a.length-1,StandardCharsets.US_ASCII);
      }
      out.write(c);
    }
    throw new IOException("header limit");
  }
  private static void header(OutputStream out,int code,String type) throws IOException {
    // No upstream headers, cookies, redirects or diagnostic bodies are relayed.
    String safeType=type.equals("text/event-stream")?"text/event-stream":"application/json";
    out.write(("HTTP/1.1 "+code+(code==200?" OK":" Error")+"\r\nContent-Type: "+safeType+"\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
  }
  private static void reject(OutputStream out,int code,String reason) throws IOException {
    header(out,code,"application/json");
    out.write(("{\"error\":{\"message\":\""+reason+"\"}}").getBytes(StandardCharsets.UTF_8));out.flush();
  }
  private boolean allowedBody(JSONObject body) throws JSONException {
    if(!route.model.equals(body.optString("model")) || !body.optBoolean("stream",false)) return false;
    if(body.has("tools") && !body.isNull("tools")) {
      JSONArray tools=body.optJSONArray("tools");
      if(tools==null || tools.length()!=0) return false;
    }
    if(body.has("functions") || body.has("function_call") || body.has("tool_choice")&&!body.isNull("tool_choice")&&!"none".equals(body.optString("tool_choice"))) return false;
    JSONArray messages=body.optJSONArray("messages");
    if(messages==null||messages.length()<1||messages.length()>64) return false;
    for(int i=0;i<messages.length();i++) {
      JSONObject m=messages.optJSONObject(i);
      if(m==null||!Arrays.asList("user","assistant","system","developer").contains(m.optString("role"))||m.has("tool_calls")||m.has("function_call")) return false;
      Object content=m.opt("content");
      if(content instanceof String) continue;
      if(!(content instanceof JSONArray)) return false;
      JSONArray blocks=(JSONArray)content;
      for(int j=0;j<blocks.length();j++) {
        JSONObject block=blocks.optJSONObject(j);
        if(block==null||!"text".equals(block.optString("type"))||!(block.opt("text") instanceof String)) return false;
      }
    }
    if(body.has("max_tokens") && (body.optInt("max_tokens",-1)<1||body.optInt("max_tokens",-1)>2048)) return false;
    if(body.has("max_completion_tokens")&&(body.optInt("max_completion_tokens",-1)<1||body.optInt("max_completion_tokens",-1)>2048)) return false;
    return true;
  }
  private void serve() {
    try {
      while(!closed && !forwarded.get()) {
        try(Socket conn=listener.accept()) {
          socket=conn; conn.setSoTimeout(30000);
          InputStream in=new BufferedInputStream(conn.getInputStream());
          OutputStream out=new BufferedOutputStream(conn.getOutputStream());
          String expected=anthropic?"POST /v1/messages HTTP/1.1":"POST /v1/chat/completions HTTP/1.1";
          if(!expected.equals(line(in,4096))) { reject(out,400,"ROUTE_REJECTED"); continue; }
          Map<String,String> headers=new HashMap<>(); int bytes=0;
          for(int n=0;;n++) {
            String l=line(in,8192); bytes+=l.length();
            if(n>64||bytes>32768) throw new IOException("header limit");
            if(l.isEmpty())break;
            int colon=l.indexOf(':'); if(colon<=0)throw new IOException("bad header");
            String name=l.substring(0,colon).toLowerCase(Locale.ROOT);
            if(headers.put(name,l.substring(colon+1).trim())!=null)throw new IOException("duplicate header");
          }
          String auth=headers.get(anthropic?"x-api-key":"authorization");
          if(!(anthropic?token:"Bearer "+token).equals(auth)) { reject(out,403,"TOKEN_REJECTED"); continue; }
          if(headers.containsKey("transfer-encoding")) { reject(out,400,"BODY_REJECTED"); continue; }
          int length=Integer.parseInt(headers.getOrDefault("content-length","-1"));
          if(length<1||length>MAX_REQUEST) { reject(out,400,"BODY_REJECTED"); continue; }
          byte[] payload=new byte[length]; new DataInputStream(in).readFully(payload);
          JSONObject body=new JSONObject(new String(payload,StandardCharsets.UTF_8));
          if(!allowedBody(body)) { status="sdk-policy-rejected"; reject(out,400,"TEXT_ONLY_POLICY"); return; }
          // Fixed model, protocol and endpoint; no user-selected URL from the guest.
          // Force an explicit output bound even if the SDK adapter omits it.
          if(!body.has("max_tokens")&&!body.has("max_completion_tokens")) body.put("max_tokens",2048);
          if(!forwarded.compareAndSet(false,true)) { reject(out,429,"SINGLE_TURN_ONLY"); return; }
          String url=route.base+(anthropic?"/messages":"/chat/completions");
          Request.Builder req=new Request.Builder().url(url).post(RequestBody.create(body.toString().getBytes(StandardCharsets.UTF_8),MediaType.get("application/json")))
            .header("Accept","text/event-stream");
          if(anthropic) req.header("x-api-key",route.key).header("anthropic-version","2023-06-01");
          else req.header("Authorization","Bearer "+route.key);
          status="request-sent";
          Call call=http.newCall(req.build());active=call;if(closed)call.cancel();
          try(Response response=call.execute()) {
            if(!response.isSuccessful()) { status="HTTP_"+response.code(); reject(out,response.code()>=400?response.code():502,"UPSTREAM_REJECTED"); return; }
            ResponseBody rb=response.body();
            String contentType=response.header("Content-Type","");
            if(rb==null||!contentType.toLowerCase(Locale.ROOT).contains("text/event-stream")) { status="unsupported-response"; reject(out,502,"EXPECTED_SSE"); return; }
            header(out,200,"text/event-stream");
            try(InputStream stream=rb.byteStream()) {
              byte[] chunk=new byte[16384];int count;long total=0;
              while((count=stream.read(chunk))!=-1) {
                total+=count;if(total>MAX_RESPONSE)throw new IOException("response limit");
                out.write(chunk,0,count);out.flush();
              }
            }
            status="response-complete";
          }
        } finally { socket=null; }
      }
    } catch(Exception e) { if(!closed) status="relay-failed-"+e.getClass().getSimpleName(); }
    finally { try{listener.close();}catch(IOException ignored){} }
  }
  @Override public void close() {
    closed=true; Call c=active;if(c!=null)c.cancel();
    try{listener.close();}catch(IOException ignored){}
    Socket s=socket;if(s!=null)try{s.close();}catch(IOException ignored){}
    http.connectionPool().evictAll();
  }
}
