package io.github.xbu080675.chatdemo;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Native admission policy for the SDK's bounded, task-local file tools.
 * No external paths, shell, execution, or permissions are granted by this class.
 * One relay thread owns a policy instance. approve() is called only after user consent.
 */
final class HarnessToolPolicy {
  static final int MAX_CALLS=4, MAX_ROUNDS=MAX_CALLS+1, MAX_OUTPUT_BYTES=16384;
  static final String RUNTIME="chatdemo-runtime-info.txt", INPUT="chatdemo-selected-input.txt", OUTPUT="chatdemo-output.txt";
  static final class Action {
    final String id,name,path,preview,nextOutput;
    Action(String id,String name,String path,String preview,String nextOutput){
      this.id=id;this.name=name;this.path=path;this.preview=preview;this.nextOutput=nextOutput;
    }
  }
  private boolean input,write;
  private String expectedOutput;
  private final Map<String,Action> approved=new LinkedHashMap<>();
  private final Map<String,String> results=new HashMap<>();
  void enableInput(){input=true;}
  void enableWrite(){write=true;}
  String expectedOutput(){return expectedOutput;}
  Set<String> offeredTools(){
    Set<String> names=new LinkedHashSet<>();
    if(approved.size()>=MAX_CALLS)return names;
    names.add("read");
    if(write)names.add(expectedOutput==null?"write":"edit");
    return names;
  }
  private static String string(Map<String,?> args,String key)throws IOException{
    Object v=args.get(key);if(!(v instanceof String))throw new IOException("TOOL_ARGUMENT_INVALID");return (String)v;
  }
  private static void checkText(String content)throws IOException{
    if(content.indexOf(0)>=0||content.getBytes(StandardCharsets.UTF_8).length>MAX_OUTPUT_BYTES||
       !StandardCharsets.UTF_8.newEncoder().canEncode(content))throw new IOException("TOOL_WRITE_LIMIT");
  }
  Action validate(String id,String name,Map<String,?> args)throws IOException{
    if(!id.matches("[A-Za-z0-9_-]{1,256}")||approved.containsKey(id)||!offeredTools().contains(name))
      throw new IOException("TOOL_NOT_ALLOWED");
    String path=string(args,"file_path");
    if("read".equals(name)){
      if(args.size()!=1||!(RUNTIME.equals(path)||input&&INPUT.equals(path)||expectedOutput!=null&&OUTPUT.equals(path)))
        throw new IOException("TOOL_PATH_NOT_ALLOWED");
      return new Action(id,name,path,"",null);
    }
    if(!OUTPUT.equals(path)||!write)throw new IOException("TOOL_PATH_NOT_ALLOWED");
    if("write".equals(name)){
      if(args.size()!=2||expectedOutput!=null)throw new IOException("TOOL_WRITE_NOT_ALLOWED");
      String text=string(args,"content");checkText(text);
      return new Action(id,name,path,text,text);
    }
    if(!"edit".equals(name)||expectedOutput==null||args.size()!=3)
      throw new IOException("TOOL_EDIT_NOT_ALLOWED");
    String old=string(args,"old_string"),replacement=string(args,"new_string");
    if(old.isEmpty()||old.equals(replacement))throw new IOException("TOOL_EDIT_INVALID");
    int at=expectedOutput.indexOf(old);
    if(at<0||expectedOutput.indexOf(old,at+1)>=0)throw new IOException("TOOL_EDIT_NOT_UNIQUE");
    String next=expectedOutput.substring(0,at)+replacement+expectedOutput.substring(at+old.length());
    checkText(next);
    return new Action(id,name,path,next,next);
  }
  void approve(Action action)throws IOException{
    if(approved.size()>=MAX_CALLS||approved.containsKey(action.id))throw new IOException("TOOL_NOT_ALLOWED");
    approved.put(action.id,action);
    if(action.nextOutput!=null)expectedOutput=action.nextOutput;
  }
  void verifyResults(Map<String,String> seen)throws IOException{
    if(!seen.keySet().equals(approved.keySet()))throw new IOException("SDK_TOOL_RESULT_MISSING");
    for(Map.Entry<String,String> entry:seen.entrySet()){
      String id=entry.getKey(),text=entry.getValue();
      Action a=approved.get(id);
      String previous=results.get(id);
      if(previous!=null&&!previous.equals(text))throw new IOException("SDK_TOOL_RESULT_CHANGED");
      boolean valid;
      if("write".equals(a.name))valid=text.contains("Created file")&&text.contains(OUTPUT);
      else if("edit".equals(a.name))valid=text.contains(OUTPUT)&&text.contains("has been updated successfully.");
      else if(RUNTIME.equals(a.path))valid=text.contains("CHATDEMO_RUNTIME_INFO");
      else if(INPUT.equals(a.path))valid=text.contains("CHATDEMO_SELECTED_INPUT");
      else valid=text.contains(OUTPUT+"</path>")&&text.contains("<type>file</type>");
      if(!valid)throw new IOException("INVALID_TOOL_RESULT");
    }
    results.putAll(seen);
  }
}
