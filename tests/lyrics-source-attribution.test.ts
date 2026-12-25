import { test,expect } from "bun:test";
import { present } from "../server/lyrics/shape";

test("the returned lyric sheet preserves its actual registry provider",()=>{
  const sheet=present({source:"Fixture Provider",providerId:"fixture-provider",lines:[
    {timestamp:0,endtime:1000,text:[{text:"A made-up test line",part:false,timestamp:0,endtime:1000}],background:false,backgroundText:[],oppositeTurn:false}
  ],estimated:false});
  expect(sheet.source).toBe("Fixture Provider");
  expect(sheet.providerId).toBe("fixture-provider");
});
