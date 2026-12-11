package io.github.xbu080675.chatdemo;
import static org.junit.Assert.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import okhttp3.*;
import okhttp3.mockwebserver.*;
import okhttp3.tls.*;
import org.json.*;
import org.junit.*;

/** Actual native relay, actual TLS and SSE, fake provider only. */
public class HarnessProviderRelayTest {
  private MockWebServer remote;
  private HarnessProviderProbe probe;
  private Thread relay;
  private ExecutorService calls;
  private JSONObject config;
  private static final String KEY="fixture-provider-key-only",MODEL="fixture-model";
  @Before public void setup()throws Exception{
    HeldCertificate cert=new HeldCertificate.Builder().commonName("localhost").addSubjectAlternativeName("localhost").build();
    HandshakeCertificates serverCerts=new HandshakeCertificates.Builder().heldCertificate(cert).build();
    HandshakeCertificates clientCerts=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
    remote=new MockWebServer();remote.useHttps(serverCerts.sslSocketFactory(),false);remote.start();
    OkHttpClient transport=new OkHttpClient.Builder().sslSocketFactory(clientCerts.sslSocketFactory(),clientCerts.trustManager()).proxy(Proxy.NO_PROXY).build();
    JSONObject profile=new JSONObject().put("apiKey",KEY).put("provider",new JSONObject().put("mode","openai").put("baseUrl",remote.url("/v1").toString()).put("model",MODEL));
    probe=new HarnessProviderProbe(profile,2048,null,false,false,null,true,transport);config=probe.config();
    relay=new Thread(probe::serve);relay.setDaemon(true);relay.start();calls=Executors.newSingleThreadExecutor();
  }
  @After public void cleanup()throws Exception{if(probe!=null)probe.close();if(calls!=null)calls.shutdownNow();if(relay!=null)relay.join(5000);if(remote!=null)remote.shutdown();}
  private JSONObject obj(String s)throws Exception{return new JSONObject(s);}
  private JSONObject request(JSONArray messages)throws Exception{
    return new JSONObject().put("model",MODEL).put("stream",true).put("messages",messages)
      .put("tools",new JSONArray().put(obj("{\"type\":\"function\",\"function\":{\"name\":\"read\",\"parameters\":{\"type\":\"object\",\"properties\":{\"file_path\":{\"type\":\"string\"}},\"required\":[\"file_path\"]}}}")));
  }
  private JSONObject chunk(JSONObject delta,Object finish)throws Exception{
    return new JSONObject().put("id","fixture").put("object","chat.completion.chunk").put("model",MODEL).put("created",1).put("choices",new JSONArray().put(new JSONObject().put("index",0).put("delta",delta).put("finish_reason",finish)));
  }
  private MockResponse sse(JSONObject first,String finish)throws Exception{
    return new MockResponse().setHeader("Content-Type","text/event-stream").setBody("data: "+chunk(first,JSONObject.NULL)+"\n\ndata: "+chunk(new JSONObject(),finish)+"\n\ndata: [DONE]\n\n");
  }
  private JSONObject toolCall()throws Exception{return obj("{\"id\":\"call_read\",\"type\":\"function\",\"function\":{\"name\":\"read\",\"arguments\":\"{\\\"file_path\\\":\\\"chatdemo-runtime-info.txt\\\"}\"}}");}
  private JSONArray initial()throws Exception{return new JSONArray().put(obj("{\"role\":\"user\",\"content\":\"read fixture\"}"));}
  private static final class Reply{final int status;final String body;Reply(int status,String body){this.status=status;this.body=body;}}
  private Reply send(JSONObject body)throws Exception{
    URL url=new URL("http://127.0.0.1:"+config.getInt("port")+"/openai/v1/chat/completions");HttpURLConnection c=(HttpURLConnection)url.openConnection(Proxy.NO_PROXY);
    c.setConnectTimeout(5000);c.setReadTimeout(15000);c.setRequestMethod("POST");c.setRequestProperty("Authorization","Bearer "+config.getString("token"));c.setRequestProperty("Content-Type","application/json");c.setDoOutput(true);
    byte[] data=body.toString().getBytes(StandardCharsets.UTF_8);c.setFixedLengthStreamingMode(data.length);
    try(OutputStream out=c.getOutputStream()){out.write(data);}
    try{int status=c.getResponseCode();InputStream stream=status>=400?c.getErrorStream():c.getInputStream();String text="";if(stream!=null)try(InputStream in=stream){text=new String(in.readAllBytes(),StandardCharsets.UTF_8);}assertFalse(text.contains(KEY));return new Reply(status,text);}finally{c.disconnect();}
  }
  private void approvedFirstRound()throws Exception{
    JSONObject call=toolCall().put("index",0);
    remote.enqueue(sse(new JSONObject().put("role","assistant").put("tool_calls",new JSONArray().put(call)),"tool_calls"));
    JSONObject body=request(initial());Future<Reply> result=calls.submit(()->send(body));
    String[] state=null;long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
    while(System.nanoTime()<until){state=probe.toolSnapshot();if("awaiting-approval".equals(state[0]))break;Thread.sleep(20);}
    assertNotNull(state);assertEquals("awaiting-approval",state[0]);assertEquals("chatdemo-runtime-info.txt",state[2]);
    assertFalse(probe.decideRead(state[1],"other.txt",true));assertTrue(probe.decideRead(state[1],state[2],true));
    assertEquals(200,result.get(8,TimeUnit.SECONDS).status);assertEquals("tool-forwarded",probe.status());
    RecordedRequest first=remote.takeRequest(3,TimeUnit.SECONDS);assertNotNull(first);assertEquals("Bearer "+KEY,first.getHeader("Authorization"));
  }
  private JSONObject continuation(String id,Object content)throws Exception{
    JSONArray messages=initial().put(new JSONObject().put("role","assistant").put("tool_calls",new JSONArray().put(toolCall()))).put(new JSONObject().put("role","tool").put("tool_call_id",id).put("content",content));
    return request(messages);
  }
  @Test public void plainTextBlockResultContinuesThroughNativeRelay()throws Exception{
    approvedFirstRound();remote.enqueue(sse(obj("{\"role\":\"assistant\",\"content\":\"Node fixture answer\"}"),"stop"));
    JSONArray blocks=new JSONArray().put(obj("{\"type\":\"text\",\"text\":\"CHATDEMO_RUNTIME_INFO\"}")).put(obj("{\"type\":\"text\",\"text\":\"Node v24.22.3\"}"));
    Reply response=send(continuation("call_read",blocks));assertEquals(200,response.status);assertTrue(response.body.contains("Node fixture answer"));
    RecordedRequest second=remote.takeRequest(3,TimeUnit.SECONDS);assertNotNull(second);
    JSONObject forwarded=obj(second.getBody().readUtf8());assertEquals("CHATDEMO_RUNTIME_INFO\nNode v24.22.3",forwarded.getJSONArray("messages").getJSONObject(2).getString("content"));
    assertTrue(probe.succeeded());assertEquals(2,remote.getRequestCount());
  }
  @Test public void wrongCallIdIsRejectedWithExactDiagnosticAndNoSecondCharge()throws Exception{
    approvedFirstRound();Reply response=send(continuation("unapproved","CHATDEMO_RUNTIME_INFO"));
    assertEquals(400,response.status);assertTrue(response.body.contains("SDK_TOOL_RESULT_MISSING"));assertEquals("SDK_TOOL_RESULT_MISSING",probe.diagnosticCode());assertEquals(1,remote.getRequestCount());assertFalse(probe.succeeded());
  }
  @Test public void missingReadMarkerIsRejectedWithExactDiagnostic()throws Exception{
    approvedFirstRound();Reply response=send(continuation("call_read","file not found"));
    assertEquals(400,response.status);assertTrue(response.body.contains("INVALID_TOOL_RESULT"));assertEquals("INVALID_TOOL_RESULT",probe.diagnosticCode());assertEquals(1,remote.getRequestCount());
  }
  @Test public void emptySpeculativeConnectionDoesNotAbortApprovedRound()throws Exception{
    approvedFirstRound();
    try(Socket ignored=new Socket("127.0.0.1",config.getInt("port"))){}
    remote.enqueue(sse(obj("{\"role\":\"assistant\",\"content\":\"Node fixture answer\"}"),"stop"));
    assertEquals(200,send(continuation("call_read","CHATDEMO_RUNTIME_INFO")).status);
    assertTrue(probe.succeeded());assertEquals(2,remote.getRequestCount());
  }
  @Test public void malformedJsonHasSpecificDiagnosticAndDoesNotForward()throws Exception{
    approvedFirstRound();
    try(Socket sock=new Socket("127.0.0.1",config.getInt("port"))){
      sock.setSoTimeout(5000);
      String request="POST /openai/v1/chat/completions HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer "+config.getString("token")+"\r\nContent-Length: 1\r\n\r\n{";
      sock.getOutputStream().write(request.getBytes(StandardCharsets.UTF_8));sock.getOutputStream().flush();
      String reply=new String(sock.getInputStream().readAllBytes(),StandardCharsets.UTF_8);
      assertTrue(reply.contains("SDK_JSON_INVALID"));assertEquals("SDK_JSON_INVALID",probe.diagnosticCode());
    }
    assertEquals(1,remote.getRequestCount());
  }
  @Test public void nonTextBlocksNeverPass()throws Exception{
    try{HarnessProviderProbe.toolResultText(new JSONArray().put(obj("{\"type\":\"image_url\",\"image_url\":{\"url\":\"example\"}}")));fail("image accepted");}catch(IOException e){assertEquals("INVALID_TOOL_RESULT_FORMAT",e.getMessage());}
    assertEquals("plain",HarnessProviderProbe.toolResultText("plain"));
  }
}
