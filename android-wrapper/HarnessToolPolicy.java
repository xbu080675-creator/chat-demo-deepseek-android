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
  // The native launcher binds a fresh private /tmp for every tool-mode invocation.
  static final String WORKSPACE_ROOT="/tmp/chatdemo-workspace";
  static final String RUNTIME="chatdemo-runtime-info.txt", INPUT="chatdemo-selected-input.txt", OUTPUT="chatdemo-output.txt";
  static final class Action {
    final String id,name,path,preview,nextOutput;
    Action(String id,String name,String path,String preview,String nextOutput){
      this.id=id;this.name=name;this.path=path;this.preview=preview;this.nextOutput=nextOutput;
    }
  }
  static final String KNOWLEDGE="chatdemo-knowledge.txt", DEVICE="chatdemo-device-info.txt";
  static final Set<String> SHELL_COMMANDS=Collections.unmodifiableSet(new HashSet<>(Arrays.asList("pwd","node --version","python3 --version","python3 -c 'print(\"Hello, World!\")'","node -e 'console.log(\"Hello, World!\")'")));
  private boolean input,write,knowledge,device;
  private int maxCalls=MAX_CALLS;
  private final Set<String> documents=new LinkedHashSet<>();
  void setMaxCalls(int value)throws IOException{if(value!=4&&value!=8)throw new IOException("TOOL_BUDGET_INVALID");maxCalls=value;}
  int maxRounds(){return maxCalls+1;}
  void enableDocuments(Collection<String> names)throws IOException{
    if(names.isEmpty()||names.size()>8)throw new IOException("DOCUMENT_LIMIT");
    for(String name:names)if(!name.matches("doc-[A-Za-z0-9_-]{1,100}\\.txt")||!documents.add("documents/"+name))throw new IOException("DOCUMENT_INVALID");
  }
  void enableDevice(){device=true;}
  private String skillName,shellCommand,mcpUrl;
  private final Set<String> mcpNames=new LinkedHashSet<>();
  private boolean localMcp;
  private static final Set<String> LOCAL_MCP=Collections.unmodifiableSet(new HashSet<>(Arrays.asList("mcp__localdata__text_metrics","mcp__localdata__json_format","mcp__localdata__number_stats")));
  void enableLocalMcp(){localMcp=true;}
  void enableKnowledge(){knowledge=true;}
  void enableSkill(String name){skillName=name;}
  static void validateShell(String command)throws IOException{if(command==null||command.trim().isEmpty()||command.indexOf(0)>=0||command.getBytes(StandardCharsets.UTF_8).length>4096||!StandardCharsets.UTF_8.newEncoder().canEncode(command))throw new IOException("SHELL_COMMAND_NOT_ALLOWED");}
  void enableShell(String command)throws IOException{validateShell(command);shellCommand=command;}
  void enableMcp(String url,Collection<String> names)throws IOException{
    if(names.isEmpty()||names.size()>12)throw new IOException("MCP_TOOL_LIMIT");
    for(String name:names)if(!name.matches("[A-Za-z0-9_-]{1,40}"))throw new IOException("MCP_TOOL_INVALID");
    mcpUrl=url;for(String name:names)mcpNames.add("mcp__mobile__"+name);
  }
  private String expectedOutput;
  private final Set<String> webUrls=new LinkedHashSet<>();
  private boolean research;
  private int searches;
  private String pendingQuery;
  void enableResearch(){research=true;}
  String consumeSearch(String exact)throws IOException{
    if(pendingQuery==null||!pendingQuery.equals(exact))throw new IOException("SEARCH_NOT_APPROVED");
    String value=pendingQuery;pendingQuery=null;return value;
  }
  void requireSearchConsumed()throws IOException{if(pendingQuery!=null)throw new IOException("SEARCH_NOT_EXECUTED");}
  void seedOutput(String value)throws IOException{if(!write||expectedOutput!=null)throw new IOException("OUTPUT_SEED_INVALID");checkText(value);expectedOutput=value;}
  void enableWeb(Collection<String> urls)throws IOException{if(urls.isEmpty()||urls.size()>6)throw new IOException("WEB_URL_LIMIT");for(String url:urls)if(!webUrls.add(url))throw new IOException("WEB_URL_INVALID");}
  private final Map<String,Action> approved=new LinkedHashMap<>();
  private final Map<String,String> results=new HashMap<>();
  void enableInput(){input=true;}
  void enableWrite(){write=true;}
  String expectedOutput(){return expectedOutput;}
  Set<String> offeredTools(){
    Set<String> names=new LinkedHashSet<>();
    if(approved.size()>=maxCalls)return names;
    names.add("read");
    if(!documents.isEmpty()){names.add("glob");names.add("grep");}
    if(write)names.add(expectedOutput==null?"write":"edit");
    if(skillName!=null)names.add("skill");
    if(shellCommand!=null)names.add("bash");
    names.addAll(mcpNames);
    if(localMcp)names.addAll(LOCAL_MCP);
    if(!webUrls.isEmpty())names.add("web_fetch");
    if(research&&searches<3)names.add("web_search");
    return names;
  }
  private static String string(Map<String,?> args,String key)throws IOException{
    Object v=args.get(key);if(!(v instanceof String))throw new IOException("TOOL_ARGUMENT_INVALID");return (String)v;
  }
  private static void checkText(String content)throws IOException{
    if(content.indexOf(0)>=0||content.getBytes(StandardCharsets.UTF_8).length>MAX_OUTPUT_BYTES||
       !StandardCharsets.UTF_8.newEncoder().canEncode(content))throw new IOException("TOOL_WRITE_LIMIT");
  }
  static String workspaceRelative(String path){
    if(path.startsWith(WORKSPACE_ROOT+"/"))return path.substring(WORKSPACE_ROOT.length()+1);
    if(path.startsWith("./"))return path.substring(2);
    return path;
  }
  Action validate(String id,String name,Map<String,?> args)throws IOException{
    if(!id.matches("[A-Za-z0-9_-]{1,256}")||approved.containsKey(id)||!offeredTools().contains(name))
      throw new IOException("TOOL_NOT_ALLOWED");
    if("web_search".equals(name)){
      Object value=args.get("queries");
      if(args.size()!=1||!(value instanceof List)||((List<?>)value).size()!=1||!(((List<?>)value).get(0) instanceof String))throw new IOException("SEARCH_QUERY_INVALID");
      String query=(String)((List<?>)value).get(0);
      if(query.trim().isEmpty()||!query.equals(query.trim())||query.indexOf(0)>=0||query.getBytes(StandardCharsets.UTF_8).length>1024||!StandardCharsets.UTF_8.newEncoder().canEncode(query))throw new IOException("SEARCH_QUERY_INVALID");
      return new Action(id,name,"DeepSeek search",query,null);
    }
    if("web_fetch".equals(name)){
      String url=string(args,"url");if(args.size()!=1||!webUrls.contains(url))throw new IOException("WEB_URL_NOT_ALLOWED");
      return new Action(id,name,url,url,null);
    }
    if("skill".equals(name)){
      String skill=string(args,"name");if(args.size()!=1||!skill.equals(skillName))throw new IOException("SKILL_NOT_ALLOWED");
      return new Action(id,name,skill,"Load selected skill instructions into the model context.",null);
    }
    if("bash".equals(name)){
      String command=string(args,"command"),description=string(args,"description");
      if(args.size()!=2||!command.equals(shellCommand)||description.length()>240)throw new IOException("SHELL_COMMAND_NOT_ALLOWED");
      return new Action(id,name,"shell",command,null);
    }
    if(localMcp&&LOCAL_MCP.contains(name)){
      if(args.size()!=1)throw new IOException("LOCAL_MCP_INVALID");
      if("mcp__localdata__number_stats".equals(name)){
        Object v=args.get("values");if(!(v instanceof List)||((List<?>)v).isEmpty()||((List<?>)v).size()>256)throw new IOException("LOCAL_MCP_INVALID");
        for(Object n:(List<?>)v)if(!(n instanceof Number)||!Double.isFinite(((Number)n).doubleValue())||Math.abs(((Number)n).doubleValue())>1e100)throw new IOException("LOCAL_MCP_INVALID");
      }else{
        String text=string(args,"text");if(text.indexOf(0)>=0||text.getBytes(StandardCharsets.UTF_8).length>8192||!StandardCharsets.UTF_8.newEncoder().canEncode(text))throw new IOException("LOCAL_MCP_INVALID");
      }
      return new Action(id,name,"Local data (stdio)",args.toString(),null);
    }
    if(mcpNames.contains(name)){
      // Preview exactly the supplied JSON-compatible arguments; the model cannot select a different server.
      String preview=args.toString();if(preview.getBytes(StandardCharsets.UTF_8).length>8192)throw new IOException("MCP_ARGUMENT_LIMIT");
      return new Action(id,name,mcpUrl,preview,null);
    }
    if("glob".equals(name)||"grep".equals(name)){
      String path=workspaceRelative(string(args,"path")),pattern=string(args,"pattern");
      if(!"documents".equals(path)||pattern.isEmpty()||pattern.length()>256||pattern.indexOf(0)>=0)throw new IOException("DOCUMENT_SEARCH_SCOPE");
      if("glob".equals(name)){
        if(args.size()!=2||!pattern.matches("[A-Za-z0-9_.*?\\-]{1,128}")||pattern.contains("..")||pattern.startsWith("-"))throw new IOException("DOCUMENT_GLOB_INVALID");
      }else if(args.size()!=2&&!(args.size()==3&&"*.txt".equals(args.get("include"))))throw new IOException("DOCUMENT_GREP_INVALID");
      return new Action(id,name,path,pattern,null);
    }
    String path=workspaceRelative(string(args,"file_path"));
    if("read".equals(name)){
      if(documents.contains(path)){
        for(String key:args.keySet())if(!Arrays.asList("file_path","offset","limit").contains(key))throw new IOException("DOCUMENT_READ_INVALID");
        for(String key:Arrays.asList("offset","limit"))if(args.containsKey(key)){
          Object value=args.get(key);if(!(value instanceof Number))throw new IOException("DOCUMENT_READ_INVALID");double n=((Number)value).doubleValue();
          if(!Double.isFinite(n)||n!=Math.floor(n)||n<1||n>("offset".equals(key)?100000:200))throw new IOException("DOCUMENT_READ_INVALID");
        }
        return new Action(id,name,path,args.toString(),null);
      }
      if(args.size()!=1||!(RUNTIME.equals(path)||input&&INPUT.equals(path)||knowledge&&KNOWLEDGE.equals(path)||device&&DEVICE.equals(path)||expectedOutput!=null&&OUTPUT.equals(path)))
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
    if(approved.size()>=maxCalls||approved.containsKey(action.id))throw new IOException("TOOL_NOT_ALLOWED");
    approved.put(action.id,action);
    if(action.nextOutput!=null)expectedOutput=action.nextOutput;
    if("bash".equals(action.name))shellCommand=null;
    if("web_search".equals(action.name)){if(pendingQuery!=null||searches>=3)throw new IOException("SEARCH_BUDGET");pendingQuery=action.preview;searches++;}
  }
  void verifyResults(Map<String,String> seen)throws IOException{
    if(!seen.keySet().equals(approved.keySet()))throw new IOException("SDK_TOOL_RESULT_MISSING");
    for(Map.Entry<String,String> entry:seen.entrySet()){
      String id=entry.getKey(),text=entry.getValue();
      Action a=approved.get(id);
      String previous=results.get(id);
      if(previous!=null&&!previous.equals(text))throw new IOException("SDK_TOOL_RESULT_CHANGED");
      boolean valid;
      if("web_search".equals(a.name))valid=!text.isEmpty()&&text.getBytes(StandardCharsets.UTF_8).length<=65536;
      else if("web_fetch".equals(a.name))valid=!text.isEmpty()&&text.getBytes(StandardCharsets.UTF_8).length<=65536;
      else if("glob".equals(a.name)||"grep".equals(a.name))valid=!text.isEmpty()&&text.getBytes(StandardCharsets.UTF_8).length<=65536;
      else if(documents.contains(a.path))valid=text.contains("/"+a.path+"</path>")&&text.contains("<type>file</type>");
      else if("skill".equals(a.name))valid=text.contains("<skill_content")&&text.length()<=65536;
      else if("bash".equals(a.name)||mcpNames.contains(a.name)||localMcp&&LOCAL_MCP.contains(a.name))valid=!text.isEmpty()&&text.getBytes(StandardCharsets.UTF_8).length<=65536;
      else if(KNOWLEDGE.equals(a.path))valid=text.contains("CHATDEMO_KNOWLEDGE");
      else if(DEVICE.equals(a.path))valid=text.contains("CHATDEMO_DEVICE_INFO");
      else if("write".equals(a.name))valid=text.contains("Created file")&&text.contains(OUTPUT);
      else if("edit".equals(a.name))valid=text.contains(OUTPUT)&&text.contains("has been updated successfully.");
      else if(RUNTIME.equals(a.path))valid=text.contains("CHATDEMO_RUNTIME_INFO");
      else if(INPUT.equals(a.path))valid=text.contains("CHATDEMO_SELECTED_INPUT");
      else valid=text.contains(OUTPUT+"</path>")&&text.contains("<type>file</type>");
      if(!valid)throw new IOException("INVALID_TOOL_RESULT");
    }
    results.putAll(seen);
  }
}
