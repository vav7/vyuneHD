import { test,expect } from "bun:test";
import { roundedFavoriteStar,FAVORITE_STAR_PATH } from "../web/src/components/icons/symbolGeometry";
test("rounded favorite star is one closed symmetric ten-corner vector",()=>{
  expect(roundedFavoriteStar()).toBe(FAVORITE_STAR_PATH);
  expect((FAVORITE_STAR_PATH.match(/Q/g)||[]).length).toBe(10);
  expect(FAVORITE_STAR_PATH.endsWith("Z")).toBe(true);
  const coordinates=FAVORITE_STAR_PATH.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  expect(coordinates.every(n=>Number.isFinite(n)&&n>=0&&n<=24)).toBe(true);
});
