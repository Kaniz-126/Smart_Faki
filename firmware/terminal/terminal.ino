// Smart Attendance ESP32 terminal
// RC522 card reader + AS608 fingerprint sensor + 3.5" ILI9488 touch screen, talking to the backend over Wi-Fi.
// Wiring: README.md. Display pins: TFT_eSPI_User_Setup.h. Wi-Fi and device key: config.h.
// Libraries: TFT_eSPI, MFRC522, Adafruit Fingerprint Sensor Library, ArduinoJson (v7).

#include <WiFi.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <sys/time.h>
#include <time.h>
#include <TFT_eSPI.h>
#include <MFRC522.h>
#include <Adafruit_Fingerprint.h>
#include <ArduinoJson.h>
#include "config.h"

#define FIRMWARE_VERSION "1.0.0"

// ---------- pins (must match README.md) ----------
const int PIN_RFID_SS = 5, PIN_RFID_RST = 27;
const int PIN_BUZZER = 25;                         // active buzzer through an NPN transistor: HIGH = sound
const int PIN_LED_R = 26, PIN_LED_G = 32, PIN_LED_B = 33;
const bool LED_COMMON_ANODE = true;                // common leg on 3.3 V, so LOW lights a colour
// AS608 uses Serial2 on its default pins: GPIO16 = RX2 (from sensor TX), GPIO17 = TX2 (to sensor RX).

const unsigned long HEARTBEAT_MS = 5000, RESULT_MS = 3500, SAME_CARD_MS = 3000;
const int QUEUE_MAX = 200;
const char *QUEUE_FILE = "/queue.jsonl";

TFT_eSPI tft;
MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);
Adafruit_Fingerprint finger(&Serial2);
Preferences prefs;

bool rfidOk = false, fingerOk = false, serverOk = false, clockSynced = false;
bool methodRfid = true, methodFinger = true, methodFace = true;
uint16_t fingerCapacity = 127;
int queued = 0;
unsigned long nextHeartbeat = 0, nextSync = 0, screenUntil = 0, lastCardAt = 0;
String lastCard, serverError;
enum Screen { HOME, MESSAGE, INFO } screen = MESSAGE;
String homeState;  // what the home screen last showed, to redraw only on change

// ---------- LED and buzzer ----------
void led(bool r, bool g, bool b) {
  digitalWrite(PIN_LED_R, r != LED_COMMON_ANODE);
  digitalWrite(PIN_LED_G, g != LED_COMMON_ANODE);
  digitalWrite(PIN_LED_B, b != LED_COMMON_ANODE);
}

void beep(int ms) {
  digitalWrite(PIN_BUZZER, HIGH);
  delay(ms);
  digitalWrite(PIN_BUZZER, LOW);
}

// ---------- screens (480 x 320, landscape) ----------
const uint16_t C_GREEN = 0x1C47, C_RED = 0xB0C3, C_ORANGE = 0xD3A0, C_BLUE = 0x2A2F, C_INK = 0x18E6;

void showMessage(uint16_t bg, const String &title, const String &line1, const String &line2 = "", const String &line3 = "") {
  tft.fillScreen(bg);
  tft.setTextColor(TFT_WHITE, bg);
  tft.setTextDatum(MC_DATUM);
  tft.drawString(title, 240, 60, 4);
  tft.drawFastHLine(60, 90, 360, TFT_WHITE);
  tft.drawString(line1, 240, 140, 4);
  tft.drawString(line2, 240, 185, 4);
  tft.drawString(line3, 240, 230, 2);
  screen = MESSAGE;
  screenUntil = millis() + RESULT_MS;
}

void drawButton(int x, const char *label, bool enabled) {
  uint16_t fill = enabled ? C_BLUE : TFT_DARKGREY;
  tft.fillRoundRect(x, 240, 200, 60, 10, fill);
  tft.setTextColor(TFT_WHITE, fill);
  tft.drawString(label, x + 100, 270, 4);
}

