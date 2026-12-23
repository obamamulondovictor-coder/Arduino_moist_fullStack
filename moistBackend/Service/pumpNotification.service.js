const db = require("../config/db");
const { createNotification } = require("./notification.service");

const lastStateByDevice = new Map(); // deviceId -> { state, at }
const DEBOUNCE_MS = 12000;

function normState(value) {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value).trim().toUpperCase();
  if (s === "ON" || s === "1" || s === "TRUE") return "ON";
  if (s === "OFF" || s === "0" || s === "FALSE") return "OFF";
  return null;
}

async function notifyPumpTransition({ deviceId, nextState, source = "telemetry", moisture = null, tankLevel = null, flowDurationSec = null }) {
  const state = normState(nextState);
  if (!state) return { created: false, reason: "invalid_state" };
  const now = Date.now();
  const prev = lastStateByDevice.get(deviceId);
  // debounce same-state spam and relay bounce
  if (prev && prev.state === state && now - prev.at < DEBOUNCE_MS) return { created: false, reason: "debounced_same" };
  if (prev && prev.state !== state && now - prev.at < DEBOUNCE_MS) return { created: false, reason: "debounced_bounce" };
  // only real transitions after known previous state; seed initial state
  if (!prev) {
    lastStateByDevice.set(deviceId, { state, at: now });
    return { created: false, reason: "seed" };
  }
  if (prev.state === state) return { created: false, reason: "no_transition" };

  lastStateByDevice.set(deviceId, { state, at: now });

  // lookup owner by device
  const [rows] = await db.execute(
    `SELECT device_id, mac_address, device_name, location_label, location, owner_user_id FROM devices WHERE device_id = ? LIMIT 1`,
    [String(deviceId)],
  );
  const device = rows[0];
  if (!device?.owner_user_id) return { created: false, reason: "no_owner" };

  const name = device.device_name || device.device_id;
  const location = device.location_label || device.location || "Unlabeled location";
  const isOn = state === "ON";
  const title = isOn ? `Pump Turned ON — ${name}` : `Pump Turned OFF — ${name}`;
  const moistureText = moisture != null && Number.isFinite(Number(moisture)) ? ` Moisture ${Number(moisture).toFixed(1)}%.` : "";
  const tankText = tankLevel != null && Number.isFinite(Number(tankLevel)) ? ` Tank ${Number(tankLevel).toFixed(1)}%.` : "";
  const runtimeText = !isOn && flowDurationSec != null ? ` Runtime ${Math.max(0, Math.round(Number(flowDurationSec)))}s.` : "";
  const message = `${location}: pump is ${state} (${source}).${moistureText}${tankText}${runtimeText}`;

  const notif = await createNotification({
    userId: device.owner_user_id,
    deviceMac: device.mac_address || device.device_id,
    type: isOn ? "pump_on" : "pump_off",
    severity: isOn ? "success" : "warning",
    title,
    message,
    metadata: {
      deviceId: device.device_id,
      deviceName: name,
      locationLabel: location,
      newState: state,
      triggerReason: source,
      moisturePct: moisture,
      tankLevelPct: tankLevel,
      flowDurationSec,
      timestamp: new Date().toISOString(),
    },
  });
  return { created: Boolean(notif), notificationId: notif?.id || null };
}

module.exports = { notifyPumpTransition, normState, _lastStateByDevice: lastStateByDevice, _DEBOUNCE_MS: DEBOUNCE_MS };
