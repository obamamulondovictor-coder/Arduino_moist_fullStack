const crypto = require("crypto");
const db = require("../config/db");
const { deriveUserId } = require("../Middleware/auth");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_TTL_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;
const RATE_WINDOW_MINUTES = 15;
const MAX_CODES_PER_WINDOW = 5;

const CREATE_AUTH_USERS = `CREATE TABLE IF NOT EXISTS auth_users (
  user_id VARCHAR(100) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL DEFAULT '',
  avatar_url VARCHAR(1024) NULL,
  provider VARCHAR(30) NOT NULL DEFAULT 'email',
  password_hash VARCHAR(255) NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'user',
  token_version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_login_at TIMESTAMP NULL
)`;

const CREATE_AUTH_EMAIL_CODES = `CREATE TABLE IF NOT EXISTS auth_email_codes (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_email_codes_email (email, created_at)
)`;

const CREATE_USER_OAUTH_ACCOUNTS = `CREATE TABLE IF NOT EXISTS user_oauth_accounts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  provider VARCHAR(30) NOT NULL,
  provider_user_id VARCHAR(255) NOT NULL,
  email VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_oauth_provider (provider, provider_user_id),
  KEY idx_user_oauth_user (user_id)
)`;

const CREATE_USER_SESSIONS = `CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  provider VARCHAR(30) NOT NULL DEFAULT 'session',
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_sessions_user (user_id)
)`;

const { isAdminEmail, getAdminEmails } = require("../Middleware/auth");

function getAuthProviders() {
  return {
    github: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    emailCode: Boolean(
      process.env.RESEND_API_KEY ||
        process.env.EMAIL_WEBHOOK_URL ||
        process.env.ALLOW_DEV_EMAIL_CODE === "true",
    ),
    password: true,
  };
}

function getRedirectBase(req) {
  if (process.env.OAUTH_REDIRECT_BASE) {
    return process.env.OAUTH_REDIRECT_BASE.replace(/\/+$/, "");
  }
  const publicApi = (process.env.PUBLIC_API_URL || "").replace(/\/+$/, "");
  if (publicApi) return `${publicApi}/api/auth`;
  const protocol = String(req.headers["x-forwarded-proto"] || req.protocol || "http").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "localhost:5000").split(",")[0].trim();
  return `${protocol}://${host}/api/auth`;
}

function getFrontendOrigin(req) {
  if (process.env.FRONTEND_ORIGIN) {
    return process.env.FRONTEND_ORIGIN.replace(/\/+$/, "");
  }
  const protocol = String(req.headers["x-forwarded-proto"] || req.protocol || "http")
    .split(",")[0]
    .trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "localhost:5000")
    .split(",")[0]
    .trim();
  if (/^(localhost|127\.0\.0\.1):5000$/.test(host)) return "http://localhost:5173";
  return `${protocol}://${host}`;
}

function getOAuthAuthorizeUrl(provider, state, req, loginHint) {
  const redirectUri = `${getRedirectBase(req)}/${provider}/callback`;
  if (provider === "github") {
    const params = new URLSearchParams({
      client_id: process.env.GITHUB_CLIENT_ID || "",
      redirect_uri: redirectUri,
      scope: "read:user user:email",
      state,
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }
  if (provider === "google") {
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      access_type: "online",
      prompt: "select_account",
      state,
    });
    if (loginHint && EMAIL_PATTERN.test(String(loginHint))) {
      params.set("login_hint", String(loginHint).trim().toLowerCase());
    }
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
  throw Object.assign(new Error("Unsupported OAuth provider"), { statusCode: 400 });
}

async function exchangeOAuthCode(provider, code, req) {
  const redirectUri = `${getRedirectBase(req)}/${provider}/callback`;
  if (provider === "github") {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || "GitHub token exchange failed");
    }
    return data.access_token;
  }
  if (provider === "google") {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || "Google token exchange failed");
    }
    return data.access_token;
  }
  throw Object.assign(new Error("Unsupported OAuth provider"), { statusCode: 400 });
}

