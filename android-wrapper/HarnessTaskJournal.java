package io.github.xbu080675.chatdemo;

import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import org.json.*;

/**
 * Bounded, conversation-scoped metadata journal. Never stores prompts, arguments,
 * tool output, provider credentials, or raw SDK logs. Not a replay queue.
 * The caller owns the conversation directory and deletion lifecycle.
 */
final class HarnessTaskJournal {
  private static final int MAX_TASKS=24, MAX_EVENTS=64, MAX_BYTES=512*1024;
  private final Path file;
  private final String id;
  private volatile boolean healthy=true;
  private static final Object LOCK=new Object();
  private static final String[] STATES={"running","waiting-approval","done","error","cancelled","interrupted"};
  private static boolean active(String s){return "running".equals(s)||"waiting-approval".equals(s);}
  private static boolean stateValid(String s){for(String v:STATES)if(v.equals(s))return true;return false;}
  private static boolean eventValid(String s){return s.matches("[a-z][a-z0-9-]{0,63}");}
  private HarnessTaskJournal(Path file,String id){this.file=file;this.id=id;}
  boolean healthy(){return healthy;}
  private static AtomicFile atomic(Path path){return new AtomicFile(path.toFile());}
  private static JSONArray load(Path file)throws Exception{
    AtomicFile a=atomic(file);
    try(FileInputStream in=a.openRead()){
      ByteArrayOutputStream out=new ByteArrayOutputStream();
      byte[] buf=new byte[4096];int n;
      while((n=in.read(buf))!=-1){if(out.size()+n>MAX_BYTES)throw new IOException("TASK_JOURNAL_LIMIT");out.write(buf,0,n);}
      JSONObject obj=new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
      if(obj.getInt("schema")!=1)throw new IOException("TASK_JOURNAL_SCHEMA");
      JSONArray tasks=obj.getJSONArray("tasks");if(tasks.length()>MAX_TASKS)throw new IOException("TASK_JOURNAL_LIMIT");
      return tasks;
    }catch(FileNotFoundException e){
      if(Files.exists(file)||Files.exists(file.resolveSibling(file.getFileName()+".bak")))throw e;
      return new JSONArray();
    }
  }
  private static void save(Path path,JSONArray tasks)throws Exception{
    byte[] data=new JSONObject().put("schema",1).put("tasks",tasks).toString().getBytes(StandardCharsets.UTF_8);
    if(data.length>MAX_BYTES)throw new IOException("TASK_JOURNAL_LIMIT");
    Files.createDirectories(path.getParent());
    AtomicFile file=atomic(path);FileOutputStream out=null;
    try{out=file.startWrite();out.write(data);file.finishWrite(out);}
    catch(Exception e){if(out!=null)file.failWrite(out);throw e;}
  }
  private static void append(JSONObject row,String event,String state)throws JSONException{
    if(!eventValid(event)||!stateValid(state))throw new JSONException("TASK_EVENT_INVALID");
    JSONArray events=row.getJSONArray("events");
    long sequence=row.optLong("sequence",0)+1;
    if(events.length()>=MAX_EVENTS)events.remove(0);
    long now=System.currentTimeMillis();
    events.put(new JSONObject().put("seq",sequence).put("at",now).put("kind",event).put("state",state));
    row.put("sequence",sequence).put("state",state).put("updatedAt",now);
  }
  private static boolean interruptOrphans(JSONArray tasks,String activeId)throws Exception{
    boolean changed=false;
    for(int i=0;i<tasks.length();i++){
      JSONObject row=tasks.getJSONObject(i);
      if(active(row.getString("state"))&&!row.getString("id").equals(activeId)){
        append(row,"process-interrupted","interrupted");changed=true;
      }
    }
    return changed;
  }
  static HarnessTaskJournal begin(Path conversation,String id,boolean toolMode)throws Exception{
    if(!id.matches("[A-Za-z0-9_-]{1,100}"))throw new IOException("TASK_ID_INVALID");
    Path path=conversation.resolve("task-journal-v1.json");
    synchronized(LOCK){
      JSONArray tasks=load(path);interruptOrphans(tasks,"");
      for(int i=0;i<tasks.length();i++)if(id.equals(tasks.getJSONObject(i).getString("id")))throw new IOException("TASK_ID_REUSED");
      while(tasks.length()>=MAX_TASKS)tasks.remove(0);
      JSONObject row=new JSONObject().put("id",id).put("mode",toolMode?"read-tool":"text")
        .put("createdAt",System.currentTimeMillis()).put("events",new JSONArray());
      append(row,"task-started","running");tasks.put(row);save(path,tasks);
    }
    return new HarnessTaskJournal(path,id);
  }
  void record(String event,String state){
    if(!healthy)return;
    synchronized(LOCK){
      try{
        JSONArray tasks=load(file);
        for(int i=tasks.length()-1;i>=0;i--){
          JSONObject row=tasks.getJSONObject(i);
          if(!id.equals(row.getString("id")))continue;
          if(!active(row.getString("state")))return;
          String next=state==null?row.getString("state"):state;
          append(row,event,next);save(file,tasks);return;
        }
        healthy=false;
      }catch(Exception e){healthy=false;}
    }
  }
  static JSONArray history(Path conversation,String activeId)throws Exception{
    Path path=conversation.resolve("task-journal-v1.json");
    synchronized(LOCK){
      JSONArray tasks=load(path);
      if(interruptOrphans(tasks,activeId))save(path,tasks);
      return tasks;
    }
  }
}
