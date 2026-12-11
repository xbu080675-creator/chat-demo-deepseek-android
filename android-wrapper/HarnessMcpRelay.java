package io.github.xbu080675.chatdemo;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import org.json.*;

/** Fixed-endpoint, per-task MCP HTTP transport. The model and SDK never receive
 * the bearer. Only a single exact native-approved tool invocation is admitted. */
final class HarnessMcpRelay implements AutoCloseable {
  private final String url,bearer,path;
  private final ServerSocket server;
  private final OkHttpClient client;
  private volatile boolean closed;
  private volatile Call call;
  private volatile Socket active;
  private String session="",version="",grantName,grantArgs;
  private boolean initialized,ready;
  private int requests;
  static void validateBearer(String value)throws IOException{
    if(value==null||!value.matches("[A-Za-z0-9._~+/=-]{8,4096}"))throw new IOException("MCP_BEARER_INVALID");
  }
  HarnessMcpRelay(String url,String bearer)throws Exception{this(url,bearer,new OkHttpClient());}
  // Package-private test seam; the app never accepts a client or custom trust configuration from the bridge.
  HarnessMcpRelay(String url,String bearer,OkHttpClient transport)throws Exception{
    validateBearer(bearer);URI uri=new URI(url);
    if(url.length()>1024||!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null)throw new IOException("MCP_URL_INVALID");
    this.url=url;this.bearer=bearer;
    client=transport.newBuilder().connectTimeout(8,TimeUnit.SECONDS).readTimeout(25,TimeUnit.SECONDS).callTimeout(30,TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
    byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);
    StringBuilder token=new StringBuilder();for(byte b:bytes)token.append(String.format(Locale.ROOT,"%02x",b&255));
    path="/mcp/"+token;server=new ServerSocket();server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0),4);server.setSoTimeout(1000);
    Thread thread=new Thread(this::serve,"harness-mcp-relay");thread.setDaemon(true);thread.start();
  }
  String endpoint(){return "http://127.0.0.1:"+server.getLocalPort()+path;}
  static String canonical(Object v)throws JSONException{
    if(v instanceof JSONObject){JSONObject obj=(JSONObject)v;List<String> keys=new ArrayList<>();for(Iterator<String> i=obj.keys();i.hasNext();)keys.add(i.next());Collections.sort(keys);StringBuilder out=new StringBuilder("{");for(String k:keys){if(out.length()>1)out.append(',');out.append(JSONObject.quote(k)).append(':').append(canonical(obj.get(k)));}return out.append('}').toString();}
    if(v instanceof JSONArray){JSONArray a=(JSONArray)v;StringBuilder out=new StringBuilder("[");for(int i=0;i<a.length();i++){if(i>0)out.append(',');out.append(canonical(a.get(i)));}return out.append(']').toString();}
    if(v instanceof String)return JSONObject.quote((String)v);
    if(v instanceof Number)return JSONObject.numberToString((Number)v);
    if(v instanceof Boolean)return v.toString();
    if(v==JSONObject.NULL)return "null";throw new JSONException("MCP_ARGUMENT_INVALID");
  }
  synchronized void grant(String name,JSONObject args)throws Exception{
    if(closed||grantName!=null||!name.matches("[A-Za-z0-9_-]{1,40}"))throw new IOException("MCP_GRANT_INVALID");
    grantName=name;grantArgs=canonical(args);
  }
  synchronized void requireConsumed()throws IOException{if(grantName!=null)throw new IOException("MCP_GRANT_NOT_CONSUMED");}
  private synchronized void consume(String name,JSONObject args)throws Exception{
    if(closed||grantName==null||!grantName.equals(name)||!grantArgs.equals(canonical(args)))throw new IOException("MCP_NOT_APPROVED");
    grantName=null;grantArgs=null;
  }
  private static String line(InputStream in,int cap)throws IOException{
    ByteArrayOutputStream out=new ByteArrayOutputStream();for(int i=0;i<cap;i++){int c=in.read();if(c<0)throw new EOFException();if(c=='\n'){byte[] b=out.toByteArray();if(b.length<1||b[b.length-1]!='\r')throw new IOException("MCP_HTTP");return new String(b,0,b.length-1,StandardCharsets.US_ASCII);}out.write(c);}throw new IOException("MCP_HTTP_LIMIT");
  }
  private void reply(OutputStream out,int code,byte[] body,boolean sid)throws IOException{
    String headers="HTTP/1.1 "+code+" Response\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: "+body.length+"\r\n";
    if(sid&&!session.isEmpty())headers+="Mcp-Session-Id: "+session+"\r\n";
    out.write((headers+"\r\n").getBytes(StandardCharsets.US_ASCII));out.write(body);out.flush();
  }
  private JSONObject match(String raw,Object id)throws Exception{
    JSONObject msg=new JSONObject(raw);if(!"2.0".equals(msg.optString("jsonrpc"))||!msg.has("id")||!canonical(id).equals(canonical(msg.get("id"))))return null;
    if(!msg.has("result")&&!msg.has("error"))throw new IOException("MCP_RPC_INVALID");
    if(raw.contains(bearer)||canonical(msg).contains(bearer))throw new IOException("MCP_CREDENTIAL_IN_RESPONSE");return msg;
  }
  private JSONObject response(Response remote,Object id)throws Exception{
    ResponseBody rb=remote.body();if(rb==null)throw new IOException("MCP_RESPONSE_MISSING");
    String type=remote.header("Content-Type","").toLowerCase(Locale.ROOT);
    try(InputStream in=new FilterInputStream(rb.byteStream()){
      int count;void check(int n)throws IOException{if(n>0&&(count+=n)>524288)throw new IOException("MCP_RESPONSE_LIMIT");}
      public int read()throws IOException{int n=super.read();if(n>=0)check(1);return n;}
      public int read(byte[] b,int o,int l)throws IOException{int n=super.read(b,o,l);check(n);return n;}
    }){
      if(type.contains("application/json")){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);JSONObject msg=match(new String(out.toByteArray(),StandardCharsets.UTF_8),id);if(msg!=null)return msg;}
      else if(type.contains("text/event-stream")){BufferedReader reader=new BufferedReader(new InputStreamReader(in,StandardCharsets.UTF_8));String line;StringBuilder event=new StringBuilder();while((line=reader.readLine())!=null){if(line.isEmpty()){if(event.length()>0){JSONObject msg=match(event.toString(),id);if(msg!=null)return msg;event.setLength(0);}}else if(line.startsWith("data:")){if(event.length()>0)event.append('\n');event.append(line.substring(5).replaceFirst("^ ",""));}}if(event.length()>0){JSONObject msg=match(event.toString(),id);if(msg!=null)return msg;}}
    }throw new IOException("MCP_RESPONSE_MISSING");
  }
  private void handle(Socket socket)throws Exception{
    socket.setSoTimeout(10000);InputStream in=new BufferedInputStream(socket.getInputStream());OutputStream out=new BufferedOutputStream(socket.getOutputStream());
    String[] first=line(in,4096).split(" ");Map<String,String> headers=new HashMap<>();int total=0;
    for(int i=0;i<64;i++){String h=line(in,8192);if(h.isEmpty())break;int colon=h.indexOf(':');if(i==63||(total+=h.length())>32768||colon<=0||headers.put(h.substring(0,colon).toLowerCase(Locale.ROOT),h.substring(colon+1).trim())!=null)throw new IOException("MCP_HTTP");}
    if(first.length!=3||!path.equals(first[1])||!"HTTP/1.1".equals(first[2])){reply(out,403,new byte[0],false);return;}
    if(++requests>64)throw new IOException("MCP_REQUEST_LIMIT");
    if(!"POST".equals(first[0])&&!"DELETE".equals(first[0])){reply(out,405,new byte[0],false);return;}
    if(headers.containsKey("transfer-encoding")||!session.isEmpty()&&!session.equals(headers.getOrDefault("mcp-session-id","")))throw new IOException("MCP_HTTP");
    Request.Builder request=new Request.Builder().url(url).header("Authorization","Bearer "+bearer).header("Accept","application/json, text/event-stream");
    if(!session.isEmpty())request.header("Mcp-Session-Id",session);if(!version.isEmpty())request.header("MCP-Protocol-Version",version);
    String method="";Object id=null;
    if("DELETE".equals(first[0])){if(!initialized||session.isEmpty()){reply(out,405,new byte[0],false);return;}request.delete();}
    else{
      int n=Integer.parseInt(headers.getOrDefault("content-length","-1"));if(n<1||n>65536)throw new IOException("MCP_REQUEST_LIMIT");byte[] bytes=new byte[n];new DataInputStream(in).readFully(bytes);
      JSONObject msg=new JSONObject(new String(bytes,StandardCharsets.UTF_8));if(!"2.0".equals(msg.optString("jsonrpc"))||canonical(msg).contains(bearer))throw new IOException("MCP_RPC_INVALID");
      method=msg.getString("method");id=msg.opt("id");boolean hasId=id instanceof String||id instanceof Number;
      if("initialize".equals(method)){if(initialized||!hasId)throw new IOException("MCP_STATE");}
      else if("notifications/initialized".equals(method)){if(!initialized||ready||msg.has("id"))throw new IOException("MCP_STATE");}
      else if("tools/list".equals(method)||"ping".equals(method)){if(!ready||!hasId)throw new IOException("MCP_STATE");}
      else if("tools/call".equals(method)){if(!ready||!hasId)throw new IOException("MCP_STATE");JSONObject params=msg.getJSONObject("params");String name=params.getString("name");JSONObject args=params.optJSONObject("arguments");if(args==null){if(params.has("arguments"))throw new IOException("MCP_ARGS");args=new JSONObject();}consume(name,args);msg=new JSONObject().put("jsonrpc","2.0").put("id",id).put("method",method).put("params",new JSONObject().put("name",name).put("arguments",args));}
      else throw new IOException("MCP_METHOD_NOT_ALLOWED");
      request.post(RequestBody.create(msg.toString(),MediaType.parse("application/json; charset=utf-8")));
    }
    if(closed)throw new IOException("MCP_CLOSED");call=client.newCall(request.build());
    try(Response remote=call.execute()){
      if(!remote.isSuccessful()){reply(out,remote.code()==401?401:502,new byte[0],false);return;}
      String sid=remote.header("Mcp-Session-Id","");if(!sid.isEmpty()){if(sid.length()>256||!sid.matches("[\\x21-\\x7e]+")||sid.contains(bearer)||!session.isEmpty()&&!session.equals(sid))throw new IOException("MCP_SESSION");session=sid;}
      if("DELETE".equals(first[0])){session="";ready=false;reply(out,204,new byte[0],false);return;}
      if("notifications/initialized".equals(method)){ready=true;reply(out,202,new byte[0],true);return;}
      JSONObject result=response(remote,id);
      if("initialize".equals(method)&&result.has("result")){version=result.getJSONObject("result").getString("protocolVersion");if(!Arrays.asList("2024-11-05","2025-03-26","2025-06-18","2025-11-25","2026-07-28").contains(version))throw new IOException("MCP_VERSION");initialized=true;}
      reply(out,200,result.toString().getBytes(StandardCharsets.UTF_8),true);
    }finally{call=null;}
  }
  private void serve(){while(!closed){try(Socket socket=server.accept()){active=socket;try{handle(socket);}catch(Exception ignored){try{reply(socket.getOutputStream(),502,new byte[0],false);}catch(Exception e){}}finally{active=null;}}catch(SocketTimeoutException ignored){}catch(IOException e){break;}}}
  public void close(){closed=true;synchronized(this){grantName=null;grantArgs=null;}Call current=call;if(current!=null)current.cancel();try{server.close();}catch(IOException e){}Socket socket=active;if(socket!=null)try{socket.close();}catch(IOException e){}client.dispatcher().cancelAll();client.connectionPool().evictAll();client.dispatcher().executorService().shutdown();}
}
