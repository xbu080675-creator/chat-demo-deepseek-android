package io.github.xbu080675.chatdemo;
import java.io.IOException;
import java.util.*;
public final class HarnessToolPolicyTest {
  interface Attempt{void run()throws Exception;}
  static void check(boolean ok){if(!ok)throw new AssertionError();}
  static void denied(Attempt a)throws Exception{try{a.run();throw new AssertionError("not denied");}catch(IOException expected){}}
  static Map<String,Object> args(Object... values){Map<String,Object> m=new HashMap<>();for(int i=0;i<values.length;i+=2)m.put((String)values[i],values[i+1]);return m;}
  public static void main(String[] ignored)throws Exception{
    HarnessToolPolicy p=new HarnessToolPolicy();
    denied(()->p.validate("a","write",args("file_path",HarnessToolPolicy.OUTPUT,"content","x")));
    denied(()->p.validate("a","read",args("file_path","../secret")));
    denied(()->p.validate("a","read",args("file_path",HarnessToolPolicy.INPUT)));
    p.enableInput();p.enableWrite();
    p.approve(p.validate("r","read",args("file_path",HarnessToolPolicy.INPUT)));
    Map<String,String> results=new LinkedHashMap<>();results.put("r","CHATDEMO_SELECTED_INPUT");
    p.verifyResults(results);
    denied(()->p.verifyResults(Collections.singletonMap("r","CHATDEMO_SELECTED_INPUT modified")));
    denied(()->p.validate("w","write",args("file_path","/tmp/output.txt","content","a")));
    denied(()->p.validate("w","write",args("file_path",HarnessToolPolicy.OUTPUT,"content","a","sandbox_permissions","danger-full-access")));
    denied(()->p.validate("w","write",args("file_path",HarnessToolPolicy.OUTPUT,"content","a".repeat(16385))));
    p.approve(p.validate("w","write",args("file_path",HarnessToolPolicy.OUTPUT,"content","abc abc end")));
    results.put("w",HarnessToolPolicy.OUTPUT+" Created file");p.verifyResults(results);
    denied(()->p.validate("w","read",args("file_path",HarnessToolPolicy.OUTPUT)));
    denied(()->p.validate("x","write",args("file_path",HarnessToolPolicy.OUTPUT,"content","overwrite")));
    denied(()->p.validate("e","edit",args("file_path",HarnessToolPolicy.OUTPUT,"old_string","abc","new_string","z")));
    denied(()->p.validate("e","edit",args("file_path",HarnessToolPolicy.INPUT,"old_string","end","new_string","z")));
    denied(()->p.validate("e","edit",args("file_path",HarnessToolPolicy.OUTPUT,"old_string","end","new_string","z","replace_all",true)));
    HarnessToolPolicy.Action edit=p.validate("e","edit",args("file_path",HarnessToolPolicy.OUTPUT,"old_string","end","new_string","中文"));
    check(edit.preview.equals("abc abc 中文"));p.approve(edit);
    results.put("e","The file "+HarnessToolPolicy.OUTPUT+" has been updated successfully.");p.verifyResults(results);
    p.approve(p.validate("q","read",args("file_path",HarnessToolPolicy.OUTPUT)));
    check(p.offeredTools().isEmpty()&&p.expectedOutput().equals("abc abc 中文"));
    denied(()->p.validate("next","read",args("file_path",HarnessToolPolicy.RUNTIME)));
    denied(()->p.verifyResults(results));
    results.put("q","<path>/tmp/"+HarnessToolPolicy.OUTPUT+"</path>\n<type>file</type>");
    p.verifyResults(results);
    HarnessToolPolicy ext=new HarnessToolPolicy();ext.enableKnowledge();ext.enableSkill("sample-skill");ext.enableShell("node --version");ext.enableMcp("https://example.com/mcp",Arrays.asList("lookup"));
    denied(()->ext.validate("bad","skill",args("name","other")));
    denied(()->ext.validate("bad","bash",args("command","cat /proc/self/environ","description","read secrets")));
    denied(()->ext.validate("bad","bash",args("command","node --version","description","version","sandbox_permissions","danger-full-access")));
    denied(()->ext.validate("bad","mcp__other__lookup",args("q","x")));
    ext.approve(ext.validate("s","skill",args("name","sample-skill")));
    ext.approve(ext.validate("b","bash",args("command","node --version","description","version")));
    denied(()->ext.validate("b2","bash",args("command","node --version","description","version")));
    ext.approve(ext.validate("k","read",args("file_path",HarnessToolPolicy.KNOWLEDGE)));
    ext.approve(ext.validate("m","mcp__mobile__lookup",args("q","x")));
    Map<String,String> extensionResults=new HashMap<>();extensionResults.put("s","<skill_content>test</skill_content>");extensionResults.put("b","v24.22.3");extensionResults.put("k","CHATDEMO_KNOWLEDGE");extensionResults.put("m","remote result");ext.verifyResults(extensionResults);
    HarnessToolPolicy docs=new HarnessToolPolicy();docs.setMaxCalls(8);check(docs.maxRounds()==9);docs.enableDocuments(Arrays.asList("doc-a.txt","doc-b.txt"));
    denied(()->docs.validate("bad","glob",args("path","..","pattern","*")));
    denied(()->docs.validate("bad","glob",args("path","documents","pattern","../*")));
    denied(()->docs.validate("bad","grep",args("path","documents","pattern","x","include","../*")));
    denied(()->docs.validate("bad","read",args("file_path","documents/doc-c.txt")));
    denied(()->docs.validate("bad","read",args("file_path","documents/doc-a.txt","limit",201)));
    denied(()->docs.validate("bad","write",args("file_path","documents/doc-a.txt","content","x")));
    docs.approve(docs.validate("g","glob",args("path","documents","pattern","*.txt")));
    docs.approve(docs.validate("p","grep",args("path","documents","pattern","needle")));
    docs.approve(docs.validate("r","read",args("file_path","documents/doc-a.txt","offset",2,"limit",20)));
    Map<String,String> dr=new HashMap<>();dr.put("g","doc-a.txt");dr.put("p","Line 2: needle");dr.put("r","<path>/tmp/workspace/documents/doc-a.txt</path>\n<type>file</type>");docs.verifyResults(dr);
    HarnessToolPolicy aliases=new HarnessToolPolicy();aliases.enableDocuments(Arrays.asList("doc-a.txt","doc-b.txt"));aliases.enableWrite();aliases.seedOutput("old text");
    check(aliases.validate("a","glob",args("path",HarnessToolPolicy.WORKSPACE_ROOT+"/documents","pattern","*.txt")).path.equals("documents"));
    check(aliases.validate("b","read",args("file_path",HarnessToolPolicy.WORKSPACE_ROOT+"/documents/doc-a.txt")).path.equals("documents/doc-a.txt"));
    check(aliases.validate("c","edit",args("file_path","./chatdemo-output.txt","old_string","old","new_string","new")).preview.equals("new text"));
    denied(()->aliases.validate("d","read",args("file_path","/other/documents/doc-a.txt")));
    denied(()->aliases.validate("e","read",args("file_path",HarnessToolPolicy.WORKSPACE_ROOT+"/documents/../chatdemo-runtime-info.txt")));
    denied(()->aliases.validate("f","read",args("file_path",HarnessToolPolicy.WORKSPACE_ROOT+"/documents/doc-c.txt")));
    denied(()->aliases.validate("g","glob",args("path",HarnessToolPolicy.WORKSPACE_ROOT+"/../documents","pattern","*.txt")));
    HarnessToolPolicy next=new HarnessToolPolicy();next.enableWrite();next.seedOutput("old text");next.enableWeb(Arrays.asList("https://example.com/page"));
    denied(()->next.validate("w","write",args("file_path",HarnessToolPolicy.OUTPUT,"content","overwrite")));
    denied(()->next.validate("bad","web_fetch",args("url","https://example.com/other")));
    denied(()->next.validate("bad","web_fetch",args("url","https://example.com/page","headers","secret")));
    next.approve(next.validate("e","edit",args("file_path",HarnessToolPolicy.OUTPUT,"old_string","old","new_string","new")));
    check(next.expectedOutput().equals("new text"));
    next.approve(next.validate("f","web_fetch",args("url","https://example.com/page")));
    Map<String,String> nr=new HashMap<>();nr.put("e",HarnessToolPolicy.OUTPUT+" has been updated successfully.");nr.put("f","Retrieved page");next.verifyResults(nr);
    HarnessToolPolicy custom=new HarnessToolPolicy();custom.enableShell("python3 -c 'print(2+2)'");
    denied(()->custom.validate("bad","bash",args("command","python3 -c 'print(3+3)'","description","different")));
    denied(()->custom.validate("bad","bash",args("command","python3 -c 'print(2+2)'","description","same","workdir","..")));
    custom.approve(custom.validate("s","bash",args("command","python3 -c 'print(2+2)'","description","calculate")));
    denied(()->custom.enableShell("x".repeat(4097)));
    HarnessToolPolicy research=new HarnessToolPolicy();research.enableResearch();
    denied(()->research.consumeSearch("not approved"));
    denied(()->research.validate("bad","web_search",args("queries",Arrays.asList("one","two"))));
    for(int i=0;i<3;i++){String query="approved query "+i;research.approve(research.validate("search"+i,"web_search",args("queries",Arrays.asList(query))));denied(()->research.consumeSearch("changed"));denied(research::requireSearchConsumed);check(research.consumeSearch(query).equals(query));research.requireSearchConsumed();denied(()->research.consumeSearch(query));}
    check(!research.offeredTools().contains("web_search"));
    HarnessToolPolicy local=new HarnessToolPolicy();local.enableLocalMcp();
    denied(()->local.validate("bad","mcp__localdata__text_metrics",args("path","/data")));
    denied(()->local.validate("bad","mcp__localdata__number_stats",args("values",Arrays.asList(1,"x"))));
    denied(()->local.validate("bad","mcp__localdata__number_stats",args("values",Arrays.asList(Double.POSITIVE_INFINITY))));
    denied(()->local.validate("bad","mcp__localdata__exec",args("command","ls")));
    local.approve(local.validate("local1","mcp__localdata__text_metrics",args("text","hello")));
    local.approve(local.validate("local2","mcp__localdata__number_stats",args("values",Arrays.asList(1,2,3))));
    Map<String,String> lr=new HashMap<>();lr.put("local1","text result");lr.put("local2","number result");local.verifyResults(lr);
    System.out.println("HarnessToolPolicy: scope, budgets, exact edit preview, repeated result integrity PASS");
  }
}