async function fetchOAuthProfile(provider, accessToken) {
  if (provider === "github") {
    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "AgriSense",
      },
    });
    if (!userResponse.ok) throw new Error("Failed to load GitHub profile");
    const user = await userResponse.json();
    let email = typeof user.email === "string" && EMAIL_PATTERN.test(user.email) ? user.email : "";
    if (!email) {
      const emailsResponse = await fetch("https://api.github.com/user/emails", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "AgriSense",
        },
      });
      if (emailsResponse.ok) {
        const emails = await emailsResponse.json();
        const primary = (Array.isArray(emails) ? emails : []).find(
          (entry) => entry.primary && entry.verified && entry.email,
        );
        email = primary?.email || "";
      }
    }
    if (!EMAIL_PATTERN.test(email)) {
      throw new Error("A verified GitHub email is required");
    }
    return {
      email: email.trim().toLowerCase(),
      fullName: String(user.name || user.login || "").trim(),
      avatarUrl: typeof user.avatar_url === "string" ? user.avatar_url : null,
      providerUserId: String(user.id ?? user.login ?? ""),
      provider: "github",
    };
  }
  if (provider === "google") {
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new Error("Failed to load Google profile");
    const user = await response.json();
    if (!user.email || !user.email_verified) {
      throw new Error("A verified Google email is required");
    }
    return {
      email: String(user.email).trim().toLowerCase(),
      fullName: String(user.name || "").trim(),
      avatarUrl: typeof user.picture === "string" ? user.picture : null,
      providerUserId: String(user.sub || ""),
      provider: "google",
    };
  }
  throw Object.assign(new Error("Unsupported OAuth provider"), { statusCode: 400 });
}

async function ensureAuthTables() {
  await db.execute(CREATE_AUTH_USERS);
  await db.execute(CREATE_AUTH_EMAIL_CODES);
  await db.execute(CREATE_USER_OAUTH_ACCOUNTS);
  await db.execute(CREATE_USER_SESSIONS);
  return true;
}

async function seedDefaultAdmins() {
  await ensureAuthTables();
  const emails = [...getAdminEmails()];
  for (const email of emails) {
    const userId = deriveUserId(email);
    await db.execute(
      `INSERT INTO auth_users (user_id, email, full_name, provider, role, last_login_at)
       VALUES (?, ?, '', 'seed', 'admin', NULL)
       ON DUPLICATE KEY UPDATE role = 'admin'`,
      [userId, email],
    );
  }
  return emails.length;
}

async function upsertAuthUser(profile) {
  await ensureAuthTables();
  const email = String(profile.email || "").trim().toLowerCase();
  const userId = deriveUserId(email);
  const fullName = String(profile.fullName || "").trim();
  const avatarUrl = profile.avatarUrl ? String(profile.avatarUrl).slice(0, 1000) : null;
  const provider = String(profile.provider || "email").slice(0, 30);

  const role = isAdminEmail(email) ? "admin" : "user";
  await db.execute(
    `INSERT INTO auth_users (user_id, email, full_name, avatar_url, provider, role, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       full_name = IF(VALUES(full_name) <> '', VALUES(full_name), full_name),
       avatar_url = COALESCE(VALUES(avatar_url), avatar_url),
       provider = VALUES(provider),
       role = IF(VALUES(role) = 'admin', 'admin', role),
       last_login_at = NOW()`,
    [userId, email, fullName, avatarUrl, provider, role],
  );

  if (profile.providerUserId && (provider === "github" || provider === "google")) {
    await db.execute(
      `INSERT INTO user_oauth_accounts (user_id, provider, provider_user_id, email)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), email = VALUES(email)`,
      [userId, provider, String(profile.providerUserId).slice(0, 255), email],
    );
  }

  const [rows] = await db.execute(
    "SELECT user_id, email, full_name, avatar_url, provider, role, token_version FROM auth_users WHERE user_id = ?",
    [userId],
  );
  const row = rows[0] || {};
  return {
    id: row.user_id || userId,
    email: row.email || email,
    fullName: row.full_name || fullName,
    avatarUrl: row.avatar_url || null,
    provider: row.provider || provider,
    tokenVersion: Number(row.token_version || 0),
  };
}

async function getAuthUser(userId) {
  try {
    const [rows] = await db.execute(
      "SELECT user_id, email, full_name, avatar_url, provider, role, token_version FROM auth_users WHERE user_id = ?",
      [userId],
    );
    return rows[0] || null;
  } catch {
    return null;
  }
}

async function isSessionValid(payload) {
  if (!payload?.id) return false;
  try {
    const row = await getAuthUser(payload.id);
    if (!row) return true;
    return Number(row.token_version || 0) === Number(payload.tv || 0);
  } catch {
    return true;
  }
}

