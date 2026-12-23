const db = require("../config/db");
const {
  CREATE_AUTH_USERS,
  CREATE_AUTH_EMAIL_CODES,
  CREATE_USER_OAUTH_ACCOUNTS,
  CREATE_USER_SESSIONS,
} = require("./auth.service");
const { CREATE_AUDIT_LOGS, CREATE_API_METRICS } = require("./audit.service");
const { CREATE_NOTIFICATIONS, CREATE_NOTIFICATION_PREFERENCES } = require("./notification.service");

const COLUMN_ADDITIONS = {
  soil_readings: [
    ["tank_level", "FLOAT NULL"],
    ["air_humidity", "FLOAT NULL"],
    ["signal_strength", "FLOAT NULL"],
    ["sensor_valid", "TINYINT(1) NOT NULL DEFAULT 1"],
    ["pump_state", "VARCHAR(10) NULL"],
    ["pump_started_at", "DATETIME NULL"],
    ["control_reason", "VARCHAR(255) NULL"],
    ["firmware_version", "VARCHAR(50) NULL"],
  ],
  devices: [
    ["mac_address", "VARCHAR(17) NULL"],
    ["owner_user_id", "VARCHAR(100) NULL"],
    ["owner_name", "VARCHAR(100) NULL"],
    ["location_label", "VARCHAR(150) NULL"],
    ["last_seen", "DATETIME NULL"],
    ["last_seen_at", "DATETIME NULL"],
    ["firmware_version", "VARCHAR(50) NULL"],
    ["cooldown_until", "DATETIME NULL"],
    ["fault", "VARCHAR(50) NULL"],
    ["fault_at", "DATETIME NULL"],
    ["control_reason", "VARCHAR(255) NULL"],
  ],
  auth_users: [
    ["password_hash", "VARCHAR(255) NULL"],
    ["role", "VARCHAR(20) NOT NULL DEFAULT 'user'"],
  ],
  firmware_releases: [
    ["channel", "VARCHAR(30) NOT NULL DEFAULT 'prod'"],
    ["pathname", "VARCHAR(512) NULL"],
    ["size_bytes", "BIGINT NOT NULL DEFAULT 0"],
    ["status", "VARCHAR(20) NOT NULL DEFAULT 'active'"],
    ["original_name", "VARCHAR(255) NULL"],
    ["uploaded_by", "VARCHAR(100) NULL"],
    ["confirmed_at", "DATETIME NULL"],
    ["patch_notes", "TEXT NULL"],
  ],
};

const COLUMN_TARGETS = [
  ["devices", "device_id", "VARCHAR(255) NOT NULL"],
  ["devices", "device_name", "VARCHAR(255) NOT NULL"],
  ["irrigation_settings", "device_id", "VARCHAR(255) NOT NULL"],
  ["soil_alerts", "device_id", "VARCHAR(255) NOT NULL"],
  ["soil_readings", "device_id", "VARCHAR(255) NOT NULL"],
];

const DEVICE_FOREIGN_KEYS = [
  ["irrigation_settings", "irrigation_settings_ibfk_1"],
  ["soil_alerts", "soil_alerts_ibfk_1"],
  ["soil_readings", "soil_readings_ibfk_1"],
];

const CREATE_SETTINGS = `CREATE TABLE IF NOT EXISTS irrigation_settings (
  device_id VARCHAR(255) NOT NULL,
  start_threshold FLOAT NOT NULL DEFAULT 30,
  stop_threshold FLOAT NOT NULL DEFAULT 45,
  max_runtime_seconds INT NOT NULL DEFAULT 90,
  cooldown_seconds INT NOT NULL DEFAULT 60,
  min_tank_level FLOAT NOT NULL DEFAULT 12,
  stale_after_seconds INT NOT NULL DEFAULT 30,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (device_id),
  FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
)`;

async function hasColumn(table, column) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return Number(rows[0]?.total || 0) > 0;
}

async function hasTable(table) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table],
  );
  return Number(rows[0]?.total || 0) > 0;
}

