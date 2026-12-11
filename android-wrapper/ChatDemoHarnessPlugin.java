package io.github.xbu080675.chatdemo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;
import androidx.activity.result.ActivityResult;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

/** Signed guest bundle, controlled SDK execution, and conversation-scoped task metadata. */
@CapacitorPlugin(name = "ChatDemoHarness")
public final class ChatDemoHarnessPlugin extends Plugin {
  private static final String ASSET = "harness/rootfs.zip";
  private static final long MAX_BYTES = 8L * 1024 * 1024 * 1024;
  private static final int MAX_ROWS = 200000;
  private volatile String phase = "idle", detail = "";
  private volatile String operation = "", guestPath = "";
  private static final java.util.concurrent.atomic.AtomicBoolean CHECK_ACTIVE = new java.util.concurrent.atomic.AtomicBoolean();
  static boolean hasActiveWork(){return CHECK_ACTIVE.get();}
  private volatile long done, total;
  private volatile boolean running, cancelled;
  private volatile Process process;
  private volatile String result = "not-tested";
  private volatile String shellCheck="not-tested";
  private volatile String shellDiagnostic="not-tested";
  private static final Set<String> SHELL_DIAGNOSTICS=Collections.unmodifiableSet(new HashSet<>(Arrays.asList("verified","write-not-blocked","sandbox-runner-unavailable","runner-permission-or-kernel","command-timeout","confinement-unproven","command-not-executed","sdk-start-failed","sdk-final-empty","fixture-incomplete")));
  private volatile String acceptanceStatus="not-tested";
  private volatile List<String> acceptancePassed=Collections.emptyList();
  private volatile String acceptanceDiagnostic="";
  private volatile String providerStatus="not-tested", providerDetail="";
  private volatile HarnessProviderProbe relay;
  private final Object chatLock=new Object();
  private volatile String chatId="", chatState="idle", chatError="", activeConversation="",lastConversation="",sessionKind="";
  private volatile long chatCompletedAt;
  private volatile String[] lastToolSnapshot={"","","","",""};
  private volatile HarnessTaskJournal activeJournal;
  private final StringBuilder chatText=new StringBuilder(),chatThinking=new StringBuilder();
  private org.json.JSONObject chatUsage=new org.json.JSONObject();
  private org.json.JSONArray chatCitations=new org.json.JSONArray();
  private String chatFinish="";
  private static String normalizedFinish(String value){
    switch(value){
      case "stop":case "end_turn":case "stop_sequence":return "end_turn";
      case "length":case "max_tokens":return "max_tokens";
      case "content_filter":case "refusal":return "refusal";
      default:return "";
    }
  }
  private void observeChatEvent(org.json.JSONObject event,boolean anthropic,boolean reasoning){
    synchronized(chatLock){
      try{
        org.json.JSONObject usage=event.optJSONObject("usage");
        String reason="",thought="";
        if(anthropic){
          String type=event.optString("type");
          if(type.equals("message_start"))usage=event.getJSONObject("message").optJSONObject("usage");
          if(type.equals("message_delta"))reason=event.getJSONObject("delta").optString("stop_reason","");
          if(type.equals("content_block_delta")){
            org.json.JSONObject delta=event.getJSONObject("delta");
            if(reasoning&&"thinking_delta".equals(delta.optString("type")))thought=delta.optString("thinking","");
          }
        }else{
          org.json.JSONArray choices=event.optJSONArray("choices");
          if(choices!=null&&choices.length()>0){
            org.json.JSONObject choice=choices.getJSONObject(0);
            if(choice.optInt("index",0)==0){
              reason=choice.optString("finish_reason","");
              org.json.JSONObject delta=choice.optJSONObject("delta");
              if(delta!=null){
                Object value=delta.opt("reasoning_content");if(!(value instanceof String))value=delta.opt("reasoning");
                if(reasoning&&value instanceof String)thought=(String)value;
                org.json.JSONArray annotations=delta.optJSONArray("annotations");
                if(annotations!=null)for(int i=0;i<annotations.length()&&chatCitations.length()<100;i++){
                  org.json.JSONObject item=annotations.optJSONObject(i);
                  if(item!=null&&item.toString().length()<8192)chatCitations.put(item);
                }
              }
            }
          }
        }
        if(usage!=null)for(Iterator<String> keys=usage.keys();keys.hasNext();){
          String key=keys.next();
          if(Arrays.asList("input_tokens","output_tokens","cache_read_input_tokens","cache_creation_input_tokens","prompt_tokens","completion_tokens","total_tokens","prompt_cache_hit_tokens","prompt_cache_miss_tokens","prompt_tokens_details","completion_tokens_details").contains(key)&&!usage.isNull(key))chatUsage.put(key,usage.get(key));
        }
        String normalized=normalizedFinish(reason);if(!normalized.isEmpty())chatFinish=normalized;
        if(chatThinking.length()+thought.length()>CHAT_LIMIT)throw new IllegalStateException("THINKING_LIMIT");
        chatThinking.append(thought);
      }catch(org.json.JSONException e){throw new IllegalStateException("INVALID_PROVIDER_EVENT");}
    }
  }
  private static final int CHAT_LIMIT=524288;
  private JSObject chatSnapshot(){
    synchronized(chatLock){
      JSObject out=new JSObject();out.put("id",chatId);out.put("state",chatState);
      out.put("text",chatText.toString());out.put("thinking",chatThinking.toString());out.put("usage",chatUsage);out.put("citations",chatCitations);out.put("finishReason",chatFinish);out.put("error",chatError);return out;
    }
  }
  private Path runtimeStorageBase(){return getContext().getNoBackupFilesDir().toPath().resolve("harness-bundles");}
  private JSObject storageSnapshot()throws Exception{
    String pin=pinnedIdentity();JSArray rows=new JSArray();long runtimeBytes=0,removableBytes=0;
    for(RuntimeStorage.Entry row:RuntimeStorage.list(runtimeStorageBase(),pin,System.currentTimeMillis())){
      JSObject item=new JSObject();item.put("name",row.name);item.put("kind",row.kind);item.put("bytes",row.bytes);item.put("removable",row.removable);rows.put(item);
      runtimeBytes=Math.addExact(runtimeBytes,row.bytes);if(row.removable)removableBytes=Math.addExact(removableBytes,row.bytes);
    }
    JSObject out=new JSObject();out.put("runtimes",rows);out.put("runtimeBytes",runtimeBytes);out.put("removableBytes",removableBytes);
    out.put("sessionBytes",RuntimeStorage.bytes(sessionStore()));out.put("cacheBytes",RuntimeStorage.bytes(getContext().getCacheDir().toPath()));
    out.put("apkBytes",new File(getContext().getApplicationInfo().sourceDir).length());out.put("availableBytes",new StatFs(getContext().getDataDir().getPath()).getAvailableBytes());
    out.put("ready","smoke-passed".equals(phase)&&!running&&existingRoot(pin)!=null);return out;
  }
  @PluginMethod public void storageInfo(PluginCall call){
    if(!bundled()){call.reject("STORAGE_UNAVAILABLE");return;}
    if(!CHECK_ACTIVE.compareAndSet(false,true)){call.reject("STORAGE_BUSY");return;}
    new Thread(()->{try{call.resolve(storageSnapshot());}catch(Exception e){call.reject("STORAGE_SCAN_FAILED");}finally{CHECK_ACTIVE.set(false);}},"harness-storage-scan").start();
  }
  @PluginMethod public synchronized void removeOldRuntime(PluginCall call){
    if(!bundled()){call.reject("STORAGE_UNAVAILABLE");return;}
    String name=call.getString("name","");
    if(!Boolean.TRUE.equals(call.getBoolean("confirmed",false))||running||!"smoke-passed".equals(phase)||!CHECK_ACTIVE.compareAndSet(false,true)){call.reject("STORAGE_CLEANUP_UNAVAILABLE");return;}
    new Thread(()->{
      try{
        String pin=pinnedIdentity();Path root=existingRoot(pin);
        if(root==null||!hasReceipt(root,pin))throw new IOException("STORAGE_CURRENT_UNVERIFIED");
        RuntimeStorage.remove(runtimeStorageBase(),pin,name,System.currentTimeMillis());call.resolve(storageSnapshot());
      }catch(Exception e){call.reject("STORAGE_CLEANUP_FAILED");}finally{CHECK_ACTIVE.set(false);}
    },"harness-storage-cleanup").start();
  }
  private Path sessionStore() {
    return getContext().getNoBackupFilesDir().toPath().resolve("harness-sessions-v1");
  }
  private Path conversationMirror(String id)throws Exception {
    if(id.isEmpty()||id.getBytes(StandardCharsets.UTF_8).length>256)throw new IOException("INVALID_CONVERSATION_ID");
    return sessionStore().resolve(hex(MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8))));
  }
  @PluginMethod public void forgetSessions(PluginCall call){
    String id=call.getString("conversationId","");
    new Thread(()->{
      try{
        // JS may settle cancellation before the native process is reaped. Wait for
        // that request rather than deleting its live SDK home.
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(20);
        while(true){
          synchronized(ChatDemoHarnessPlugin.this){
            if(!running||(!id.isEmpty()&&!id.equals(activeConversation))){
              Path target=id.isEmpty()?sessionStore():conversationMirror(id);
              if(Files.exists(target,LinkOption.NOFOLLOW_LINKS))deleteTree(target);
              call.resolve();return;
            }
          }
          if(System.nanoTime()>until)throw new IOException("HARNESS_SESSION_BUSY");
          Thread.sleep(100);
        }
      }catch(Exception e){call.reject("HARNESS_SESSION_CLEANUP_FAILED");}
    },"harness-session-cleanup").start();
  }
  private static org.json.JSONObject validateExtensions(org.json.JSONObject input,boolean readTool)throws Exception{
    if(input==null)return new org.json.JSONObject();
    if(!readTool&&input.length()>0)throw new IOException("EXTENSION_DISABLED");
    Set<String> allowed=new HashSet<>(Arrays.asList("knowledgeText","deviceText","skillName","skillText","shellCommand","mcpUrl","mcpTools","maxCalls","documents","outputSeed","webUrls","mcpBearer","researchKey","localMcp"));
    for(Iterator<String> keys=input.keys();keys.hasNext();)if(!allowed.contains(keys.next()))throw new IOException("EXTENSION_CONFIG_INVALID");
    if(input.has("localMcp")&&!(input.get("localMcp") instanceof Boolean))throw new IOException("LOCAL_MCP_INVALID");
    if(input.has("maxCalls")){Object budget=input.get("maxCalls");if(!(budget instanceof Number)||(((Number)budget).doubleValue()!=4&&((Number)budget).doubleValue()!=8))throw new IOException("TOOL_BUDGET_INVALID");}
    if(input.has("outputSeed")){
      Object seed=input.get("outputSeed");if(!(seed instanceof String)||((String)seed).indexOf(0)>=0||((String)seed).getBytes(StandardCharsets.UTF_8).length>16384||!StandardCharsets.UTF_8.newEncoder().canEncode((String)seed))throw new IOException("OUTPUT_SEED_INVALID");
    }
    if(input.has("webUrls")){
      org.json.JSONArray urls=input.getJSONArray("webUrls");Set<String> seen=new HashSet<>();if(urls.length()<1||urls.length()>6)throw new IOException("WEB_URL_LIMIT");
      for(int i=0;i<urls.length();i++){
        if(!(urls.get(i) instanceof String))throw new IOException("WEB_URL_INVALID");String url=urls.getString(i);java.net.URI uri=new java.net.URI(url);String host=uri.getHost();
        if(url.length()>2048||!"https".equals(uri.getScheme())||host==null||!host.matches("(?i)[a-z0-9-]+(?:\\.[a-z0-9-]+)+")||!host.matches("(?i).*\\.[a-z]{2,63}")||host.toLowerCase(Locale.ROOT).endsWith(".local")||host.toLowerCase(Locale.ROOT).endsWith(".internal")||uri.getUserInfo()!=null||uri.getRawFragment()!=null||uri.getPort()!=-1||!seen.add(url))throw new IOException("WEB_URL_INVALID");
      }
    }
    if(input.has("documents")){
      org.json.JSONArray docs=input.getJSONArray("documents");Set<String> seen=new HashSet<>();int total=0;
      if(docs.length()<1||docs.length()>8)throw new IOException("DOCUMENT_LIMIT");
      for(int i=0;i<docs.length();i++){
        org.json.JSONObject doc=docs.getJSONObject(i);
        if(doc.length()!=3||!(doc.opt("alias") instanceof String)||!(doc.opt("title") instanceof String)||!(doc.opt("text") instanceof String))throw new IOException("DOCUMENT_INVALID");
        String alias=doc.getString("alias"),title=doc.getString("title"),text=doc.getString("text");int bytes=text.getBytes(StandardCharsets.UTF_8).length;
        if(!alias.matches("doc-[A-Za-z0-9_-]{1,100}\\.txt")||!seen.add(alias)||title.isEmpty()||title.length()>160||title.indexOf(0)>=0||title.contains("\n")||title.contains("\r")||text.indexOf(0)>=0||bytes<1||bytes>65536||(total+=bytes)>262144)throw new IOException("DOCUMENT_INVALID");
      }
    }
    for(String key:new String[]{"knowledgeText","deviceText","skillText"})if(input.has(key)){
      Object value=input.get(key);if(!(value instanceof String)||((String)value).trim().isEmpty()||((String)value).indexOf(0)>=0||((String)value).getBytes(StandardCharsets.UTF_8).length>8192)throw new IOException("EXTENSION_TEXT_INVALID");
    }
    if(input.has("skillName")!=input.has("skillText"))throw new IOException("SKILL_INVALID");
    if(input.has("skillName")&&(!(input.get("skillName") instanceof String)||!input.getString("skillName").matches("[a-z][a-z0-9-]{0,47}")))throw new IOException("SKILL_INVALID");
    if(input.has("shellCommand")){if(!(input.get("shellCommand") instanceof String))throw new IOException("SHELL_COMMAND_NOT_ALLOWED");HarnessToolPolicy.validateShell(input.getString("shellCommand"));}
    if(input.has("researchKey")){if(input.has("shellCommand")||!(input.get("researchKey") instanceof String))throw new IOException("SEARCH_KEY_INVALID");HarnessMcpRelay.validateBearer(input.getString("researchKey"));}
    if(input.has("mcpBearer")){if(!input.has("mcpUrl")||input.has("shellCommand")||!(input.get("mcpBearer") instanceof String))throw new IOException("MCP_BEARER_INVALID");HarnessMcpRelay.validateBearer(input.getString("mcpBearer"));}
    if(input.has("mcpUrl")!=input.has("mcpTools"))throw new IOException("MCP_CONFIG_INVALID");
    if(input.has("mcpUrl")){
      String url=input.getString("mcpUrl");java.net.URI uri=new java.net.URI(url);
      if(url.length()>1024||!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null)throw new IOException("MCP_URL_INVALID");
      org.json.JSONArray names=input.getJSONArray("mcpTools");Set<String> seen=new HashSet<>();
      if(names.length()<1||names.length()>12)throw new IOException("MCP_TOOL_LIMIT");
      for(int i=0;i<names.length();i++)if(!(names.get(i) instanceof String)||!names.getString(i).matches("[A-Za-z0-9_-]{1,40}")||!seen.add(names.getString(i)))throw new IOException("MCP_TOOL_INVALID");
    }
    return new org.json.JSONObject(input.toString());
  }
  private final java.util.concurrent.atomic.AtomicBoolean discoveringMcp=new java.util.concurrent.atomic.AtomicBoolean();
  @PluginMethod public void discoverMcp(PluginCall call){
    if(!discoveringMcp.compareAndSet(false,true)){call.reject("MCP_DISCOVERY_BUSY");return;}
    String url=call.getString("url",""),bearer=call.getString("bearer","");call.getData().remove("bearer");
    new Thread(()->{
      try{org.json.JSONObject result=new HarnessMcpDiscovery(url,bearer).discover();call.resolve(new JSObject(result.toString()));}
      catch(Exception e){String code=e.getMessage();call.reject(code!=null&&code.matches("MCP_[A-Z0-9_]{1,50}")?code:"MCP_DISCOVERY_FAILED");}
      finally{discoveringMcp.set(false);}
    },"harness-mcp-discovery").start();
  }
  @PluginMethod public synchronized void startChat(PluginCall call){
    String id=call.getString("requestId",""),profileId=call.getString("profileId",""),base=call.getString("baseUrl",""),
      mode=call.getString("mode",""),model=call.getString("model",""),prompt=call.getString("prompt",""),conversation=call.getString("conversationId","");
    if(!id.matches("[A-Za-z0-9_-]{1,100}")||!profileId.matches("[A-Za-z0-9_-]{1,64}")||
      conversation.getBytes(StandardCharsets.UTF_8).length>256||prompt.trim().isEmpty()||prompt.getBytes(StandardCharsets.UTF_8).length>131072){
      call.reject("INVALID_CHAT_REQUEST");return;
    }
    if(!"smoke-passed".equals(phase)||!bundled()){call.reject("LOCAL_SMOKE_REQUIRED");return;}
    if(!CHECK_ACTIVE.compareAndSet(false,true)){call.reject("HARNESS_BUSY");return;}
    boolean thinking=Boolean.TRUE.equals(call.getBoolean("thinking",false)),search=Boolean.TRUE.equals(call.getBoolean("search",false)),readTool=Boolean.TRUE.equals(call.getBoolean("readTool",false));
    if(readTool&&(!"openai".equals(mode)||thinking||search)){CHECK_ACTIVE.set(false);call.reject("TOOL_MODE_REQUIRES_PLAIN_OPENAI");return;}
    boolean writeTool=Boolean.TRUE.equals(call.getBoolean("writeTool",false));
    if(writeTool&&(!readTool||conversation.isEmpty())){CHECK_ACTIVE.set(false);call.reject("TOOL_WRITE_NOT_ALLOWED");return;}
    final org.json.JSONObject extensions;
    try{extensions=validateExtensions(call.getObject("extensions"),readTool);if(extensions.has("shellCommand")&&!"verified".equals(shellCheck))throw new IOException("SHELL_PREFLIGHT_REQUIRED");if(extensions.has("outputSeed")&&!writeTool)throw new IOException("OUTPUT_SEED_INVALID");if(writeTool&&extensions.has("shellCommand")&&!HarnessToolPolicy.SHELL_COMMANDS.contains(extensions.getString("shellCommand")))throw new IOException("CUSTOM_SHELL_READ_ONLY");}
    catch(Exception e){CHECK_ACTIVE.set(false);call.reject("SHELL_PREFLIGHT_REQUIRED".equals(e.getMessage())?"SHELL_PREFLIGHT_REQUIRED":"EXTENSION_CONFIG_INVALID");return;}
    String workspaceText=call.getString("workspaceText");
    if(workspaceText!=null&&(!readTool||workspaceText.trim().isEmpty()||workspaceText.indexOf(0)>=0||workspaceText.getBytes(StandardCharsets.UTF_8).length>8192)){CHECK_ACTIVE.set(false);call.reject("WORKSPACE_FILE_INVALID");return;}
    lastToolSnapshot=new String[]{"","","","",""};
    synchronized(chatLock){chatId=id;chatText.setLength(0);chatThinking.setLength(0);chatUsage=new org.json.JSONObject();chatCitations=new org.json.JSONArray();chatFinish="";chatState="running";chatError="";lastConversation=conversation;sessionKind="";chatCompletedAt=0;}
    running=true;cancelled=false;activeConversation=conversation;phase="chat-running";
    try{activeJournal=conversation.isEmpty()?null:HarnessTaskJournal.begin(conversationMirror(conversation),id,readTool);}
    catch(Exception e){synchronized(chatLock){chatState="error";chatError="TASK_JOURNAL_UNAVAILABLE";}phase="smoke-passed";running=false;activeConversation="";CHECK_ACTIVE.set(false);call.reject("TASK_JOURNAL_UNAVAILABLE");return;}
    if(!GenerationForegroundService.begin(getContext(),"harness:"+id,()->{
      synchronized(ChatDemoHarnessPlugin.this){if(id.equals(chatId)&&"running".equals(chatState))stop();}
    })){
      synchronized(chatLock){chatState="error";chatError="BACKGROUND_START_FAILED";}
      if(activeJournal!=null)activeJournal.record("background-start-failed","error");
      phase="smoke-passed";running=false;activeConversation="";CHECK_ACTIVE.set(false);call.reject("BACKGROUND_START_FAILED");return;
    }
    final HarnessTaskJournal journal=activeJournal;
    new Thread(()->runChat(id,profileId,base,mode,model,prompt,thinking,search,conversation,readTool,workspaceText,writeTool,extensions,journal),"harness-chat").start();
    call.resolve(chatSnapshot());
  }
  @PluginMethod public void pollChat(PluginCall call){
    synchronized(chatLock){
      if(!chatId.equals(call.getString("requestId",""))||chatId.isEmpty()){call.reject("CHAT_NOT_FOUND");return;}
      call.resolve(chatSnapshot());
    }
  }
  @PluginMethod public synchronized void cancelChat(PluginCall call){
    if(chatId.equals(call.getString("requestId",""))&&"running".equals(chatState))stop();
    call.resolve();
  }
  @PluginMethod public synchronized void taskHistory(PluginCall call){
    String conversation=call.getString("conversationId","");
    try{
      if(conversation.isEmpty())throw new IOException("INVALID_CONVERSATION_ID");
      if(conversation.equals(lastConversation)&&activeJournal!=null&&!activeJournal.healthy())throw new IOException("TASK_JOURNAL_UNAVAILABLE");
      String live=running&&conversation.equals(activeConversation)?chatId:"";
      JSObject out=new JSObject();out.put("tasks",HarnessTaskJournal.history(conversationMirror(conversation),live));call.resolve(out);
    }catch(Exception e){call.reject("TASK_JOURNAL_UNAVAILABLE");}
  }
  private Path taskArtifact(String conversation,String taskId)throws Exception{
    if(!taskId.matches("[A-Za-z0-9_-]{1,100}"))throw new IOException("TASK_ID_INVALID");
    return conversationMirror(conversation).resolve("task-artifacts-v1").resolve(taskId+".txt");
  }
  private void saveTaskArtifact(String conversation,String taskId,byte[] data)throws Exception{
    Path target=taskArtifact(conversation,taskId);
    Files.createDirectories(target.getParent());
    // Retain artifacts only for journaled tasks; no arbitrary destination from the model.
    org.json.JSONArray rows=HarnessTaskJournal.history(conversationMirror(conversation),taskId);
    Set<String> retained=new HashSet<>();
    for(int i=0;i<rows.length();i++)retained.add(rows.getJSONObject(i).getString("id")+".txt");
    try(DirectoryStream<Path> entries=Files.newDirectoryStream(target.getParent(),"*.txt")){
      for(Path path:entries)if(!retained.contains(path.getFileName().toString()))Files.deleteIfExists(path);
    }
    Files.write(target,data,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE);
  }
  private synchronized byte[] loadTaskArtifact(String conversation,String id)throws Exception{
    Path file=taskArtifact(conversation,id);
    org.json.JSONArray rows=HarnessTaskJournal.history(conversationMirror(conversation),running&&conversation.equals(activeConversation)?chatId:"");
    boolean authorized=false;
    for(int i=0;i<rows.length();i++){
      org.json.JSONObject row=rows.getJSONObject(i);
      if(id.equals(row.getString("id"))&&"done".equals(row.getString("state")))authorized=true;
    }
    if(!authorized||!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)||Files.size(file)>16384)throw new IOException("ARTIFACT_UNAVAILABLE");
    try(InputStream in=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS)){return readBounded(in,16384);}
  }
  @PluginMethod public void readTaskArtifact(PluginCall call){
    try{
      byte[] data=loadTaskArtifact(call.getString("conversationId",""),call.getString("taskId",""));
      JSObject out=new JSObject();out.put("name","chatdemo-output.txt");out.put("text",new String(data,StandardCharsets.UTF_8));call.resolve(out);
    }catch(Exception e){call.reject("ARTIFACT_UNAVAILABLE");}
  }
  @PluginMethod public void exportTaskArtifact(PluginCall call){
    try{
      loadTaskArtifact(call.getString("conversationId",""),call.getString("taskId",""));
      Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
      intent.addCategory(Intent.CATEGORY_OPENABLE);
      intent.setType("text/plain");
      intent.putExtra(Intent.EXTRA_TITLE,"chatdemo-output.txt");
      startActivityForResult(call,intent,"onTaskArtifactDestination");
    }catch(Exception e){call.reject("ARTIFACT_EXPORT_UNAVAILABLE");}
  }
  @ActivityCallback private void onTaskArtifactDestination(PluginCall call,ActivityResult result){
    if(call==null)return;
    if(result.getResultCode()!=Activity.RESULT_OK){JSObject out=new JSObject();out.put("saved",false);call.resolve(out);return;}
    Intent data=result.getData();Uri uri=data==null?null:data.getData();
    if(uri==null||!"content".equals(uri.getScheme())){call.reject("ARTIFACT_DESTINATION_INVALID");return;}
    new Thread(()->{
      try{
        // Recheck authorization after the system picker returns. Never export a
        // removed or unfinished task, and never use a model-provided destination.
        byte[] bytes=loadTaskArtifact(call.getString("conversationId",""),call.getString("taskId",""));
        try(OutputStream out=getContext().getContentResolver().openOutputStream(uri,"wt")){
          if(out==null)throw new IOException("ARTIFACT_DESTINATION_INVALID");
          out.write(bytes);out.flush();
        }
        JSObject out=new JSObject();out.put("saved",true);call.resolve(out);
      }catch(Exception e){call.reject("ARTIFACT_EXPORT_FAILED");}
    },"harness-artifact-export").start();
  }
  private synchronized byte[] diagnosticReport(String conversation)throws Exception{
    if(conversation.isEmpty())throw new IOException("INVALID_CONVERSATION_ID");
    org.json.JSONArray rows=HarnessTaskJournal.history(conversationMirror(conversation),running&&conversation.equals(activeConversation)?chatId:"");
    org.json.JSONArray tasks=new org.json.JSONArray();
    for(int i=0;i<rows.length();i++){
      org.json.JSONObject row=rows.getJSONObject(i),safe=new org.json.JSONObject();
      safe.put("mode",row.getString("mode"));safe.put("state",row.getString("state"));safe.put("elapsedMs",Math.max(0,row.getLong("updatedAt")-row.getLong("createdAt")));
      org.json.JSONArray events=row.getJSONArray("events"),clean=new org.json.JSONArray();
      for(int j=0;j<events.length();j++){
        org.json.JSONObject event=events.getJSONObject(j);String kind=event.getString("kind");
        if(!kind.matches("[a-z][a-z0-9-]{0,63}"))continue;
        org.json.JSONObject item=new org.json.JSONObject();item.put("kind",kind);item.put("state",event.getString("state"));
        item.put("offsetMs",Math.max(0,event.getLong("at")-row.getLong("createdAt")));clean.put(item);
      }safe.put("events",clean);tasks.put(safe);
    }
    org.json.JSONObject report=new org.json.JSONObject();
    report.put("schema",1);report.put("appVersion",getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),0).versionName);
    report.put("sdkInt",Build.VERSION.SDK_INT);report.put("runtimePin",pinnedIdentity());report.put("runtimeState",phase);
    report.put("shellCheck",shellCheck);report.put("shellDiagnostic",shellDiagnostic);report.put("tasks",tasks);
    return report.toString(2).getBytes(StandardCharsets.UTF_8);
  }
  @PluginMethod public void exportDiagnostics(PluginCall call){
    if(!bundled()){call.reject("DIAGNOSTICS_UNAVAILABLE");return;}
    try{
      diagnosticReport(call.getString("conversationId",""));
      Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);
      intent.setType("application/zip");intent.putExtra(Intent.EXTRA_TITLE,"agent-diagnostics.zip");
      startActivityForResult(call,intent,"onDiagnosticDestination");
    }catch(Exception e){call.reject("DIAGNOSTICS_UNAVAILABLE");}
  }
  @ActivityCallback private void onDiagnosticDestination(PluginCall call,ActivityResult result){
    if(call==null)return;
    if(result.getResultCode()!=Activity.RESULT_OK){JSObject out=new JSObject();out.put("saved",false);call.resolve(out);return;}
    Intent data=result.getData();Uri uri=data==null?null:data.getData();
    if(uri==null||!"content".equals(uri.getScheme())){call.reject("DIAGNOSTICS_DESTINATION_INVALID");return;}
    new Thread(()->{
      try{
        byte[] report=diagnosticReport(call.getString("conversationId",""));
        try(OutputStream out=getContext().getContentResolver().openOutputStream(uri,"wt")){
          if(out==null)throw new IOException("DIAGNOSTICS_DESTINATION_INVALID");
          try(java.util.zip.ZipOutputStream zip=new java.util.zip.ZipOutputStream(out)){
            zip.putNextEntry(new ZipEntry("diagnostics.json"));zip.write(report);zip.closeEntry();
          }
        }
        JSObject out=new JSObject();out.put("saved",true);call.resolve(out);
      }catch(Exception e){call.reject("DIAGNOSTICS_EXPORT_FAILED");}
    },"harness-diagnostics-export").start();
  }
  @PluginMethod public void answerReadTool(PluginCall call){
    HarnessProviderProbe active=relay;
    if(!chatId.equals(call.getString("requestId",""))||!"running".equals(chatState)||active==null||!active.decideRead(call.getString("approvalId",""),call.getString("toolPath",""),Boolean.TRUE.equals(call.getBoolean("allow",false)))){call.reject("TOOL_APPROVAL_STALE");return;}
    call.resolve();
  }
  private void runChat(String id,String profileId,String base,String mode,String model,String prompt,boolean thinking,boolean search,String conversation,boolean readTool,String workspaceText,boolean writeTool,org.json.JSONObject extensions,HarnessTaskJournal journal){
    Thread relayThread=null;
    String terminal="error";
    try{
      org.json.JSONObject profile=new ApiKeyVault(getContext()).activeProfile(profileId);
      org.json.JSONObject provider=profile.getJSONObject("provider");
      if(!base.equals(provider.getString("baseUrl"))||!mode.equals(provider.getString("mode"))||
        !model.equals(provider.getString("model")))throw new IOException("PROFILE_CHANGED");
      Path root=existingRoot(pinnedIdentity());
      if(root==null)throw new IOException("LOCAL_SMOKE_REQUIRED");
      ensureActive();
      HarnessProviderProbe probe=new HarnessProviderProbe(profile,2048,delta->{
        synchronized(chatLock){
          if(chatText.length()+delta.length()>CHAT_LIMIT)throw new IllegalStateException("OUTPUT_LIMIT");
          chatText.append(delta);
        }
      },thinking,search,event->observeChatEvent(event,mode.equals("anthropic"),thinking),readTool);relay=probe;
      if(workspaceText!=null)probe.enableSelectedFile();
      if(writeTool)probe.enableWrite();
      probe.enableExtensions(extensions);
      if(journal!=null)probe.observeToolState(state->{journal.record("tool-"+state,"awaiting-approval".equals(state)?"waiting-approval":"running");if("error".equals(state)){String code=probe.diagnosticCode();if(!code.isEmpty())journal.record("diagnostic-"+code.toLowerCase(Locale.ROOT).replace('_','-'),null);}});
      relayThread=new Thread(probe::serve,"harness-chat-relay");relayThread.setDaemon(true);relayThread.start();
      ensureActive();
      Path mirror=null;
      if(!conversation.isEmpty()&&!readTool){
        mirror=conversationMirror(conversation);
        Files.createDirectories(mirror);
      }
      Process child=guestProcess(root,"/opt/chatdemo/android-check/real-probe.mjs",mirror).start();
      process=child;if(cancelled)child.destroyForcibly();
      org.json.JSONObject config=probe.config().put("prompt",prompt).put("readTool",readTool);
      if(workspaceText!=null)config.put("workspaceText",workspaceText);
      if(writeTool)config.put("writeTool",true);
      if(extensions.length()>0){org.json.JSONObject guestExtensions=new org.json.JSONObject(extensions.toString());guestExtensions.remove("mcpBearer");guestExtensions.remove("researchKey");config.put("extensions",guestExtensions);}
      if(mirror!=null){
        config.put("sessionDir","/opt/chatdemo/android-check/session");
        String routeKey=hex(MessageDigest.getInstance("SHA-256").digest(
          new org.json.JSONArray(Arrays.asList(profileId,base,mode,model)).toString().getBytes(StandardCharsets.UTF_8)));
        config.put("routeKey",routeKey);
      }
      try(OutputStream out=child.getOutputStream()){out.write(config.toString().getBytes(StandardCharsets.UTF_8));}
      final boolean[] passed={false};final String[] answer={null},sessionResult={""},sdkFailure={""};final byte[][] artifact={null};final boolean[] outputInvalid={false};
      Thread reader=new Thread(()->{
        try(InputStream in=child.getInputStream()){
          ByteArrayOutputStream line=new ByteArrayOutputStream();int n;boolean overflow=false;
          while((n=in.read())!=-1){
            if(n=='\n'){
              if(!overflow){
                String s=new String(line.toByteArray(),StandardCharsets.UTF_8).trim();
                if(s.equals("CHATDEMO_REAL_API_PASS"))passed[0]=true;
                else if(s.startsWith("CHATDEMO_SDK_FAILURE ")){String code=s.substring("CHATDEMO_SDK_FAILURE ".length());if(Arrays.asList("SDK_CONFIG","SDK_IMPORT","SDK_WORKSPACE","SDK_START","SDK_RUN","SDK_FINAL","SDK_CLOSE","SDK_PERSIST","SDK_OUTPUT").contains(code))sdkFailure[0]=code;}
                else if(journal!=null&&s.startsWith("CHATDEMO_SDK_EVENT ")){
                  String event=s.substring("CHATDEMO_SDK_EVENT ".length());
                  if(Arrays.asList("sdk-running","sdk-idle","sdk-subagent-started","sdk-subagent-finished").contains(event))journal.record(event,null);
                }
                else if(s.equals("CHATDEMO_SESSION_CREATED"))sessionResult[0]="created";
                else if(s.equals("CHATDEMO_SESSION_RESUMED"))sessionResult[0]="resumed";
                else if((s.equals("CHATDEMO_OUTPUT_FILE")||s.startsWith("CHATDEMO_OUTPUT_FILE "))&&writeTool){
                  byte[] bytes=android.util.Base64.decode(s.substring("CHATDEMO_OUTPUT_FILE".length()).trim(),android.util.Base64.DEFAULT);
                  if(bytes.length<=16384&&artifact[0]==null)artifact[0]=bytes;else throw new IOException("SDK_OUTPUT_INVALID");
                }
                else if(s.startsWith("CHATDEMO_CHAT_RESULT ")&&answer[0]==null){
                  byte[] bytes=android.util.Base64.decode(s.substring("CHATDEMO_CHAT_RESULT ".length()),android.util.Base64.DEFAULT);
                  if(bytes.length<=CHAT_LIMIT)answer[0]=new String(bytes,StandardCharsets.UTF_8);
                }
              }
              overflow=false;line.reset();
            }else if(line.size()<720000)line.write(n);else overflow=true;
          }
        }catch(Exception ignored){outputInvalid[0]=true;}
      },"harness-chat-output");reader.setDaemon(true);reader.start();
      if(!child.waitFor(readTool?(extensions.optInt("maxCalls",4)==8?1320:660):180,TimeUnit.SECONDS)){child.destroyForcibly();throw new IOException("CHAT_TIMEOUT");}
      reader.join(5000);relayThread.join(5000);ensureActive();
      if(reader.isAlive())throw new IOException("SDK_OUTPUT_READER_BUSY");
      if(outputInvalid[0])throw new IOException("SDK_OUTPUT_INVALID");
      if(!sdkFailure[0].isEmpty())throw new IOException(sdkFailure[0]);
      if(child.exitValue()!=0)throw new IOException("SDK_PROCESS_EXIT");
      if(!passed[0])throw new IOException("SDK_PASS_MISSING");
      if(answer[0]==null)throw new IOException("SDK_RESULT_MISSING");
      if(!probe.succeeded())throw new IOException("SDK_RELAY_UNFINISHED");
      synchronized(chatLock){
        // The UI receives validated relay text while the real SDK consumes it.
        // Never silently mark a different SDK final answer as completed.
        if(!chatText.toString().trim().equals(answer[0].trim()))throw new IOException("SDK_TEXT_MISMATCH");
        String approved=probe.approvedWrite();
        if(approved!=null||artifact[0]!=null){
          if(!writeTool||approved==null||artifact[0]==null||!Arrays.equals(artifact[0],approved.getBytes(StandardCharsets.UTF_8)))throw new IOException("SDK_ARTIFACT_MISMATCH");
          saveTaskArtifact(conversation,id,artifact[0]);
          if(journal!=null)journal.record("artifact-ready",null);
        }
        sessionKind=sessionResult[0];terminal="done";
      }
    }catch(Exception e){
      synchronized(chatLock){
        terminal=cancelled?"cancelled":"error";
        String code=e.getMessage();
        chatError=code!=null&&code.matches("[A-Z_]{3,40}")?code:e.getClass().getSimpleName();
        HarnessProviderProbe active=relay;if(active!=null)chatError+=" / "+active.status();
      }
    }finally{
      HarnessProviderProbe active=relay;if(active!=null){active.close();lastToolSnapshot=active.toolSnapshot();}relay=null;
      Process p=process;if(p!=null&&p.isAlive())p.destroyForcibly();process=null;
      cleanupBridge();phase="smoke-passed";
      if(journal!=null)journal.record("task-"+terminal,terminal);
      running=false;
      GenerationForegroundService.finish("harness:"+id);
      synchronized(chatLock){chatState=terminal;chatCompletedAt=System.currentTimeMillis();activeConversation="";CHECK_ACTIVE.set(false);}
    }
  }
  private volatile boolean installedRuntime;
  private Path bridgeDir;
  private static final String[] BRIDGE_FILES={"smoke.mjs","real-probe.mjs","upstream.json","local-mcp.mjs"};
  private String pinnedIdentity() throws Exception {
    try(InputStream in=getContext().getAssets().open("harness/runtime-pin.json")){
      byte[] data=readBounded(in,16384);
      org.json.JSONObject pin=new org.json.JSONObject(new String(data,StandardCharsets.UTF_8));
      String id=pin.getString("manifest");
      require(pin.getInt("schema")==1 && id.matches("[a-f0-9]{64}"),"invalid runtime pin");
      return id;
    }
  }
  private static byte[] readBounded(InputStream in,int limit) throws IOException {
    ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[16384];int n;
    while((n=in.read(buf))!=-1){require(out.size()+n<=limit,"asset size limit");out.write(buf,0,n);}
    return out.toByteArray();
  }
  private Path existingRoot(String id) throws IOException {
    Path base=getContext().getNoBackupFilesDir().toPath().resolve("harness-bundles");
    Path installed=base.resolve("v2-"+id),root=installed.resolve("rootfs"),marker=installed.resolve("complete");
    if(!Files.isDirectory(base,LinkOption.NOFOLLOW_LINKS)||!Files.isDirectory(installed,LinkOption.NOFOLLOW_LINKS)||
       !Files.isDirectory(root,LinkOption.NOFOLLOW_LINKS)||!Files.isRegularFile(marker,LinkOption.NOFOLLOW_LINKS)||
       Files.size(marker)!=64)return null;
    if(!new String(Files.readAllBytes(marker),StandardCharsets.UTF_8).equals(id))return null;
    // Check required paths without following any guest absolute symlink in host operations.
    Path node=root.resolve("usr/local/bin/node"),sdk=root.resolve("opt/chatdemo/harness/node_modules/@deepseek-ai/dsh-sdk-client/lib/index.js");
    if(!Files.isRegularFile(node,LinkOption.NOFOLLOW_LINKS)||!Files.isRegularFile(sdk,LinkOption.NOFOLLOW_LINKS))return null;
    return root;
  }
  private String receiptIdentity(String id) throws Exception {
    MessageDigest digest=MessageDigest.getInstance("SHA-256");
    digest.update(("smoke-receipt-v3:"+id+":"+Build.FINGERPRINT).getBytes(StandardCharsets.UTF_8));
    for(String name:BRIDGE_FILES){
      digest.update(name.getBytes(StandardCharsets.UTF_8));
      try(InputStream in=getContext().getAssets().open("harness/bridge/"+name)){
        digest.update(MessageDigest.getInstance("SHA-256").digest(readBounded(in,2*1024*1024)));
      }
    }
    File lib=new File(getContext().getApplicationInfo().nativeLibraryDir);
    for(String name:new String[]{"libproot.so","libproot-loader.so"}){
      MessageDigest fileHash=MessageDigest.getInstance("SHA-256");
      try(InputStream in=new FileInputStream(new File(lib,name))){
        byte[] buf=new byte[65536];int n;while((n=in.read(buf))!=-1)fileHash.update(buf,0,n);
      }
      digest.update(fileHash.digest());
    }
    return hex(digest.digest());
  }
  private boolean hasReceipt(Path root,String id) throws Exception {
    Path receipt=root.getParent().resolve("smoke-receipt");
    if(!Files.isRegularFile(receipt,LinkOption.NOFOLLOW_LINKS)||Files.size(receipt)>160)return false;
    String value=new String(Files.readAllBytes(receipt),StandardCharsets.UTF_8);
    String prefix=receiptIdentity(id)+":";
    if(!value.startsWith(prefix))return false;
    String[] parts=value.substring(prefix.length()).split(":",-1);
    if(parts.length!=2||!Arrays.asList("verified","unavailable","unsafe").contains(parts[0])||!SHELL_DIAGNOSTICS.contains(parts[1]))return false;
    if("verified".equals(parts[0])!="verified".equals(parts[1])||"unsafe".equals(parts[0])!="write-not-blocked".equals(parts[1]))return false;
    shellCheck=parts[0];shellDiagnostic=parts[1];return true;
  }
  private void saveReceipt(Path root,String id) throws Exception {
    android.util.AtomicFile file=new android.util.AtomicFile(root.getParent().resolve("smoke-receipt").toFile());
    FileOutputStream out=file.startWrite();
    try{out.write((receiptIdentity(id)+":"+shellCheck+":"+shellDiagnostic).getBytes(StandardCharsets.UTF_8));file.finishWrite(out);}
    catch(Exception e){file.failWrite(out);throw e;}
  }
  private void clearReceipt(Path root) throws IOException {
    new android.util.AtomicFile(root.getParent().resolve("smoke-receipt").toFile()).delete();
  }
  @Override public void load(){
    super.load();
    if(!bundled()||!CHECK_ACTIVE.compareAndSet(false,true))return;
    running=true;cancelled=false;phase="verifying";
    new Thread(()->{
      try{
        Path root=existingRoot(pinnedIdentity());
        if(root==null){phase="idle";running=false;CHECK_ACTIVE.set(false);return;}
        installedRuntime=true;
      }catch(Exception e){phase="error";detail="runtime restore / "+e.getClass().getSimpleName();running=false;CHECK_ACTIVE.set(false);return;}
      // Existing installations restore a verified receipt or run an offline check once.
      runFixedCheck(true);
    },"harness-restore").start();
  }

  private boolean bundled() {
    if (Build.VERSION.SDK_INT < 26 || !Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a")) return false;
    File lib = new File(getContext().getApplicationInfo().nativeLibraryDir);
    if (!new File(lib, "libproot.so").isFile() || !new File(lib, "libproot-loader.so").isFile()) return false;
    try (InputStream in = getContext().getAssets().open(ASSET)) { return true; }
    catch (IOException e) { return false; }
  }
  private JSObject snapshot() {
    JSObject out = new JSObject();
    JSArray abis = new JSArray();
    for (String abi : Build.SUPPORTED_ABIS) abis.put(abi);
    out.put("abis", abis);
    out.put("sdkInt", Build.VERSION.SDK_INT);
    out.put("runtimeState", bundled() ? phase : "not-packaged");
    out.put("bundled", bundled());
    out.put("installedRuntime", installedRuntime);
    out.put("canExecute", false);
    out.put("busy", running);
    out.put("completedBytes", done);
    out.put("totalBytes", total);
    out.put("result", result);out.put("shellCheck",shellCheck);out.put("shellDiagnostic",shellDiagnostic);out.put("acceptanceStatus",acceptanceStatus);JSArray acceptance=new JSArray();for(String item:acceptancePassed)acceptance.put(item);out.put("acceptancePassed",acceptance);out.put("acceptanceDiagnostic",acceptanceDiagnostic);
    out.put("detail", detail);
    out.put("providerStatus",providerStatus);
    out.put("providerDetail",providerDetail);
    out.put("chatState",chatState);out.put("lastConversation",lastConversation);out.put("sessionKind",sessionKind);out.put("chatCompletedAt",chatCompletedAt);
    HarnessProviderProbe activeRelay=relay;String[] tool=activeRelay==null?lastToolSnapshot:activeRelay.toolSnapshot();out.put("toolState",tool[0]);out.put("toolRequestId",chatId);out.put("toolApprovalId",activeRelay==null?"":tool[1]);out.put("toolPath",tool[2]);out.put("toolName",tool[3]);out.put("toolPreview",tool[4]);
    synchronized(chatLock){out.put("chatActivity",chatThinking.length()>0&&chatText.length()==0?"thinking":"working");}
    try { out.put("availableBytes", new StatFs(getContext().getFilesDir().getAbsolutePath()).getAvailableBytes()); }
    catch (Exception ignored) {}
    return out;
  }
  @PluginMethod public void platformInfo(PluginCall call) { call.resolve(snapshot()); }
  @PluginMethod public synchronized void installAndCheck(PluginCall call) {
    if (!bundled()) { call.reject("ARM64 runtime unavailable (Android 8+ required)"); return; }
    if (!CHECK_ACTIVE.compareAndSet(false,true)) { call.reject("Runtime operation already active"); return; }
    acceptanceStatus="not-tested";acceptancePassed=Collections.emptyList();running = true; cancelled = false; done = 0; total = 0; phase = "verifying"; detail = ""; operation = "open-bundle"; guestPath = ""; result = "not-tested";
    new Thread(()->runFixedCheck(false), "harness-runtime-check").start();
    call.resolve(snapshot());
  }
  @PluginMethod public synchronized void checkAcceptance(PluginCall call) {
    if(!Boolean.TRUE.equals(call.getBoolean("confirmed",false))||!"smoke-passed".equals(phase)||!bundled()){
      call.reject("LOCAL_SMOKE_REQUIRED");return;
    }
    if(!CHECK_ACTIVE.compareAndSet(false,true)){call.reject("CHECK_BUSY");return;}
    running=true;cancelled=false;acceptanceStatus="running";acceptancePassed=Collections.emptyList();acceptanceDiagnostic="";phase="acceptance-check";
    new Thread(this::runAcceptanceCheck,"harness-acceptance-check").start();call.resolve(snapshot());
  }
  @PluginMethod public synchronized void checkProvider(PluginCall call) {
    String id=call.getString("profileId",""), base=call.getString("baseUrl",""), mode=call.getString("mode",""), model=call.getString("model","");
    if (!Boolean.TRUE.equals(call.getBoolean("confirmed",false))) {call.reject("CONFIRMATION_REQUIRED");return;}
    if (!"smoke-passed".equals(phase) || !bundled()) {call.reject("LOCAL_SMOKE_REQUIRED");return;}
    if (!id.matches("[A-Za-z0-9_-]{1,64}")||!CHECK_ACTIVE.compareAndSet(false,true)) {call.reject("CHECK_BUSY_OR_INVALID_PROFILE");return;}
    running=true;cancelled=false;providerStatus="running";providerDetail="";phase="provider-probe";
    new Thread(()->runProviderCheck(id,base,mode,model),"harness-provider-check").start();
    call.resolve(snapshot());
  }
  @PluginMethod public synchronized void cancelCheck(PluginCall call) {
    stop(); call.resolve(snapshot());
  }
  private void stop() {
    cancelled = true;
    HarnessProviderProbe activeRelay=relay; if(activeRelay!=null)activeRelay.close();
    Process p = process;
    if (p != null) p.destroyForcibly();
  }
  @Override protected void handleOnDestroy() { stop(); super.handleOnDestroy(); }

  private void ensureActive() throws IOException {
    if (cancelled) throw new IOException("cancelled");
  }
  private static String hex(byte[] bytes) {
    StringBuilder out = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) out.append(String.format(Locale.ROOT, "%02x", b & 255));
    return out.toString();
  }
  private static boolean safeName(String s) {
    if (s.isEmpty() || s.startsWith("/") || s.contains("\\") || s.length() > 4096) return false;
    for (int i=0;i<s.length();i++) if (s.charAt(i)<32 || s.charAt(i)==127) return false;
    for (String part : s.split("/", -1)) if (part.isEmpty() || part.equals(".") || part.equals("..")) return false;
    return true;
  }
  private static boolean safeLink(String name, String target) {
    if (target.isEmpty() || target.contains("\\") || target.length()>4096) return false;
    for (int i=0;i<target.length();i++) if (target.charAt(i)<32 || target.charAt(i)==127) return false;
    int depth = target.startsWith("/") ? 0 : name.split("/").length - 1;
    for (String p : target.split("/")) {
      if (p.isEmpty() || p.equals(".")) continue;
      if (p.equals("..")) { if (--depth < 0) return false; } else depth++;
    }
    return true;
  }
  private static void require(boolean ok, String error) throws IOException { if (!ok) throw new IOException(error); }
  private static final class Row {
    final String kind, name, value, hash; final int mode;
    Row(String[] s) { kind=s[0]; mode=Integer.parseInt(s[1],8); name=s[2]; value=s[3]; hash=s[4]; }
  }
  private static void deleteTree(Path p) throws IOException {
    if (!Files.exists(p, LinkOption.NOFOLLOW_LINKS)) return;
    Files.walkFileTree(p, new SimpleFileVisitor<Path>() {
      @Override public FileVisitResult visitFile(Path f, BasicFileAttributes a) throws IOException { Files.delete(f); return FileVisitResult.CONTINUE; }
      @Override public FileVisitResult postVisitDirectory(Path d, IOException e) throws IOException { if (e!=null) throw e; Files.delete(d); return FileVisitResult.CONTINUE; }
    });
  }
  private void step(String op, String path) { operation=op; guestPath=path; }
  private static void mode(Path p, int m) throws Exception { android.system.Os.chmod(p.toString(), m); }
  private Path install() throws Exception {
    String pinned=pinnedIdentity();
    Path reuse=existingRoot(pinned);
    if(reuse!=null){installedRuntime=true;return reuse;}
    Path base = getContext().getNoBackupFilesDir().toPath().resolve("harness-bundles");
    step("create-private-base",""); Files.createDirectories(base);
    Path staging = null;
    try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(getContext().getAssets().open(ASSET)))) {
      step("read-manifest",""); ZipEntry first = zip.getNextEntry();
      require(first != null && "__manifest.tsv".equals(first.getName()), "manifest missing");
      // A signed APK is the trust root. This is still strict parsing and per-file verification.
      ByteArrayOutputStream manifest = new ByteArrayOutputStream();
      byte[] buf = new byte[65536]; int n;
      while ((n=zip.read(buf))!=-1) {
        ensureActive(); require(manifest.size()+n <= 64*1024*1024, "manifest too large"); manifest.write(buf,0,n);
      }
      String all = new String(manifest.toByteArray(), StandardCharsets.UTF_8);
      int lf = all.indexOf('\n'); require(lf>0, "invalid manifest header");
      String[] header = all.substring(0,lf).split("\t",-1);
      require(header.length==3 && header[0].equals("chatdemo-rootfs-v1") && header[1].matches("[a-f0-9]{64}"), "invalid manifest schema");
      require(pinned.equals(header[1]),"runtime pin mismatch");
      String body = all.substring(lf+1);
      require(hex(MessageDigest.getInstance("SHA-256").digest(body.getBytes(StandardCharsets.UTF_8))).equals(header[1]), "manifest digest mismatch");
      long archiveBytes = Long.parseLong(header[2]); require(archiveBytes>0 && archiveBytes<=MAX_BYTES, "invalid expanded size");
      total = archiveBytes; step("validate-manifest","");
      Map<String, Row> rows = new LinkedHashMap<>();
      long expected = 0;
      try (BufferedReader lines = new BufferedReader(new StringReader(body))) {
        String line;
        while ((line=lines.readLine())!=null) {
          ensureActive(); String[] s=line.split("\t",-1);
          require(s.length==5 && safeName(s[2]) && !s[2].equals("__manifest.tsv"), "invalid manifest row");
          Row row=new Row(s); require(rows.size()<MAX_ROWS && !rows.containsKey(row.name), "duplicate/too many rows");
          switch (row.kind) {
            case "f":
              long size=Long.parseLong(row.value);
              require(size>=0 && size<=2L*1024*1024*1024 && row.hash.matches("[a-f0-9]{64}") && (row.mode==0600 || row.mode==0700), "invalid file metadata");
              expected+=size; require(expected<=MAX_BYTES,"expanded size overflow"); break;
            case "d": require(row.mode==0700 && row.value.isEmpty(), "invalid directory"); break;
            case "s": require(safeLink(row.name,row.value), "invalid symbolic link"); break;
            case "h": require(safeName(row.value), "invalid hard link"); break;
            default: throw new IOException("unknown entry");
          }
          rows.put(row.name,row);
        }
      }
      require(expected==archiveBytes, "expanded size mismatch");
      long copyBytes=0;
      for (Row row : rows.values()) {
        Path parent = Paths.get(row.name).getParent();
        while (parent!=null) { Row p=rows.get(parent.toString()); require(p!=null && p.kind.equals("d"), "invalid parent"); parent=parent.getParent(); }
        if (row.kind.equals("h")) {
          Row target=rows.get(row.value); require(target!=null && target.kind.equals("f"), "invalid hardlink target");
          copyBytes+=Long.parseLong(target.value);
          require(copyBytes<=MAX_BYTES-archiveBytes,"expanded copy size limit");
        }
      }
      total=archiveBytes+copyBytes;
      // Separate layout identity from the v1 hardlink-based installer.
      step("check-install-marker","");
      Path installed=base.resolve("v2-"+header[1]), root=installed.resolve("rootfs"), marker=installed.resolve("complete");
      if (existingRoot(pinned)!=null) { installedRuntime=true;done=total; return root; }
      require(!Files.exists(installed,LinkOption.NOFOLLOW_LINKS),"incomplete installed version; app restart required");
      require(new StatFs(base.toString()).getAvailableBytes()>total+128L*1024*1024,"insufficient storage");
      step("create-staging","");
      staging=Files.createTempDirectory(base,"staging-v2-");
      Path stageRoot=Files.createDirectory(staging.resolve("rootfs"));
      phase="installing";
      for (Row row : rows.values()) if (row.kind.equals("d")) { ensureActive(); step("mkdir",row.name); Files.createDirectories(stageRoot.resolve(row.name)); }
      zip.closeEntry();
      Set<String> seen=new HashSet<>(); ZipEntry entry;
      while ((entry=zip.getNextEntry())!=null) {
        ensureActive(); Row row=rows.get(entry.getName());
        require(row!=null && row.kind.equals("f") && seen.add(row.name),"unexpected archive entry");
        step("extract-file",row.name);
        Path dest=stageRoot.resolve(row.name);
        long length=Long.parseLong(row.value), written=0;
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try (OutputStream out=new BufferedOutputStream(Files.newOutputStream(dest,StandardOpenOption.CREATE_NEW))) {
          while ((n=zip.read(buf))!=-1) { ensureActive(); written+=n; require(written<=length,"file size mismatch"); out.write(buf,0,n); digest.update(buf,0,n); done+=n; }
        }
        require(written==length && hex(digest.digest()).equals(row.hash),"file integrity failure");
        step("chmod-file",row.name); mode(dest,row.mode); zip.closeEntry();
      }
      step("verify-extracted-files","");
      for (Row row:rows.values()) if (row.kind.equals("f")) require(seen.contains(row.name),"missing archive file");
      // Android SELinux disallows hardlink creation by untrusted apps. Materialize
      // verified independent regular files instead. No links exist in staging yet.
      phase="copying-links";
      for (Row row:rows.values()) if (row.kind.equals("h")) {
        ensureActive(); step("copy-hardlink-target",row.name);
        Row target=rows.get(row.value);
        Path dest=stageRoot.resolve(row.name);
        RuntimeFiles.copyVerified(stageRoot.resolve(target.name),dest,Long.parseLong(target.value),target.hash,()->cancelled,nBytes->done+=nBytes);
        step("chmod-copy",row.name); mode(dest,target.mode);
      }
      phase="creating-links";
      for (Row row:rows.values()) if (row.kind.equals("s")) {
        ensureActive(); step("symlink",row.name);
        android.system.Os.symlink(row.value,stageRoot.resolve(row.name).toString());
      }
      require(done==total,"incomplete install");
      step("write-install-marker",""); Files.write(staging.resolve("complete"),header[1].getBytes(StandardCharsets.UTF_8),StandardOpenOption.CREATE_NEW);
      ensureActive(); step("activate-install",""); Files.move(staging,installed,StandardCopyOption.ATOMIC_MOVE); staging=null;
      installedRuntime=true;return root;
    } finally {
      // A cleanup exception must not replace the actual installation failure.
      if (staging!=null) try { deleteTree(staging); } catch (IOException | RuntimeException cleanup) {
        android.util.Log.w("ChatDemoHarness","Incomplete staging cleanup: "+cleanup.getClass().getSimpleName());
      }
    }
  }

  private void cleanupBridge(){
    Path old=bridgeDir;bridgeDir=null;
    if(old!=null)try{deleteTree(old);}catch(IOException|RuntimeException ignored){}
  }
  private ProcessBuilder guestProcess(Path root,String script) throws Exception { return guestProcess(root,script,null); }
  private ProcessBuilder guestProcess(Path root,String script,Path mirror) throws Exception {
      cleanupBridge();
      bridgeDir=Files.createTempDirectory(getContext().getCacheDir().toPath(),"harness-bridge-");
      for(String name:BRIDGE_FILES){
        try(InputStream in=getContext().getAssets().open("harness/bridge/"+name)){
          Files.write(bridgeDir.resolve(name),readBounded(in,2*1024*1024),StandardOpenOption.CREATE_NEW);
        }
      }
      Path guestTmp=Files.createDirectory(bridgeDir.resolve("tmp"));
      File lib=new File(getContext().getApplicationInfo().nativeLibraryDir);
      File tmp=new File(getContext().getCacheDir(),"harness-proot");
      require(tmp.isDirectory() || tmp.mkdirs(),"temporary directory unavailable");
      String r=root.toString();
      List<String> args=new ArrayList<>(Arrays.asList(
        new File(lib,"libproot.so").getAbsolutePath(),"--kill-on-exit","--link2symlink","-0","-r",r,
        "-b","/dev/null","-b","/dev/urandom","-b","/dev/random",
        "-b","/proc","-b","/proc/self/fd:/dev/fd",
        "-b",guestTmp.toString()+":/tmp",
        "-b",guestTmp.toString()+":/dev/shm",
        "-b",r+"/opt/chatdemo/android-check/proc-stat:/proc/stat",
        "-b",r+"/opt/chatdemo/android-check/proc-loadavg:/proc/loadavg",
        "-b",r+"/opt/chatdemo/android-check/proc-uptime:/proc/uptime",
        "-b",bridgeDir.toString()+":/opt/chatdemo/android-check",
        "-w","/opt/chatdemo/harness","/usr/bin/env","-i","HOME=/tmp","TMPDIR=/tmp","USER=harness",
        "LANG=C.UTF-8","DSH_TELEMETRY_DISABLED=1",
        "PATH=/opt/chatdemo/harness/node_modules/.bin:/usr/local/bin:/usr/bin:/bin",
        "/usr/local/bin/node",script,"/opt/chatdemo/harness"));
      if(mirror!=null){
        Files.createDirectory(bridgeDir.resolve("session"));
        int index=args.indexOf("-w");args.addAll(index,Arrays.asList("-b",mirror.toString()+":/opt/chatdemo/android-check/session"));
      }
      ProcessBuilder pb=new ProcessBuilder(args).redirectErrorStream(true);
      Map<String,String> env=pb.environment();
      env.clear(); env.put("PATH","/system/bin"); env.put("PROOT_TMP_DIR",tmp.getAbsolutePath());
      env.put("PROOT_LOADER",new File(lib,"libproot-loader.so").getAbsolutePath());
      return pb;
  }
  private void runProviderCheck(String id,String base,String mode,String model) {
    Thread relayThread=null;
    try {
      org.json.JSONObject profile=new ApiKeyVault(getContext()).activeProfile(id);
      org.json.JSONObject provider=profile.getJSONObject("provider");
      if(!base.equals(provider.getString("baseUrl"))||!mode.equals(provider.getString("mode"))||!model.equals(provider.getString("model")))throw new IOException("PROFILE_CHANGED");
      Path root=install(); ensureActive();phase="provider-probe";
      HarnessProviderProbe probe=new HarnessProviderProbe(profile);relay=probe;
      relayThread=new Thread(probe::serve,"harness-native-https-relay");relayThread.setDaemon(true);relayThread.start();
      ensureActive();
      Process child=guestProcess(root,"/opt/chatdemo/android-check/real-probe.mjs").start();
      process=child;if(cancelled)child.destroyForcibly();
      try(OutputStream out=child.getOutputStream()){out.write(probe.config().toString().getBytes(StandardCharsets.UTF_8));}
      final boolean[] passed={false};
      Thread reader=new Thread(()->{
        try(InputStream in=child.getInputStream()){
          ByteArrayOutputStream line=new ByteArrayOutputStream();int n;
          while((n=in.read())!=-1){
            if(n=='\n'){
              if(new String(line.toByteArray(),StandardCharsets.UTF_8).trim().equals("CHATDEMO_REAL_API_PASS"))passed[0]=true;
              line.reset();
            }else if(line.size()<8192)line.write(n);
          }
        }catch(IOException ignored){}
      },"harness-provider-output");reader.setDaemon(true);reader.start();
      if(!child.waitFor(180,TimeUnit.SECONDS)){child.destroyForcibly();throw new IOException("PROBE_TIMEOUT");}
      reader.join(5000);relayThread.join(5000);ensureActive();
      providerDetail=probe.status();
      if(child.exitValue()==0&&!reader.isAlive()&&passed[0]&&probe.succeeded())providerStatus="passed";
      else providerStatus="failed";
    }catch(Exception e){
      providerStatus=cancelled?"cancelled":"failed";
      String msg=e.getMessage();
      providerDetail=msg!=null&&msg.matches("[A-Z_]{3,40}")?msg:e.getClass().getSimpleName();
      HarnessProviderProbe active=relay;
      if(active!=null&&!active.status().equals("waiting-for-sdk"))providerDetail=active.status()+" / "+providerDetail;
    }finally{
      HarnessProviderProbe active=relay;if(active!=null)active.close();relay=null;
      Process p=process;if(p!=null&&p.isAlive())p.destroyForcibly();process=null;
      cleanupBridge();phase="smoke-passed";running=false;CHECK_ACTIVE.set(false);
    }
  }

  private void runNativeRelayFixture(Path root,String scenario)throws Exception{
    HarnessOfflineRelayFixture fixture=new HarnessOfflineRelayFixture(scenario);
    StringBuilder output=new StringBuilder();String[] finalAnswer={""},artifact={null};boolean[] pass={false};
    try(HarnessProviderProbe probe=new HarnessProviderProbe(fixture.profile(),2048,output::append,false,false,null,true,fixture.client())){
      if(fixture.write())probe.enableWrite();probe.enableExtensions(fixture.extensions());
      relay=probe;
      Thread server=new Thread(probe::serve,"harness-offline-native-relay");server.setDaemon(true);server.start();
      Thread approval=new Thread(()->{
        while(!cancelled&&!probe.succeeded()&&!Thread.currentThread().isInterrupted()){
          String[] state=probe.toolSnapshot();
          // This is an explicitly initiated fixed offline test. No real task or user scope
          // is granted; only exact synthetic paths/actions in the selected fixture are approved.
          if("awaiting-approval".equals(state[0]))probe.decideRead(state[1],state[2],fixture.approves(state[3],state[2]));
          try{Thread.sleep(25);}catch(InterruptedException e){return;}
        }
      },"harness-offline-approval");approval.setDaemon(true);approval.start();
      Process child=null;
      try{
        ensureActive();
        child=guestProcess(root,"/opt/chatdemo/android-check/real-probe.mjs").start();process=child;if(cancelled)child.destroyForcibly();
        JSONObject config=probe.config().put("readTool",true).put("writeTool",fixture.write()).put("extensions",fixture.extensions()).put("prompt",new JSONObject().put("system","Offline fixture").put("messages",new org.json.JSONArray().put(new JSONObject().put("role","user").put("content","Read chatdemo-runtime-info.txt."))).toString());
        try(OutputStream out=child.getOutputStream()){out.write(config.toString().getBytes(StandardCharsets.UTF_8));}
        final Process runningChild=child;
        Thread reader=new Thread(()->{
          try(BufferedReader in=new BufferedReader(new InputStreamReader(runningChild.getInputStream(),StandardCharsets.UTF_8))){
            String line;while((line=in.readLine())!=null){
              if(line.equals("CHATDEMO_REAL_API_PASS"))pass[0]=true;
              else if(line.startsWith("CHATDEMO_OUTPUT_FILE ")&&line.length()<1024)artifact[0]=new String(android.util.Base64.decode(line.substring("CHATDEMO_OUTPUT_FILE ".length()),android.util.Base64.DEFAULT),StandardCharsets.UTF_8);
              else if(line.startsWith("CHATDEMO_CHAT_RESULT ")&&line.length()<1024)finalAnswer[0]=new String(android.util.Base64.decode(line.substring("CHATDEMO_CHAT_RESULT ".length()),android.util.Base64.DEFAULT),StandardCharsets.UTF_8);
            }
          }catch(Exception ignored){}
        },"harness-offline-relay-output");reader.setDaemon(true);reader.start();
        if(!child.waitFor(120,TimeUnit.SECONDS)){child.destroyForcibly();throw new IOException("NATIVE_RELAY_FIXTURE_TIMEOUT");}
        reader.join(5000);server.join(5000);ensureActive();
        if(reader.isAlive()||server.isAlive()||child.exitValue()!=0||!pass[0]||!probe.succeeded()||fixture.rounds()!=fixture.expectedRounds()||fixture.write()&&(!HarnessOfflineRelayFixture.EDITED.equals(artifact[0])||!HarnessOfflineRelayFixture.EDITED.equals(probe.approvedWrite()))||!HarnessOfflineRelayFixture.ANSWER.equals(output.toString())||!HarnessOfflineRelayFixture.ANSWER.equals(finalAnswer[0])){
          String code=probe.diagnosticCode();
          throw new IOException(code.isEmpty()?"NATIVE_RELAY_FIXTURE_FAILED":code);
        }
      }finally{
        approval.interrupt();if(child!=null&&child.isAlive())child.destroyForcibly();process=null;probe.close();relay=null;cleanupBridge();
      }
    }
  }
  private void runAcceptanceCheck(){
    // Fixed, disposable loopback fixtures; never read profiles or user conversations.
    Map<String,String> expected=new LinkedHashMap<>();
    expected.put("openai","openai-completions: real upstream SDK / Agent / local SSE round trip PASS");
    expected.put("anthropic","anthropic-messages: real upstream SDK / Agent / local SSE round trip PASS");
    expected.put("openai-probe","openai-completions: isolated one-shot probe fixture PASS");
    expected.put("anthropic-probe","anthropic-messages: isolated one-shot probe fixture PASS");
    expected.put("openai-chat","openai-completions: real SDK chat input / final result PASS");
    expected.put("anthropic-chat","anthropic-messages: real SDK chat input / final result PASS");
    expected.put("file-edit","actual SDK read/write/edit tools -> two inputs -> verified edited file -> fifth model round PASS");
    expected.put("documents-skills","actual SDK skill -> knowledge -> glob -> grep -> paginated read PASS");
    expected.put("mcp-http","actual SDK MCP initialize -> tools/list -> tools/call -> model continuation PASS");
    expected.put("research","actual SDK two web_search queries -> structured sources -> final response PASS");
    expected.put("mcp-stdio","actual SDK stdio MCP subprocess -> tools/list -> number_stats -> final response PASS");
    final String[] testedShell={""},testedDiagnostic={""};
    Path root=null;String id="";
    try{
      id=pinnedIdentity();root=existingRoot(id);ensureActive();
      if(root==null||!hasReceipt(root,id))throw new IOException("ACCEPTANCE_RECEIPT_REQUIRED");
      ProcessBuilder pb=guestProcess(root,"/opt/chatdemo/android-check/smoke.mjs");pb.command().add("--verify-probe");
      ensureActive();Process child=pb.start();process=child;if(cancelled)child.destroyForcibly();
      Thread reader=new Thread(()->{
        LinkedHashSet<String> passed=new LinkedHashSet<>();
        try(BufferedReader in=new BufferedReader(new InputStreamReader(child.getInputStream(),StandardCharsets.UTF_8))){
          // The fixed signed fixture logs bounded markers; do not expose any raw output.
          String line;while((line=in.readLine())!=null){
            if(line.length()>8192)continue;
            for(Map.Entry<String,String> item:expected.entrySet())if(item.getValue().equals(line)){passed.add(item.getKey());acceptancePassed=Collections.unmodifiableList(new ArrayList<>(passed));}
            if(line.startsWith("CHATDEMO_SHELL_DIAGNOSTIC ")){String code=line.substring("CHATDEMO_SHELL_DIAGNOSTIC ".length());if(SHELL_DIAGNOSTICS.contains(code))testedDiagnostic[0]=code;}
            if(line.matches("CHATDEMO_SHELL_CHECK (verified|unavailable|unsafe)"))testedShell[0]=line.substring("CHATDEMO_SHELL_CHECK ".length());
          }
        }catch(IOException ignored){}
      },"harness-acceptance-output");reader.setDaemon(true);reader.start();
      if(!child.waitFor(900,TimeUnit.SECONDS)){child.destroyForcibly();throw new IOException("ACCEPTANCE_TIMEOUT");}
      reader.join(5000);ensureActive();
      if(!testedShell[0].isEmpty()&&!testedDiagnostic[0].isEmpty()){shellCheck=testedShell[0];shellDiagnostic=testedDiagnostic[0];saveReceipt(root,id);}
      if(reader.isAlive()||child.exitValue()!=0||acceptancePassed.size()!=expected.size()||testedShell[0].isEmpty()||testedDiagnostic[0].isEmpty())throw new IOException("ACCEPTANCE_INCOMPLETE");
      for(String scenario:Arrays.asList("read","seed","documents")){
        runNativeRelayFixture(root,scenario);
        List<String> complete=new ArrayList<>(acceptancePassed);complete.add("read".equals(scenario)?"native-relay":"seed".equals(scenario)?"native-seed-edit":"native-documents");acceptancePassed=Collections.unmodifiableList(complete);
      }
      acceptanceStatus="passed";
    }catch(Exception e){
      // A failed optional regression does not erase a valid base installation.
      acceptanceStatus=cancelled?"cancelled":"failed";String failure=e.getMessage();acceptanceDiagnostic=failure!=null&&failure.matches("[A-Z_]{3,40}")?failure:"ACCEPTANCE_FAILED";
      if("unsafe".equals(testedShell[0])){shellCheck="unsafe";shellDiagnostic="write-not-blocked";try{if(root!=null)saveReceipt(root,id);}catch(Exception ignored){try{if(root!=null)clearReceipt(root);}catch(Exception ignoredAgain){}}}
    }finally{
      Process p=process;if(p!=null&&p.isAlive())p.destroyForcibly();process=null;cleanupBridge();
      phase="smoke-passed";running=false;CHECK_ACTIVE.set(false);
    }
  }
  private void runFixedCheck(boolean restore) {
    try {
      String id=pinnedIdentity();
      Path root=install(); ensureActive();
      if(restore&&hasReceipt(root,id)){phase="smoke-passed";result="both-protocols-passed";return;}
      shellCheck="not-tested";shellDiagnostic="not-tested";clearReceipt(root);phase="starting"; step("prepare-proot","");
      ProcessBuilder pb=guestProcess(root,"/opt/chatdemo/android-check/smoke.mjs");
      ensureActive(); step("start-native-proot",""); Process child=pb.start(); process=child; if(cancelled) child.destroyForcibly();
      phase="sdk-smoke"; step("run-fixed-sdk-fixture","");
      final boolean[] markers=new boolean[2];final String[] shellResult={""},shellReason={""};
      final String[] diagnostic={""};
      Thread reader=new Thread(()->{
        try (InputStream in=child.getInputStream()) {
          // Read bounded lines, never expose keys, raw server output, or host paths to the WebView.
          ByteArrayOutputStream line=new ByteArrayOutputStream();
          int c;
          while ((c=in.read())!=-1) {
            if (c=='\n') {
              String s=new String(line.toByteArray(),StandardCharsets.UTF_8);
              if(s.contains("openai-completions: real upstream SDK / Agent / local SSE round trip PASS")) markers[0]=true;
              if(s.contains("anthropic-messages: real upstream SDK / Agent / local SSE round trip PASS")) markers[1]=true;
              if(s.startsWith("CHATDEMO_SHELL_DIAGNOSTIC ")){String code=s.substring("CHATDEMO_SHELL_DIAGNOSTIC ".length());if(SHELL_DIAGNOSTICS.contains(code))shellReason[0]=code;}
              if(s.matches("CHATDEMO_SHELL_CHECK (verified|unavailable|unsafe)"))shellResult[0]=s.substring("CHATDEMO_SHELL_CHECK ".length());
              if(s.contains("Permission denied")) diagnostic[0]="permission-denied";
              else if(s.contains("Exec format error")) diagnostic[0]="exec-format";
              else if(s.contains("ptrace")) diagnostic[0]="ptrace";
              else if(s.contains("Cannot find module")) diagnostic[0]="missing-module";
              line.reset();
            } else if(line.size()<8192) line.write(c);
          }
        } catch(IOException ignored) {}
      },"harness-smoke-output");
      reader.setDaemon(true); reader.start();
      if (!child.waitFor(360,TimeUnit.SECONDS)) { child.destroyForcibly(); throw new IOException("SDK smoke timed out"); }
      reader.join(5000); ensureActive();
      require(!reader.isAlive() && child.exitValue()==0 && markers[0] && markers[1],
        "SDK smoke exit "+child.exitValue()+" "+diagnostic[0]+" (OpenAI="+markers[0]+", Anthropic="+markers[1]+")");
      require(!shellResult[0].isEmpty()&&!shellReason[0].isEmpty(),"SDK smoke missing shell diagnostic");shellCheck=shellResult[0];shellDiagnostic=shellReason[0];
      saveReceipt(root,id);phase="smoke-passed"; result="both-protocols-passed";
    } catch(Exception e) {
      String failedPhase=phase;
      phase=cancelled?"cancelled":"error";
      // Only fixed operation names, verified archive-relative paths and known error classes.
      // Never display Android host paths, raw exception messages or credentials.
      String message=e.getMessage();
      String classification=e.getClass().getSimpleName();
      if(e instanceof android.system.ErrnoException) classification+=" errno="+((android.system.ErrnoException)e).errno;
      if(e instanceof IOException && message!=null) {
        if(message.startsWith("SDK smoke") || message.equals("insufficient storage") || message.equals("file integrity failure") || message.equals("copy integrity failure") || message.equals("expanded copy size limit")) classification=message;
        else if(message.contains("Permission denied")) classification+=" (permission-denied)";
        else if(message.contains("Exec format error")) classification+=" (exec-format)";
      }
      String location=safeName(guestPath)?guestPath.substring(0,Math.min(guestPath.length(),240)):"";
      detail=failedPhase+" / "+operation+" · "+classification+(location.isEmpty()?"":" · guest:/"+location);
      result="not-passed";
    } finally {
      Process p=process; if(p!=null && p.isAlive()) p.destroyForcibly(); process=null; cleanupBridge();running=false; CHECK_ACTIVE.set(false);
    }
  }
}
