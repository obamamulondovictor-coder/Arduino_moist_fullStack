const crypto = require("crypto");

const AUTH_SECRET = process.env.AUTH_SECRET || process.env.SESSION_SECRET || "agrisense-local-dev-auth-secret";
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getAdminEmails() {
  const raw = process.env.ADMIN_EMAILS || "obamamulondovictor@gmail.com,obamamulondo6@gmail.com";
  return new Set(
    raw.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean),
  );
}

function isAdminEmail(email) {
  return getAdminEmails().has(String(email || "").trim().toLowerCase());
}

function deriveUserId(email) {
  return (
    "usr_" +
    crypto
      .createHash("sha256")
      .update(String(email || "").trim().toLowerCase())
      .digest("hex")
      .slice(0, 12)
  );
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function issueSessionToken(user) {
  const email = String(user?.email || "").trim().toLowerCase();
  return sign({
    id: user?.id || deriveUserId(email),
    email,
    name: String(user?.fullName || "").trim(),
    provider: String(user?.provider || "session").slice(0, 30),
    role: String(user?.role || (isAdminEmail(email) ? "admin" : "user")).slice(0, 20),
    tv: Number(user?.tokenVersion || 0),
    exp: Date.now() + TOKEN_TTL_MS,
  });
}

function signState(payload) {
  return sign({ ...payload, exp: Date.now() + 10 * 60 * 1000 });
}

function verifyState(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(body)
    .digest("base64url");
  const provided = Buffer.from(sig);
  const wanted = Buffer.from(expected);
  if (provided.length !== wanted.length || !crypto.timingSafeEqual(provided, wanted)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Date.now() || !payload.nonce) return null;
    return payload;
  } catch {
    return null;
  }
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(body)
    .digest("base64url");
  const provided = Buffer.from(sig);
  const wanted = Buffer.from(expected);
  if (provided.length !== wanted.length || !crypto.timingSafeEqual(provided, wanted)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload.id || !payload.email || !payload.exp || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

async function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice(7).trim()
    : String(req.headers["x-session-token"] || req.query?.token || req.query?.access_token || "").trim();
  if (!token) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }

  // RS256 JWT (admin sessions / signed API tokens)
  try {
    const { verifyAdminJwt } = require("../Service/adminSession.service");
    const jwt = verifyAdminJwt(token);
    if (jwt && jwt.sub && jwt.email) {
      try {
        const { hasActiveSession } = require("../Service/adminSession.service");
        if (jwt.sid) {
          const active = await hasActiveSession(jwt.sid, jwt.sub);
          if (!active) return res.status(401).json({ success: false, message: "Session revoked" });
        }
      } catch {
        // fail closed for JWT sessions
        return res.status(401).json({ success: false, message: "Session validation failed" });
      }
      req.authUser = {
        id: jwt.sub,
        email: jwt.email,
        fullName: jwt.name || "",
        provider: jwt.provider || "session",
        role: String(jwt.role || (isAdminEmail(jwt.email) ? "admin" : "user")).slice(0, 20),
        tokenVersion: Number(jwt.tv || 0),
      };
      req.authToken = token;
      req.authJwt = jwt;
      return next();
    }
  } catch {}

  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }
  try {
    const authService = require("../Service/auth.service");
    const valid = await authService.isSessionValid(payload);
    if (!valid) {
      return res.status(401).json({
        success: false,
        message: "Session revoked",
      });
    }
  } catch {
    return next();
  }
  req.authUser = {
    id: payload.id,
    email: payload.email,
    fullName: payload.name,
    provider: payload.provider || "session",
    role: String(payload.role || (isAdminEmail(payload.email) ? "admin" : "user")),
    tokenVersion: Number(payload.tv || 0),
  };
  req.authToken = token;
  return next();
}

function requireAdmin(req, res, next) {
  if (req.authUser?.role !== "admin" && !isAdminEmail(req.authUser?.email)) {
    return res.status(403).json({ success: false, message: "Admin access required" });
  }
  return next();
}

module.exports = {
  authenticate,
  requireAdmin,
  getAdminEmails,
  isAdminEmail,
  deriveUserId,
  issueSessionToken,
  signState,
  verifySessionToken,
  verifyState,
};
