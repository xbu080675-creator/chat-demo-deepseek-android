package io.github.xbu080675.chatdemo;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.*;
import org.json.*;

/** Synthetic provider confined to an interceptor, with no network or user credentials. */
final class HarnessOfflineRelayFixture {
  static final String MODEL="chatdemo-offline-relay",KEY="offline-fixture-not-a-real-key",ANSWER="CHATDEMO_NATIVE_RELAY_OK";
  private final AtomicInteger rounds=new AtomicInteger();
  int rounds(){return rounds.get();}
  JSONObject profile()throws Exception{
    return new JSONObject().put("apiKey",KEY).put("provider",new JSONObject().put("mode","openai").put("baseUrl","https://offline.invalid/v1").put("model",MODEL));
  }
  private JSONObject chunk(JSONObject delta,Object finish)throws Exception{
    return new JSONObject().put("id","fixture-relay").put("object","chat.completion.chunk").put("created",1).put("model",MODEL)
      .put("choices",new JSONArray().put(new JSONObject().put("index",0).put("delta",delta).put("finish_reason",finish)));
  }
  OkHttpClient client(){
    return new OkHttpClient.Builder().addInterceptor(chain->{
      Request req=chain.request();
      try{
        if(!"https://offline.invalid/v1/chat/completions".equals(req.url().toString())||!KEY.equals(req.header("Authorization")==null?"":req.header("Authorization").replaceFirst("^Bearer ","")))throw new IOException("FIXTURE_ROUTE_INVALID");
        okio.Buffer buf=new okio.Buffer();if(req.body()==null)throw new IOException("FIXTURE_BODY_MISSING");req.body().writeTo(buf);
        JSONObject body=new JSONObject(buf.readUtf8());
        int round=rounds.incrementAndGet();
        JSONObject delta;String finish;
        if(round==1){
          JSONArray tools=body.getJSONArray("tools");boolean read=false;
          for(int i=0;i<tools.length();i++)if("read".equals(tools.getJSONObject(i).getJSONObject("function").getString("name")))read=true;
          if(!read)throw new IOException("FIXTURE_READ_MISSING");
          delta=new JSONObject().put("role","assistant").put("tool_calls",new JSONArray().put(new JSONObject().put("index",0).put("id","fixture_native_read").put("type","function").put("function",new JSONObject().put("name","read").put("arguments",new JSONObject().put("file_path","chatdemo-runtime-info.txt").toString()))));finish="tool_calls";
        }else if(round==2){
          JSONArray messages=body.getJSONArray("messages");int matches=0;
          for(int i=0;i<messages.length();i++){
            JSONObject m=messages.getJSONObject(i);
            if(!"tool".equals(m.optString("role")))continue;
            if(!"fixture_native_read".equals(m.optString("tool_call_id"))||!(m.opt("content") instanceof String))throw new IOException("FIXTURE_RESULT_INVALID");
            String value=m.getString("content");
            if(!value.contains("CHATDEMO_RUNTIME_INFO")||!value.contains("Node v24.22.3")||!value.contains("Platform linux")||!value.contains("Architecture arm64"))throw new IOException("FIXTURE_RESULT_INVALID");
            matches++;
          }
          if(matches!=1)throw new IOException("FIXTURE_RESULT_MISSING");
          delta=new JSONObject().put("role","assistant").put("content",ANSWER);finish="stop";
        }else throw new IOException("FIXTURE_ROUND_LIMIT");
        String wire="data: "+chunk(delta,JSONObject.NULL)+"\n\ndata: "+chunk(new JSONObject(),finish)+"\n\ndata: [DONE]\n\n";
        // Never chain.proceed(): the fixture cannot perform external network I/O.
        return new Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK").header("Content-Type","text/event-stream").body(ResponseBody.create(wire,MediaType.parse("text/event-stream"))).build();
      }catch(Exception e){throw new IOException("FIXTURE_PROVIDER_REJECTED",e);}
    }).build();
  }
}
