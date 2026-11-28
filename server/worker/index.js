// NetParty sync server on Cloudflare Workers. All WebSocket connections go to one
// Durable Object ("hub"), which runs the same room logic as the Node server.
import { createHub, iceProvider, joinPage, joinPageHeaders, versionInfo } from "../core.js";
import { createStats, statsResponse, isStatsPath } from "../stats.js";
import { parseGifRequest, gifSearch, corsHeaders, makeLimiter, GIF_CACHE_SECONDS } from "../gifs.js";
import extensionZip from "./public/netparty-extension.zip";
// 2.4: the version of the extension this deploy serves (and its "What's new"), for the update reminder
import extManifest from "../../extension/manifest.json";
import extWhatsNew from "../../extension/whats-new.json";
// landing site (copied from the Hark-built page) bundled into the Worker
import siteIndex from "./site/index.html";
import sitePrivacy from "./site/privacy.html";
import siteSupported from "./site/supported-sites.html";
import siteInstall from "./site/install.html";
import siteCss from "./site/hark.css";
import siteHeroCss from "./site/hark-hero.css";
import siteJs from "./site/hark.js.txt";
import imgSpace from "./site/still-space.webp";
import imgNeon from "./site/still-neon.webp";
import imgJio from "./site/jiohotstar-star.webp";
import svgNetflix from "./site/netflix.svg";
import svgYoutube from "./site/youtube.svg";
import svgPrime from "./site/primevideo.svg";
import svgHbo from "./site/hbo.svg";
import svgCrunchyroll from "./site/crunchyroll.svg";
import imgSonyliv from "./site/sonyliv.webp";
import svgDisneyplus from "./site/disneyplus.svg";
import svgHulu from "./site/hulu.svg";
import svgParamountplus from "./site/paramountplus.svg";
import svgStarz from "./site/starz.svg";
import svgTubi from "./site/tubi.svg";
import svgTwitch from "./site/twitch.svg";
import svgKick from "./site/kick.svg";
import svgRumble from "./site/rumble.svg";
import avFox from "./site/av-fox.webp";
import avPanda from "./site/av-panda.webp";
import avRobot from "./site/av-robot.webp";
import avUnicorn from "./site/av-unicorn.webp";
import imgOg from "./site/og.jpg";
import imgIcon512 from "./site/icon-512.png";
import imgFavicon48 from "./site/favicon-48.png";
import imgFavicon96 from "./site/favicon-96.png";
import imgFavicon192 from "./site/favicon-192.png";
import svgFavicon from "./site/favicon.svg";
import imgOgSquare from "./site/og-square.jpg";
import imgAppleTouch from "./site/apple-touch-icon.png";
import fontInter from "./site/inter-latin.woff2";
import fontMono from "./site/jbmono-latin.woff2";
import fontsLicense from "./site/fonts-license.txt";

const HTML = "text/html; charset=utf-8";
// link-preview (Open Graph / Twitter) image tags, injected so a recopy of the Hark build keeps them
const OG_TAGS = `<meta property="og:image" content="https://netparty.tech/og.jpg" />
<meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="NetParty: watch together, in sync on Netflix, Prime Video, YouTube, Disney+, Hulu, HBO Max, Paramount+, Crunchyroll, SonyLIV, JioHotstar, Twitch, Kick and other video sites" />
<meta name="twitter:card" content="summary_large_image" /><meta name="twitter:image" content="https://netparty.tech/og.jpg" />
`;
const withOg = (html) => (/og:image/.test(html) ? html : html.replace(/<\/head>/i, OG_TAGS + "</head>"));

