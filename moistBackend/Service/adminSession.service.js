const crypto = require("crypto");
const db = require("../config/db");
const { ensureAuthTables } = require("./auth.service");
const { signJwt, verifyJwt } = require("./crypto.service");
function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

async function issueAdminJwt(user, provider, req) {
  await ensureAuthTables();
  const jti = crypto.randomBytes(18).toString("hex");
  const sid = hashToken(jti);
  const role = String(user.role || "user");
  const payload = {
    sub: user.id,
    email: String(user.email || "").toLowerCase(),
    name: String(user.fullName || "").trim(),
    role,
    provider: String(provider || user.provider || "session").slice(0, 30),
    tv: Number(user.tokenVersion || 0),
    sid,
    jti,
  };
  const { token, expiresAt } = signJwt(payload, { expiresInSeconds: 30 * 24 * 60 * 60 });
  try {
    await db.execute(
      `INSERT INTO user_sessions (token_hash, user_id, provider, user_agent, expires_at)
       VALUES (?, ?, ?, ?, FROM_UNIXTIME(?))`,
      [sid, user.id, payload.provider, String(req?.get?.("user-agent") || "").slice(0, 255) || null, Math.floor(expiresAt / 1000)],
    );
  } catch {
    // session table may not exist in degraded mode; JWT still verifiable by signature+exp
  }
  return token;
}

async function hasActiveSession(sid, userId) {
  if (!sid || !userId) return false;
  try {
    const [rows] = await db.execute(
      `SELECT token_hash FROM user_sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [String(sid), String(userId)],
    );
    return rows.length > 0;
  } catch {
    // If sessions table unavailable, fail closed for admin JWT.
    return false;
  }
}

async function revokeSessionBySid(sid, userId) {
  if (!sid) return false;
  await db.execute(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL`,
    [String(sid), String(userId)],
  );
  return true;
}

function verifyAdminJwt(token) {
  return verifyJwt(token, { aud: "agrisense-admin" });
}

module.exports = { issueAdminJwt, hasActiveSession, revokeSessionBySid, verifyAdminJwt, hashToken };
