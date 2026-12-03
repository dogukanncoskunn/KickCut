import type { Vod } from "./api";

/*
 * Kick's metadata API is called from the webview, not from Rust.
 *
 * This is not a style choice. `kick.com/api/*` sits behind a Cloudflare WAF
 * rule that returns `403 {"error":"Request blocked by security policy."}` to
 * the Rust HTTP client no matter what it sends - verified 2026-09-07 with and
 * without a User-Agent, over HTTP/1.1 and HTTP/2, and on both the rustls and
 * the platform TLS stack, always with the same block reference. curl and Node
 * are answered 200 from the same machine, so the rule keys on the client
 * itself rather than on the request or the address.
 *
 * The fix is to stop pretending to be a browser and simply use the one this
 * app already ships. Kick allows it: the API reflects the caller's origin in
 * `access-control-allow-origin` (with `vary: Origin`), so a plain `fetch` from
 * the webview is a normal cross-origin request that Kick has opted into.
 *
 * `stream.kick.com` - the playlists and the video segments, which is all of
 * the actual traffic - is NOT behind that rule and stays in Rust, where the
 * downloader needs it. See `src-tauri/src/kick.rs`.
 */

const API = "https://kick.com/api";

async function getJson(url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json" } });
  } catch {
    throw new Error("Could not reach Kick. Check your connection and try again.");
  }
  if (res.status === 404) {
    throw new Error("Kick has no record of that - the VOD may have expired or been deleted.");
  }
  if (!res.ok) throw new Error(`Kick answered ${res.status}.`);
  try {
    return await res.json();
  } catch {
    throw new Error("Kick's response could not be read.");
  }
}

/*
 * Every field is read defensively. These endpoints are undocumented, and a
 * payload change should degrade one card rather than fail the whole request.
 */
type Raw = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const obj = (v: unknown): Raw | null => (v && typeof v === "object" ? (v as Raw) : null);

/*
 * Since 2026-12 the VOD data lives on Kick's newer web API, the same one
 * kick.com's own video pages read. The old `kick.com/api/v2/.../videos` list
 * now carries an empty `source`, and `GET /api/v1/video/{uuid}` answers 405.
 * On the web API the list leaves `recording_url` empty too; only the
 * single-video record fills it, so every card costs one extra GET.
 */
const WEB_API = "https://web.kick.com/api/v1";

/** Map one web-API video record to the card the UI renders. */
function toVod(v: Raw, channelHint: string): Vod | null {
  const masterUrl = str(v.recording_url);
  const id = str(v.id);
  if (!masterUrl || !id) return null;

  return {
    uuid: id,
    title: str(v.title) ?? "Untitled broadcast",
    channel: str(obj(v.channel)?.slug) ?? channelHint,
    startedAt: str(v.start_time) ?? "",
    // The web API reports seconds; the rest of the app works in milliseconds.
    durationMs: Math.max(0, Math.round(num(v.duration) * 1000)),
    views: Math.max(0, Math.round(num(v.viewer_count))),
    thumbnail: str(obj(v.thumbnail)?.src),
    masterUrl,
  };
}

/** The web API addresses channels by numeric id; the user knows the slug. */
async function channelId(slug: string): Promise<number> {
  const res = await fetch(`${API}/v2/channels/${encodeURIComponent(slug)}`, {
    headers: { Accept: "application/json" },
  }).catch(() => {
    throw new Error("Could not reach Kick. Check your connection and try again.");
  });
  if (!res.ok && res.status !== 404) throw new Error(`Kick answered ${res.status}.`);
  const id = res.ok ? num(obj(await res.json().catch(() => null))?.id) : 0;
  if (!id) throw new Error(`No channel named "${slug}" was found on Kick.`);
  return id;
}

async function videoRecord(chId: number, videoId: string): Promise<Raw | null> {
  return obj(obj(await getJson(`${WEB_API}/channels/${chId}/videos/${encodeURIComponent(videoId)}`))?.data);
}

/**
 * Past broadcasts for a channel, newest first.
 *
 * This is the most recent broadcasts and nothing older. Anything past that has
 * to come in through `resolveVod`.
 */
export async function channelVods(input: string): Promise<Vod[]> {
  // A pasted channel URL is a natural thing to type into a "channel" box.
  const slug = input.trim().replace(/\/+$/, "").split(/[/\s]/).pop()?.toLowerCase() ?? "";
  if (!slug) throw new Error("Type a channel name first.");

  const chId = await channelId(slug);
  const list = obj(await getJson(`${WEB_API}/channels/${chId}/videos`))?.data;
  if (!Array.isArray(list)) throw new Error(`No channel named "${slug}" was found on Kick.`);

  // One record failing should cost one card, not the whole list.
  const records = await Promise.all(
    list.map((entry) => {
      const id = str(obj(entry)?.id);
      return id ? videoRecord(chId, id).catch(() => null) : null;
    }),
  );
  const vods = records
    .map((r) => (r ? toVod(r, slug) : null))
    .filter((v): v is Vod => v !== null);

  if (vods.length === 0) {
    throw new Error(`"${slug}" has no downloadable past broadcasts right now.`);
  }
  return vods;
}

/**
 * Pull the video UUID out of anything a user might paste - a channel VOD page,
 * a short video link, or the bare id.
 *
 * Scans for the 8-4-4-4-12 shape anywhere in the input rather than matching URL
 * layouts, so a new Kick URL format does not break pasting.
 */
export function extractUuid(input: string): string | null {
  const m = input.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i);
  return m ? m[0].toLowerCase() : null;
}

/** The channel slug in a `kick.com/<channel>/videos/<id>` page address. */
function extractSlug(input: string): string | null {
  const m = input.match(/kick\.com\/([A-Za-z0-9_-]+)\/videos\//i);
  return m ? m[1].toLowerCase() : null;
}

/** Resolve a pasted VOD reference to the same shape a library card carries. */
export async function resolveVod(input: string): Promise<Vod> {
  const uuid = extractUuid(input);
  const slug = extractSlug(input);
  if (!uuid || !slug) {
    throw new Error(
      "That does not look like a Kick VOD link. Paste the full address of the video page (kick.com/channel/videos/...).",
    );
  }

  const raw = await videoRecord(await channelId(slug), uuid);
  if (!raw) throw new Error("Kick has no record of that - the VOD may have expired or been deleted.");

  const vod = toVod(raw, slug);
  if (!vod) throw new Error("That VOD has no playable stream - it may still be processing.");
  return vod;
}
