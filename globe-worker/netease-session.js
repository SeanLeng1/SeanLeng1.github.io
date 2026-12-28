import { Buffer } from "node:buffer";

const NETEASE = "https://music.163.com";
const RENEWAL_HOSTS = new Set(["music.163.com", "interface.music.163.com", "interface3.music.163.com"]);
const MUSIC_COOKIE = /^[a-zA-Z0-9%._~+/=-]{12,4096}$/;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const seedDigest = (purpose, seed) =>
  crypto.subtle.digest("SHA-256", encoder.encode(`visitor-globe/netease/v1/${purpose}/${seed}`));

// A new Worker secret gets its own KV keys, so a manual re-login takes effect
// immediately and an in-flight Cron job can only update the previous session.
async function sessionKeys(seed) {
  const id = Buffer.from(await seedDigest("id", seed)).toString("hex");
  return { session: `session:${id}`, retry: `retry:${id}` };
}

async function sessionCipher(seed) {
  const key = await seedDigest("encryption", seed);
  return crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function sealCookie(musicU, seed) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sessionCipher(seed), encoder.encode(musicU));
  return { iv: Buffer.from(iv).toString("base64"), ciphertext: Buffer.from(ciphertext).toString("base64") };
}

async function unsealCookie(session, seed) {
  if (!session) return seed;
  const iv = Buffer.from(session.iv, "base64");
  const ciphertext = Buffer.from(session.ciphertext, "base64");
  const value = decoder.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await sessionCipher(seed), ciphertext));
  if (!MUSIC_COOKIE.test(value)) throw new Error("Invalid stored NetEase cookie");
  return value;
}

function requiresLogin(session, attempt) {
  return attempt?.status === "login_required" && attempt.startedAt > (session?.renewedAt ?? 0);
}

export async function readMusicCookie(env) {
  const seed = env.NETEASE_MUSIC_U;
  if (!seed || !env.NETEASE_SESSION) return seed;

  try {
    const keys = await sessionKeys(seed);
    const [session, attempt] = await Promise.all([
      env.NETEASE_SESSION.get(keys.session, "json"),
      env.NETEASE_SESSION.get(keys.retry, "json")
    ]);
    if (requiresLogin(session, attempt)) return undefined;
    return await unsealCookie(session, seed);
  } catch {
    console.warn({ event: "netease_session_read_failed" });
    return seed;
  }
}

async function accountId(musicU) {
  const response = await fetch(`${NETEASE}/api/nuser/account/get`, {
    method: "POST",
    headers: { Cookie: `MUSIC_U=${musicU}`, Referer: `${NETEASE}/`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "",
    redirect: "manual",
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("NetEase account request failed");

  const data = await response.json();
  if (data?.code === 301) return null;
  if (data?.code !== 200 || !("account" in data)) throw new Error("Unexpected NetEase account response");
  if (data.account === null || data.account?.anonimousUser === true) return null;

  const id = data.profile?.userId ?? data.account?.id;
  if (!id) throw new Error("NetEase account identifier missing");
  return String(id);
}

async function requestRenewal(musicU) {
  const { loginRefresh } = await import("hana-music-api/api/login_refresh");
  let issuedCookie;
  try {
    await loginRefresh({}, {
      cookie: `MUSIC_U=${musicU}`,
      timeoutMs: 12000,
      fetcher: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.protocol !== "https:" || !RENEWAL_HOSTS.has(url.host) ||
            !/^\/(?:e?api)\/login\/token\/refresh$/.test(url.pathname)) {
          throw new Error("Unexpected NetEase renewal endpoint");
        }
        const response = await fetch(input, { ...init, redirect: "manual" });
        const cookies = response.headers.getSetCookie?.() ?? response.headers.getAll("Set-Cookie");
        issuedCookie = cookies.find(cookie => /^MUSIC_U=/i.test(cookie))?.match(/^MUSIC_U=([^;]+)/i)?.[1];
        return response;
      }
    });
  } catch (error) {
    if (error?.body?.code === 301) return { loginRequired: true };
    throw new Error("NetEase renewal request failed");
  }
  if (!MUSIC_COOKIE.test(issuedCookie ?? "")) throw new Error("NetEase renewal did not issue a cookie");
  return { musicU: issuedCookie };
}

async function retryLater(store, key, startedAt, status, stage) {
  const nextAttemptAt = Date.now() + (status === "login_required" ? DAY : HOUR);
  const metadata = { status, stage, lastAttemptAt: new Date(startedAt).toISOString(), nextAttemptAt: new Date(nextAttemptAt).toISOString() };
  await store.put(key, JSON.stringify({ status, startedAt, nextAttemptAt }), { metadata, expirationTtl: 2 * DAY / 1000 });
  console.warn({ event: "netease_session_renewal", ...metadata });
}

export async function renewMusicSession(env) {
  const seed = env.NETEASE_MUSIC_U;
  const store = env.NETEASE_SESSION;
  if (!seed || !store) return;

  const keys = await sessionKeys(seed);
  const [session, attempt] = await Promise.all([store.get(keys.session, "json"), store.get(keys.retry, "json")]);
  const startedAt = Date.now();
  if (startedAt < Math.max((session?.renewedAt ?? 0) + 7 * DAY, attempt?.nextAttemptAt ?? 0)) return;

  const previousFailure = requiresLogin(session, attempt) ? "login_required" : "retry";
  let stage = "current_account";
  let sealed;
  try {
    let musicU = await unsealCookie(session, seed);
    let id = await accountId(musicU);
    if (id === null && musicU !== seed) {
      musicU = seed;
      id = await accountId(seed);
    }

    stage = "renewal";
    const renewal = await requestRenewal(musicU);
    if (id === null && renewal.loginRequired) {
      await retryLater(store, keys.retry, startedAt, "login_required", stage);
      return;
    }
    stage = "renewed_account";
    if (!renewal.musicU || id === null || await accountId(renewal.musicU) !== id) {
      throw new Error("Could not verify the renewed NetEase account");
    }
    sealed = await sealCookie(renewal.musicU, seed);
  } catch {
    await retryLater(store, keys.retry, startedAt, previousFailure, stage);
    return;
  }

  const renewedAt = Date.now();
  const metadata = { status: "renewed", renewedAt: new Date(renewedAt).toISOString() };
  await store.put(keys.session, JSON.stringify({ ...sealed, renewedAt }), { metadata, expirationTtl: 90 * DAY / 1000 });
  console.info({ event: "netease_session_renewal", ...metadata });
}
