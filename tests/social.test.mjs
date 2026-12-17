import { expect, test } from "bun:test";
import { socialLinks, wikiSocial } from "../server/social.ts";

test("channel links only accept profile URLs on the five social networks", () => {
  expect(
    socialLinks([
      "https://youtube.com/redirect?q=https%3A%2F%2Fwww.instagram.com%2Fartist%2F",
      "https://twitter.com/artist?s=1",
      "https://www.tiktok.com/@artist",
      "https://www.facebook.com/artist/",
      "https://threads.com/@artist",
      "https://www.youtube.com/channel/UC123",
      "https://open.spotify.com/artist",
      "https://artist.store/merch",
      "https://instagram.com.example.org/artist",
      "https://x.com/intent/tweet",
      "https://facebook.com/shop",
    ]),
  ).toEqual({
    Instagram: "https://instagram.com/artist",
    X: "https://x.com/artist",
    TikTok: "https://tiktok.com/@artist",
    Facebook: "https://facebook.com/artist",
    Threads: "https://threads.net/@artist",
  });
});

test("Wikidata resolves the musician and Wikidata skips deprecated handles", async () => {
  const claim = (value, rank = "normal") => ({
    rank,
    mainsnak: { datavalue: { value } },
  });
  const links = await wikiSocial("Artist", async (url) => {
    if (url.includes("action=wbsearchentities")) return Response.json({search:[
      {id:"Q1",label:"Artist",description:"a painter"},
      {id:"Q2",label:"Artist",description:"a singer"},
    ]});
    if (!url.endsWith("/Q2.json")) throw Error("Unexpected item");
    return Response.json({
      entities: {
        Q2: {
          claims: {
            P2003: [claim("old", "deprecated"), claim("new")],
            P11892: [claim("@threadsuser")],
            P2002: [claim("invalid/name")],
          },
        },
      },
    });
  });
  expect(links).toEqual({
    Instagram: "https://instagram.com/new",
    Threads: "https://threads.net/@threadsuser",
  });
});
