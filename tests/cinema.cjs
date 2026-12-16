const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const p = await b.newPage();
    await p.addScriptTag({
      content: require("typescript").transpile(
        require("node:fs")
          .readFileSync("web/src/experience/cinema.ts", "utf8")
          .replace("export function", "function"),
        { target: 7 },
      ),
    });
    const result = await p.evaluate(async () =>
      Promise.all(
        [
          [1920, 0],
          [2400, 0],
          [1920, 12],
          [1920, 48],
        ].map(async ([width, bars]) => {
          const c = document.createElement("canvas");
          c.width = 128;
          c.height = 96;
          const ctx = c.getContext("2d");
          ctx.fillRect(0, 0, 128, 96);
          ctx.fillStyle = "orange";
          ctx.fillRect(0, bars, 128, 96 - 2 * bars);
          c.videoWidth = width;
          c.videoHeight = 1080;
          const stop = fitCinema(c);
          c.dispatchEvent(new Event("playing"));
          await new Promise((resolve) => setTimeout(resolve, 230));
          const out = [
            !!c.dataset.cinema,
            Number(c.style.getPropertyValue("--cinema-y")),
          ];
          stop();
          return out;
        }),
      ),
    );
    assert.deepEqual(
      result.map((x) => x[0]),
      [false, true, true, false],
    );
    assert(result[2][1] > 1.33);
    console.log(result);
  } finally {
    await b.close();
  }
})();