// SEO layer, applied at load so a recopy of the page keeps it: crisp SERP title and
// description, canonical, robots, icons, alt text, and JSON-LD built from the visible FAQ.
const SEO_TITLE = "NetParty: Free Watch Party Extension for Netflix, YouTube & More";
const SEO_DESC = "Free open-source watch party extension for Netflix, YouTube, Disney+, Prime Video, Hulu, Twitch & more. Sync playback with encrypted chat & voice. No sign-up.";
const STORE_URLS = {
  firefox: "https://addons.mozilla.org/en-US/firefox/addon/netparty/",
  edge: "https://microsoftedge.microsoft.com/addons/detail/netparty/cbbgchcialmecjommdohdfmolliinjki",
  github: "https://github.com/velvetthunder15/netparty",
};
const SITE_LASTMOD = "2026-11-28";
const INDEXNOW_KEY = "9f4c2e8a7b1d4c6f8a3e5b2d7c9a1f4e";
const stripTags = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const ICON_LINKS = `<link rel="icon" href="/favicon.ico" sizes="48x48" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png" />
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
`;
const ORG_NODE = {
  "@type": "Organization",
  "@id": "https://netparty.tech/#org",
  name: "NetParty",
  url: "https://netparty.tech/",
  logo: { "@type": "ImageObject", url: "https://netparty.tech/icon-512.png", width: 512, height: 512 },
  email: "support@netparty.tech",
  sameAs: [STORE_URLS.github, STORE_URLS.firefox, STORE_URLS.edge],
};
const APP_NODE = {
  "@type": "SoftwareApplication",
  "@id": "https://netparty.tech/#app",
  name: "NetParty",
  url: "https://netparty.tech/",
  description: SEO_DESC,
  softwareVersion: extManifest.version,
  applicationCategory: "BrowserApplication",
  operatingSystem: "Windows, macOS, Linux, ChromeOS",
  browserRequirements: "Google Chrome, Brave, Mozilla Firefox, or Microsoft Edge on desktop",
  isAccessibleForFree: true,
  image: ["https://netparty.tech/og.jpg", "https://netparty.tech/og-square.jpg"],
  screenshot: "https://netparty.tech/og.jpg",
  publisher: { "@id": "https://netparty.tech/#org" },
  downloadUrl: "https://netparty.tech/install",
  installUrl: [STORE_URLS.firefox, STORE_URLS.edge, "https://netparty.tech/install"],
  sameAs: [STORE_URLS.github, STORE_URLS.firefox, STORE_URLS.edge],
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  featureList: [
    "Synced play, pause and seek on Netflix, Prime Video, YouTube, Disney+, Hulu, HBO Max, Paramount+, Crunchyroll, SonyLIV, JioHotstar, STARZ and Tubi",
    "Synced live streams on YouTube Live, Twitch, Kick and Rumble",
    "Sync HTML5 videos on most other sites via Sync this tab",
    "Buffer-aware sync that waits when someone loads or drops",
    "End-to-end encrypted group chat with replies, reactions, mentions, spoilers, pins and GIFs",
    "Peer-to-peer encrypted voice and video chat with per-person volume and TURN relay",
    "Host controls: lock party, host-only playback, promote host, remove member",
    "On-device party recap image and one-tap invite sharing",
  ],
  license: "https://opensource.org/licenses/MIT",
};

