import assert from "node:assert/strict";
import { streamMedia, warmOpening } from "../server/proxy.ts";

const original = globalThis.fetch;
const url = "https://fixture.googlevideo.com/audio?mime=audio";
const read = (range, source = url, size = 8) =>
  streamMedia(
    {
      req: {
        header: () => range,
        raw: { signal: new AbortController().signal },
      },
      body: (_, status) => new Response(null, { status }),
      header() {},
    },
    source,
    size,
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
  const warmed = url + "&track=2";
  await warmOpening({ url: warmed }, async () => new Response("abc", {
    status: 206, headers: { "Content-Range": "bytes 0-2/8", "Content-Type": "audio/webm" },
  }));
  globalThis.fetch = async (_, opts) => {
    requests++;
    assert.equal(opts.headers.Range, "bytes=3-7");
    return new Response("defgh", {
      status: 206, headers: { "content-length": "5", "content-range": "bytes 3-7/8" },
    });
  };
  assert.equal(await (await read("bytes=3-", warmed)).text(), "defgh");
  assert.equal(await (await read("bytes=1-5", warmed)).text(), "bcdef");
  assert.equal(requests, 2);
  const shortPlay = url + "&track=3";
  globalThis.fetch = async () => {
    requests++;
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(65536).fill(7)); },
    }), { status: 206, headers: { "Content-Range": "bytes 0-99999/100000" } });
  };
  const reader = (await read("bytes=0-", shortPlay, 100000)).body.getReader();
  assert.equal((await reader.read()).value.byteLength, 65536);
  await reader.cancel();
  const replay = await read("bytes=0-1", shortPlay, 100000);
  assert.deepEqual([...new Uint8Array(await replay.arrayBuffer())], [7, 7]);
  assert.equal(requests, 3);
  console.log("Complete, prewarmed and cancelled audio replayed from RAM");
} finally {
  globalThis.fetch = original;
}
