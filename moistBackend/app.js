const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const db = require("./config/db");
const { recordApiMetric } = require("./Service/audit.service");

const soilRoute = require("./Routes/soildRoute.route");
const deviceRoute = require("./Routes/device.route");
const apiRoute = require("./Routes/api.route");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

const FRONTEND_ORIGINS = (process.env.FRONTEND_ORIGIN || process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

function corsOrigin(origin, callback) {
  if (!origin) return callback(null, true);
  if (FRONTEND_ORIGINS.includes(origin)) return callback(null, true);
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) return callback(null, true);
  return callback(null, false);
}

function json429(message) {
  return (_req, res) => res.status(429).json({ success: false, message });
}

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429("Too many requests. Please try again later."),
});

app.use(express.json({ limit: "256kb" }));
app.use(cors({
  origin: corsOrigin,
  credentials: true,
  allowedHeaders: ["Content-Type", "Authorization", "X-Session-Token", "X-Admin-Token", "X-Signature", "X-Timestamp", "X-Key-Id", "X-Firmware-Filename", "X-Firmware-Notes", "Cache-Control"],
  exposedHeaders: ["X-Firmware-Version", "X-Firmware-Sha256"],
}));

// lightweight API metrics (best-effort; no secrets logged)
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const route = (req.baseUrl || "") + (req.route?.path || req.path || req.originalUrl || "/");
    void recordApiMetric({
      method: req.method,
      route,
      statusCode: res.statusCode,
      durationMs,
      userId: req.authUser?.id || null,
    });
  });
  next();
});

app.use("/api", generalLimiter);

app.get("/", (req, res) => {
  return res.status(200).json({
    message: "Soil Moisture Server Up And Running",
    status: "ON",
  });
});

app.get("/api/health", async (_req, res) => {
  let database = "disconnected";
  let hasActiveFirmware = false;
  try {
    const conn = await db.getConnection();
    conn.release();
    database = "connected";
    const [rows] = await db.execute(
      "SELECT COUNT(*) AS total FROM firmware_releases WHERE is_active = 1",
    );
    hasActiveFirmware = Number(rows?.[0]?.total || 0) > 0;
  } catch {
    // report degraded health without internals
  }
  const ok = database === "connected";
  return res.status(ok ? 200 : 503).json({ ok, db: database, hasActiveFirmware });
});

app.use("/api", apiRoute);
app.use("/device", deviceRoute);
app.use("/soil", soilRoute);

app.use((req, res) => {
  return res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

app.use((error, req, res, _next) => {
  console.error("Unhandled error:", error.message);
  if (error?.type === "entity.too.large") {
    return res.status(413).json({ success: false, message: "Request too large" });
  }
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, message: "Invalid JSON payload" });
  }
  return res.status(500).json({
    success: false,
    message: "Internal Server Error",
  });
});

module.exports = app;
