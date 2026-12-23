import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const db = require("../config/db");
const app = require("../app");
const { deriveUserId, issueSessionToken } = require("../Middleware/auth");

const EMAIL = "farmer@example.com";
const USER_ID = deriveUserId(EMAIL);

function mockAuthDb() {
  const state = {
    codes: [],
    user: {
      user_id: USER_ID,
      email: EMAIL,
      full_name: "Farmer One",
      avatar_url: null,
      provider: "email",
      token_version: 0,
    },
  };
  db.execute = vi.fn(async (sql, params = []) => {
    const query = String(sql);
    if (query.startsWith("CREATE TABLE")) return [[]];
    if (query.includes("SELECT COUNT(*) AS total, MAX(created_at)")) {
      return [[{ total: state.codes.length, last_sent: state.codes.at(-1)?.created_at || null }]];
    }
    if (query.includes("INSERT INTO auth_email_codes")) {
      state.codes.push({ id: state.codes.length + 1, code_hash: params[1], attempts: 0, created_at: new Date() });
      return [{ affectedRows: 1 }];
    }
    if (query.includes("SELECT id, code_hash, attempts") && query.includes("FROM auth_email_codes")) {
      return [state.codes.filter((code) => !code.consumed_at).slice(-1)];
    }
    if (query.includes("UPDATE auth_email_codes SET attempts")) {
      const row = state.codes.find((code) => code.id === params[0]);
      if (row) row.attempts += 1;
      return [{ affectedRows: 1 }];
    }
    if (query.includes("UPDATE auth_email_codes SET consumed_at")) {
      const row = state.codes.find((code) => code.id === params[0]);
      if (row) row.consumed_at = new Date();
      return [{ affectedRows: 1 }];
    }
    if (query.includes("DELETE FROM auth_email_codes")) {
      state.codes = state.codes.filter((code) => code.code_hash !== params[1]);
      return [{ affectedRows: 1 }];
    }
    if (query.includes("INSERT INTO auth_users")) {
      state.user.full_name = params[2] || state.user.full_name;
      state.user.provider = params[3] || state.user.provider;
      return [{ affectedRows: 1 }];
    }
    if (query.includes("SELECT user_id, email, full_name, avatar_url, provider, token_version FROM auth_users")) {
      return [[state.user]];
    }
    if (query.includes("UPDATE auth_users SET token_version = token_version + 1")) {
      state.user.token_version += 1;
      return [{ affectedRows: 1 }];
    }
    return [[]];
  });
  return state;
}

describe("OAuth + email-code authentication", () => {
  beforeEach(() => {
    vi.stubEnv("ALLOW_DEV_EMAIL_CODE", "true");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_WEBHOOK_URL", "");
    vi.stubEnv("GITHUB_CLIENT_ID", "gh-client");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "gh-secret");
    vi.stubEnv("GOOGLE_CLIENT_ID", "google-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-secret");
    mockAuthDb();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("GET /api/auth/providers reports configured methods", async () => {
    const res = await request(app).get("/api/auth/providers");
    expect(res.status).toBe(200);
    expect(res.body.providers).toEqual({ github: true, google: true, emailCode: true, password: true });
  });

  it("GET /api/auth/github redirects to GitHub with signed state cookie", async () => {
    const res = await request(app).get("/api/auth/github");
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain("https://github.com/login/oauth/authorize");
    expect(res.headers.location).toContain("client_id=gh-client");
    expect(res.headers["set-cookie"][0]).toContain("agrisense_oauth_state=");
  });

  it("email code flow returns a session and /api/auth/me resolves it", async () => {
    const requested = await request(app)
      .post("/api/auth/email/request-code")
      .send({ email: EMAIL });
    expect(requested.status).toBe(200);
    expect(requested.body.devCode).toMatch(/^\d{6}$/);

    const wrong = await request(app)
      .post("/api/auth/email/verify-code")
      .send({ email: EMAIL, code: "000000" });
    expect(wrong.status).toBe(400);

    const verified = await request(app)
      .post("/api/auth/email/verify-code")
      .send({ email: EMAIL, code: requested.body.devCode, fullName: "Farmer One" });
    expect(verified.status).toBe(200);
    expect(verified.body.user.id).toBe(USER_ID);
    expect(verified.body.token).toBeTruthy();

    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer " + verified.body.token);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ id: USER_ID, email: EMAIL, provider: "email" });
  });

  it("logout-all revokes existing tokens", async () => {
    const token = issueSessionToken({
      id: USER_ID,
      email: EMAIL,
      fullName: "Farmer One",
      provider: "email",
      tokenVersion: 0,
    });
    const before = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer " + token);
    expect(before.status).toBe(200);

    const revoked = await request(app)
      .post("/api/auth/logout-all")
      .set("Authorization", "Bearer " + token);
    expect(revoked.status).toBe(200);

    const after = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer " + token);
    expect(after.status).toBe(401);
  });
});
