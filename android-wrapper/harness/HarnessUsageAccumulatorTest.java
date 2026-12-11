package io.github.xbu080675.chatdemo;
import java.util.*;
public final class HarnessUsageAccumulatorTest {
  static void check(boolean v){if(!v)throw new AssertionError();}
  static Map<String,Object> row(long in,long out,long cached){
    Map<String,Object> m=new HashMap<>();m.put("prompt_tokens",in);m.put("completion_tokens",out);
    m.put("total_tokens",in+out);m.put("prompt_tokens_details",Collections.singletonMap("cached_tokens",cached));return m;
  }
  public static void main(String[] args){
    HarnessUsageAccumulator a=new HarnessUsageAccumulator();a.finishRound(row(100,20,70));a.finishRound(row(150,10,100));
    Map<String,Object> r=a.report(2);check(r.get("total_tokens").equals(280L));check(r.get("prompt_cache_miss_tokens").equals(80L));
    check(((Map<?,?>)r.get("prompt_tokens_details")).get("cached_tokens").equals(170L));check(!r.containsKey("completion_tokens_details"));check(a.report(3).isEmpty());
    HarnessUsageAccumulator b=new HarnessUsageAccumulator();b.finishRound(row(10,2,5));b.finishRound(null);check(b.report(2).isEmpty());
    HarnessUsageAccumulator c=new HarnessUsageAccumulator();c.finishRound(row(10,2,5));Map<String,Object> missing=row(20,3,8);missing.remove("prompt_tokens_details");c.finishRound(missing);check(c.report(2).get("total_tokens").equals(35L));check(!c.report(2).containsKey("prompt_tokens_details"));check(!c.report(2).containsKey("prompt_cache_miss_tokens"));
    HarnessUsageAccumulator d=new HarnessUsageAccumulator();Map<String,Object> invalid=row(10,2,0);invalid.put("total_tokens",13);d.finishRound(invalid);check(d.report(1).isEmpty());
    HarnessUsageAccumulator e=new HarnessUsageAccumulator();e.finishRound(row(10,2,15));check(e.report(1).get("total_tokens").equals(12L));check(!e.report(1).containsKey("prompt_tokens_details"));
    System.out.println("HarnessUsageAccumulator: complete multi-round totals, cache accounting, missing and invalid data PASS");
  }
}
