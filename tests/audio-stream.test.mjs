import assert from "node:assert/strict";
import { streamMedia } from "../server/proxy.js";

const original = globalThis.fetch;
const url = "https://fixture.googlevideo.com/audio?mime=audio";
const read = (range) =>
  streamMedia(
    {
      req: {
        header: () => range,
        raw: { signal: new AbortController().signal },
      },
      body: (_, status) => new Response(null, { status }),
      header() {},
    },
    url,
    8,
  );
let requests = 0;
try {
  globalThis.fetch = async (_, opts) => {
    requests++;
    assert.equal(opts.headers.Range, "bytes=0-7");
    return new Response("abcdefgh", {
      status: 206,
      headers: {
        "content-length": "8",
        "content-range": "bytes 0-7/8",
        "content-type": "audio/webm",
      },
    });
  };
  assert.equal(await (await read("bytes=0-")).text(), "abcdefgh");
  const seek = await read("bytes=2-4");
  assert.equal(seek.status, 206);
  assert.equal(seek.headers.get("Content-Range"), "bytes 2-4/8");
  assert.equal(await seek.text(), "cde");
  assert.equal((await read("bytes=8-")).status, 416);
  assert.equal(requests, 1);
  console.log("One audio transfer served initial playback and seek");
} finally {
  globalThis.fetch = original;
}