function withSeo(html) {
  const faq = [...html.matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/gi)]
    .map((m) => ({ "@type": "Question", name: stripTags(m[1]), acceptedAnswer: { "@type": "Answer", text: stripTags(m[2]) } }));
  const graph = [
    { "@type": "WebSite", "@id": "https://netparty.tech/#website", url: "https://netparty.tech/", name: "NetParty", alternateName: ["NetParty Watch Party", "NetParty extension"], description: SEO_DESC, inLanguage: "en", publisher: { "@id": "https://netparty.tech/#org" } },
    { "@type": "WebPage", "@id": "https://netparty.tech/#webpage", url: "https://netparty.tech/", name: SEO_TITLE, description: SEO_DESC, inLanguage: "en", dateModified: SITE_LASTMOD, isPartOf: { "@id": "https://netparty.tech/#website" }, about: { "@id": "https://netparty.tech/#app" },
      primaryImageOfPage: { "@type": "ImageObject", url: "https://netparty.tech/og.jpg", width: 1200, height: 630 } },
    ORG_NODE,
    APP_NODE,
  ];
  if (faq.length) graph.push({ "@type": "FAQPage", mainEntity: faq });
  const ld = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  const head = `<link rel="canonical" href="https://netparty.tech/" />
<meta name="robots" content="index, follow, max-image-preview:large" />
<meta property="og:site_name" content="NetParty" /><meta property="og:locale" content="en_US" />
<meta name="twitter:title" content="${SEO_TITLE}" /><meta name="twitter:description" content="${SEO_DESC}" />
<meta name="application-name" content="NetParty" /><meta name="apple-mobile-web-app-title" content="NetParty" />
${ICON_LINKS}<script type="application/ld+json">${ld}</script>
`;
  return html
    .replace(/<link rel="icon"[^>]*>\s*/gi, "")
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${SEO_TITLE}</title>`)
    .replace(/<meta name="description"[^>]*>/i, `<meta name="description" content="${SEO_DESC}" />`)
    .replace(/<meta property="og:title"[^>]*>/i, `<meta property="og:title" content="${SEO_TITLE}" />`)
    .replace(/<meta property="og:description"[^>]*>/i, `<meta property="og:description" content="${SEO_DESC}" />`)
    .replace('<img src="netflix.svg" width="22" height="22" alt=""', '<img src="netflix.svg" width="22" height="22" alt="Netflix"')
    .replace('<img src="jiohotstar-star.webp" width="64" height="64" alt=""', '<img src="jiohotstar-star.webp" width="64" height="64" alt="JioHotstar"')
    .replace('<img src="youtube.svg" width="22" height="22" alt=""', '<img src="youtube.svg" width="22" height="22" alt="YouTube"')
    .replace('<img src="primevideo.svg" width="27" height="22" alt=""', '<img src="primevideo.svg" width="27" height="22" alt="Prime Video"')
    .replace('<img src="hbo.svg" width="22" height="22" alt=""', '<img src="hbo.svg" width="22" height="22" alt="HBO Max"')
    .replace('<img src="crunchyroll.svg" width="22" height="22" alt=""', '<img src="crunchyroll.svg" width="22" height="22" alt="Crunchyroll"')
    .replace('<img src="sonyliv.webp" width="22" height="22" alt=""', '<img src="sonyliv.webp" width="22" height="22" alt="SonyLIV"')
    .replace('<img src="disneyplus.svg" width="22" height="22" alt=""', '<img src="disneyplus.svg" width="22" height="22" alt="Disney+"')
    .replace('<img src="hulu.svg" width="22" height="22" alt=""', '<img src="hulu.svg" width="22" height="22" alt="Hulu"')
    .replace('<img src="paramountplus.svg" width="22" height="22" alt=""', '<img src="paramountplus.svg" width="22" height="22" alt="Paramount+"')
    .replace('<img src="starz.svg" width="22" height="22" alt=""', '<img src="starz.svg" width="22" height="22" alt="STARZ"')
    .replace('<img src="tubi.svg" width="22" height="22" alt=""', '<img src="tubi.svg" width="22" height="22" alt="Tubi"')
    .replace('<img src="youtube.svg" width="22" height="22" alt=""', '<img src="youtube.svg" width="22" height="22" alt="YouTube Live"')
    .replace('<img src="twitch.svg" width="22" height="22" alt=""', '<img src="twitch.svg" width="22" height="22" alt="Twitch"')
    .replace('<img src="kick.svg" width="22" height="22" alt=""', '<img src="kick.svg" width="22" height="22" alt="Kick"')
    .replace('<img src="rumble.svg" width="22" height="22" alt=""', '<img src="rumble.svg" width="22" height="22" alt="Rumble"')
    .replace('<img src="still-neon.webp" width="800" height="447" loading="lazy" decoding="async" alt=""', '<img src="still-neon.webp" width="800" height="447" loading="lazy" decoding="async" alt="Friends chatting beside a synced video in NetParty"')
    .replace(/<\/head>/i, head + "</head>");
}

function withSubpageSeo(html, { path, title, desc, crumb, extraGraph = [] }) {
  const url = "https://netparty.tech" + path;
  const graph = [
    { "@type": "WebPage", "@id": url + "#webpage", url, name: title, description: desc, inLanguage: "en", dateModified: SITE_LASTMOD, isPartOf: { "@id": "https://netparty.tech/#website" } },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://netparty.tech/" },
        { "@type": "ListItem", position: 2, name: crumb, item: url },
      ],
    },
    ...extraGraph,
  ];
  const ld = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  const head = `<link rel="canonical" href="${url}" />
