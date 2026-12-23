CREATE DATABASE IF NOT EXISTS soilSystemDB;
USE soilSystemDB;

CREATE TABLE IF NOT EXISTS devices (
  device_id VARCHAR(30) PRIMARY KEY,
  device_name VARCHAR(100) NOT NULL,
  ip_address VARCHAR(50) DEFAULT NULL,
  operating_mode ENUM('auto', 'manual') DEFAULT 'auto',
  pump_state ENUM('OFF', 'ON') DEFAULT 'OFF',
  location VARCHAR(100) DEFAULT NULL,
  status ENUM('active', 'inactive', 'maintenance') DEFAULT 'active',
  mac_address VARCHAR(17) DEFAULT NULL UNIQUE,
  owner_user_id VARCHAR(100) DEFAULT NULL,
  owner_name VARCHAR(100) DEFAULT NULL,
  location_label VARCHAR(150) DEFAULT NULL,
  firmware_version VARCHAR(50) DEFAULT NULL,
  last_seen DATETIME DEFAULT NULL,
  last_seen_at DATETIME DEFAULT NULL,
  cooldown_until DATETIME DEFAULT NULL,
  fault VARCHAR(50) DEFAULT NULL,
  fault_at DATETIME DEFAULT NULL,
  control_reason VARCHAR(255) DEFAULT NULL,
  registered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS soil_readings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(30) NOT NULL,
  moisture FLOAT NOT NULL,
  temperature FLOAT NOT NULL,
  mode VARCHAR(50) DEFAULT 'standard',
  tank_level FLOAT DEFAULT NULL,
  air_humidity FLOAT DEFAULT NULL,
  signal_strength FLOAT DEFAULT NULL,
  sensor_valid TINYINT(1) NOT NULL DEFAULT 1,
  pump_state VARCHAR(10) DEFAULT NULL,
  pump_started_at DATETIME DEFAULT NULL,
  control_reason VARCHAR(255) DEFAULT NULL,
  firmware_version VARCHAR(50) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS soil_alerts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(30) NOT NULL,
  moisture_level FLOAT NOT NULL,
  alert_message VARCHAR(255) DEFAULT 'Soil moisture critically low - watering recommended',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS irrigation_settings (
  device_id VARCHAR(30) NOT NULL,
  start_threshold FLOAT NOT NULL DEFAULT 30,
  stop_threshold FLOAT NOT NULL DEFAULT 45,
  max_runtime_seconds INT NOT NULL DEFAULT 90,
  cooldown_seconds INT NOT NULL DEFAULT 60,
  min_tank_level FLOAT NOT NULL DEFAULT 12,
  stale_after_seconds INT NOT NULL DEFAULT 30,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (device_id),
  FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS firmware_releases (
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
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  device_mac VARCHAR(32) NULL,
  type VARCHAR(40) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'info',
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  metadata_json JSON NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_user_created (user_id, created_at),
  KEY idx_notifications_user_read (user_id, is_read)
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id VARCHAR(100) PRIMARY KEY,
  in_app_enabled TINYINT(1) NOT NULL DEFAULT 1,
  email_enabled TINYINT(1) NOT NULL DEFAULT 1,
  push_enabled TINYINT(1) NOT NULL DEFAULT 0,
  notify_pump_events TINYINT(1) NOT NULL DEFAULT 1,
  notify_firmware_updates TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(100) NULL,
  actor_email VARCHAR(255) NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(50) NULL,
  target_id VARCHAR(100) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ok',
  message VARCHAR(500) NULL,
  metadata_json JSON NULL,
  ip_address VARCHAR(100) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_logs_created (created_at),
  KEY idx_audit_logs_user (user_id),
  KEY idx_audit_logs_action (action)
);

CREATE TABLE IF NOT EXISTS api_metrics (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  method VARCHAR(10) NOT NULL,
  route VARCHAR(255) NOT NULL,
  status_code INT NOT NULL,
  duration_ms INT NOT NULL,
  user_id VARCHAR(100) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_api_metrics_created (created_at),
  KEY idx_api_metrics_route (route, created_at),
  KEY idx_api_metrics_status (status_code, created_at)
);

CREATE TABLE IF NOT EXISTS user_oauth_accounts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  provider VARCHAR(30) NOT NULL,
  provider_user_id VARCHAR(255) NOT NULL,
  email VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_oauth_provider (provider, provider_user_id),
  KEY idx_user_oauth_user (user_id)
);

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  provider VARCHAR(30) NOT NULL DEFAULT 'session',
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_sessions_user (user_id)
);

CREATE TABLE IF NOT EXISTS auth_email_codes (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_email_codes_email (email, created_at)
);

CREATE TABLE IF NOT EXISTS auth_users (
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
);
