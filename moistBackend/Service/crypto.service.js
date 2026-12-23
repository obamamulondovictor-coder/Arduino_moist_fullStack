const crypto = require("crypto");

const RSA_PRIVATE_KEY = (process.env.RSA_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
const RSA_PUBLIC_KEY = (process.env.RSA_PUBLIC_KEY || "").replace(/\\n/g, "\n").trim();
const RSA_KID = process.env.RSA_KEY_ID || "agrisense-rsa-1";

function hasKeys() {
  return Boolean(RSA_PRIVATE_KEY && RSA_PUBLIC_KEY);
}

function getPublicKeyPem() {
  return RSA_PUBLIC_KEY || null;
}

function signJwt(payload, opts = {}) {
  if (!RSA_PRIVATE_KEY) throw Object.assign(new Error("RSA_PRIVATE_KEY is not configured"), { statusCode: 503 });
  const header = { alg: "RS256", typ: "JWT", kid: RSA_KID };
  const now = Math.floor(Date.now() / 1000);
  const body = {
    iss: "agrisense",
    aud: "agrisense-admin",
    iat: now,
    exp: now + (opts.expiresInSeconds || 30 * 60),
    ...payload,
  };
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const data = `${enc(header)}.${enc(body)}`;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(data), RSA_PRIVATE_KEY).toString("base64url");
  return { token: `${data}.${sig}`, expiresAt: body.exp * 1000 };
}

function verifyJwt(token, opts = {}) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, b, s] = parts;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(b, "base64url").toString("utf8"));
  } catch { return null; }
  if (header.alg !== "RS256") return null;
  const key = RSA_PUBLIC_KEY || RSA_PRIVATE_KEY;
  if (!key) return null;
  try {
    const ok = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${b}`), key, Buffer.from(s, "base64url"));
    if (!ok) return null;
  } catch { return null; }
  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now) return null;
  if (opts.aud && payload.aud !== opts.aud) return null;
  return payload;
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function timingSafeEqualHex(a, b) {
  const aa = Buffer.from(String(a || ""), "hex");
  const bb = Buffer.from(String(b || ""), "hex");
  return aa.length > 0 && aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function verifySignedRequest(req, { maxSkewSeconds = 300 } = {}) {
  // External/M2M signature: X-Signature = base64url(RSA-SHA256(timestamp + "\n" + method + "\n" + path + "\n" + sha256(body)))
  // X-Timestamp = unix seconds; X-Key-Id optional.
  const signature = String(req.headers["x-signature"] || "").trim();
  const timestamp = String(req.headers["x-timestamp"] || "").trim();
  if (!signature || !timestamp) return null;
  if (!RSA_PUBLIC_KEY) return { ok: false, reason: "server_key_missing" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: "bad_timestamp" };
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > maxSkewSeconds) return { ok: false, reason: "replay_or_stale" };
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  const bodyHash = sha256Hex(body.length ? body : "");
  const method = String(req.method || "GET").toUpperCase();
  const path = String(req.originalUrl || req.url || "").split("?")[0];
  const canonical = `${timestamp}\n${method}\n${path}\n${bodyHash}`;
  try {
    const ok = crypto.verify("RSA-SHA256", Buffer.from(canonical), RSA_PUBLIC_KEY, Buffer.from(signature, "base64url"));
    return ok ? { ok: true, timestamp: ts, bodyHash } : { ok: false, reason: "bad_signature" };
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
}

module.exports = {
  RSA_KID,
  hasKeys,
  getPublicKeyPem,
  signJwt,
  verifyJwt,
  sha256Hex,
  timingSafeEqualHex,
  verifySignedRequest,
};