void showHome() {
  bool online = WiFi.status() == WL_CONNECTED && serverOk;
  String state = String(online) + methodRfid + methodFinger + methodFace + queued + rfidOk + fingerOk;
  if (screen == HOME && state == homeState) return;  // nothing changed: avoid flicker
  homeState = state;
  screen = HOME;

  tft.fillScreen(C_INK);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TFT_WHITE, C_INK);
  tft.drawString("SMART ATTENDANCE", 16, 22, 4);
  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(online ? TFT_GREEN : TFT_RED, C_INK);
  tft.drawString(online ? "ONLINE" : "OFFLINE", 464, 22, 4);
  tft.drawFastHLine(0, 44, 480, TFT_DARKGREY);

  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TFT_WHITE, C_INK);
  String prompt = methodRfid && rfidOk ? (methodFinger && fingerOk ? "Tap your card or place your finger" : "Tap your card")
                                       : (methodFinger && fingerOk ? "Place your finger on the sensor" : "Use face recognition");
  tft.drawString(prompt, 240, 110, 4);
  tft.setTextColor(TFT_LIGHTGREY, C_INK);
  tft.drawString(String("Card: ") + (!rfidOk ? "ERROR" : methodRfid ? "on" : "off") + "    Fingerprint: " +
                     (!fingerOk ? "ERROR" : methodFinger ? "on" : "off") + "    Face: " + (methodFace ? "on" : "off"),
                 240, 165, 2);
  if (queued) {
    tft.setTextColor(TFT_ORANGE, C_INK);
    tft.drawString(String(queued) + " check-in(s) waiting to sync", 240, 200, 2);
  }
  drawButton(30, "FACE", methodFace);
  drawButton(250, "INFO", true);
  led(!online, false, online);  // idle: blue online, red offline
}

void showInfo() {
  tft.fillScreen(C_INK);
  tft.setTextColor(TFT_WHITE, C_INK);
  tft.setTextDatum(ML_DATUM);
  tft.drawString("DEVICE INFORMATION", 16, 24, 4);
  String lines[] = {
      String("Device ID:  ") + DEVICE_ID,
      "Firmware:  " + String(FIRMWARE_VERSION),
      "Wi-Fi:  " + (WiFi.status() == WL_CONNECTED ? String(WIFI_SSID) + " (" + WiFi.RSSI() + " dBm)" : String("not connected")),
      "IP address:  " + WiFi.localIP().toString(),
      String("Server:  ") + SERVER_URL + (serverOk ? String("  OK") : "  " + serverError),
      String("RFID reader:  ") + (rfidOk ? "OK" : "NOT FOUND") + "     Fingerprint:  " + (fingerOk ? "OK (" + String(fingerCapacity) + " slots)" : String("NOT FOUND")),
      "Offline queue:  " + String(queued) + "     Clock synced:  " + (clockSynced ? "yes" : "no"),
  };
  for (int i = 0; i < 7; i++) tft.drawString(lines[i], 16, 75 + i * 30, 2);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TFT_LIGHTGREY, C_INK);
  tft.drawString("Tap anywhere to go back", 240, 300, 2);
  screen = INFO;
  screenUntil = millis() + 15000;
}

// ---------- touch ----------
const int PIN_BOOT_BUTTON = 0;  // the BOOT button on the DevKit

bool bootPressedWithin(unsigned long ms) {
  for (unsigned long until = millis() + ms; millis() < until; delay(20))
    if (digitalRead(PIN_BOOT_BUTTON) == LOW) return true;
  return false;
}