async function revokeAllSessions(userId) {
  await ensureAuthTables();
  await db.execute(
    "UPDATE auth_users SET token_version = token_version + 1 WHERE user_id = ?",
    [userId],
  );
  await db.execute(
    "UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL",
    [userId],
  );
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

async function recordSession(userId, token, provider, userAgent) {
  try {
    await ensureAuthTables();
    await db.execute(
      `INSERT INTO user_sessions (token_hash, user_id, provider, user_agent, expires_at)
       VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 7 DAY))`,
      [
        hashSessionToken(token),
        userId,
        String(provider || "session").slice(0, 30),
        String(userAgent || "").slice(0, 255) || null,
      ],
    );
  } catch {
    return false;
  }
  return true;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expected] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expectedBuffer = Buffer.from(expected, "hex");
  return (
    expectedBuffer.length === derived.length &&
    crypto.timingSafeEqual(expectedBuffer, derived)
  );
}

async function registerPassword(rawEmail, rawPassword, rawFullName) {
  const email = String(rawEmail || "").trim().toLowerCase();
  const password = String(rawPassword || "");
  if (!EMAIL_PATTERN.test(email)) {
    throw Object.assign(new Error("Valid email is required"), { statusCode: 400 });
  }
  if (password.length < 8) {
    throw Object.assign(new Error("Password must be at least 8 characters"), {
      statusCode: 400,
    });
  }
  await ensureAuthTables();
  const [existing] = await db.execute(
    "SELECT user_id, password_hash FROM auth_users WHERE email = ?",
    [email],
  );
  if (existing[0]?.password_hash) {
    throw Object.assign(new Error("An account with this email already has a password"), {
      statusCode: 409,
    });
  }
  const userId = existing[0]?.user_id || deriveUserId(email);
  const passwordHash = hashPassword(password);
  if (existing[0]) {
    await db.execute(
      "UPDATE auth_users SET password_hash = ?, provider = 'password' WHERE user_id = ?",
      [passwordHash, userId],
    );
  } else {
    await db.execute(
      `INSERT INTO auth_users (user_id, email, full_name, provider, password_hash)
       VALUES (?, ?, ?, 'password', ?)`,
      [userId, email, String(rawFullName || "").trim().slice(0, 150), passwordHash],
    );
  }
  return await upsertAuthUser({ email, fullName: rawFullName, provider: "password" });
}

async function loginPassword(rawEmail, rawPassword) {
  const email = String(rawEmail || "").trim().toLowerCase();
  const password = String(rawPassword || "");
  if (!EMAIL_PATTERN.test(email) || !password) {
    throw Object.assign(new Error("Email and password are required"), { statusCode: 400 });
  }
  await ensureAuthTables();
  const [rows] = await db.execute(
    "SELECT user_id, password_hash FROM auth_users WHERE email = ?",
    [email],
  );
  const row = rows[0];
  if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
    throw Object.assign(new Error("Invalid email or password"), { statusCode: 401 });
  }
  return await upsertAuthUser({ email, provider: "password" });
}

function hashEmailCode(email, code) {
  return crypto
    .createHash("sha256")
    .update(`${String(email).trim().toLowerCase()}:${String(code)}:${process.env.AUTH_SECRET || "agrisense-local-dev-auth-secret"}`)
    .digest("hex");
}