<meta name="robots" content="index, follow, max-image-preview:large" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${desc}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${url}" />
<meta property="og:site_name" content="NetParty" /><meta property="og:locale" content="en_US" />
<meta property="og:image" content="https://netparty.tech/og.jpg" />
<meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${title}" /><meta name="twitter:description" content="${desc}" />
<meta name="twitter:image" content="https://netparty.tech/og.jpg" />
<link rel="manifest" href="/manifest.webmanifest" />
${ICON_LINKS}<script type="application/ld+json">${ld}</script>
`;
  return html
    .replace(/<link rel="icon"[^>]*>\s*/gi, "")
    .replace(/<meta name="description"[^>]*>/i, `<meta name="description" content="${desc}" />`)
    .replace(/<\/head>/i, head + "</head>");
}

const withPrivacySeo = (html) => withSubpageSeo(html, {
  path: "/privacy",
  title: "Privacy Policy · NetParty",
  desc: "How NetParty protects your watch parties with end-to-end encrypted chat, zero accounts, no ads or tracking, and short-lived server state.",
  crumb: "Privacy Policy",
});

const withSupportedSeo = (html) => withSubpageSeo(html, {
  path: "/supported-sites",
  title: "Supported Streaming Sites & Live Streams — NetParty",
  desc: "All 15+ streaming and live stream sites supported by NetParty: Netflix, YouTube, Disney+, Prime Video, Hulu, HBO Max, Crunchyroll, Twitch, Kick & more.",
  crumb: "Supported sites",
  extraGraph: [{
    "@type": "ItemList",
    name: "Streaming services and live stream sites supported by NetParty",
    itemListElement: ["Netflix", "YouTube", "Prime Video", "Disney+", "Hulu", "HBO Max", "Paramount+", "Crunchyroll", "JioHotstar", "SonyLIV", "STARZ", "Tubi", "YouTube Live", "Twitch", "Kick", "Rumble"]
      .map((name, i) => ({ "@type": "ListItem", position: i + 1, name })),
  }],
});

const withInstallSeo = (html) => withSubpageSeo(html, {
  path: "/install",
  title: "Install NetParty for Chrome, Brave, Firefox & Edge",
  desc: "Download NetParty free for Chrome & Brave (beta) or install in one click from Firefox Add-ons and Microsoft Edge Add-ons. No account or sign-up required.",
  crumb: "Install",
  extraGraph: [
    APP_NODE,
    {
      "@type": "HowTo",
      name: "How to install NetParty beta on Chrome or Brave",
      totalTime: "PT1M",
      step: [
        { "@type": "HowToStep", position: 1, name: "Download and unzip", text: "Download netparty-extension.zip from netparty.tech and unzip it to a folder." },
        { "@type": "HowToStep", position: 2, name: "Open Extensions", text: "Open chrome://extensions (or brave://extensions) in your browser." },
        { "@type": "HowToStep", position: 3, name: "Enable Developer mode", text: "Turn on Developer mode in the top-right corner." },
        { "@type": "HowToStep", position: 4, name: "Load unpacked", text: "Click Load unpacked and select the unzipped NetParty folder." },
      ],
    },
  ],
});

const MANIFEST = JSON.stringify({
  name: "NetParty",
  short_name: "NetParty",
  description: SEO_DESC,
  start_url: "/",
  display: "browser",
  background_color: "#0B0A10",
  theme_color: "#0B0A10",
  icons: [
    { src: "/favicon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
  ],
}, null, 2);

const ROBOTS = "User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /download/\nDisallow: /live/\nDisallow: /health\n\nSitemap: https://netparty.tech/sitemap.xml\n";
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://netparty.tech/</loc><lastmod>${SITE_LASTMOD}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>
<url><loc>https://netparty.tech/supported-sites</loc><lastmod>${SITE_LASTMOD}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>
<url><loc>https://netparty.tech/install</loc><lastmod>${SITE_LASTMOD}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>
<url><loc>https://netparty.tech/privacy</loc><lastmod>${SITE_LASTMOD}</lastmod><changefreq>monthly</changefreq><priority>0.3</priority></url>
</urlset>
`;
const siteIndexOg = withSeo(withOg(siteIndex));
const MAINTAIN_MS = 15 * 60 * 1000;
const SITE = {
  "/": [siteIndexOg, HTML],
  "/supported-sites": [withSupportedSeo(siteSupported), HTML],
  "/install": [withInstallSeo(siteInstall), HTML],
  "/privacy": [withPrivacySeo(sitePrivacy), HTML],
  "/manifest.webmanifest": [MANIFEST, "application/manifest+json; charset=utf-8"],
  ["/" + INDEXNOW_KEY + ".txt"]: [INDEXNOW_KEY + "\n", "text/plain; charset=utf-8"],
  "/robots.txt": [ROBOTS, "text/plain; charset=utf-8"],
  "/sitemap.xml": [SITEMAP, "application/xml; charset=utf-8"],
  "/icon-512.png": [imgIcon512, "image/png"],
  "/favicon-48.png": [imgFavicon48, "image/png"],
  "/favicon.ico": [imgFavicon48, "image/png"],
  "/favicon-96.png": [imgFavicon96, "image/png"],
  "/favicon-192.png": [imgFavicon192, "image/png"],
  "/favicon.svg": [svgFavicon, "image/svg+xml"],
  "/og-square.jpg": [imgOgSquare, "image/jpeg"],
  "/apple-touch-icon.png": [imgAppleTouch, "image/png"],
  "/hark.css": [siteCss, "text/css; charset=utf-8"],
  "/hark-hero.css": [siteHeroCss, "text/css; charset=utf-8"],
  "/hark.js": [siteJs, "text/javascript; charset=utf-8"],
  "/still-space.webp": [imgSpace, "image/webp"],
  "/still-neon.webp": [imgNeon, "image/webp"],
  "/jiohotstar-star.webp": [imgJio, "image/webp"],
  "/netflix.svg": [svgNetflix, "image/svg+xml"],
  "/youtube.svg": [svgYoutube, "image/svg+xml"],
  "/primevideo.svg": [svgPrime, "image/svg+xml"],
  "/hbo.svg": [svgHbo, "image/svg+xml"],
  "/sonyliv.webp": [imgSonyliv, "image/webp"],
  "/crunchyroll.svg": [svgCrunchyroll, "image/svg+xml"],
  "/disneyplus.svg": [svgDisneyplus, "image/svg+xml"],
  "/hulu.svg": [svgHulu, "image/svg+xml"],
  "/paramountplus.svg": [svgParamountplus, "image/svg+xml"],
  "/starz.svg": [svgStarz, "image/svg+xml"],
  "/tubi.svg": [svgTubi, "image/svg+xml"],
  "/twitch.svg": [svgTwitch, "image/svg+xml"],
  "/kick.svg": [svgKick, "image/svg+xml"],
  "/rumble.svg": [svgRumble, "image/svg+xml"],
  "/av-fox.webp": [avFox, "image/webp"],
  "/av-panda.webp": [avPanda, "image/webp"],
  "/av-robot.webp": [avRobot, "image/webp"],
  "/av-unicorn.webp": [avUnicorn, "image/webp"],
  "/og.jpg": [imgOg, "image/jpeg"],
  "/inter-latin.woff2": [fontInter, "font/woff2"],
  "/jbmono-latin.woff2": [fontMono, "font/woff2"],
  "/fonts-license.txt": [fontsLicense, "text/plain; charset=utf-8"],
};

