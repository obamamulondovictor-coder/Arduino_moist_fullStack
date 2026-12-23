const { verifyJwt, verifySignedRequest } = require("../Service/crypto.service");
const { verifySessionToken, isAdminEmail } = require("./auth");
const { hasActiveSession } = require("../Service/adminSession.service");

function extractToken(req) {
  const header = String(req.headers.authorization || "");
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return String(req.headers["x-admin-token"] || req.headers["x-session-token"] || "").trim();
}

async function authenticateAdmin(req, res, next) {
  // 1) External signed request (M2M) - must also carry admin JWT in Authorization
  const signed = verifySignedRequest(req);
  if (req.headers["x-signature"]) {
    if (!signed || !signed.ok) {
      return res.status(401).json({ success: false, message: "Invalid or replayed request signature" });
    }
    req.signedRequest = signed;
  }

  const token = extractToken(req);
  if (!token) return res.status(401).json({ success: false, message: "Authentication required" });

  // 2) RS256 admin JWT (required for admin routes)
  const jwt = verifyJwt(token, { aud: "agrisense-admin" });
  if (jwt) {
    if (jwt.role !== "admin") return res.status(403).json({ success: false, message: "Admin access required" });
    // confirm backing session not revoked
    if (jwt.sid) {
      const active = await hasActiveSession(jwt.sid, jwt.sub).catch(() => false);
      if (!active) return res.status(401).json({ success: false, message: "Session revoked" });
    }
    req.authUser = {
      id: jwt.sub,
      email: jwt.email,
      fullName: jwt.name || "",
      role: "admin",
      provider: jwt.provider || "session",
      tokenVersion: Number(jwt.tv || 0),
    };
    req.adminJwt = jwt;
    req.authToken = token;
    return next();
  }

  // If caller is authenticated but not an RSA admin JWT, decide by role.
  const legacy = verifySessionToken(token);
  if (legacy) {
    try {
      const authService = require("../Service/auth.service");
      const valid = await authService.isSessionValid(legacy);
      if (!valid) return res.status(401).json({ success: false, message: "Session revoked" });
    } catch {
      return res.status(401).json({ success: false, message: "Session validation failed" });
    }
    const role = String(legacy.role || (isAdminEmail(legacy.email) ? "admin" : "user"));
    if (role !== "admin" && !isAdminEmail(legacy.email)) {
      return res.status(403).json({ success: false, message: "Admin access required" });
    }
    const { hasKeys } = require("../Service/crypto.service");
    if (!hasKeys()) {
      return res.status(503).json({ success: false, message: "RSA admin authentication is not configured" });
    }
    // Admin user but using legacy token: require RSA admin JWT (re-login after RSA setup).
    return res.status(401).json({ success: false, message: "RSA-signed admin token required. Please sign in again." });
  }

  const { hasKeys } = require("../Service/crypto.service");
  if (!hasKeys()) {
    return res.status(503).json({ success: false, message: "RSA admin authentication is not configured" });
  }
  return res.status(401).json({ success: false, message: "Invalid or expired token" });
}

module.exports = { authenticateAdmin, extractToken };
