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
  private final HarnessToolPolicy toolPolicy=new HarnessToolPolicy();
  private volatile HarnessMcpRelay mcpRelay;
  private String researchKey;
  private final HarnessUsageAccumulator toolUsage=new HarnessUsageAccumulator();
  private volatile String pendingPath="",pendingName="",pendingContent="";
  void enableWrite(){toolPolicy.enableWrite();}
  String approvedWrite(){return toolPolicy.expectedOutput();}
  void enableSelectedFile(){toolPolicy.enableInput();}
  void enableExtensions(JSONObject ext)throws Exception{
    if(ext.optBoolean("localMcp",false))toolPolicy.enableLocalMcp();
    if(ext.has("researchKey")){researchKey=ext.getString("researchKey");toolPolicy.enableResearch();}
    if(ext.has("outputSeed"))toolPolicy.seedOutput(ext.getString("outputSeed"));
    if(ext.has("webUrls")){List<String> urls=new ArrayList<>();org.json.JSONArray array=ext.getJSONArray("webUrls");for(int i=0;i<array.length();i++)urls.add(array.getString(i));toolPolicy.enableWeb(urls);}
    if(ext.has("maxCalls"))toolPolicy.setMaxCalls(ext.getInt("maxCalls"));
    if(ext.has("documents")){List<String> names=new ArrayList<>();org.json.JSONArray array=ext.getJSONArray("documents");for(int i=0;i<array.length();i++)names.add(array.getJSONObject(i).getString("alias"));toolPolicy.enableDocuments(names); }
    if(ext.has("knowledgeText"))toolPolicy.enableKnowledge();
    if(ext.has("deviceText"))toolPolicy.enableDevice();
    if(ext.has("skillName"))toolPolicy.enableSkill(ext.getString("skillName"));
    if(ext.has("shellCommand"))toolPolicy.enableShell(ext.getString("shellCommand"));
    if(ext.has("mcpUrl")){List<String> names=new ArrayList<>();org.json.JSONArray array=ext.getJSONArray("mcpTools");for(int i=0;i<array.length();i++)names.add(array.getString(i));toolPolicy.enableMcp(ext.getString("mcpUrl"),names);if(ext.has("mcpBearer"))mcpRelay=new HarnessMcpRelay(ext.getString("mcpUrl"),ext.getString("mcpBearer"));}
  }
  private Boolean approval;
  private int maxRounds(){return toolPolicy.maxRounds();}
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
  private final OkHttpClient client;
  private static final Set<String> SAFE_ERRORS=Collections.unmodifiableSet(new HashSet<>(Arrays.asList("BAD_BODY_SIZE","BAD_HTTP","BAD_SDK_REQUEST","DOCUMENT_GLOB_INVALID","DOCUMENT_GREP_INVALID","DOCUMENT_INVALID","DOCUMENT_LIMIT","DOCUMENT_READ_INVALID","DOCUMENT_SEARCH_SCOPE","DUPLICATE_HEADER","EMPTY_TOOL_MODE_REPLY","HEADERS_TOO_LARGE","HTTP_LINE_TOO_LONG","INCOMPLETE_TOOL_STREAM","INVALID_ENDPOINT","INVALID_LIMIT","INVALID_PROFILE","INVALID_TOOL_RESULT","INVALID_TOOL_RESULT_FORMAT","INVALID_TOOL_STREAM","LOCAL_MCP_INVALID","MCP_ARGUMENT_LIMIT","MCP_GRANT_NOT_CONSUMED","MCP_TOOL_INVALID","MCP_TOOL_LIMIT","NON_TEXT_EVENT","NO_RESPONSE","OUTPUT_SEED_INVALID","RELAY_IO","RESPONSE_TOO_LARGE","SDK_DUPLICATE_TOOL","SDK_READ_RESULT_MISSING","SDK_RELAY_PROTOCOL","SDK_RELAY_TIMEOUT","SDK_TOOL_RESULT_CHANGED","SDK_TOOL_RESULT_INVALID","SDK_TOOL_RESULT_MISSING","SDK_TOOL_RESULT_TOO_LARGE","SDK_WORKSPACE_TOOLS_MISSING","SEARCH_BUDGET","SEARCH_CREDENTIAL_IN_RESPONSE","SEARCH_NOT_APPROVED","SEARCH_NOT_EXECUTED","SEARCH_QUERY_INVALID","SEARCH_REQUEST_LIMIT","SEARCH_RESPONSE_LIMIT","SEARCH_RESPONSE_MISSING","SEARCH_RESULT_MISSING","SHELL_COMMAND_NOT_ALLOWED","SKILL_NOT_ALLOWED","TOOL_ARGUMENT_INVALID","TOOL_ARGUMENT_LIMIT","TOOL_BUDGET_INVALID","TOOL_CALL_LIMIT","TOOL_EDIT_INVALID","TOOL_EDIT_NOT_ALLOWED","TOOL_EDIT_NOT_UNIQUE","TOOL_MODE_REQUIRES_OPENAI","TOOL_MODE_REQUIRES_PLAIN_OPENAI","TOOL_NOT_ALLOWED","TOOL_NOT_APPROVED","TOOL_PATH_NOT_ALLOWED","TOOL_WRITE_LIMIT","TOOL_WRITE_NOT_ALLOWED","UNSUPPORTED_PROTOCOL","UNSUPPORTED_REASONING","UNSUPPORTED_SEARCH","UPSTREAM_IO","WEB_URL_INVALID","WEB_URL_LIMIT","WEB_URL_NOT_ALLOWED")));
  private static final Set<String> STAGE_ERRORS=Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
    "SDK_HTTP_HEADER_TIMEOUT","SDK_HTTP_HEADER_EOF","SDK_HTTP_BODY_TIMEOUT","SDK_HTTP_BODY_EOF","SDK_HTTP_LENGTH_INVALID","SDK_JSON_INVALID","SDK_MESSAGE_INVALID","SDK_RESULT_PARSE_FAILED","SDK_TOOL_SCHEMA_INVALID","SDK_REQUEST_BUILD_FAILED","SDK_RELAY_INTERNAL","UPSTREAM_SSE_JSON_INVALID","UPSTREAM_TIMEOUT","UPSTREAM_TLS_FAILED","UPSTREAM_CONNECTION_FAILED","UPSTREAM_RESPONSE_EOF")));
  private String requestStage="SDK_HTTP_HEADER";
  private static String errorCode(Exception e,String fallback){
    String code=e.getMessage();if(e instanceof IOException&&code!=null&&(SAFE_ERRORS.contains(code)||STAGE_ERRORS.contains(code)))return code;
    if(e instanceof javax.net.ssl.SSLException)return "UPSTREAM_TLS_FAILED";
    if(e instanceof java.net.ConnectException||e instanceof java.net.UnknownHostException)return "UPSTREAM_CONNECTION_FAILED";
    if(e instanceof SocketTimeoutException&&"UPSTREAM_IO".equals(fallback))return "UPSTREAM_TIMEOUT";
    if(e instanceof EOFException&&"UPSTREAM_IO".equals(fallback))return "UPSTREAM_RESPONSE_EOF";
    if(e instanceof org.json.JSONException&&"UPSTREAM_IO".equals(fallback))return "UPSTREAM_SSE_JSON_INVALID";
    return fallback;
  }
  private String requestError(Exception e){
    String known=errorCode(e,"");if(!known.isEmpty())return known;
    if("SDK_HTTP_HEADER".equals(requestStage)){
      if(e instanceof SocketTimeoutException)return "SDK_HTTP_HEADER_TIMEOUT";
      if(e instanceof EOFException)return "SDK_HTTP_HEADER_EOF";
    }
    if("SDK_HTTP_BODY".equals(requestStage)){
      if(e instanceof SocketTimeoutException)return "SDK_HTTP_BODY_TIMEOUT";
      if(e instanceof EOFException)return "SDK_HTTP_BODY_EOF";
      if(e instanceof NumberFormatException)return "SDK_HTTP_LENGTH_INVALID";
    }
    if("SDK_JSON".equals(requestStage))return "SDK_JSON_INVALID";
    if("SDK_MESSAGE".equals(requestStage))return "SDK_MESSAGE_INVALID";
    if("SDK_RESULT".equals(requestStage))return "SDK_RESULT_PARSE_FAILED";
    if("SDK_TOOL_SCHEMA".equals(requestStage))return "SDK_TOOL_SCHEMA_INVALID";
    if("SDK_BUILD".equals(requestStage))return "SDK_REQUEST_BUILD_FAILED";
    return "SDK_RELAY_INTERNAL";
  }
  String diagnosticCode(){String code=status;return SAFE_ERRORS.contains(code)||STAGE_ERRORS.contains(code)||code.matches("HTTP_[1-5][0-9]{2}")?code:"";}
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
    this(profile,outputLimit,observer,thinking,search,eventObserver,readTool,new OkHttpClient());
  }
  HarnessProviderProbe(JSONObject profile,int outputLimit,java.util.function.Consumer<String> observer,boolean thinking,boolean search,java.util.function.Consumer<JSONObject> eventObserver,boolean readTool,OkHttpClient transport) throws Exception {
    client=transport.newBuilder().connectTimeout(20,TimeUnit.SECONDS).readTimeout(80,TimeUnit.SECONDS).callTimeout(100,TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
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
    token=java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(random);
    server=new ServerSocket(); server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0),4);server.setSoTimeout(1000);
  }
  JSONObject config() throws Exception {
    JSONObject result=new JSONObject().put("port",server.getLocalPort()).put("token",token).put("model",model).put("protocol",protocol);
    if(readTool)result.put("workspaceRoot",HarnessToolPolicy.WORKSPACE_ROOT);
    if(mcpRelay!=null)result.put("mcpRelayUrl",mcpRelay.endpoint());if(researchKey!=null)result.put("researchEnabled",true);return result;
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
  private void handleResearch(Map<String,String> headers,InputStream in,OutputStream out)throws Exception{
    if(!readTool||researchKey==null||finished||!"running".equals(toolState)||headers.containsKey("transfer-encoding"))throw new IOException("SEARCH_NOT_APPROVED");
    int size=Integer.parseInt(headers.getOrDefault("content-length","-1"));if(size<1||size>8192)throw new IOException("SEARCH_REQUEST_LIMIT");
    byte[] raw=new byte[size];new DataInputStream(in).readFully(raw);
    JSONObject request=new JSONObject(new String(raw,StandardCharsets.UTF_8));
    org.json.JSONArray messages=request.getJSONArray("messages");
    if(messages.length()!=1)throw new IOException("SEARCH_QUERY_INVALID");
    JSONObject user=messages.getJSONObject(0);org.json.JSONArray content=user.getJSONArray("content");
    if(!"user".equals(user.getString("role"))||content.length()!=1)throw new IOException("SEARCH_QUERY_INVALID");
    JSONObject part=content.getJSONObject(0);String text=part.getString("text"),prefix="Perform a web search for the query: ";
    if(!"text".equals(part.getString("type"))||!text.startsWith(prefix))throw new IOException("SEARCH_QUERY_INVALID");
    String query=toolPolicy.consumeSearch(text.substring(prefix.length()));
    // Reconstruct the provider request from the exact approved query; never relay arbitrary SDK JSON.
    JSONObject body=new JSONObject().put("model","deepseek-v4-flash").put("max_tokens",1024)
      .put("messages",new org.json.JSONArray().put(new JSONObject().put("role","user").put("content",new org.json.JSONArray().put(new JSONObject().put("type","text").put("text",prefix+query)))))
      .put("tools",new org.json.JSONArray().put(new JSONObject().put("type","web_search_20250305").put("name","web_search").put("max_uses",2)))
      .put("thinking",new JSONObject().put("type","disabled"));
    Request remote=new Request.Builder().url("https://api.deepseek.com/anthropic/v1/messages")
      .header("Authorization","Bearer "+researchKey).header("x-api-key",researchKey).header("anthropic-version","2023-06-01")
      .header("Accept","application/json").post(RequestBody.create(body.toString(),MediaType.parse("application/json; charset=utf-8"))).build();
    call=client.newCall(remote);if(closed){call.cancel();return;}
    try(Response response=call.execute()){
      if(!response.isSuccessful()){respond(out,response.code(),"application/json");out.write("{\"error\":{\"message\":\"Search provider rejected request\"}}".getBytes(StandardCharsets.UTF_8));out.flush();return;}
      ResponseBody result=response.body();if(result==null)throw new IOException("SEARCH_RESPONSE_MISSING");
      ByteArrayOutputStream bytes=new ByteArrayOutputStream();
      try(InputStream stream=result.byteStream()){byte[] buf=new byte[4096];int n;while((n=stream.read(buf))!=-1){if(bytes.size()+n>524288)throw new IOException("SEARCH_RESPONSE_LIMIT");bytes.write(buf,0,n);}}
      JSONObject answer=new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
      // Only structured result and citation blocks are required by the upstream parser.
      org.json.JSONArray blocks=answer.getJSONArray("content"),safe=new org.json.JSONArray();boolean found=false;
      for(int i=0;i<blocks.length();i++){JSONObject block=blocks.optJSONObject(i);if(block==null)continue;
        if("web_search_tool_result".equals(block.optString("type"))){found=true;safe.put(block);}
        else if("text".equals(block.optString("type"))&&block.has("citations"))safe.put(new JSONObject().put("type","text").put("text","").put("citations",block.get("citations")));
      }
      if(!found)throw new IOException("SEARCH_RESULT_MISSING");
      String json=new JSONObject().put("content",safe).toString();
      if(json.contains(researchKey)||json.contains(key)||json.contains(token))throw new IOException("SEARCH_CREDENTIAL_IN_RESPONSE");
      respond(out,200,"application/json");out.write(json.getBytes(StandardCharsets.UTF_8));out.flush();
    }finally{call=null;}
  }
  // Normalize only plain text blocks. Images, audio, embedded resources and
  // arbitrary objects must never cross the text-only model route.
  static String toolResultText(Object content)throws Exception{
    String text;
    if(content instanceof String)text=(String)content;
    else if(content instanceof org.json.JSONArray){
      org.json.JSONArray blocks=(org.json.JSONArray)content;
      if(blocks.length()<1||blocks.length()>64)throw new IOException("INVALID_TOOL_RESULT_FORMAT");
      StringBuilder out=new StringBuilder();
      for(int i=0;i<blocks.length();i++){
        JSONObject block=blocks.optJSONObject(i);
        if(block==null||block.length()!=2||!"text".equals(block.optString("type"))||!(block.opt("text") instanceof String))throw new IOException("INVALID_TOOL_RESULT_FORMAT");
        if(i>0)out.append('\n');out.append(block.getString("text"));
        if(out.length()>65536)throw new IOException("SDK_TOOL_RESULT_TOO_LARGE");
      }
      text=out.toString();
    }else throw new IOException("INVALID_TOOL_RESULT_FORMAT");
    if(text.getBytes(StandardCharsets.UTF_8).length>65536||text.indexOf(0)>=0||!StandardCharsets.UTF_8.newEncoder().canEncode(text))throw new IOException("SDK_TOOL_RESULT_TOO_LARGE");
    return text;
  }
  private void handle(Socket socket) throws Exception {
    requestStage="SDK_HTTP_HEADER";socket.setSoTimeout(15000);
    BufferedInputStream in=new BufferedInputStream(socket.getInputStream()); OutputStream out=new BufferedOutputStream(socket.getOutputStream());
    // A speculative connection closed before its first byte is not a request.
    // Do not end the current approved tool round or consume its budget.
    in.mark(1);int first=in.read();if(first<0)return;in.reset();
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
    if("POST /research/v1/messages HTTP/1.1".equals(requestLine)){handleResearch(headers,in,out);return;}
    if(finished||requests>=(readTool?maxRounds():1)||!requestLine.equals("POST "+route+" HTTP/1.1")||headers.containsKey("transfer-encoding"))throw new IOException("BAD_SDK_REQUEST");
    requestStage="SDK_HTTP_BODY";int length=Integer.parseInt(headers.getOrDefault("content-length","-1"));
    if(length<1||length>MAX_BODY)throw new IOException("BAD_BODY_SIZE");
    byte[] data=new byte[length];new DataInputStream(in).readFully(data);
    requestStage="SDK_JSON";JSONObject body=new JSONObject(new String(data,StandardCharsets.UTF_8));
    requestStage="SDK_MESSAGE";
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
        requestStage="SDK_RESULT";org.json.JSONArray msgs=body.optJSONArray("messages");Map<String,String> seen=new LinkedHashMap<>();
        if(msgs!=null)for(int i=0;i<msgs.length();i++){
          JSONObject m=msgs.optJSONObject(i);if(m==null||!"tool".equals(m.optString("role")))continue;
          String id=m.optString("tool_call_id");
          String result=toolResultText(m.opt("content"));if(seen.put(id,result)!=null)throw new IOException("INVALID_TOOL_RESULT");
          m.put("content",result);
        }
        if(!"running".equals(toolState))throw new IOException("SDK_TOOL_RESULT_MISSING");
        if(mcpRelay!=null)mcpRelay.requireConsumed();toolPolicy.requireSearchConsumed();toolPolicy.verifyResults(seen);setToolState("result-received");
      }
      requestStage="SDK_TOOL_SCHEMA";Set<String> names=toolPolicy.offeredTools();
      if(requests<maxRounds()-1&&!names.isEmpty()){
        org.json.JSONArray offered=body.optJSONArray("tools"),allowed=new org.json.JSONArray();
        Set<String> seen=new HashSet<>();
        if(offered!=null)for(int i=0;i<offered.length();i++){
          JSONObject t=offered.optJSONObject(i),fn=t==null?null:t.optJSONObject("function");
          String name=fn==null?"":fn.optString("name");
          if(fn!=null&&"function".equals(t.optString("type"))&&names.contains(name)){
            if(!seen.add(name))throw new IOException("SDK_DUPLICATE_TOOL");
            allowed.put(t);
          }
        }
        if(!seen.equals(names))throw new IOException("SDK_WORKSPACE_TOOLS_MISSING");
        textBody.put("tools",allowed).put("parallel_tool_calls",false);
      }
    }
    requestStage="SDK_BUILD";body=textBody;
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
    } catch(Exception e){if(!status.startsWith("HTTP_"))status=closed?"cancelled":errorCode(e,"UPSTREAM_IO");finished=true;throw e;}
    finally{call=null;}
  }
  private static Map<String,Object> usageMap(JSONObject object)throws Exception{
    if(object==null)return null;
    Map<String,Object> result=new LinkedHashMap<>();
    for(String key:new String[]{"prompt_tokens","completion_tokens","total_tokens","prompt_cache_hit_tokens","prompt_cache_miss_tokens"}){
      if(object.has(key)&&!object.isNull(key))result.put(key,object.get(key));
    }
    JSONObject prompt=object.optJSONObject("prompt_tokens_details"),completion=object.optJSONObject("completion_tokens_details");
    if(prompt!=null&&prompt.has("cached_tokens"))result.put("prompt_tokens_details",Collections.singletonMap("cached_tokens",prompt.get("cached_tokens")));
    if(completion!=null&&completion.has("reasoning_tokens"))result.put("completion_tokens_details",Collections.singletonMap("reasoning_tokens",completion.get("reasoning_tokens")));
    return result;
  }
  /** Buffer a single tool-mode round until every tool argument is known. Never feed partial or unapproved calls to SDK. */
  private void relayReadTurn(ResponseBody response,OutputStream out)throws Exception{
    StringBuilder wire=new StringBuilder(),name=new StringBuilder(),args=new StringBuilder(),id=new StringBuilder(),text=new StringBuilder();
    String finish="";boolean tool=false,done=false;Map<String,Object> usage=null;
    try(BufferedReader reader=new BufferedReader(new InputStreamReader(new BoundedInput(response.byteStream()),StandardCharsets.UTF_8))){
      String line;while((line=reader.readLine())!=null){
        wire.append(line).append('\n');
        if(!line.startsWith("data:"))continue;
        String value=line.substring(5).trim();if(value.isEmpty())continue;if(value.equals("[DONE]")){done=true;continue;}
        if(done)throw new IOException("INVALID_TOOL_STREAM");
        JSONObject obj=new JSONObject(value);JSONObject reported=obj.optJSONObject("usage");if(reported!=null)usage=usageMap(reported);
        org.json.JSONArray choices=obj.optJSONArray("choices");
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
        if(requests>=maxRounds()||calls.length()!=1)throw new IOException("TOOL_CALL_LIMIT");
        JSONObject tc=calls.getJSONObject(0);if(tc.optInt("index",0)!=0||tc.has("type")&&!"function".equals(tc.optString("type")))throw new IOException("INVALID_TOOL_STREAM");
        tool=true;if(tc.opt("id") instanceof String)id.append(tc.getString("id"));
        JSONObject fn=tc.optJSONObject("function");if(fn!=null){if(fn.opt("name") instanceof String)name.append(fn.getString("name"));if(fn.opt("arguments") instanceof String)args.append(fn.getString("arguments"));}
        if(id.length()>256||name.length()>64||args.length()>65536)throw new IOException("TOOL_ARGUMENT_LIMIT");
      }
    }
    if(!done||finish.isEmpty())throw new IOException("INCOMPLETE_TOOL_STREAM");
    toolUsage.finishRound(usage);
    if(tool){
      if(!"tool_calls".equals(finish)||!id.toString().matches("[A-Za-z0-9_-]{1,256}"))throw new IOException("TOOL_NOT_ALLOWED");
      JSONObject parameters=new JSONObject(args.toString());Map<String,Object> input=new LinkedHashMap<>();
      for(Iterator<String> keys=parameters.keys();keys.hasNext();){String k=keys.next();Object value=parameters.get(k);if(("web_search".equals(name.toString())&&"queries".equals(k)||"mcp__localdata__number_stats".equals(name.toString())&&"values".equals(k))&&value instanceof org.json.JSONArray){org.json.JSONArray list=(org.json.JSONArray)value;List<Object> items=new ArrayList<>();for(int j=0;j<list.length();j++)items.add(list.get(j));value=items;}input.put(k,value);}
      HarnessToolPolicy.Action action=toolPolicy.validate(id.toString(),name.toString(),input);
      awaitReadApproval(action.name,action.path,action.name.startsWith("mcp__")||"glob".equals(action.name)||"grep".equals(action.name)||action.path.startsWith("documents/")?parameters.toString(2):action.preview);toolPolicy.approve(action);
      if(mcpRelay!=null&&action.name.startsWith("mcp__mobile__"))mcpRelay.grant(action.name.substring("mcp__mobile__".length()),parameters);
      status="tool-forwarded";
    }else{
      if("tool_calls".equals(finish)||text.toString().trim().isEmpty())throw new IOException("EMPTY_TOOL_MODE_REPLY");
      if(requests>1&&!"result-received".equals(toolState))throw new IOException("SDK_READ_RESULT_MISSING");
      if(requests==1)setToolState("not-used");
      else setToolState("done");
      if(textObserver!=null)textObserver.accept(text.toString());
      if(eventObserver!=null){
        JSONObject event=new JSONObject().put("choices",new org.json.JSONArray().put(new JSONObject().put("index",0).put("finish_reason",finish)));
        Map<String,Object> counts=toolUsage.report(requests);if(!counts.isEmpty())event.put("usage",new JSONObject(counts));
        eventObserver.accept(event);
      }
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
    long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(readTool?(maxRounds()==9?1300:650):150);
    try{
      while(!closed&&!finished&&requests<(readTool?maxRounds():1)&&System.nanoTime()<deadline){
        try(Socket socket=server.accept()){
          connection=socket;
          if(closed)return;
          int before=requests;
          try{handle(socket);}catch(Exception e){
            finished=true;
            if(closed)status="cancelled";
            else if(requests==before)status=requestError(e);
            else if(!status.matches("HTTP_[1-5][0-9]{2}")&&!SAFE_ERRORS.contains(status)&&!STAGE_ERRORS.contains(status))status=errorCode(e,"UPSTREAM_IO");
            if(readTool&&!Arrays.asList("rejected","expired","cancelled").contains(toolState))setToolState("error");
            // Pre-forward validation failures previously closed the socket without an HTTP reply,
            // obscuring the real reason and allowing the SDK to retry a dead relay.
            if(!closed&&requests==before)try{OutputStream out=socket.getOutputStream();respond(out,400,"application/json");out.write(new JSONObject().put("error",new JSONObject().put("message",status).put("type","invalid_request_error").put("code",status)).toString().getBytes(StandardCharsets.UTF_8));out.flush();}catch(Exception ignored){}
          }
          finally{connection=null;}
        }catch(SocketTimeoutException timeout){/* check deadline */}
      }
      if(!forwarded&&!closed&&status.equals("waiting-for-sdk"))status="SDK_RELAY_TIMEOUT";
    }catch(IOException e){if(!closed)status="RELAY_IO";}
    finally{try{server.close();}catch(IOException ignored){}}
  }
  @Override public void close(){
    closed=true;if(mcpRelay!=null)mcpRelay.close();synchronized(this){notifyAll();}Call active=call;if(active!=null)active.cancel();
    Socket socket=connection;if(socket!=null)try{socket.close();}catch(IOException ignored){}
    try{server.close();}catch(IOException ignored){}
    client.connectionPool().evictAll();client.dispatcher().executorService().shutdown();
  }
}