async function sendEmailCode(email, code) {
  if (process.env.RESEND_API_KEY) {
    const from = process.env.EMAIL_FROM || "AgriSense <onboarding@resend.dev>";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "Your AgriSense sign-in code",
        text: `Your AgriSense sign-in code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
        html: `<p>Your AgriSense sign-in code is <strong>${code}</strong>.</p><p>It expires in ${CODE_TTL_MINUTES} minutes. If you did not request this, you can ignore this email.</p>`,
      }),
    });
    if (!response.ok) {
      throw new Error("Email delivery failed: " + response.status);
    }
    return { delivered: true, devCode: null };
  }
  if (process.env.EMAIL_WEBHOOK_URL) {
    const response = await fetch(process.env.EMAIL_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.EMAIL_WEBHOOK_TOKEN
          ? { Authorization: `Bearer ${process.env.EMAIL_WEBHOOK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({
        to: email,
        subject: "Your AgriSense sign-in code",
        code,
        text: `Your AgriSense sign-in code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
      }),
    });
    if (!response.ok) {
      throw new Error("Email webhook failed: " + response.status);
    }
    return { delivered: true, devCode: null };
  }
  if (process.env.ALLOW_DEV_EMAIL_CODE === "true") {
    console.info(`[auth] Dev sign-in code for ${email}: ${code}`);
    return { delivered: true, devCode: code };
  }
  throw Object.assign(new Error("Email delivery is not configured"), { statusCode: 503 });
}

async function requestEmailCode(rawEmail) {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw Object.assign(new Error("Valid email is required"), { statusCode: 400 });
  }
  if (!getAuthProviders().emailCode) {
    throw Object.assign(new Error("Email sign-in is not configured"), { statusCode: 503 });
  }
  await ensureAuthTables();

  const [recent] = await db.execute(
    `SELECT COUNT(*) AS total, MAX(created_at) AS last_sent
     FROM auth_email_codes
     WHERE email = ? AND created_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
    [email, RATE_WINDOW_MINUTES],
  );
  const total = Number(recent[0]?.total || 0);
  if (total >= MAX_CODES_PER_WINDOW) {
    throw Object.assign(new Error("Too many codes requested. Please wait 15 minutes."), {
      statusCode: 429,
    });
  }
  const lastSent = recent[0]?.last_sent ? new Date(recent[0].last_sent).getTime() : 0;
  if (lastSent && Date.now() - lastSent < 30000) {
    throw Object.assign(new Error("Please wait 30 seconds before requesting another code."), {
      statusCode: 429,
    });
  }

  const code = String(crypto.randomInt(100000, 1000000));
  await db.execute(
    "INSERT INTO auth_email_codes (email, code_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))",
    [email, hashEmailCode(email, code), CODE_TTL_MINUTES],
  );

  try {
    return await sendEmailCode(email, code);
  } catch (error) {
    await db.execute("DELETE FROM auth_email_codes WHERE email = ? AND code_hash = ?", [
      email,
      hashEmailCode(email, code),
    ]);
    throw error;
  }
}

async function verifyEmailCode(rawEmail, rawCode, rawFullName) {
  const email = String(rawEmail || "").trim().toLowerCase();
  const code = String(rawCode || "").trim();
  if (!EMAIL_PATTERN.test(email) || !/^\d{6}$/.test(code)) {
    throw Object.assign(new Error("Valid email and 6-digit code are required"), {
      statusCode: 400,
    });
  }
  await ensureAuthTables();

  const [rows] = await db.execute(
    `SELECT id, code_hash, attempts
     FROM auth_email_codes
     WHERE email = ? AND consumed_at IS NULL AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [email],
  );
  const record = rows[0];
  if (!record) {
    throw Object.assign(new Error("Code expired or not found. Request a new code."), {
      statusCode: 400,
    });
  }
  if (Number(record.attempts || 0) >= MAX_CODE_ATTEMPTS) {
    throw Object.assign(new Error("Too many incorrect attempts. Request a new code."), {
      statusCode: 429,
    });
  }
  const expected = Buffer.from(record.code_hash, "hex");
  const provided = Buffer.from(hashEmailCode(email, code), "hex");
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    await db.execute("UPDATE auth_email_codes SET attempts = attempts + 1 WHERE id = ?", [record.id]);
    throw Object.assign(new Error("Incorrect code"), { statusCode: 400 });
  }
  await db.execute("UPDATE auth_email_codes SET consumed_at = NOW() WHERE id = ?", [record.id]);
  return await upsertAuthUser({
    email,
    fullName: rawFullName,
    provider: "email",
  });
}

module.exports = {
  CREATE_AUTH_USERS,
  CREATE_AUTH_EMAIL_CODES,
  CREATE_USER_OAUTH_ACCOUNTS,
  CREATE_USER_SESSIONS,
  CODE_TTL_MINUTES,
  hashSessionToken,
  getAuthProviders,
  getFrontendOrigin,
  getOAuthAuthorizeUrl,
  exchangeOAuthCode,
  fetchOAuthProfile,
  ensureAuthTables,
  seedDefaultAdmins,
  upsertAuthUser,
  getAuthUser,
  isSessionValid,
  recordSession,
  revokeAllSessions,
  hashPassword,
  verifyPassword,
  registerPassword,
  loginPassword,
  requestEmailCode,
  verifyEmailCode,
};
