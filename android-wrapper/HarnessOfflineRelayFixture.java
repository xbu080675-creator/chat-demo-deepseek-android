package io.github.xbu080675.chatdemo;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.*;
import org.json.*;

/** Fixed synthetic provider; never accesses network or user credentials/data. */
final class HarnessOfflineRelayFixture {
  static final String MODEL="chatdemo-offline-relay",KEY="offline-fixture-not-a-real-key",ANSWER="CHATDEMO_NATIVE_RELAY_OK";
  static final String EDITED="Harness Test Passed\n";
  private final String scenario;
  private final AtomicInteger rounds=new AtomicInteger();
  HarnessOfflineRelayFixture(String scenario){
    if(!"read".equals(scenario)&&!"seed".equals(scenario)&&!"documents".equals(scenario))throw new IllegalArgumentException();
    this.scenario=scenario;
  }
  int rounds(){return rounds.get();}
  boolean write(){return "seed".equals(scenario);}
  int expectedRounds(){return write()?3:"documents".equals(scenario)?4:2;}
  JSONObject extensions()throws Exception{
    JSONObject ext=new JSONObject();
    if(write())ext.put("outputSeed","Hello Harness\n");
    if("documents".equals(scenario))ext.put("documents",new JSONArray()
      .put(new JSONObject().put("alias","doc-alpha.txt").put("title","alpha.txt").put("text","FIXTURE_ALPHA_173\n"))
      .put(new JSONObject().put("alias","doc-beta.txt").put("title","beta.txt").put("text","FIXTURE_BETA_829\n")));
    return ext;
  }
  boolean approves(String name,String path){
    if("read".equals(scenario))return "read".equals(name)&&"chatdemo-runtime-info.txt".equals(path);
    if(write())return ("edit".equals(name)||"read".equals(name))&&"chatdemo-output.txt".equals(path);
    return ("glob".equals(name)&&"documents".equals(path))||("read".equals(name)&&("documents/doc-alpha.txt".equals(path)||"documents/doc-beta.txt".equals(path)));
  }
  JSONObject profile()throws Exception{
    return new JSONObject().put("apiKey",KEY).put("provider",new JSONObject().put("mode","openai").put("baseUrl","https://offline.invalid/v1").put("model",MODEL));
  }
  private JSONObject chunk(JSONObject delta,Object finish)throws Exception{
    return new JSONObject().put("id","fixture-relay").put("object","chat.completion.chunk").put("created",1).put("model",MODEL)
      .put("choices",new JSONArray().put(new JSONObject().put("index",0).put("delta",delta).put("finish_reason",finish)));
  }
  private JSONObject tool(JSONObject body,String id,String name,JSONObject args)throws Exception{
    JSONArray tools=body.getJSONArray("tools");boolean found=false;
    for(int i=0;i<tools.length();i++)if(name.equals(tools.getJSONObject(i).getJSONObject("function").getString("name")))found=true;
    if(!found)throw new IOException("FIXTURE_TOOL_MISSING");
    return new JSONObject().put("role","assistant").put("tool_calls",new JSONArray().put(new JSONObject().put("index",0).put("id",id).put("type","function").put("function",new JSONObject().put("name",name).put("arguments",args.toString()))));
  }
  private String result(JSONObject body,String id)throws Exception{
    JSONArray messages=body.getJSONArray("messages");String result=null;
    for(int i=0;i<messages.length();i++){
      JSONObject m=messages.getJSONObject(i);
      if(!"tool".equals(m.optString("role"))||!id.equals(m.optString("tool_call_id")))continue;
      if(result!=null||!(m.opt("content") instanceof String))throw new IOException("FIXTURE_RESULT_INVALID");
      result=m.getString("content");
    }
    if(result==null)throw new IOException("FIXTURE_RESULT_MISSING");return result;
  }
  private void require(String text,String... markers)throws IOException{
    for(String marker:markers)if(!text.contains(marker))throw new IOException("FIXTURE_RESULT_INVALID");
  }
  private JSONObject delta(JSONObject body,int round)throws Exception{
    String root=HarnessToolPolicy.WORKSPACE_ROOT;
    if("read".equals(scenario)){
      if(round==1)return tool(body,"fixture_native_read","read",new JSONObject().put("file_path","chatdemo-runtime-info.txt"));
      if(round==2)require(result(body,"fixture_native_read"),"CHATDEMO_RUNTIME_INFO","Node v24.22.3","Platform linux","Architecture arm64");
      else throw new IOException("FIXTURE_ROUND_LIMIT");
    }else if(write()){
      if(round==1)return tool(body,"fixture_seed_edit","edit",new JSONObject().put("file_path","./chatdemo-output.txt").put("old_string","Hello Harness").put("new_string","Harness Test Passed"));
      if(round==2){require(result(body,"fixture_seed_edit"),"chatdemo-output.txt","has been updated successfully.");return tool(body,"fixture_seed_read","read",new JSONObject().put("file_path",root+"/chatdemo-output.txt"));}
      if(round==3)require(result(body,"fixture_seed_read"),"Harness Test Passed");
      else throw new IOException("FIXTURE_ROUND_LIMIT");
    }else{
      if(round==1)return tool(body,"fixture_glob","glob",new JSONObject().put("path",root+"/documents").put("pattern","*.txt"));
      if(round==2){require(result(body,"fixture_glob"),"doc-alpha.txt","doc-beta.txt");return tool(body,"fixture_alpha","read",new JSONObject().put("file_path",root+"/documents/doc-alpha.txt"));}
      if(round==3){require(result(body,"fixture_alpha"),"FIXTURE_ALPHA_173");return tool(body,"fixture_beta","read",new JSONObject().put("file_path","./documents/doc-beta.txt"));}
      if(round==4)require(result(body,"fixture_beta"),"FIXTURE_BETA_829");
      else throw new IOException("FIXTURE_ROUND_LIMIT");
    }
    return new JSONObject().put("role","assistant").put("content",ANSWER);
  }
  OkHttpClient client(){
    return new OkHttpClient.Builder().addInterceptor(chain->{
      Request req=chain.request();
      try{
        if(!"https://offline.invalid/v1/chat/completions".equals(req.url().toString())||!("Bearer "+KEY).equals(req.header("Authorization")))throw new IOException("FIXTURE_ROUTE_INVALID");
        okio.Buffer buf=new okio.Buffer();if(req.body()==null)throw new IOException("FIXTURE_BODY_MISSING");req.body().writeTo(buf);
        JSONObject body=new JSONObject(buf.readUtf8());
        int round=rounds.incrementAndGet();JSONObject delta=delta(body,round);
        String finish=delta.has("tool_calls")?"tool_calls":"stop";
        String wire="data: "+chunk(delta,JSONObject.NULL)+"\n\ndata: "+chunk(new JSONObject(),finish)+"\n\ndata: [DONE]\n\n";
        return new Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK").header("Content-Type","text/event-stream").body(ResponseBody.create(wire,MediaType.parse("text/event-stream"))).build();
      }catch(Exception e){throw new IOException("FIXTURE_PROVIDER_REJECTED",e);}
    }).build();
  }
}
