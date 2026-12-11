package io.github.xbu080675.chatdemo;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import org.json.JSONObject;

/** One paid, user-confirmed SDK text probe. No user key crosses into the guest.
 * This is not a general reverse proxy, tool executor, or production Agent transport. */
final class HarnessProviderProbe implements AutoCloseable {
  private static final int MAX_BODY=2*1024*1024;
  private final ServerSocket server;
  private final int outputLimit;
  private final boolean thinking, search;
  private final String reasoningMode;
  private final java.util.function.Consumer<JSONObject> eventObserver;
  private final java.util.function.Consumer<String> textObserver;
  private final String endpoint, model, key, token, protocol, route;
  private final OkHttpClient client=new OkHttpClient.Builder()
    .connectTimeout(20,TimeUnit.SECONDS).readTimeout(80,TimeUnit.SECONDS).callTimeout(100,TimeUnit.SECONDS)
    .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
  private volatile Call call;
  private volatile Socket connection;
  private volatile boolean closed, forwarded;
  private volatile String status="waiting-for-sdk";
  HarnessProviderProbe(JSONObject profile) throws Exception {
    this(profile,128,null);
  }
  HarnessProviderProbe(JSONObject profile,int outputLimit,java.util.function.Consumer<String> observer) throws Exception {
    this(profile,outputLimit,observer,false,false,null);
  }
  HarnessProviderProbe(JSONObject profile,int outputLimit,java.util.function.Consumer<String> observer,
      boolean thinking,boolean search,java.util.function.Consumer<JSONObject> eventObserver) throws Exception {
    if(outputLimit<1||outputLimit>2048)throw new IOException("INVALID_LIMIT");
    this.thinking=thinking;this.search=search;this.eventObserver=eventObserver;
    this.outputLimit=outputLimit;this.textObserver=observer;
    JSONObject provider=profile.getJSONObject("provider");
    String mode=provider.getString("mode"), base=provider.getString("baseUrl");
    if(!mode.equals("openai")&&!mode.equals("anthropic")) throw new IOException("UNSUPPORTED_PROTOCOL");
    model=provider.getString("model");
    key=profile.isNull("apiKey")?"":profile.optString("apiKey","");
    if(model.isEmpty()||model.length()>256||key.isEmpty()||!key.matches("[!-~]+")) throw new IOException("INVALID_PROFILE");
    URI uri=new URI(base);
    if(!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null) throw new IOException("INVALID_ENDPOINT");
    boolean anthropic=mode.equals("anthropic");
    reasoningMode=provider.optString("reasoningMode","none");
    if(thinking&&(anthropic?!Arrays.asList("budget","adaptive").contains(reasoningMode):!Arrays.asList("effort","thinking").contains(reasoningMode)))throw new IOException("UNSUPPORTED_REASONING");
    if(search&&(anthropic||!"openai-web".equals(provider.optString("searchMode"))))throw new IOException("UNSUPPORTED_SEARCH");
    protocol=anthropic?"anthropic-messages":"openai-completions";
    route=anthropic?"/anthropic/v1/messages":"/openai/v1/chat/completions";
    endpoint=base.replaceAll("/+$","")+(anthropic?"/messages":"/chat/completions");
    if(HttpUrl.parse(endpoint)==null) throw new IOException("INVALID_ENDPOINT");
    byte[] random=new byte[32]; new SecureRandom().nextBytes(random);
    token=android.util.Base64.encodeToString(random,android.util.Base64.URL_SAFE|android.util.Base64.NO_WRAP|android.util.Base64.NO_PADDING);
    server=new ServerSocket(); server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0),4);server.setSoTimeout(1000);
  }
  JSONObject config() throws Exception {
    return new JSONObject().put("port",server.getLocalPort()).put("token",token).put("model",model).put("protocol",protocol);
  }
  String status(){return status;}
  boolean succeeded(){return forwarded&&status.equals("response-delivered");}
  private static String line(InputStream in,int max) throws IOException {
    ByteArrayOutputStream bytes=new ByteArrayOutputStream();
    for(int i=0;i<max;i++) {int c=in.read(); if(c==-1)throw new EOFException();if(c=='\n'){
      byte[] raw=bytes.toByteArray();if(raw.length==0||raw[raw.length-1]!='\r')throw new IOException("BAD_HTTP");
      return new String(raw,0,raw.length-1,StandardCharsets.US_ASCII);
    } bytes.write(c);}
    throw new IOException("HTTP_LINE_TOO_LONG");
  }
  private static void respond(OutputStream out,int code,String type) throws IOException {
    String reason=code==200?"OK":code==401?"Unauthorized":code==400?"Bad Request":"Upstream Error";
    out.write(("HTTP/1.1 "+code+" "+reason+"\r\nContent-Type: "+type+"\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));out.flush();
  }
  private void handle(Socket socket) throws Exception {
    socket.setSoTimeout(15000);
    InputStream in=new BufferedInputStream(socket.getInputStream()); OutputStream out=new BufferedOutputStream(socket.getOutputStream());
    String requestLine=line(in,4096);Map<String,String> headers=new HashMap<>();int headerBytes=0;
    for(int i=0;i<80;i++){
      String h=line(in,8192);headerBytes+=h.length();if(headerBytes>32768)throw new IOException("HEADERS_TOO_LARGE");
      if(h.isEmpty())break;
      if(i==79)throw new IOException("HEADERS_TOO_LARGE");
      int colon=h.indexOf(':');if(colon<=0)throw new IOException("BAD_HTTP");
      String name=h.substring(0,colon).toLowerCase(Locale.ROOT);
      if(headers.put(name,h.substring(colon+1).trim())!=null)throw new IOException("DUPLICATE_HEADER");
    }
    boolean anthropic=protocol.equals("anthropic-messages");
    String supplied=headers.getOrDefault(anthropic?"x-api-key":"authorization","");
    String expected=anthropic?token:"Bearer "+token;
    if(!MessageDigest.isEqual(supplied.getBytes(StandardCharsets.UTF_8),expected.getBytes(StandardCharsets.UTF_8))){
      respond(out,401,"application/json");out.write("{}".getBytes(StandardCharsets.UTF_8));out.flush();return;
    }
    if(forwarded||!requestLine.equals("POST "+route+" HTTP/1.1")||headers.containsKey("transfer-encoding"))throw new IOException("BAD_SDK_REQUEST");
    int length=Integer.parseInt(headers.getOrDefault("content-length","-1"));
    if(length<1||length>MAX_BODY)throw new IOException("BAD_BODY_SIZE");
    byte[] data=new byte[length];new DataInputStream(in).readFully(data);
    JSONObject body=new JSONObject(new String(data,StandardCharsets.UTF_8));
    if(!model.equals(body.optString("model"))||!body.optBoolean("stream",false))throw new IOException("BAD_SDK_REQUEST");
    // Forward only the text-generation fields, never tool or connector declarations.
    JSONObject textBody=new JSONObject();
    for(String field:new String[]{"model","messages","system","stream","stream_options"}) if(body.has(field))textBody.put(field,body.get(field));
    if(body.has("max_completion_tokens")&&!anthropic)textBody.put("max_completion_tokens",outputLimit);
    else textBody.put("max_tokens",outputLimit);
    if(thinking){
      if(anthropic)textBody.put("thinking","budget".equals(reasoningMode)?new JSONObject().put("type","enabled").put("budget_tokens",1024):new JSONObject().put("type","adaptive"));
      else if("effort".equals(reasoningMode))textBody.put("reasoning_effort","medium");
      else textBody.put("thinking",new JSONObject().put("type","enabled"));
    }
    if(search)textBody.put("web_search_options",new JSONObject());
    body=textBody;
    Request.Builder builder=new Request.Builder().url(endpoint)
      .header("Accept","text/event-stream").post(RequestBody.create(body.toString(),MediaType.parse("application/json; charset=utf-8")));
    if(anthropic)builder.header("x-api-key",key).header("anthropic-version","2023-06-01");
    else builder.header("Authorization","Bearer "+key);
    forwarded=true;status="request-sent";call=client.newCall(builder.build());if(closed){call.cancel();return;}
    try(Response response=call.execute()){
      if(!response.isSuccessful()){status="HTTP_"+response.code();respond(out,response.code(),"application/json");out.write("{\"error\":{\"message\":\"Upstream rejected probe\"}}".getBytes(StandardCharsets.UTF_8));out.flush();return;}
      ResponseBody responseBody=response.body(); if(responseBody==null)throw new IOException("NO_RESPONSE");
      String type=response.header("Content-Type","");
      if(!type.toLowerCase(Locale.ROOT).contains("text/event-stream")){status="NON_SSE_RESPONSE";respond(out,400,"application/json");out.write("{}".getBytes(StandardCharsets.UTF_8));out.flush();return;}
      respond(out,200,"text/event-stream; charset=utf-8");
      // Parse each SSE data line before forwarding it. Never feed a model tool call to the SDK.
      try(BufferedReader stream=new BufferedReader(new InputStreamReader(new BoundedInput(responseBody.byteStream()),StandardCharsets.UTF_8))){
        String event;
        while((event=stream.readLine())!=null){
          if(event.startsWith("data:")){
            String value=event.substring(5).trim();
            if(!value.equals("[DONE]")&&!value.isEmpty()){
              JSONObject obj=new JSONObject(value);verifyTextEvent(obj,anthropic,thinking);
              if(eventObserver!=null)eventObserver.accept(obj);
              if(textObserver!=null){
                String delta="";
                if(anthropic&&obj.optString("type").equals("content_block_delta"))delta=obj.getJSONObject("delta").optString("text","");
                else if(!anthropic){
                  org.json.JSONArray choices=obj.optJSONArray("choices");
                  if(choices!=null&&choices.length()>0){
                    JSONObject choice=choices.getJSONObject(0),part=choice.optJSONObject("delta");
                    if(part!=null&&choice.optInt("index",0)==0&&part.opt("content") instanceof String)delta=(String)part.opt("content");
                  }
                }
                if(!delta.isEmpty())textObserver.accept(delta);
              }
            }
          }
          out.write((event+"\n").getBytes(StandardCharsets.UTF_8));out.flush();
        }
      }
      status="response-delivered";
    } catch(Exception e){if(!status.startsWith("HTTP_"))status=closed?"cancelled":"UPSTREAM_IO";throw e;}
    finally{call=null;}
  }
  private static final class BoundedInput extends FilterInputStream {
    private long count;
    BoundedInput(InputStream input){super(input);}
    private void add(int n)throws IOException{if(n>0&&(count+=n)>MAX_BODY)throw new IOException("RESPONSE_TOO_LARGE");}
    @Override public int read()throws IOException{int n=super.read();if(n>=0)add(1);return n;}
    @Override public int read(byte[] b,int off,int len)throws IOException{int n=super.read(b,off,len);add(n);return n;}
  }
  private static void verifyTextEvent(JSONObject obj,boolean anthropic,boolean thinking)throws Exception {
    if(anthropic){
      String type=obj.optString("type");
      if(type.equals("content_block_start")){
        JSONObject block=obj.getJSONObject("content_block");
        if(!block.optString("type").equals("text")&&!(thinking&&Arrays.asList("thinking","redacted_thinking").contains(block.optString("type"))))throw new IOException("NON_TEXT_EVENT");
      }
      if(type.equals("content_block_delta")&&!obj.getJSONObject("delta").optString("type").equals("text_delta")&&!(thinking&&Arrays.asList("thinking_delta","signature_delta").contains(obj.getJSONObject("delta").optString("type"))))throw new IOException("NON_TEXT_EVENT");
      if(type.equals("message_delta")&&obj.getJSONObject("delta").optString("stop_reason").equals("tool_use"))throw new IOException("NON_TEXT_EVENT");
      if(type.equals("message_start")){
        org.json.JSONArray blocks=obj.getJSONObject("message").optJSONArray("content");
        if(blocks!=null&&blocks.length()>0)throw new IOException("NON_TEXT_EVENT");
      }
    } else {
      org.json.JSONArray choices=obj.optJSONArray("choices");
      if(choices!=null)for(int i=0;i<choices.length();i++){
        JSONObject choice=choices.getJSONObject(i),delta=choice.optJSONObject("delta");
        if(choice.has("message")||"tool_calls".equals(choice.optString("finish_reason"))||"function_call".equals(choice.optString("finish_reason")))throw new IOException("NON_TEXT_EVENT");
        if(delta!=null&&(delta.has("tool_calls")||delta.has("function_call")))throw new IOException("NON_TEXT_EVENT");
      }
    }
  }
  void serve(){
    long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(150);
    try{
      while(!closed&&!forwarded&&System.nanoTime()<deadline){
        try(Socket socket=server.accept()){
          connection=socket;
          if(closed)return;
          try{handle(socket);}catch(Exception e){if(!forwarded)status="SDK_RELAY_PROTOCOL";else if(!status.startsWith("HTTP_")&&!status.equals("NON_SSE_RESPONSE"))status=closed?"cancelled":"UPSTREAM_IO";}
          finally{connection=null;}
        }catch(SocketTimeoutException timeout){/* check deadline */}
      }
      if(!forwarded&&!closed&&status.equals("waiting-for-sdk"))status="SDK_RELAY_TIMEOUT";
    }catch(IOException e){if(!closed)status="RELAY_IO";}
    finally{try{server.close();}catch(IOException ignored){}}
  }
  @Override public void close(){
    closed=true;Call active=call;if(active!=null)active.cancel();
    Socket socket=connection;if(socket!=null)try{socket.close();}catch(IOException ignored){}
    try{server.close();}catch(IOException ignored){}
    client.connectionPool().evictAll();client.dispatcher().executorService().shutdown();
  }
}
