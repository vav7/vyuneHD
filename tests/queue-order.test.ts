import { expect,test } from "bun:test";
import { reorderQueue,remapIndex } from "../web/src/store/queueOrder";
test("moving the active entry preserves playback identity and updates its index",()=>{
 const result=reorderQueue(["a","b","c","d"],1,null,1,3)!;
 expect(result.queue).toEqual(["a","c","d","b"]);
 expect(result.index).toBe(3);
});
test("moving an earlier or later song crosses the active index without changing the active entry",()=>{
 const a=reorderQueue(["a","b","c","d"],2,3,0,3)!;
 expect(a.queue[a.index]).toBe("c");expect(a.autoStart).toBe(2);
 const b=reorderQueue(["a","b","c","d"],1,3,3,0)!;
 expect(b.queue[b.index]).toBe("b");expect(b.autoStart).toBe(4);
});
test("reject invalid and same-position drops",()=>{
 expect(reorderQueue(["a"],0,null,0,0)).toBeNull();
 expect(reorderQueue(["a"],0,null,0,4)).toBeNull();
 expect(reorderQueue(["a"],0,null,-1,0)).toBeNull();
 expect(remapIndex(1,2,0)).toBe(2);
});

test("duplicate ids move the precise occurrence and keep the playing object",()=>{
 const first={id:"same",title:"first"},second={id:"same",title:"second"},playing={id:"other"};
 const result=reorderQueue([first,playing,second],1,null,2,0)!;
 expect(result.queue[0]).toBe(second);
 expect(result.queue[1]).toBe(first);
 expect(result.queue[result.index]).toBe(playing);
});
