/**
 * Anonymous visit counting with GoatCounter (https://www.goatcounter.com): no cookies, no account, no profile.
 *
 * Only fixed words leave the page: this page's name, which kind of place the visitor came from, the screen width,
 * and marks such as "level-03". The page's own address is never sent. Nothing at all is sent from a copy of the
 * game on another host or on your own computer, from an automated browser, or from a browser that opted out at
 * https://karavayki.github.io/#toggle-goatcounter. A blocked or failed count changes nothing in the game.
 */
const COUNTER = "https://karavayki.goatcounter.com/count";
const SITE = "karavayki.github.io";
const MINUTES = [1, 5, 15, 30, 60];

/** [event name, words shown beside it on the dashboard] */
export type Mark = [name: string, title: string];
export interface Look {
  playing: boolean;
  marks?: Mark[];
}

function counting(): boolean {
  if (location.hostname !== SITE || navigator.webdriver || window.top !== window) return false;
  try {
    return localStorage.getItem("skipgc") !== "t"; // GoatCounter's own opt-out mark, shared by every page of the site
  } catch {
    return true; // storage blocked: no opt-out to read
  }
}

/** Where the visitor came from: another site's name (never its full address), one of my own pages, or nowhere. */
function cameFrom(): string {
  if (!document.referrer) return "direct-visit";
  const from = new URL(document.referrer);
  if (from.hostname !== SITE) return `${from.protocol}//${from.host}`;
  const page = from.pathname.split("/")[1];
  return page ? `my-site/${page}` : "my-homepage";
}

function send(path: string, title: string, event: boolean): void {
  try {
    if (!counting()) return;
    const data = new URLSearchParams({ p: path, t: title, r: cameFrom(), s: String(screen.width), rnd: Math.random().toString(36).slice(2, 7) });
    if (event) data.set("e", "true");
    else {
      // links I share can carry a plain label, such as ?ref=linkedin; no other part of the address is read
      const own = new URLSearchParams(location.search);
      const labels = new URLSearchParams();
      for (const key of ["ref", "utm_source", "utm_campaign"]) {
        const label = own.get(key);
        if (label && /^[a-z][a-z_-]{0,29}$/i.test(label)) labels.set(key, label);
      }
      if (String(labels)) data.set("q", `?${labels}`);
    }
    fetch(`${COUNTER}?${data}`, { mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", keepalive: true, priority: "low" }).catch(() => {});
  } catch {
    /* counting must never disturb the game */
  }
}

/** Count one visit to a page, once it is really on screen (not while it waits in a background tab). */
export function countVisit(path: string, title: string): void {
  if (document.visibilityState === "visible") return send(path, title, false);
  const seen = () => {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", seen);
    send(path, title, false);
  };
  document.addEventListener("visibilitychange", seen);
}

/** The marks for every step of `steps` that `value` has reached: reached("level", 5, [2, 5, 10]) gives level-02 and level-05. */
export function reached(what: string, value: number, steps: number[]): Mark[] {
  return steps.filter((n) => value >= n).map((n): Mark => [`${what}-${String(n).padStart(2, "0")}`, `reached ${what} ${n}`]);
}

/**
 * Look at the game twice a second and count, once each per page load: the start of play, the minutes played (only
 * while playing with the page on screen), and any marks the game reports.
 */
export function watchPlay(slug: string, name: string, look: () => Look): void {
  if (!counting()) return;
  const sent = new Set<string>();
  const mark = (event: string, title: string) => {
    if (sent.has(event)) return;
    sent.add(event);
    send(`${slug}/${event}`, `${name}: ${title}`, true);
  };
  let played = 0;
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 2);
    last = now;
    try {
      const { playing, marks = [] } = look();
      if (playing && !document.hidden) {
        mark("start", "started playing");
        played += dt;
        for (const m of MINUTES) if (played >= m * 60) mark(`played-${String(m).padStart(2, "0")}-min`, `played ${m} minute${m > 1 ? "s" : ""}`);
      }
      for (const [event, title] of marks) mark(event, title);
    } catch {
      /* counting must never disturb the game */
    }
  }, 500);
}