async function getColumnType(table, column) {
  const [rows] = await db.execute(
    `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return rows[0]?.COLUMN_TYPE || null;
}

const CREATE_FIRMWARE_RELEASES = `CREATE TABLE IF NOT EXISTS firmware_releases (
  id BIGINT AUTO_INCREMENT UNIQUE,
  version VARCHAR(50) PRIMARY KEY,
  channel VARCHAR(30) NOT NULL DEFAULT 'prod',
  pathname VARCHAR(512) NULL,
  blob_url VARCHAR(1024) NULL,
  sha256 CHAR(64) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  min_flash_mb INT NOT NULL DEFAULT 4,
  supported_chip VARCHAR(50) NOT NULL DEFAULT 'ESP32',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  original_name VARCHAR(255) NULL,
  uploaded_by VARCHAR(100) NULL,
  confirmed_at DATETIME NULL,
  patch_notes TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)`;

async function hasIndex(table, indexName) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName],
  );
  return Number(rows[0]?.total || 0) > 0;
}

async function hasForeignKey(table, constraintName) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
        AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    [table, constraintName],
  );
  return Number(rows[0]?.total || 0) > 0;
}

async function widenDeviceColumns() {
  const pending = [];
  for (const [table, column, definition] of COLUMN_TARGETS) {
    if (!(await hasTable(table))) continue;
    const current = await getColumnType(table, column);
    if (current && !/^varchar\(255\)$/i.test(current)) {
      pending.push([table, column, definition]);
    }
  }
  if (pending.length === 0) return;

  const dropped = [];
  for (const [table, constraintName] of DEVICE_FOREIGN_KEYS) {
    if (await hasForeignKey(table, constraintName)) {
      await db.execute(`ALTER TABLE ${table} DROP FOREIGN KEY ${constraintName}`);
      dropped.push([table, constraintName]);
    }
  }

  try {
    for (const [table, column, definition] of pending) {
      await db.execute(`ALTER TABLE ${table} MODIFY COLUMN ${column} ${definition}`);
      console.log(`Schema widened: ${table}.${column}`);
    }
  } finally {
    for (const [table, constraintName] of dropped) {
      await db.execute(
        `ALTER TABLE ${table} ADD CONSTRAINT ${constraintName}
          FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE`,
      );
    }
  }
}

async function ensureSchema() {
  try {
    for (const [table, columns] of Object.entries(COLUMN_ADDITIONS)) {
      if (!(await hasTable(table))) continue;
      for (const [column, definition] of columns) {
        if (!(await hasColumn(table, column))) {
          await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
          console.log(`Schema upgraded: ${table}.${column}`);
        }
      }
    }

    await widenDeviceColumns();

    if (await hasTable("devices")) {
      await db.execute(CREATE_SETTINGS);
      if (!(await hasIndex("devices", "idx_devices_mac_address"))) {
        await db.execute(
          "ALTER TABLE devices ADD UNIQUE INDEX idx_devices_mac_address (mac_address)",
        );
        console.log("Schema upgraded: devices.idx_devices_mac_address");
      }
      await db.execute(
        `INSERT IGNORE INTO irrigation_settings (device_id)
         SELECT device_id FROM devices`,
      );
    }
    await db.execute(CREATE_FIRMWARE_RELEASES);
    await db.execute(
      "ALTER TABLE firmware_releases MODIFY COLUMN blob_url VARCHAR(1024) NULL",
    );
    await db.execute(
      "UPDATE firmware_releases SET status = CASE WHEN is_active = 1 THEN 'active' WHEN status IS NULL OR status = '' THEN 'backup' ELSE status END WHERE status IS NULL OR status = '' OR (is_active = 1 AND status <> 'active')",
    );
    await db.execute(CREATE_AUTH_USERS);
    await db.execute(CREATE_AUTH_EMAIL_CODES);
    await db.execute(CREATE_USER_OAUTH_ACCOUNTS);
    await db.execute(CREATE_USER_SESSIONS);
    await db.execute(CREATE_AUDIT_LOGS);
    await db.execute(CREATE_API_METRICS);
    await db.execute(CREATE_NOTIFICATIONS);
    await db.execute(CREATE_NOTIFICATION_PREFERENCES);
    return true;
  } catch (error) {
    console.error("Schema upgrade skipped:", error.message);
    return false;
  }
}

module.exports = {
  ensureSchema,
  COLUMN_ADDITIONS,
  CREATE_SETTINGS,
  CREATE_FIRMWARE_RELEASES,
};
