#include <Preferences.h>
#include <ArduinoJson.h>

static const char* NVS_NAMESPACE = "agrisense";
Preferences agriPrefs;
String agriName = "";
String agriLoc = "";
String agriOwner = "";
String serialLine = "";

void loadAgriNvsConfig() {
  agriPrefs.begin(NVS_NAMESPACE, false);
  agriName = agriPrefs.getString("name", AGRI_DEVICE_NAME);
  agriLoc = agriPrefs.getString("loc", "");
  agriOwner = agriPrefs.getString("owner", "");
  agriPrefs.end();
}

void sendSerialJson(JsonDocument& doc) {
  serializeJson(doc, Serial);
  Serial.println();
}

void handleAgriSerialCommand(const String& line) {
  StaticJsonDocument<512> request;
  if (deserializeJson(request, line) != DeserializationError::Ok) return;

  const char* cmd = request["cmd"] | "";
  if (strcmp(cmd, "GET_INFO") == 0) {
    StaticJsonDocument<768> response;
    response["status"] = "OK";
    response["cmd"] = "GET_INFO";
    response["name"] = agriName;
    response["loc"] = agriLoc;
    response["owner"] = agriOwner;
    response["device_id"] = AGRI_DEVICE_ID;
    response["firmware"] = FIRMWARE_VERSION;
    response["wifi"] = wifiConnected() ? "OK" : "NO";
    response["wifi_ssid"] = WIFI_SSID;
    response["nvs"] = "OK";
    sendSerialJson(response);
    return;
  }

  if (strcmp(cmd, "SET_CONFIG") == 0) {
    if (request.containsKey("name")) agriName = String(request["name"] | "");
    if (request.containsKey("location")) agriLoc = String(request["location"] | "");
    if (request.containsKey("ownerId")) agriOwner = String(request["ownerId"] | "");
    if (request.containsKey("owner")) agriOwner = String(request["owner"] | "");
    if (request.containsKey("ownerName") && agriOwner.length() == 0) {
      agriOwner = String(request["ownerName"] | "");
    }

    agriPrefs.begin(NVS_NAMESPACE, false);
    agriPrefs.putString("name", agriName);
    agriPrefs.putString("loc", agriLoc);
    agriPrefs.putString("owner", agriOwner);
    agriPrefs.end();

    StaticJsonDocument<512> response;
    response["status"] = "OK";
    response["cmd"] = "SET_CONFIG";
    response["name"] = agriName;
    response["loc"] = agriLoc;
    response["owner"] = agriOwner;
    response["nvs"] = "OK";
    sendSerialJson(response);
  }
}

void pollAgriSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      serialLine.trim();
      if (serialLine.length() > 0) handleAgriSerialCommand(serialLine);
      serialLine = "";
    } else if (serialLine.length() < 512) {
      serialLine += c;
    }
  }
}
