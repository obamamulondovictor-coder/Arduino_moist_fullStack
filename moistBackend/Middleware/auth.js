const crypto = require("crypto");

const AUTH_SECRET = process.env.AUTH_SECRET || "agrisense-local-dev-auth-secret";
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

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
    id: deriveUserId(email),
    email,
    name: String(user?.fullName || "").trim(),
    exp: Date.now() + TOKEN_TTL_MS,
  });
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

function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice(7).trim()
    : String(req.headers["x-session-token"] || "").trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }
  req.authUser = { id: payload.id, email: payload.email, fullName: payload.name };
  return next();
}

module.exports = {
  authenticate,
  deriveUserId,
  issueSessionToken,
  verifySessionToken,
};
