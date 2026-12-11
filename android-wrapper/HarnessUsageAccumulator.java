package io.github.xbu080675.chatdemo;

import java.util.*;

/** Sum provider-reported complete, cumulative usage snapshots once per actual request.
 * Missing or inconsistent core counts make the overall task usage unknown.
 * Optional cache/reasoning counters are exposed only when present in every round.
 */
final class HarnessUsageAccumulator {
  private static final String[] CORE={"prompt_tokens","completion_tokens"};
  private static final String[] OPTIONAL={"cached_tokens","prompt_cache_miss_tokens","reasoning_tokens"};
  private final Map<String,Long> sums=new HashMap<>();
  private final Set<String> incomplete=new HashSet<>();
  private int rounds;
  private boolean valid=true;
  private static Long count(Object value){
    if(!(value instanceof Number))return null;
    double d=((Number)value).doubleValue();
    if(!Double.isFinite(d)||d<0||d!=Math.floor(d)||d>9007199254740991d)return null;
    return ((Number)value).longValue();
  }
  private static Object nested(Map<String,?> data,String outer,String inner){
    Object v=data.get(outer);return v instanceof Map?((Map<?,?>)v).get(inner):null;
  }
  private void add(String key,Long value){
    if(value==null){incomplete.add(key);return;}
    try{long next=Math.addExact(sums.getOrDefault(key,0L),value);if(next>9007199254740991L)throw new ArithmeticException();sums.put(key,next);}
    catch(ArithmeticException ex){incomplete.add(key);}
  }
  void finishRound(Map<String,?> data){
    rounds++;
    if(data==null){valid=false;return;}
    Long input=count(data.get(CORE[0])),output=count(data.get(CORE[1])),total=count(data.get("total_tokens"));
    if(input==null||output==null||input>9007199254740991L-output||(total!=null&&total!=input+output)){valid=false;return;}
    add(CORE[0],input);add(CORE[1],output);
    Long cached=count(nested(data,"prompt_tokens_details","cached_tokens"));
    Long alternate=count(data.get("prompt_cache_hit_tokens"));
    Long miss=count(data.get("prompt_cache_miss_tokens"));
    if(cached==null)cached=alternate;
    boolean consistent=!(cached!=null&&alternate!=null&&!cached.equals(alternate))
      &&!(cached!=null&&cached>input)&&!(miss!=null&&miss>input)
      &&!(cached!=null&&miss!=null&&cached!=input-miss);
    if(!consistent){cached=null;miss=null;}
    else if(cached!=null&&miss==null)miss=input-cached;
    Long reasoning=count(nested(data,"completion_tokens_details","reasoning_tokens"));
    if(reasoning!=null&&reasoning>output)reasoning=null;
    add(OPTIONAL[0],cached);add(OPTIONAL[1],miss);add(OPTIONAL[2],reasoning);
  }
  Map<String,Object> report(int expectedRounds){
    Map<String,Object> out=new LinkedHashMap<>();
    if(!valid||rounds==0||rounds!=expectedRounds||incomplete.contains(CORE[0])||incomplete.contains(CORE[1]))return out;
    long input=sums.get(CORE[0]),output=sums.get(CORE[1]);if(input>9007199254740991L-output)return out;
    out.put(CORE[0],input);out.put(CORE[1],output);out.put("total_tokens",input+output);
    if(!incomplete.contains(OPTIONAL[0]))out.put("prompt_tokens_details",Collections.singletonMap("cached_tokens",sums.get(OPTIONAL[0])));
    if(!incomplete.contains(OPTIONAL[1]))out.put(OPTIONAL[1],sums.get(OPTIONAL[1]));
    if(!incomplete.contains(OPTIONAL[2]))out.put("completion_tokens_details",Collections.singletonMap("reasoning_tokens",sums.get(OPTIONAL[2])));
    return out;
  }
}
