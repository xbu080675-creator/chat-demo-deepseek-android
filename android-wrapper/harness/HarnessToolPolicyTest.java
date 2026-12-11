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
    System.out.println("HarnessToolPolicy: scope, budgets, exact edit preview, repeated result integrity PASS");
  }
}
