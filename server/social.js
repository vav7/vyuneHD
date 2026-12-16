const networks = [
  ["Instagram", "instagram.com", "P2003"],
  ["X", "x.com", "P2002"],
  ["TikTok", "tiktok.com", "P7085"],
  ["Facebook", "facebook.com", "P2013"],
  ["Threads", "threads.net", "P11892"],
];

function profile(host, handle) {
  const name = handle.replace(/^@/, "");
  if (
    !/^[\w.-]+$/.test(name) ||
    /^(\.+|share|sharer.php|profile.php|intent|home|explore|login|reels?|watch|store|shop|merch|events|groups|pages|i|p)$/i.test(
      name,
    )
  )
    return null;
  const prefix = ["threads.net", "tiktok.com"].includes(host) ? "@" : "";
  return "https://" + host + "/" + prefix + name;
}

export function socialLinks(urls) {
  const links = {};
  for (const raw of urls) {
    try {
      let url = new URL(raw, "https://www.youtube.com");
      if (
        /(^|\.)youtube\.com$/.test(url.hostname) &&
        url.pathname === "/redirect"
      )
        url = new URL(url.searchParams.get("q"));
      if (!/^https?:$/.test(url.protocol)) continue;
      const host = url.hostname.replace(/^(www|m|mobile)\./, "");
      const canonical =
        host === "twitter.com"
          ? "x.com"
          : host === "threads.com"
            ? "threads.net"
            : host;
      const network = networks.find((n) => n[1] === canonical);
      const path = url.pathname.match(/^\/([^/]+)\/?$/)?.[1];
      if (
        !network ||
        !path ||
        (["tiktok.com", "threads.net"].includes(canonical) &&
          !path.startsWith("@"))
      )
        continue;
      const link = profile(canonical, path);
      if (link) links[network[0]] ||= link;
    } catch {}
  }
  return links;
}

export async function wikiSocial(name, request = fetch) {
  if (!name) return {};
  const signal = AbortSignal.timeout(3500);
  async function json(url) {
    const res = await request(url, {
      signal,
      headers: { "User-Agent": "VyuneHD/2.0 (artist metadata)" },
    });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }
  try {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      redirects: "1",
      prop: "pageprops|extracts",
      exintro: "1",
      explaintext: "1",
      exsentences: "2",
      titles: [
        name,
        ...["singer", "rapper", "band", "musician", "DJ"].map(
          (role) => name + " (" + role + ")",
        ),
      ].join("|"),
    });
    const { query } = await json(
      "https://en.wikipedia.org/w/api.php?" + params,
    );
    const matches = query.pages.filter(
      (p) =>
        p.pageprops?.wikibase_item &&
        !("disambiguation" in p.pageprops) &&
        /\b(singer|songwriter|rapper|band|musician|composer|record producer|DJ|vocalist|music duo|musical group)\b/i.test(
          p.extract,
        ),
    );
    const page =
      matches.find((p) => p.title.toLowerCase() === name.toLowerCase()) ||
      (matches.length === 1 && matches[0]);
    const id = page?.pageprops.wikibase_item;
    if (!/^Q\d+$/.test(id)) return {};
    const data = await json(
      "https://www.wikidata.org/wiki/Special:EntityData/" + id + ".json",
    );
    const claims = data.entities[id].claims;
    const links = {};
    for (const [label, host, property] of networks) {
      const values = (claims[property] || []).filter(
        (c) => c.rank !== "deprecated" && !c.qualifiers?.P582,
      );
      const raw = (values.find((c) => c.rank === "preferred") || values[0])
        ?.mainsnak?.datavalue?.value;
      const link = typeof raw === "string" && profile(host, raw);
      if (link) links[label] = link;
    }
    return links;
  } catch {
    return {};
  }
}
