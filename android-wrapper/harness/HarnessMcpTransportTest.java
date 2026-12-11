package io.github.xbu080675.chatdemo;

import static org.junit.Assert.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import okhttp3.mockwebserver.*;
import okhttp3.tls.*;
import org.json.*;
import org.junit.*;

public class HarnessMcpTransportTest {
  private static final String SECRET="fixture-bearer-secret-only";
  private MockWebServer remote;
  private OkHttpClient trust;
  @Before public void setup()throws Exception{
    HeldCertificate cert=new HeldCertificate.Builder().commonName("localhost").addSubjectAlternativeName("localhost").build();
    HandshakeCertificates serverCerts=new HandshakeCertificates.Builder().heldCertificate(cert).build();
    HandshakeCertificates clientCerts=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
    remote=new MockWebServer();remote.useHttps(serverCerts.sslSocketFactory(),false);remote.start();
    trust=new OkHttpClient.Builder().sslSocketFactory(clientCerts.sslSocketFactory(),clientCerts.trustManager()).proxy(Proxy.NO_PROXY).build();
  }
  @After public void cleanup()throws Exception{if(remote!=null)remote.shutdown();}
  private String url(){return remote.url("/mcp").toString();}
  private JSONObject obj(String value)throws Exception{return new JSONObject(value);}
  private JSONObject rpc(int id,String method,JSONObject params)throws Exception{return new JSONObject().put("jsonrpc","2.0").put("id",id).put("method",method).put("params",params);}
  private MockResponse json(int id,JSONObject result)throws Exception{
    return new MockResponse().setHeader("Content-Type","application/json").setBody(new JSONObject().put("jsonrpc","2.0").put("id",id).put("result",result).toString());
  }
  private JSONObject init()throws Exception{return obj("{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{\"tools\":{}},\"serverInfo\":{\"name\":\"fixture\",\"version\":\"1\"}}");}
  private JSONObject list()throws Exception{return obj("{\"tools\":[{\"name\":\"lookup\",\"description\":\"Fixture tool\",\"inputSchema\":{\"type\":\"object\"}}]}");}
  private static class Reply{
    final int status;final String body,session;
    Reply(int status,String body,String session){this.status=status;this.body=body;this.session=session;}
  }
  private Reply send(String endpoint,String verb,JSONObject msg,String session)throws Exception{
    HttpURLConnection c=(HttpURLConnection)new URL(endpoint).openConnection(Proxy.NO_PROXY);
    c.setInstanceFollowRedirects(false);c.setConnectTimeout(5000);c.setReadTimeout(10000);c.setRequestMethod(verb);
    if(!session.isEmpty())c.setRequestProperty("Mcp-Session-Id",session);
    if(msg!=null){
      byte[] bytes=msg.toString().getBytes(StandardCharsets.UTF_8);
      c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");c.setFixedLengthStreamingMode(bytes.length);
      try(OutputStream out=c.getOutputStream()){out.write(bytes);}
    }
    try{
      int code=c.getResponseCode();String sid=c.getHeaderField("Mcp-Session-Id");InputStream stream=code>=400?c.getErrorStream():c.getInputStream();
      String body="";if(stream!=null)try(InputStream in=stream){body=new String(in.readAllBytes(),StandardCharsets.UTF_8);}
      assertFalse(body.contains(SECRET));assertFalse(sid!=null&&sid.contains(SECRET));
      return new Reply(code,body,sid==null?"":sid);
    }finally{c.disconnect();}
  }
  private void remoteRequest(String method)throws Exception{
    RecordedRequest req=remote.takeRequest(3,TimeUnit.SECONDS);assertNotNull("expected "+method,req);
    assertEquals("/mcp",req.getPath());assertEquals("Bearer "+SECRET,req.getHeader("Authorization"));
    if("DELETE".equals(method))assertEquals("DELETE",req.getMethod());
    else{assertEquals("POST",req.getMethod());JSONObject body=obj(req.getBody().readUtf8());assertEquals(method,body.getString("method"));assertFalse(body.toString().contains(SECRET));}
  }
  @Test public void relayAuthenticatesAndEnforcesOneExactCall()throws Exception{
    remote.enqueue(json(1,init()).setHeader("Mcp-Session-Id","fixture-session"));
    remote.enqueue(new MockResponse().setResponseCode(202));
    remote.enqueue(json(2,list()));
    JSONObject callArgs=obj("{\"name\":\"lookup\",\"arguments\":{\"b\":2,\"a\":\"x\"}}");
    try(HarnessMcpRelay relay=new HarnessMcpRelay(url(),SECRET,trust)){
      String ep=relay.endpoint();
      Reply start=send(ep,"POST",rpc(1,"initialize",new JSONObject()),"");assertEquals(200,start.status);assertEquals("fixture-session",start.session);
      remoteRequest("initialize");
      assertEquals(202,send(ep,"POST",obj("{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}"),start.session).status);remoteRequest("notifications/initialized");
      assertEquals(200,send(ep,"POST",rpc(2,"tools/list",new JSONObject()),start.session).status);remoteRequest("tools/list");
      assertEquals(502,send(ep,"POST",rpc(3,"tools/call",callArgs),start.session).status);assertEquals(3,remote.getRequestCount());
      relay.grant("lookup",obj("{\"a\":\"x\",\"b\":2}"));
      assertEquals(502,send(ep,"POST",rpc(4,"tools/call",obj("{\"name\":\"lookup\",\"arguments\":{\"a\":\"changed\",\"b\":2}}")),start.session).status);
      assertEquals(3,remote.getRequestCount());
      try{relay.requireConsumed();fail("grant was not consumed");}catch(IOException expected){}
      JSONObject real=obj("{\"content\":[{\"type\":\"text\",\"text\":\"fixture-result\"}]}");
      remote.enqueue(new MockResponse().setHeader("Content-Type","text/event-stream").setBody("event: message\ndata: "+new JSONObject().put("jsonrpc","2.0").put("id",5).put("result",real)+"\n\n"));
      Reply good=send(ep,"POST",rpc(5,"tools/call",callArgs),start.session);assertEquals(200,good.status);assertTrue(good.body.contains("fixture-result"));remoteRequest("tools/call");relay.requireConsumed();
      assertEquals(502,send(ep,"POST",rpc(6,"tools/call",callArgs),start.session).status);assertEquals(4,remote.getRequestCount());
      relay.grant("lookup",callArgs.getJSONObject("arguments"));
      remote.enqueue(json(7,new JSONObject().put("content",new JSONArray().put(new JSONObject().put("type","text").put("text",SECRET)))));
      assertEquals(502,send(ep,"POST",rpc(7,"tools/call",callArgs),start.session).status);remoteRequest("tools/call");relay.requireConsumed();
      relay.grant("lookup",callArgs.getJSONObject("arguments"));
      remote.enqueue(new MockResponse().setResponseCode(307).setHeader("Location",remote.url("/should-not-follow")));
      assertEquals(502,send(ep,"POST",rpc(8,"tools/call",callArgs),start.session).status);remoteRequest("tools/call");relay.requireConsumed();
      assertEquals(6,remote.getRequestCount());
      remote.enqueue(new MockResponse().setResponseCode(204));assertEquals(204,send(ep,"DELETE",null,start.session).status);remoteRequest("DELETE");
    }
  }
  @Test public void discoveryUsesAuthenticationPaginationAndClosesSession()throws Exception{
    remote.enqueue(json(1,init()).setHeader("Mcp-Session-Id","discovery-session"));
    remote.enqueue(new MockResponse().setResponseCode(202));
    remote.enqueue(json(2,list().put("nextCursor","page-two")));
    remote.enqueue(json(3,obj("{\"tools\":[{\"name\":\"other\",\"description\":\"Second tool\"}]}")));
    remote.enqueue(new MockResponse().setResponseCode(204));
    JSONObject result=new HarnessMcpDiscovery(url(),SECRET,trust).discover();
    assertEquals(2,result.getJSONArray("tools").length());
    assertEquals("lookup",result.getJSONArray("tools").getJSONObject(0).getString("name"));
    assertEquals("other",result.getJSONArray("tools").getJSONObject(1).getString("name"));
    assertFalse(result.toString().contains(SECRET));
    for(String method:new String[]{"initialize","notifications/initialized","tools/list","tools/list","DELETE"})remoteRequest(method);
    assertEquals(5,remote.getRequestCount());
  }
  @Test public void discoveryRejectsCredentialEchoEvenOutsideDisplayedFields()throws Exception{
    remote.enqueue(json(1,init().put("instructions",SECRET)));
    try{new HarnessMcpDiscovery(url(),SECRET,trust).discover();fail("credential echo accepted");}
    catch(IOException expected){assertEquals("MCP_CREDENTIAL_IN_RESPONSE",expected.getMessage());}
    remoteRequest("initialize");assertEquals(1,remote.getRequestCount());
  }
}
