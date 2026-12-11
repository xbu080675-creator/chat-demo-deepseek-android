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
  private final boolean thinking, search, readTool;
  private int requests;
  private volatile boolean finished;
  private volatile String toolState="",approvalId="";
  private volatile java.util.function.Consumer<String> toolObserver;
  void observeToolState(java.util.function.Consumer<String> observer){toolObserver=observer;}
  synchronized String[] toolSnapshot(){return new String[]{toolState,approvalId,pendingPath,pendingName,"awaiting-approval".equals(toolState)?pendingContent:""};}
  private synchronized void setToolState(String state){toolState=state;java.util.function.Consumer<String> observer=toolObserver;if(observer!=null)observer.accept(state); }
  private final Map<String,String> approvedReads=new LinkedHashMap<>();
  private volatile String pendingPath="",pendingName="",pendingContent="";
  private static final String OUTPUT_FILE="chatdemo-output.txt";
  private boolean writeEnabled;
  private volatile String approvedWrite;
  void enableWrite(){writeEnabled=true;}
  String approvedWrite(){return approvedWrite;}
  private boolean selectedFile;
  private static final int MAX_READ_ROUNDS=4;
  private static final String SELECTED_FILE="chatdemo-selected-input.txt";
  void enableSelectedFile(){selectedFile=true;}
  private Boolean approval;
  private static final String READ_FILE="chatdemo-runtime-info.txt";
  synchronized boolean decideRead(String id,String path,boolean allow){if(closed||!"awaiting-approval".equals(toolState)||approval!=null||id.isEmpty()||!id.equals(approvalId)||!pendingPath.equals(path))return false;approval=allow;notifyAll();return true;}
  private synchronized void awaitReadApproval(String name,String path,String content)throws Exception{
    pendingName=name;pendingPath=path;pendingContent=content;approvalId=UUID.randomUUID().toString();approval=null;setToolState("awaiting-approval");
    long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(45);
    while(approval==null&&!closed){long left=end-System.nanoTime();if(left<=0)break;wait(Math.max(1,TimeUnit.NANOSECONDS.toMillis(left)));}
    if(closed||!Boolean.TRUE.equals(approval)){setToolState(closed?"cancelled":approval==null?"expired":"rejected");throw new IOException("TOOL_NOT_APPROVED");}
    setToolState("running");
  }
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
    this(profile,outputLimit,observer,thinking,search,eventObserver,false);
  }
  HarnessProviderProbe(JSONObject profile,int outputLimit,java.util.function.Consumer<String> observer,
      boolean thinking,boolean search,java.util.function.Consumer<JSONObject> eventObserver,boolean readTool) throws Exception {
    if(outputLimit<1||outputLimit>2048)throw new IOException("INVALID_LIMIT");
    this.readTool=readTool;
    if(readTool&&(thinking||search))throw new IOException("TOOL_MODE_REQUIRES_PLAIN_OPENAI");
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
    if(readTool&&anthropic)throw new IOException("TOOL_MODE_REQUIRES_OPENAI");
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
  boolean succeeded(){return forwarded&&finished&&status.equals("response-delivered");}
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
    if(finished||requests>=(readTool?MAX_READ_ROUNDS:1)||!requestLine.equals("POST "+route+" HTTP/1.1")||headers.containsKey("transfer-encoding"))throw new IOException("BAD_SDK_REQUEST");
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
    if(readTool){
      if(requests>0){
        // Every continuation must contain exactly the previously approved real SDK tool results.
        org.json.JSONArray msgs=body.optJSONArray("messages");Set<String> seen=new HashSet<>();
        if(msgs!=null)for(int i=0;i<msgs.length();i++){
          JSONObject m=msgs.optJSONObject(i);if(m==null||!"tool".equals(m.optString("role")))continue;
          String id=m.optString("tool_call_id"),path=approvedReads.get(id);
          String result=m.optString("content","");
          boolean valid=OUTPUT_FILE.equals(path)?result.contains("Created file")&&result.contains(OUTPUT_FILE):result.contains(READ_FILE.equals(path)?"CHATDEMO_RUNTIME_INFO":"CHATDEMO_SELECTED_INPUT");
          if(path==null||!seen.add(id)||!valid)throw new IOException("INVALID_TOOL_RESULT");
        }
        if(!seen.equals(approvedReads.keySet())||!"running".equals(toolState))throw new IOException("SDK_READ_RESULT_MISSING");
        setToolState("result-received");
      }
      if(requests<MAX_READ_ROUNDS-1){
        org.json.JSONArray offered=body.optJSONArray("tools"),allowed=new org.json.JSONArray();
        if(offered!=null)for(int i=0;i<offered.length();i++){
          JSONObject t=offered.optJSONObject(i),fn=t==null?null:t.optJSONObject("function");
          if(fn!=null&&"function".equals(t.optString("type"))&&("read".equals(fn.optString("name"))||writeEnabled&&approvedWrite==null&&"write".equals(fn.optString("name"))))allowed.put(t);
        }
        if(allowed.length()!=(writeEnabled&&approvedWrite==null?2:1))throw new IOException("SDK_WORKSPACE_TOOLS_MISSING");
        textBody.put("tools",allowed).put("parallel_tool_calls",false);
      }
    }
    body=textBody;
    Request.Builder builder=new Request.Builder().url(endpoint)
      .header("Accept","text/event-stream").post(RequestBody.create(body.toString(),MediaType.parse("application/json; charset=utf-8")));
    if(anthropic)builder.header("x-api-key",key).header("anthropic-version","2023-06-01");
    else builder.header("Authorization","Bearer "+key);
    requests++;forwarded=true;status="request-sent";call=client.newCall(builder.build());if(closed){call.cancel();return;}
    try(Response response=call.execute()){
      if(!response.isSuccessful()){finished=true;status="HTTP_"+response.code();respond(out,response.code(),"application/json");out.write("{\"error\":{\"message\":\"Upstream rejected probe\"}}".getBytes(StandardCharsets.UTF_8));out.flush();return;}
      ResponseBody responseBody=response.body(); if(responseBody==null)throw new IOException("NO_RESPONSE");
      String type=response.header("Content-Type","");
      if(!type.toLowerCase(Locale.ROOT).contains("text/event-stream")){finished=true;status="NON_SSE_RESPONSE";respond(out,400,"application/json");out.write("{}".getBytes(StandardCharsets.UTF_8));out.flush();return;}
      if(readTool){
        relayReadTurn(responseBody,out);
        return;
      }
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
      status="response-delivered";finished=true;
    } catch(Exception e){if(!status.startsWith("HTTP_"))status=closed?"cancelled":e.getMessage()!=null&&e.getMessage().matches("[A-Z_]{3,40}")?e.getMessage():"UPSTREAM_IO";finished=true;throw e;}
    finally{call=null;}
  }
  /** Buffer a single tool-mode round until every tool argument is known. Never feed partial or unapproved calls to SDK. */
  private void relayReadTurn(ResponseBody response,OutputStream out)throws Exception{
    StringBuilder wire=new StringBuilder(),name=new StringBuilder(),args=new StringBuilder(),id=new StringBuilder(),text=new StringBuilder();
    String finish="";boolean tool=false,done=false;
    try(BufferedReader reader=new BufferedReader(new InputStreamReader(new BoundedInput(response.byteStream()),StandardCharsets.UTF_8))){
      String line;while((line=reader.readLine())!=null){
        wire.append(line).append('\n');
        if(!line.startsWith("data:"))continue;
        String value=line.substring(5).trim();if(value.isEmpty())continue;if(value.equals("[DONE]")){done=true;continue;}
        if(done)throw new IOException("INVALID_TOOL_STREAM");
        JSONObject obj=new JSONObject(value);org.json.JSONArray choices=obj.optJSONArray("choices");
        if(choices==null||choices.length()==0)continue;
        if(choices.length()!=1)throw new IOException("INVALID_TOOL_STREAM");
        JSONObject choice=choices.getJSONObject(0),delta=choice.optJSONObject("delta");
        if(choice.optInt("index",0)!=0||choice.has("message")||"function_call".equals(choice.optString("finish_reason")))throw new IOException("INVALID_TOOL_STREAM");
        if(!choice.isNull("finish_reason"))finish=choice.optString("finish_reason");
        if(delta==null)continue;
        if(delta.has("function_call"))throw new IOException("INVALID_TOOL_STREAM");
        if(delta.opt("content") instanceof String)text.append(delta.getString("content"));
        org.json.JSONArray calls=delta.optJSONArray("tool_calls");
        if(calls==null)continue;
        if(requests>=MAX_READ_ROUNDS||calls.length()!=1)throw new IOException("TOOL_CALL_LIMIT");
        JSONObject tc=calls.getJSONObject(0);if(tc.optInt("index",0)!=0||tc.has("type")&&!"function".equals(tc.optString("type")))throw new IOException("INVALID_TOOL_STREAM");
        tool=true;if(tc.opt("id") instanceof String)id.append(tc.getString("id"));
        JSONObject fn=tc.optJSONObject("function");if(fn!=null){if(fn.opt("name") instanceof String)name.append(fn.getString("name"));if(fn.opt("arguments") instanceof String)args.append(fn.getString("arguments"));}
        if(id.length()>256||name.length()>64||args.length()>65536)throw new IOException("TOOL_ARGUMENT_LIMIT");
      }
    }
    if(!done||finish.isEmpty())throw new IOException("INCOMPLETE_TOOL_STREAM");
    if(tool){
      if(!"tool_calls".equals(finish)||!id.toString().matches("[A-Za-z0-9_-]{1,256}"))throw new IOException("TOOL_NOT_ALLOWED");
      JSONObject parameters=new JSONObject(args.toString());
      if(!(parameters.opt("file_path") instanceof String))throw new IOException("TOOL_PATH_NOT_ALLOWED");
      String path=parameters.getString("file_path"),content="";
      boolean writing="write".contentEquals(name);
      if(writing){
        if(!writeEnabled||approvedWrite!=null||!OUTPUT_FILE.equals(path)||parameters.length()!=2||!(parameters.opt("content") instanceof String))throw new IOException("TOOL_WRITE_NOT_ALLOWED");
        content=parameters.getString("content");
        if(content.indexOf(0)>=0||content.getBytes(StandardCharsets.UTF_8).length>16384||!StandardCharsets.UTF_8.newEncoder().canEncode(content))throw new IOException("TOOL_WRITE_LIMIT");
      }else if(!"read".contentEquals(name)||parameters.length()!=1||(!READ_FILE.equals(path)&&!(selectedFile&&SELECTED_FILE.equals(path))))throw new IOException("TOOL_PATH_NOT_ALLOWED");
      if(approvedReads.containsKey(id.toString()))throw new IOException("TOOL_CALL_ID_REUSED");
      awaitReadApproval(name.toString(),path,content);approvedReads.put(id.toString(),path);
      if(writing)approvedWrite=content;
      status="tool-forwarded";
    }else{
      if("tool_calls".equals(finish)||text.toString().trim().isEmpty())throw new IOException("EMPTY_TOOL_MODE_REPLY");
      if(requests>1&&!"result-received".equals(toolState))throw new IOException("SDK_READ_RESULT_MISSING");
      if(requests==1)setToolState("not-used");
      else setToolState("done");
      // No fabricated aggregate usage: tool mode intentionally omits per-turn billing for now.
      if(textObserver!=null)textObserver.accept(text.toString());
      if(eventObserver!=null)eventObserver.accept(new JSONObject().put("choices",new org.json.JSONArray().put(new JSONObject().put("index",0).put("finish_reason",finish))));
      status="response-delivered";finished=true;
    }
    respond(out,200,"text/event-stream; charset=utf-8");out.write(wire.toString().getBytes(StandardCharsets.UTF_8));out.flush();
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
    long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(readTool?470:150);
    try{
      while(!closed&&!finished&&requests<(readTool?MAX_READ_ROUNDS:1)&&System.nanoTime()<deadline){
        try(Socket socket=server.accept()){
          connection=socket;
          if(closed)return;
          try{handle(socket);}catch(Exception e){finished=true;if(!forwarded)status=e.getMessage()!=null&&e.getMessage().matches("[A-Z_]{3,40}")?e.getMessage():"SDK_RELAY_PROTOCOL";else if(!status.startsWith("HTTP_")&&!status.equals("NON_SSE_RESPONSE")&&!status.matches("[A-Z_]{3,40}"))status=closed?"cancelled":"UPSTREAM_IO";if(readTool&&!Arrays.asList("rejected","expired","cancelled").contains(toolState))setToolState("error");}
          finally{connection=null;}
        }catch(SocketTimeoutException timeout){/* check deadline */}
      }
      if(!forwarded&&!closed&&status.equals("waiting-for-sdk"))status="SDK_RELAY_TIMEOUT";
    }catch(IOException e){if(!closed)status="RELAY_IO";}
    finally{try{server.close();}catch(IOException ignored){}}
  }
  @Override public void close(){
    closed=true;synchronized(this){notifyAll();}Call active=call;if(active!=null)active.cancel();
    Socket socket=connection;if(socket!=null)try{socket.close();}catch(IOException ignored){}
    try{server.close();}catch(IOException ignored){}
    client.connectionPool().evictAll();client.dispatcher().executorService().shutdown();
  }
}
