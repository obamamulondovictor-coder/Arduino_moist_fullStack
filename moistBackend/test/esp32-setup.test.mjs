import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const db = require("../config/db");
const app = require("../app");
const { issueSessionToken, deriveUserId } = require("../Middleware/auth");

const MAC = "AA:BB:CC:DD:EE:11";
const user = { id: deriveUserId("farmer@example.com"), email: "farmer@example.com", fullName: "Farmer One" };
const token = issueSessionToken(user);

describe("ESP32-WROOM browser setup API", () => {
  beforeEach(() => {
    db.execute = vi.fn();
  });

  it("POST /api/auth/session issues a stable user id and bearer token", async () => {
    const res = await request(app).post("/api/auth/session").send({
      email: user.email,
      fullName: user.fullName,
    });
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
    expect(res.body.token).toBeTruthy();
  });

  it("GET /api/firmware/latest returns flat manifest contract or 404", async () => {
    db.execute.mockResolvedValueOnce([[]]);
    const missing = await request(app).get("/api/firmware/latest");
    expect(missing.status).toBe(404);

    db.execute.mockResolvedValueOnce([[
      {
        version: "1.2.0",
        blob_url: "https://blob.example/irrigation_v1.2.0.bin",
        sha256: "a".repeat(64),
        min_flash_mb: 4,
        supported_chip: "ESP32",
      },
    ]]);
    const res = await request(app).get("/api/firmware/latest");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      version: "1.2.0",
      blobUrl: "https://blob.example/irrigation_v1.2.0.bin",
      sha256: "a".repeat(64),
      minFlashMB: 4,
      supportedChip: "ESP32",
    });
  });

  it("GET /api/devices/by-mac/:mac returns existing device and owner, else 404", async () => {
    db.execute.mockResolvedValueOnce([[]]);
    const missing = await request(app).get("/api/devices/by-mac/" + MAC);
    expect(missing.status).toBe(404);

    db.execute.mockResolvedValueOnce([[
      {
        device_id: MAC,
        mac_address: MAC,
        device_name: "Greenhouse A",
        owner_user_id: user.id,
        owner_name: user.fullName,
        location_label: "North Field",
      },
    ]]);
    const res = await request(app).get("/api/devices/by-mac/" + encodeURIComponent(MAC));
    expect(res.status).toBe(200);
    expect(res.body.data.device_name).toBe("Greenhouse A");
    expect(res.body.owner).toEqual({ id: user.id, name: user.fullName });
  });

  it("POST /api/devices/register requires auth and ignores client-supplied owner ID", async () => {
    const unauth = await request(app).post("/api/devices/register").send({
      macAddress: MAC,
      deviceName: "Greenhouse A",
    });
    expect(unauth.status).toBe(401);

    db.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);
    db.execute.mockResolvedValueOnce([[
      {
        device_id: MAC,
        mac_address: MAC,
        device_name: "Greenhouse A",
        location_label: "North Field",
        owner_user_id: user.id,
        owner_name: user.fullName,
        firmware_version: "1.2.0",
      },
    ]]);
    const res = await request(app)
      .post("/api/devices/register")
      .set("Authorization", "Bearer " + token)
      .send({
        macAddress: "aa-bb-cc-dd-ee-11",
        deviceName: "Greenhouse A",
        locationLabel: "North Field",
        firmwareVersion: "1.2.0",
        ownerId: "spoofed-owner",
        ownerUserId: "spoofed-owner",
      });
    expect(res.status).toBe(201);
    expect(res.body.data.owner_user_id).toBe(user.id);
    const insertSql = db.execute.mock.calls[0][0];
    expect(insertSql).toContain("ON DUPLICATE KEY UPDATE");
    const params = db.execute.mock.calls[0][1];
    expect(params).toContain(user.id);
    expect(params).not.toContain("spoofed-owner");
  });

  it("PATCH /api/devices/:mac/config updates name and location without re-flashing", async () => {
    const unauth = await request(app)
      .patch("/api/devices/" + encodeURIComponent(MAC) + "/config")
      .send({ deviceName: "New Name" });
    expect(unauth.status).toBe(401);

    let selects = 0;
    db.execute.mockImplementation(async (sql) => {
      if (sql.startsWith("UPDATE devices")) return [{ affectedRows: 1 }];
      selects += 1;
      return selects === 1
        ? [[{ device_id: MAC, mac_address: MAC, device_name: "Old Name", owner_user_id: user.id }]]
        : [[
            {
              device_id: MAC,
              mac_address: MAC,
              device_name: "New Name",
              location_label: "South Field",
              owner_user_id: user.id,
            },
          ]];
    });
    const res = await request(app)
      .patch("/api/devices/" + encodeURIComponent(MAC) + "/config")
      .set("x-session-token", token)
      .send({ deviceName: "New Name", locationLabel: "South Field" });
    expect(res.status).toBe(200);
    expect(res.body.data.device_name).toBe("New Name");
    expect(res.body.data.location_label).toBe("South Field");
    expect(db.execute.mock.calls[1][0]).toContain("UPDATE devices");
  });

  it("PATCH /api/devices/:mac/config rejects a different owner with 403", async () => {
    db.execute.mockResolvedValueOnce([[
      { device_id: MAC, mac_address: MAC, device_name: "Owned", owner_user_id: "usr_other" },
    ]]);
    const res = await request(app)
      .patch("/api/devices/" + encodeURIComponent(MAC) + "/config")
      .set("Authorization", "Bearer " + token)
      .send({ deviceName: "Hijack" });
    expect(res.status).toBe(403);
  });
});