// Security headers for the landing site. Inline <script> blocks are allowed only by
// their SHA-256 hash, so the CSP follows the page automatically after a recopy.
const BASE_SECURITY = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "cross-origin-opener-policy": "same-origin",
};
const siteCsp = new Map();
async function cspFor(html) {
  if (siteCsp.has(html)) return siteCsp.get(html);
  const hashes = new Set();
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["']application\/ld\+json["'])[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const text of [m[1], m[1].replace(/\r\n/g, "\n")]) {
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
      let bin = "";
      for (const b of d) bin += String.fromCharCode(b);
      hashes.add(`'sha256-${btoa(bin)}'`);
    }
  }
  const csp = [
    "default-src 'none'",
    `script-src 'self' ${Array.from(hashes).join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
  siteCsp.set(html, csp);
  return csp;
}
function withSecurity(res, extra = {}) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...BASE_SECURITY, ...extra })) if (!h.has(k)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h, webSocket: res.webSocket });
}

// invite page browser line: point Edge users at the store listing (Firefox and Edge are on their stores; Opera not yet)
export class PartyHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // parties are mirrored to Durable Object storage so a restart (deploys, Cloudflare
    // moving the object) doesn't lose them; clients reconnect and rejoin on their own
    // (only encrypted chat, profiles and key checks are stored; see core.js). An alarm every
    // 15 minutes deletes parties that have been idle for nearly 6 hours.
    const kv = state.storage;
    this.kv = kv;
    this.ice = iceProvider(env);
    // anonymous daily totals (see stats.js): no IPs, names, chat, room codes or video ids are kept
    this.stats = createStats({ storage: kv, onTemp: (at) => this.ensureAlarm(at).catch(() => {}) });
    this.hub = createHub({
      iceServers: this.ice,
      events: { partyStarted: (v, n) => this.stats.partyStarted(v, n), joined: (n) => this.stats.joined(n) },
      store: {
        get: (id) => kv.get("room:" + id),
        put: async (id, obj) => {
          await kv.put("room:" + id, obj);
          await this.ensureAlarm();
        },
        del: (id) => kv.delete("room:" + id),
        list: async () => [...(await kv.list({ prefix: "room:" }))].map(([k, v]) => [k.slice(5), v]),
      },
    });
    this.ensureAlarm().catch(() => {});
  }

  // one alarm does both jobs: party upkeep every 15 minutes while parties exist, and closing the
  // stats day (deleting its salt and hashes) just after midnight IST. It is set to the earlier one.
  async ensureAlarm(at = null) {
    const want = at ?? Date.now() + MAINTAIN_MS;
    if (at == null && this.alarmSet) return;
    if (at == null) this.alarmSet = true;
    const cur = await this.kv.getAlarm();
    if (cur == null || cur > want) await this.kv.setAlarm(want);
  }

  async alarm() {
    this.alarmSet = false;
    await this.hub.maintain();
    let statsDue = null;
    try {
      statsDue = await this.stats.maintain();
    } catch {}
    const left = await this.kv.list({ prefix: "room:", limit: 1 });
    if (left.size || this.hub.rooms.size) await this.ensureAlarm();
    if (statsDue != null) await this.ensureAlarm(statsDue + 5000);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const j = url.pathname.match(/^\/j\/([a-z0-9]{4,16})\/?$/i);
    if (j) {
      const room = await this.hub.findRoom(j[1]);
      return new Response(joinPage(room, j[1], { hasDownload: true }), {
        status: room ? 200 : 404,
        headers: await joinPageHeaders(),
      });
    }
    const live = url.pathname.match(/^\/live\/([a-z0-9]{4,16})$/i);
    if (live) {
      const room = await this.hub.findRoom(live[1]);
      return new Response(null, { status: room ? 204 : 404 });
    }
    if (isStatsPath(url.pathname) && request.headers.get("Upgrade") !== "websocket") {
      let partiesActive = 0;
      for (const r of this.hub.rooms.values()) if (r.members.size) partiesActive++;
      return statsResponse(request, this.env, this.stats, () => ({ roomsOpen: this.hub.rooms.size, partiesActive }));
    }
    if (url.pathname === "/health")
      return Response.json({ ok: true, rooms: this.hub.rooms.size, relay: this.ice.status.relay });
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Not found.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } });

    const [clientSide, serverSide] = Object.values(new WebSocketPair());
    serverSide.accept();
    const conn = this.hub.connect((s) => serverSide.send(s));
    const seen = this.stats.connect(request.headers.get("CF-Connecting-IP"), request.headers.get("User-Agent"));
    serverSide.addEventListener("message", (e) => conn.message(e.data));
    let closed = false;
    const done = () => {
      if (closed) return;
      closed = true;
      seen.close();
      conn.close();
      this.hub.sweep();
    };
    serverSide.addEventListener("close", done);
    serverSide.addEventListener("error", done);
    return new Response(null, { status: 101, webSocket: clientSide });
  }
}

// ---- GIF search proxy (KLIPY). Needs the Worker secret KLIPY_KEY; without it the
// endpoints answer 503 {error:"gifs_unavailable"} and the extension hides GIFs.
const gifLimit = makeLimiter({ max: 60, windowMs: 60_000 });
async function gifs(request, env, ctx, url) {
  const cors = corsHeaders(request.headers.get("Origin"));
  const json = (status, body, extra = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...cors, ...extra } });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return json(405, { error: "method_not_allowed" });
  const parsed = parseGifRequest(url);
  if (parsed.error) return json(parsed.status, { error: parsed.error });
  if (!env.KLIPY_KEY) return json(503, { error: "gifs_unavailable" }, { "cache-control": "no-store" });
  const country = /^[A-Z]{2}$/.test(request.cf?.country || "") ? request.cf.country : "";
  // edge cache, keyed on the normalized query (never on the key or the caller)
  const ck = new Request(`${url.origin}/__gif-cache/${parsed.kind}?q=${encodeURIComponent(parsed.q)}&pos=${encodeURIComponent(parsed.pos)}&c=${country}`);
  const cache = caches.default;
  const hit = await cache.match(ck);
  if (hit) return json(200, await hit.json(), { "cache-control": `public, max-age=${GIF_CACHE_SECONDS}`, "x-cache": "HIT" });
  const ip = request.headers.get("CF-Connecting-IP") || "?";
  if (!gifLimit(ip)) return json(429, { error: "rate_limited" }, { "retry-after": "60" });
  const out = await gifSearch(parsed, { key: env.KLIPY_KEY, base: env.KLIPY_BASE, country });
  if (out.status === 200)
    ctx.waitUntil(cache.put(ck, new Response(JSON.stringify(out.body), { headers: { "content-type": "application/json", "cache-control": `public, max-age=${GIF_CACHE_SECONDS}` } })));
  return json(out.status, out.body, { "cache-control": out.status === 200 ? `public, max-age=${GIF_CACHE_SECONDS}` : "no-store" });
}

export default {
  async fetch(request, env, ctx) {
    const stub = env.HUB.get(env.HUB.idFromName("global"));
    const url = new URL(request.url);
    if (url.hostname === "www.netparty.tech")
      return Response.redirect("https://netparty.tech" + url.pathname + url.search, 301);
    const isWs = request.headers.get("Upgrade") === "websocket";
    // one canonical origin: plain http goes to https in a single hop
    if (!isWs && url.protocol === "http:" && /(^|\.)netparty\.tech$/.test(url.hostname))
      return Response.redirect("https://netparty.tech" + url.pathname + url.search, 301);
    // old image names (pre-WebP) point at the new files
    const OLD_IMG = { "/still-space.jpg": "/still-space.webp", "/still-neon.jpg": "/still-neon.webp", "/jiohotstar-star.png": "/jiohotstar-star.webp" };
    if (!isWs && OLD_IMG[url.pathname]) return Response.redirect("https://netparty.tech" + OLD_IMG[url.pathname], 301);
    if (!isWs && url.pathname.startsWith("/api/gifs/")) return gifs(request, env, ctx, url);
    if (!isWs && url.pathname === "/api/version") {
      const [status, headers, body] = versionInfo(extManifest, extWhatsNew, request.method);
      return new Response(body, { status, headers });
    }
    const CANON_REDIRECT = {
      "/index.html": "/",
      "/privacy.html": "/privacy",
      "/privacy/": "/privacy",
      "/supported-sites.html": "/supported-sites",
      "/supported-sites/": "/supported-sites",
      "/install.html": "/install",
      "/install/": "/install",
    };
    if (!isWs && CANON_REDIRECT[url.pathname])
      return Response.redirect("https://netparty.tech" + CANON_REDIRECT[url.pathname] + url.search, 301);
    if (!isWs && (request.method === "GET" || request.method === "HEAD")) {
      const page = SITE[url.pathname];
      if (page) {
        const headers = { "content-type": page[1], "cache-control": page[1] === HTML ? "public, max-age=300" : page[1] === "font/woff2" ? "public, max-age=31536000, immutable" : "public, max-age=86400" };
        if (page[1] === HTML) headers["content-security-policy"] = await cspFor(page[0]);
        if (page[1] === "image/svg+xml") headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'";
        return withSecurity(new Response(request.method === "HEAD" ? null : page[0], { headers }));
      }
      if (url.pathname === "/download/netparty-extension.zip")
        return withSecurity(new Response(extensionZip, {
          headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="netparty-extension.zip"', "cache-control": "public, max-age=300" },
        }));
    }
    // invite pages also offer the zip from a live party's invite page
    const dl = url.pathname.match(/^\/j\/([a-z0-9]{4,16})\/netparty\.zip$/i);
    if (dl) {
      const live = await stub.fetch(new Request(`${url.origin}/live/${dl[1]}`));
      if (live.status !== 204) return new Response("Not available.\n", { status: 404 });
      return new Response(extensionZip, {
        headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="netparty.zip"', "cache-control": "no-store" },
      });
    }
    return stub.fetch(request);
  },
};
