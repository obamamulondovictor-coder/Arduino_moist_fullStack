const express = require("express");
const deviceService = require("../Service/device.service");
const firmwareService = require("../Service/firmware.service");
const { authenticate, deriveUserId, issueSessionToken } = require("../Middleware/auth");

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.post("/auth/session", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const fullName = String(req.body?.fullName || "").trim();
  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ success: false, message: "Valid email is required" });
  }
  const user = { id: deriveUserId(email), email, fullName };
  return res.status(200).json({
    success: true,
    token: issueSessionToken(user),
    user,
  });
});

router.get("/firmware/latest", async (req, res) => {
  try {
    const release = await firmwareService.getLatestRelease();
    if (!release) {
      return res.status(404).json({ success: false, message: "No active firmware release" });
    }
    return res.status(200).json({ success: true, ...release });
  } catch (error) {
    console.error("getLatestRelease error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load firmware manifest" });
  }
});

router.get("/firmware/download", async (req, res) => {
  try {
    const result = await firmwareService.downloadActiveFirmware();
    if (!result) {
      return res.status(404).json({ success: false, message: "No active firmware release" });
    }
    res.set({
      "Content-Type": "application/octet-stream",
      "Content-Length": String(result.buffer.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Firmware-Version": result.release.version,
      "X-Firmware-Sha256": result.release.sha256,
    });
    return res.status(200).send(result.buffer);
  } catch (error) {
    console.error("downloadActiveFirmware error:", error.message);
    return res.status(502).json({ success: false, message: "Firmware download unavailable" });
  }
});

router.get("/devices/by-mac/:mac", async (req, res) => {
  try {
    const device = await deviceService.getDeviceByMac(req.params.mac);
    if (!device) {
      return res.status(404).json({ success: false, message: "Device not found" });
    }
    return res.status(200).json({
      success: true,
      data: device,
      owner: {
        id: device.owner_user_id || null,
        name: device.owner_name || null,
      },
    });
  } catch (error) {
    console.error("getDeviceByMac error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load device" });
  }
});

router.post("/devices/register", authenticate, async (req, res) => {
  try {
    const body = req.body || {};
    const device = await deviceService.registerOwnedDevice(
      {
        macAddress: body.macAddress,
        deviceName: body.deviceName,
        locationLabel: body.locationLabel,
        firmwareVersion: body.firmwareVersion,
        chipModel: body.chipModel,
      },
      req.authUser
    );
    return res.status(201).json({ success: true, data: device });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("registerOwnedDevice error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to register device" });
  }
});

router.patch("/devices/:mac/config", authenticate, async (req, res) => {
  try {
    const body = req.body || {};
    const device = await deviceService.updateDeviceConfigByMac(
      req.params.mac,
      { deviceName: body.deviceName, locationLabel: body.locationLabel },
      req.authUser
    );
    if (!device) {
      return res.status(404).json({ success: false, message: "Device not found" });
    }
    return res.status(200).json({ success: true, data: device });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("updateDeviceConfigByMac error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to update device config" });
  }
});

module.exports = router;