// Calibration waits for 4 corner taps, so it only starts when someone presses BOOT: a missing or
// unwired touch panel must never freeze the terminal.
void setupTouch() {
  uint16_t cal[5] = {300, 3600, 300, 3600, 1};  // shortcut: rough default until calibrated once with BOOT
  prefs.begin("touch", false);
  bool stored = prefs.getBytes("cal", cal, sizeof cal) == sizeof cal;
  pinMode(PIN_BOOT_BUTTON, INPUT_PULLUP);
  Serial.println(stored ? "Touch: calibration loaded (hold BOOT now to redo it)" : "Touch: NOT calibrated, press BOOT within 8 s to calibrate");
  showMessage(C_INK, "Starting...", stored ? "Hold BOOT to recalibrate touch" : "Press BOOT to calibrate touch", stored ? "" : "(or wait 8 s to skip)");
  if (bootPressedWithin(stored ? 1500 : 8000)) {
    Serial.println("Touch: calibrating, tap the corners on the screen");
    tft.fillScreen(TFT_BLACK);
    tft.setTextColor(TFT_WHITE, TFT_BLACK);
    tft.setTextDatum(MC_DATUM);
    tft.drawString("Touch the corners as they appear", 240, 160, 4);
    tft.calibrateTouch(cal, TFT_MAGENTA, TFT_BLACK, 15);
    prefs.putBytes("cal", cal, sizeof cal);
    Serial.printf("Touch: saved {%u, %u, %u, %u, %u}\n", cal[0], cal[1], cal[2], cal[3], cal[4]);
  }
  tft.setTouch(cal);
  prefs.end();
}

void handleTouch() {
  uint16_t x, y;
  if (!tft.getTouch(&x, &y)) return;
  if (screen == INFO || screen == MESSAGE) {
    screenUntil = 0;  // any tap returns home
  } else if (y >= 240 && y <= 300 && x >= 30 && x <= 230) {
    if (methodFace) showMessage(C_BLUE, "FACE RECOGNITION", "Look at the laptop camera", "and turn your head slowly", "left and right. Result appears on the camera screen.");
    else showMessage(C_RED, "FACE CHECK-IN IS OFF", "Use your card or finger");
    screenUntil = millis() + 8000;
  } else if (y >= 240 && y <= 300 && x >= 250 && x <= 450) {
    showInfo();
  }
  delay(250);  // debounce
}

