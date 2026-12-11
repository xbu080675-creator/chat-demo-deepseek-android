package io.github.xbu080675.chatdemo;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import org.json.*;

/** Explicit discovery only: no tools/call, resources/read, model prompts or credentials.
 * A temporary Streamable HTTP session is closed before returning to the UI.
 */
final class HarnessMcpDiscovery {
  private static final int MAX_BODY=512*1024, MAX_TOOLS=128, MAX_PAGES=8;
  private static final MediaType JSON=MediaType.parse("application/json; charset=utf-8");
  private final OkHttpClient client;
  private final String url,bearer;
  private String session="",version="2025-06-18";
  private int nextId=1;
  private final long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(45);
  HarnessMcpDiscovery(String url)throws Exception{this(url,"");}
  HarnessMcpDiscovery(String url,String bearer)throws Exception{this(url,bearer,new OkHttpClient());}
  HarnessMcpDiscovery(String url,String bearer,OkHttpClient transport)throws Exception{
    java.net.URI uri=new java.net.URI(url);
    if(url.length()>1024||!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null)throw new IOException("MCP_URL_INVALID");
    if(!bearer.isEmpty())HarnessMcpRelay.validateBearer(bearer);
    this.url=url;this.bearer=bearer;
    client=transport.newBuilder().connectTimeout(8,TimeUnit.SECONDS).readTimeout(10,TimeUnit.SECONDS).callTimeout(12,TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
  }
  private Request.Builder request(){
    Request.Builder b=new Request.Builder().url(url).header("Accept","application/json, text/event-stream");
    if(!bearer.isEmpty())b.header("Authorization","Bearer "+bearer);
    if(!session.isEmpty())b.header("Mcp-Session-Id",session);
    if(nextId>2)b.header("MCP-Protocol-Version",version);
    return b;
  }
  private Response execute(Request req)throws Exception{
    long remaining=deadline-System.nanoTime();if(remaining<=0)throw new IOException("MCP_DISCOVERY_TIMEOUT");
    Call call=client.newCall(req);
    call.timeout().timeout(Math.min(remaining,TimeUnit.SECONDS.toNanos(12)),TimeUnit.NANOSECONDS);
    return call.execute();
  }
  private static final class Limited extends FilterInputStream{
    int size;
    Limited(InputStream in){super(in);}
    void count(int n)throws IOException{if(n>0&&(size+=n)>MAX_BODY)throw new IOException("MCP_RESPONSE_LIMIT");}
    @Override public int read()throws IOException{int b=in.read();if(b!=-1)count(1);return b;}
    @Override public int read(byte[] b,int off,int len)throws IOException{int n=in.read(b,off,len);count(n);return n;}
  }
  private JSONObject match(String text,int id)throws Exception{
    JSONObject message=new JSONObject(text);
    if(!"2.0".equals(message.optString("jsonrpc")))throw new IOException("MCP_PROTOCOL_INVALID");
    if(!message.has("id")||message.isNull("id"))return null;
    if(!(message.opt("id") instanceof Number)||((Number)message.get("id")).doubleValue()!=id)return null;
    if(message.has("error"))throw new IOException("MCP_RPC_ERROR");
    JSONObject result=message.optJSONObject("result");if(result==null)throw new IOException("MCP_PROTOCOL_INVALID");
    if(!bearer.isEmpty()&&(text.contains(bearer)||HarnessMcpRelay.canonical(result).contains(bearer)))throw new IOException("MCP_CREDENTIAL_IN_RESPONSE");
    return result;
  }
  private JSONObject call(String method,JSONObject params)throws Exception{
    int id=nextId++;
    JSONObject body=new JSONObject().put("jsonrpc","2.0").put("id",id).put("method",method).put("params",params);
    try(Response response=execute(request().post(RequestBody.create(body.toString(),JSON)).build())){
      if(!response.isSuccessful())throw new IOException("MCP_HTTP_"+response.code());
      String sid=response.header("Mcp-Session-Id","");
      if(!sid.isEmpty()){
        if(sid.length()>256||!bearer.isEmpty()&&sid.contains(bearer)||!sid.matches("[\\x21-\\x7e]+")||!session.isEmpty()&&!session.equals(sid))throw new IOException("MCP_SESSION_INVALID");
        session=sid;
      }
      ResponseBody rb=response.body();if(rb==null)throw new IOException("MCP_RESPONSE_MISSING");
      String type=response.header("Content-Type","").toLowerCase(Locale.ROOT);
      try(InputStream in=new Limited(rb.byteStream())){
        if(type.contains("application/json")){
          ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[4096];int n;
          while((n=in.read(buf))!=-1)out.write(buf,0,n);
          JSONObject result=match(new String(out.toByteArray(),StandardCharsets.UTF_8),id);
          if(result!=null)return result;
        }else if(type.contains("text/event-stream")){
          BufferedReader reader=new BufferedReader(new InputStreamReader(in,StandardCharsets.UTF_8));
          String line;StringBuilder event=new StringBuilder();
          while((line=reader.readLine())!=null){
            if(line.isEmpty()){
              if(event.length()>0){JSONObject result=match(event.toString(),id);if(result!=null)return result;event.setLength(0);}
            }else if(line.startsWith("data:")){if(event.length()>0)event.append('\n');event.append(line.substring(5).replaceFirst("^ ",""));}
          }
          if(event.length()>0){JSONObject result=match(event.toString(),id);if(result!=null)return result;}
        }else throw new IOException("MCP_CONTENT_TYPE");
      }
    }
    throw new IOException("MCP_RESPONSE_MISSING");
  }
  private void initialized()throws Exception{
    JSONObject msg=new JSONObject().put("jsonrpc","2.0").put("method","notifications/initialized");
    try(Response response=execute(request().header("MCP-Protocol-Version",version).post(RequestBody.create(msg.toString(),JSON)).build())){
      if(!response.isSuccessful())throw new IOException("MCP_HTTP_"+response.code());
    }
  }
  JSONObject discover()throws Exception{
    try{
      JSONObject init=call("initialize",new JSONObject().put("protocolVersion",version).put("capabilities",new JSONObject()).put("clientInfo",new JSONObject().put("name","ChatDemo Android").put("version","1")));
      version=init.optString("protocolVersion");
      if(!Arrays.asList("2024-11-05","2025-03-26","2025-06-18","2025-11-25","2026-07-28").contains(version))throw new IOException("MCP_PROTOCOL_VERSION");
      initialized();
      JSONArray tools=new JSONArray();Set<String> names=new HashSet<>(),cursors=new HashSet<>();String cursor="";
      for(int page=0;page<MAX_PAGES;page++){
        JSONObject params=new JSONObject();if(!cursor.isEmpty())params.put("cursor",cursor);
        JSONObject result=call("tools/list",params);JSONArray listed=result.optJSONArray("tools");
        if(listed==null)throw new IOException("MCP_TOOL_LIST_INVALID");
        for(int i=0;i<listed.length();i++){
          JSONObject tool=listed.optJSONObject(i);if(tool==null)throw new IOException("MCP_TOOL_LIST_INVALID");
          String name=tool.optString("name");
          if(!name.matches("[A-Za-z0-9_-]{1,40}")||!names.add(name))continue;
          if(tools.length()>=MAX_TOOLS)throw new IOException("MCP_TOOL_LIST_LIMIT");
          String description=tool.optString("description","");if(!bearer.isEmpty()&&(name.contains(bearer)||description.contains(bearer)))throw new IOException("MCP_CREDENTIAL_IN_RESPONSE");if(description.length()>400)description=description.substring(0,400);
          tools.put(new JSONObject().put("name",name).put("description",description));
        }
        cursor=result.optString("nextCursor","");
        if(cursor.isEmpty()){
          JSONObject info=init.optJSONObject("serverInfo");String name=info==null?"":info.optString("name","");
          if(!bearer.isEmpty()&&name.contains(bearer))throw new IOException("MCP_CREDENTIAL_IN_RESPONSE");
          return new JSONObject().put("server",name.substring(0,Math.min(120,name.length()))).put("protocol",version).put("tools",tools);
        }
        if(cursor.length()>2048||!cursors.add(cursor))throw new IOException("MCP_CURSOR_INVALID");
      }
      throw new IOException("MCP_TOOL_LIST_LIMIT");
    }finally{
      if(!session.isEmpty())try(Response ignored=execute(request().header("MCP-Protocol-Version",version).delete().build())){}catch(Exception ignored){}
      client.dispatcher().cancelAll();client.connectionPool().evictAll();client.dispatcher().executorService().shutdown();
    }
  }
}