// ---------- backend ----------
// Returns the HTTP status, or -1 when the server could not be reached.
int post(const char *path, JsonDocument &body, JsonDocument &reply) {
  if (WiFi.status() != WL_CONNECTED) {
    serverError = "no Wi-Fi";
    return -1;
  }
  HTTPClient http;
  http.begin(String(SERVER_URL) + "/api/device/" + path);
  http.setConnectTimeout(2500);
  http.setTimeout(4000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Id", DEVICE_ID);
  http.addHeader("X-Device-Key", DEVICE_KEY);
  String payload;
  serializeJson(body, payload);
  int code = http.POST(payload);
  if (code > 0) deserializeJson(reply, http.getString());
  http.end();

  serverOk = code > 0 && code < 500 && code != 401;
  serverError = code == 401 ? "wrong device key" : code < 0 ? "unreachable" : code >= 500 ? "server error" : "";
  return code > 0 ? code : -1;
}

String nowIso() {
  time_t t = time(nullptr);
  char buf[25];
  strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%SZ", gmtime(&t));
  return buf;
}

void heartbeat() {
  JsonDocument body, reply;
  body["firmwareVersion"] = FIRMWARE_VERSION;
  JsonObject modules = body["modules"].to<JsonObject>();
  modules["rfid"] = rfidOk ? "ok" : "missing";
  modules["fingerprint"] = fingerOk ? "ok" : "missing";
  modules["tft"] = "ok";  // the display cannot be read back (its MISO is unconnected), so it is assumed working
  modules["wifi"] = "ok";
  body["fingerprintCapacity"] = fingerCapacity;
  bool wasOk = serverOk;
  int code = post("heartbeat", body, reply);
  if (code != 200) {
    if (wasOk || !nextHeartbeat) Serial.printf("Server: NOT reachable (%s, HTTP %d). Wi-Fi: %s\n", serverError.c_str(), code, wifiReason(WiFi.status()));
    return;
  }
  if (!wasOk) Serial.println("Server: online");

  JsonObject data = reply["data"];
  // The server's clock is the only clock on an offline LAN (no internet NTP).
  double serverMs = data["serverTime"];
  timeval tv = {(time_t)(serverMs / 1000), 0};
  settimeofday(&tv, nullptr);
  clockSynced = true;
  methodRfid = data["methods"]["rfid"];
  methodFinger = data["methods"]["fingerprint"];
  methodFace = data["methods"]["face"];
  if (!data["command"].isNull()) runCommand(data["command"]);
}

// ---------- offline queue (LittleFS, one JSON event per line) ----------
int countQueue() {
  File f = LittleFS.open(QUEUE_FILE, FILE_READ);
  if (!f) return 0;
  int n = 0;
  while (f.available()) n += f.read() == '\n';
  f.close();
  return n;
}

bool enqueue(JsonDocument &event) {
  if (queued >= QUEUE_MAX) return false;
  File f = LittleFS.open(QUEUE_FILE, FILE_APPEND);
  if (!f) return false;
  serializeJson(event, f);
  f.print('\n');
  f.close();
  queued++;
  return true;
}

// Send the oldest queued event; drop it only once the server has answered (accepted or rejected).
void syncQueue() {
  File f = LittleFS.open(QUEUE_FILE, FILE_READ);
  if (!f) return;
  String first = f.readStringUntil('\n');
  String rest = f.readString();
  f.close();
  JsonDocument event, reply;
  if (first.length() && deserializeJson(event, first) == DeserializationError::Ok) {
    int code = post("events", event, reply);
    if (code < 0 || code >= 500) return;  // still offline: keep it
    Serial.printf("Synced queued %s event: %s\n", (const char *)event["type"], (const char *)(reply["data"]["result"] | "rejected"));
  }
  File w = LittleFS.open(QUEUE_FILE, FILE_WRITE);
  w.print(rest);
  w.close();
  queued = countQueue();
}

// ---------- attendance events ----------
void showResult(JsonObject data, const char *method) {
  String result = data["result"] | "";
  String name = data["student"]["fullName"] | "";
  String id = data["student"]["studentId"] | "";
  String status = data["status"] | "";
  status.toUpperCase();
  String methodLabel = strcmp(method, "rfid") == 0 ? "Card" : "Fingerprint";

  if (result == "marked") {
    showMessage(C_GREEN, "ATTENDANCE SUCCESSFUL", name, "ID: " + id + "    " + status, "Method: " + methodLabel);
    led(false, true, false);
    beep(120);
  } else if (result == "already_marked" || result == "duplicate_event") {
    showMessage(C_BLUE, "ALREADY MARKED", name, "ID: " + id, "You are already checked in for this class");
    led(false, false, true);
    beep(60);
  } else if (result == "need_more_factors") {
    String next;
    for (JsonVariant m : data["remaining"].as<JsonArray>()) {
      if (next.length()) next += " + ";
      next += m.as<String>();
    }
    showMessage(C_ORANGE, "ONE MORE STEP", name, "Now use: " + next, "Both methods are required");
    led(true, true, false);
    beep(60);
  } else {
    String title = result == "unknown" ? "NOT RECOGNISED" : result == "inactive" ? "ACCOUNT INACTIVE" : result == "no_session" ? "NO OPEN CLASS" : "NOT ALLOWED";
    String why = result == "unknown" ? methodLabel + " is not registered"
               : result == "inactive" ? String("Please contact the office")
               : result == "no_session" ? String("No session is open for your class")
               : methodLabel + " check-in is turned off";
    showMessage(C_RED, title, name.length() ? name : why, name.length() ? why : String());
    led(true, false, false);
    beep(400);
  }
}

void sendEvent(const char *type, const String &rfidUid, int templateId) {
  JsonDocument event, reply;
  char eventId[48];
  snprintf(eventId, sizeof eventId, "%s-%08lx%08lx", DEVICE_ID, (unsigned long)esp_random(), (unsigned long)esp_random());
  event["eventId"] = eventId;  // unique: the server ignores a repeat of the same id
  event["type"] = type;
  if (rfidUid.length()) event["rfidUid"] = rfidUid;
  else event["templateId"] = templateId;
  if (clockSynced) event["capturedAt"] = nowIso();

  showMessage(C_INK, "Checking...", "");
  int code = post("events", event, reply);
  if (code == 200) {
    showResult(reply["data"], type);
  } else if (code < 0 || code >= 500) {
    // Never claim success without the server: say it is stored, not that attendance is saved.
    if (enqueue(event)) showMessage(C_ORANGE, "SAVED OFFLINE", "Server not reachable", "Will be sent automatically", "Attendance is NOT confirmed yet");
    else showMessage(C_RED, "OFFLINE QUEUE FULL", "Please inform the office");
    led(true, true, false);
    beep(250);
  } else {
    showMessage(C_RED, "REJECTED", reply["message"] | "Request refused", serverError);
    led(true, false, false);
    beep(400);
  }
}

String readCardUid() {
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return "";
  String uid;
  for (byte i = 0; i < rfid.uid.size; i++) {
    if (rfid.uid.uidByte[i] < 0x10) uid += '0';
    uid += String(rfid.uid.uidByte[i], HEX);
  }
  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();
  uid.toUpperCase();
  return uid;
}

void pollCard() {
  String uid = readCardUid();
  if (!uid.length()) return;
  if (uid == lastCard && millis() - lastCardAt < SAME_CARD_MS) return;  // card still lying on the reader
  lastCard = uid;
  lastCardAt = millis();
  Serial.println("Card: " + uid);
  if (!methodRfid) return showMessage(C_RED, "CARD CHECK-IN IS OFF", "Use another method");
  sendEvent("rfid", uid, 0);
}

void waitFingerRemoved() {
  unsigned long until = millis() + 4000;
  while (finger.getImage() != FINGERPRINT_NOFINGER && millis() < until) delay(50);
}

void pollFinger() {
  if (finger.getImage() != FINGERPRINT_OK) return;
  if (!methodFinger) {
    showMessage(C_RED, "FINGERPRINT CHECK-IN IS OFF", "Use another method");
  } else if (finger.image2Tz() != FINGERPRINT_OK) {
    showMessage(C_RED, "UNCLEAR FINGERPRINT", "Press the finger flat and try again");
    beep(200);
  } else if (finger.fingerFastSearch() != FINGERPRINT_OK) {
    Serial.println("Fingerprint: no match");
    showMessage(C_RED, "NOT RECOGNISED", "This fingerprint is not registered");
    led(true, false, false);
    beep(400);
  } else {
    Serial.printf("Fingerprint: slot %d, confidence %d\n", finger.fingerID, finger.confidence);
    sendEvent("fingerprint", "", finger.fingerID);
  }
  waitFingerRemoved();
}

// ---------- enrollment commands from the dashboard ----------
bool waitFingerImage(unsigned long ms) {
  unsigned long until = millis() + ms;
  while (millis() < until) {
    if (finger.getImage() == FINGERPRINT_OK) return true;
    delay(50);
  }
  return false;
}

// Returns "" on success, otherwise the reason it failed.
String enrollFinger(int slot, const String &name) {
  for (int pass = 1; pass <= 2; pass++) {
    showMessage(C_BLUE, "FINGERPRINT ENROLLMENT", name, pass == 1 ? "Place your finger" : "Place the SAME finger again");
    if (!waitFingerImage(20000)) return "No finger placed in time";
    if (finger.image2Tz(pass) != FINGERPRINT_OK) return "Image unclear, try again";
    if (pass == 1) {
      // One finger must never belong to two slots, or matching would return the wrong student.
      if (finger.fingerFastSearch() == FINGERPRINT_OK && finger.fingerID != slot) return "This finger is already enrolled in slot " + String(finger.fingerID);
      beep(80);
      showMessage(C_BLUE, "FINGERPRINT ENROLLMENT", name, "Remove your finger");
      waitFingerRemoved();
    }
  }
  if (finger.createModel() != FINGERPRINT_OK) return "The two scans did not match";
  if (finger.storeModel(slot) != FINGERPRINT_OK) return "Could not save in the sensor";
  return "";
}

void runCommand(JsonObject cmd) {
  String type = cmd["type"] | "", name = cmd["studentName"] | "";
  JsonDocument body, reply;
  body["commandId"] = cmd["id"];

  if (type == "enroll_rfid") {
    showMessage(C_BLUE, "CARD ENROLLMENT", name, "Tap the new card on the reader");
    String uid;
    for (unsigned long until = millis() + 60000; !uid.length() && millis() < until; delay(50)) uid = readCardUid();
    body["success"] = uid.length() > 0;
    if (uid.length()) body["rfidUid"] = uid;
    else body["message"] = "No card tapped in time";
  } else if (type == "enroll_fingerprint") {
    int slot = cmd["templateId"];
    String error = enrollFinger(slot, name);
    body["success"] = error.isEmpty();
    body["templateId"] = slot;
    if (error.length()) body["message"] = error;
  } else {
    return;  // face enrollment belongs to the face service
  }

  int code = post("enroll", body, reply);
  bool done = code == 200 && reply["data"]["status"] == "done";
  showMessage(done ? C_GREEN : C_RED, done ? "ENROLLED" : "ENROLLMENT FAILED", name,
              code == 200 ? (reply["data"]["message"] | "") : (reply["message"] | "Server unreachable"));
  led(!done, done, false);
  beep(done ? 120 : 400);
}

// ---------- setup and loop ----------
const char *wifiReason(wl_status_t s) {
  switch (s) {
    case WL_CONNECTED: return "connected";
    case WL_NO_SSID_AVAIL: return "network not found (wrong name, or it is 5 GHz only)";
    case WL_CONNECT_FAILED: return "connection failed (wrong password?)";
    case WL_CONNECTION_LOST: return "connection lost";
    case WL_DISCONNECTED: return "disconnected / still trying (check password)";
    default: return "not connected";
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.printf("\n=== Smart Attendance terminal %s ===\n", FIRMWARE_VERSION);
  Serial.printf("Wi-Fi: \"%s\"  Server: %s  Device: %s\n", WIFI_SSID, SERVER_URL, DEVICE_ID);
  bool configMissing = strstr(WIFI_SSID, "your-") || strstr(DEVICE_KEY, "paste-");
  if (configMissing) Serial.println("!!! config.h still has the example values: fill it in, save, upload again");

  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_B, OUTPUT);
  led(false, false, false);

  // Start joining Wi-Fi first; it connects in the background while the hardware initialises.
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  tft.init();
  tft.setRotation(1);  // landscape 480 x 320
  setupTouch();

  SPI.begin(18, 19, 23);  // same bus as the display
  rfid.PCD_Init();
  byte version = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  rfidOk = version != 0x00 && version != 0xFF;
  Serial.printf("RC522: %s (version 0x%02X)\n", rfidOk ? "OK" : "NOT FOUND", version);

  finger.begin(57600);
  fingerOk = finger.verifyPassword();
  if (fingerOk && finger.getParameters() == FINGERPRINT_OK) fingerCapacity = finger.capacity;
  Serial.printf("AS608: %s, capacity %d\n", fingerOk ? "OK" : "NOT FOUND", fingerCapacity);

  if (!LittleFS.begin(true)) Serial.println("LittleFS failed: offline queue disabled");
  queued = countQueue();

  showMessage(configMissing ? C_RED : C_INK, configMissing ? "config.h NOT FILLED IN" : "Connecting to Wi-Fi", WIFI_SSID,
              String("RFID: ") + (rfidOk ? "OK" : "NOT FOUND") + "   Fingerprint: " + (fingerOk ? "OK" : "NOT FOUND"));
  for (int i = 0; i < 30 && WiFi.status() != WL_CONNECTED; i++) delay(500);
  if (WiFi.status() == WL_CONNECTED) Serial.printf("Wi-Fi: connected, ESP32 IP %s\n", WiFi.localIP().toString().c_str());
  else Serial.printf("Wi-Fi: %s. Will keep retrying.\n", wifiReason(WiFi.status()));
  screenUntil = 0;
}

void loop() {
  unsigned long now = millis();
  if (now >= nextHeartbeat) {
    heartbeat();
    nextHeartbeat = millis() + HEARTBEAT_MS;
  }
  if (queued && serverOk && now >= nextSync) {
    syncQueue();
    nextSync = millis() + 1000;
  }
  if (screen == HOME || millis() > screenUntil) showHome();  // on the home screen it redraws only when the status changed
  handleTouch();
  if (rfidOk) pollCard();
  if (fingerOk) pollFinger();
}
