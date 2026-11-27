// Smart Attendance ESP32 terminal
// RC522 card reader + R307S/AS608 fingerprint sensor + 1.3" SH1106 I2C OLED + DS3231 RTC, talking to the backend over Wi-Fi.
// Wiring: README.md. Wi-Fi and device key: config.h.
// Libraries: Adafruit SH110X, Adafruit GFX Library, MFRC522, Adafruit Fingerprint Sensor Library, ArduinoJson (v7).

#include <WiFi.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <Wire.h>
#include <LittleFS.h>
#include <sys/time.h>
#include <time.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <MFRC522.h>
#include <Adafruit_Fingerprint.h>
#include <ArduinoJson.h>
#include "config.h"

#define FIRMWARE_VERSION "1.0.0"

// ---------- pins (must match README.md) ----------
const int PIN_RFID_SS = 5, PIN_RFID_RST = 27;
const int PIN_BUZZER = 25;                         // active buzzer through an NPN transistor or 3.3V module: HIGH = sound
const int PIN_I2C_SDA = 32, PIN_I2C_SCL = 33;      // shared I2C bus: DS3231 RTC (0x68) + 1.3" SH1106 OLED (0x3C/0x3D)
const int PIN_BOOT_BUTTON = 0;                     // built-in BOOT button toggles device info screen
const bool USE_RGB_LED = false;                    // ponytail: off by default so GPIO 32/33 stay free for I2C (RTC + OLED)
const int PIN_LED_R = 26, PIN_LED_G = 32, PIN_LED_B = 33;
const bool LED_COMMON_ANODE = true;                // common leg on 3.3 V, so LOW lights a colour
// R307S / AS608 uses Serial2 on its default pins: GPIO16 = RX2 (from sensor TX), GPIO17 = TX2 (to sensor RX).

const unsigned long HEARTBEAT_MS = 5000, RESULT_MS = 3500, SAME_CARD_MS = 3000;
const int QUEUE_MAX = 200;
const char *QUEUE_FILE = "/queue.jsonl";

Adafruit_SH1106G oled(128, 64, &Wire, -1);
MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);
Adafruit_Fingerprint finger(&Serial2);

bool rfidOk = false, fingerOk = false, rtcOk = false, oledOk = false, serverOk = false, clockSynced = false;
bool methodRfid = true, methodFinger = true, methodFace = true;
uint16_t fingerCapacity = 127;
int queued = 0;
unsigned long nextHeartbeat = 0, nextSync = 0, screenUntil = 0, lastCardAt = 0;
String lastCard, serverError;
enum Screen { HOME, MESSAGE, INFO } screen = MESSAGE;
String homeState;  // what the home screen last showed, to redraw only on change

// ---------- LED, buzzer, and DS3231 RTC ----------
void led(bool r, bool g, bool b) {
  if (!USE_RGB_LED) return;
  digitalWrite(PIN_LED_R, r != LED_COMMON_ANODE);
  digitalWrite(PIN_LED_G, g != LED_COMMON_ANODE);
  digitalWrite(PIN_LED_B, b != LED_COMMON_ANODE);
}

uint8_t bcd2dec(uint8_t v) { return (v >> 4) * 10 + (v & 0x0F); }
uint8_t dec2bcd(uint8_t v) { return ((v / 10) << 4) | (v % 10); }

// Reads UTC time from DS3231 (0x68) using built-in Wire.h; avoids extra library dependency.
bool rtcRead(time_t &out) {
  Wire.beginTransmission(0x68);
  Wire.write(0x00);
  if (Wire.endTransmission() != 0 || Wire.requestFrom((uint8_t)0x68, (uint8_t)7) != 7) return false;
  struct tm t = {};
  t.tm_sec = bcd2dec(Wire.read() & 0x7F);
  t.tm_min = bcd2dec(Wire.read() & 0x7F);
  t.tm_hour = bcd2dec(Wire.read() & 0x3F);
  Wire.read();
  t.tm_mday = bcd2dec(Wire.read() & 0x3F);
  t.tm_mon = bcd2dec(Wire.read() & 0x1F) - 1;
  t.tm_year = bcd2dec(Wire.read()) + 100;
  if (t.tm_year < 124) return false;  // battery empty / unset (before 2024)
  out = mktime(&t);
  return true;
}

void rtcWrite(time_t nowSec) {
  struct tm *t = gmtime(&nowSec);
  if (!t || t->tm_year < 100) return;
  Wire.beginTransmission(0x68);
  Wire.write(0x00);
  Wire.write(dec2bcd(t->tm_sec));
  Wire.write(dec2bcd(t->tm_min));
  Wire.write(dec2bcd(t->tm_hour));
  Wire.write(dec2bcd(t->tm_wday + 1));
  Wire.write(dec2bcd(t->tm_mday));
  Wire.write(dec2bcd(t->tm_mon + 1));
  Wire.write(dec2bcd(t->tm_year - 100));
  Wire.endTransmission();
}

void beep(int ms) {
  Serial.printf("Beep: %d ms\n", ms);
  digitalWrite(PIN_BUZZER, HIGH);
  delay(ms);
  digitalWrite(PIN_BUZZER, LOW);
}

void beepTwice(int ms = 150) {
  beep(ms);
  delay(90);
  beep(ms);
}

// ---------- screens (128 x 64 monochrome SH1106 I2C OLED) ----------
// Color tags kept so all message callers stay uniform across display types.
const uint16_t C_GREEN = 1, C_RED = 2, C_ORANGE = 3, C_BLUE = 4, C_INK = 0;

void oledHeader(const String &left, const String &right = "") {
  oled.fillRect(0, 0, 128, 11, SH110X_WHITE);
  oled.setTextSize(1);
  oled.setTextWrap(false);
  oled.setTextColor(SH110X_BLACK, SH110X_WHITE);
  int maxLeft = right.length() ? max(1, 20 - (int)right.length()) : 21;
  oled.setCursor(2, 2);
  oled.print(left.substring(0, maxLeft));
  if (right.length()) {
    oled.setCursor(max(2, 126 - (int)right.length() * 6), 2);
    oled.print(right);
  }
  oled.setTextColor(SH110X_WHITE);
}

void oledLine(int16_t y, const String &text) {
  if (!text.length()) return;
  oled.setCursor(0, y);
  oled.print(text.substring(0, 21));
}

void showMessage(uint16_t bg, const String &title, const String &line1, const String &line2 = "", const String &line3 = "") {
  screen = MESSAGE;
  screenUntil = millis() + RESULT_MS;
  if (!oledOk) return;
  oled.clearDisplay();
  oledHeader(title);
  oledLine(16, line1);
  if (line1.length() > 21 && !line2.length()) {
    oledLine(27, line1.substring(21));
    oledLine(42, line3);
  } else {
    oledLine(29, line2);
    oledLine(43, line3);
  }
  oled.display();
}

void showHome() {
  bool online = WiFi.status() == WL_CONNECTED && serverOk;
  String state = String(online) + methodRfid + methodFinger + methodFace + queued + rfidOk + fingerOk + oledOk;
  if (screen == HOME && state == homeState) return;  // nothing changed: avoid I2C redraw
  homeState = state;
  screen = HOME;
  led(!online, false, online);  // idle: blue online, red offline
  if (!oledOk) return;

  oled.clearDisplay();
  oledHeader("SMART ATTEND", online ? "ONLINE" : "OFFLINE");
  String prompt = methodRfid && rfidOk ? (methodFinger && fingerOk ? "Tap card or finger" : "Tap your card")
                                       : (methodFinger && fingerOk ? "Place your finger" : "Use face camera");
  oledLine(16, prompt);
  oledLine(32, String("RF:") + (!rfidOk ? "ERR" : methodRfid ? "ON" : "OFF") + " FP:" +
                   (!fingerOk ? "ERR" : methodFinger ? "ON" : "OFF") + " FC:" + (methodFace ? "ON" : "OFF"));
  oledLine(50, queued ? (String("Queued: ") + String(queued) + " waiting") : String("[BOOT] Device info"));
  oled.display();
}

void showInfo() {
  screen = INFO;
  screenUntil = millis() + 15000;
  if (!oledOk) return;
  oled.clearDisplay();
  oledHeader("DEVICE INFO");
  oledLine(14, String("ID:") + DEVICE_ID + " " + (WiFi.status() == WL_CONNECTED ? String(WiFi.RSSI()) + "dBm" : String("NoWiFi")));
  oledLine(24, "IP:" + WiFi.localIP().toString());
  oledLine(34, String("Srv:") + (serverOk ? String("OK") : serverError));
  oledLine(44, String("RF:") + (rfidOk ? "OK" : "NO") + " FP:" + (fingerOk ? String(fingerCapacity) : "NO") + " RTC:" + (rtcOk ? "OK" : "NO"));
  oledLine(54, "Q:" + String(queued) + " Clk:" + (clockSynced ? "OK" : "NO"));
  oled.display();
}

void handleBootButton() {
  if (digitalRead(PIN_BOOT_BUTTON) != LOW) return;
  if (screen == INFO || screen == MESSAGE) screenUntil = 0;  // dismiss early back to home
  else showInfo();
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

void buildHeartbeat(JsonDocument &body) {
  body["firmwareVersion"] = FIRMWARE_VERSION;
  JsonObject modules = body["modules"].to<JsonObject>();
  modules["rfid"] = rfidOk ? "ok" : "missing";
  modules["fingerprint"] = fingerOk ? "ok" : "missing";
  modules["rtc"] = rtcOk ? "ok" : "missing";
  modules["oled"] = oledOk ? "ok" : "missing";
  modules["wifi"] = "ok";
  body["fingerprintCapacity"] = fingerCapacity;
}

// ponytail: keep-alive inside enrollment wait instead of full async state machine
bool enrollmentAlive(const String &cmdId, unsigned long &nextPing) {
  if (millis() < nextPing) return true;
  nextPing = millis() + HEARTBEAT_MS;
  JsonDocument body, reply;
  buildHeartbeat(body);
  if (post("heartbeat", body, reply) != 200) return true;  // transient blip: keep waiting locally
  JsonVariant cmd = reply["data"]["command"];
  return !cmd.isNull() && String(cmd["id"] | "") == cmdId;
}

void heartbeat() {
  JsonDocument body, reply;
  buildHeartbeat(body);
  bool wasOk = serverOk;
  int code = post("heartbeat", body, reply);
  if (code != 200) {
    if (wasOk || !nextHeartbeat) Serial.printf("Server: NOT reachable (%s, HTTP %d). Wi-Fi: %s\n", serverError.c_str(), code, wifiReason(WiFi.status()));
    return;
  }
  if (!wasOk) Serial.println("Server: online");

  JsonObject data = reply["data"];
  // The server's clock is authoritative; also sync the DS3231 backup clock if it drifted > 2 s.
  double serverMs = data["serverTime"];
  time_t serverSec = (time_t)(serverMs / 1000);
  time_t localNow = time(nullptr);
  timeval tv = {serverSec, 0};
  settimeofday(&tv, nullptr);
  clockSynced = true;
  if (rtcOk && (!localNow || labs((long)(serverSec - localNow)) > 2)) rtcWrite(serverSec);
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

// Send the oldest queued event; rewrite remaining lines without loading the whole file into RAM.
void syncQueue() {
  File f = LittleFS.open(QUEUE_FILE, FILE_READ);
  if (!f) { queued = 0; return; }
  String first = f.readStringUntil('\n');
  first.trim();
  JsonDocument event, reply;
  if (first.length() && deserializeJson(event, first) == DeserializationError::Ok) {
    int code = post("events", event, reply);
    if (code < 0 || code >= 500) {
      f.close();
      return;  // still offline: keep it
    }
    Serial.printf("Synced queued %s event: %s\n", (const char *)event["type"], (const char *)(reply["data"]["result"] | "rejected"));
  }
  File w = LittleFS.open("/queue.tmp", FILE_WRITE);
  bool ok = (bool)w;  // check before close(): closed File evaluates to false
  int remaining = 0;
  if (ok) {
    while (f.available()) {
      String line = f.readStringUntil('\n');
      line.trim();
      if (line.length()) {
        w.println(line);
        remaining++;
      }
    }
    w.close();
  }
  f.close();
  if (ok) {
    LittleFS.remove(QUEUE_FILE);
    if (remaining) LittleFS.rename("/queue.tmp", QUEUE_FILE);
    else LittleFS.remove("/queue.tmp");
    queued = remaining;
  } else {
    queued = countQueue();
  }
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
    if (result == "unknown") beepTwice(150);
    else beep(400);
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
  unsigned long until = millis() + 2500;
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
    beepTwice(150);
  } else {
    Serial.printf("Fingerprint: slot %d, confidence %d\n", finger.fingerID, finger.confidence);
    sendEvent("fingerprint", "", finger.fingerID);
  }
  waitFingerRemoved();
}

// ---------- enrollment commands from the dashboard ----------
// Returns 1 when a finger is ready, 0 on timeout, -1 when cancelled from the dashboard.
int waitFingerImage(unsigned long ms, const String &cmdId, unsigned long &nextPing) {
  unsigned long until = millis() + ms;
  while (millis() < until) {
    if (!enrollmentAlive(cmdId, nextPing)) return -1;
    if (finger.getImage() == FINGERPRINT_OK) return 1;
    delay(50);
  }
  return 0;
}

// Returns "" on success, otherwise the reason it failed (or "Cancelled").
String enrollFinger(int slot, const String &name, const String &cmdId, unsigned long &nextPing) {
  for (int pass = 1; pass <= 2; pass++) {
    showMessage(C_BLUE, "FINGERPRINT ENROLLMENT", name, pass == 1 ? "Place your finger" : "Place the SAME finger again");
    int waitRes = waitFingerImage(20000, cmdId, nextPing);
    if (waitRes < 0) return "Cancelled";
    if (waitRes == 0) return "No finger placed in time";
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
  String type = cmd["type"] | "", name = cmd["studentName"] | "", cmdId = cmd["id"] | "";
  unsigned long nextPing = millis() + HEARTBEAT_MS;
  JsonDocument body, reply;
  body["commandId"] = cmdId;

  if (type == "enroll_rfid") {
    showMessage(C_BLUE, "CARD ENROLLMENT", name, "Tap the new card on the reader");
    String uid;
    bool cancelled = false;
    for (unsigned long until = millis() + 60000; !uid.length() && millis() < until; delay(50)) {
      if (!enrollmentAlive(cmdId, nextPing)) { cancelled = true; break; }
      uid = readCardUid();
    }
    if (cancelled) { showMessage(C_INK, "CANCELLED", "Enrollment cancelled"); return; }
    body["success"] = uid.length() > 0;
    if (uid.length()) body["rfidUid"] = uid;
    else body["message"] = "No card tapped in time";
  } else if (type == "enroll_fingerprint") {
    int slot = cmd["templateId"];
    String error = enrollFinger(slot, name, cmdId, nextPing);
    if (error == "Cancelled") { showMessage(C_INK, "CANCELLED", "Enrollment cancelled"); return; }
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

  pinMode(PIN_BOOT_BUTTON, INPUT_PULLUP);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  gpio_set_drive_capability((gpio_num_t)PIN_BUZZER, GPIO_DRIVE_CAP_3);
  if (USE_RGB_LED) {
    pinMode(PIN_LED_R, OUTPUT);
    pinMode(PIN_LED_G, OUTPUT);
    pinMode(PIN_LED_B, OUTPUT);
    led(false, false, false);
  }

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.beginTransmission(0x68);
  rtcOk = Wire.endTransmission() == 0;
  time_t rtcSec = 0;
  if (rtcOk && rtcRead(rtcSec)) {
    timeval tv = {rtcSec, 0};
    settimeofday(&tv, nullptr);
    clockSynced = true;
    Serial.println("DS3231 RTC: OK, clock loaded");
  } else {
    Serial.println(rtcOk ? "DS3231 RTC: OK (time not set yet; will sync from server)" : "DS3231 RTC: NOT FOUND");
  }

  uint8_t oledAddr = 0;
  for (uint8_t addr : {0x3C, 0x3D}) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) { oledAddr = addr; break; }
  }
  oledOk = oledAddr != 0 && oled.begin(oledAddr, true);
  Serial.printf("SH1106 OLED: %s\n", oledOk ? "OK" : "NOT FOUND (will run headless until connected)");

  // Start joining Wi-Fi first; it connects in the background while the hardware initialises.
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  SPI.begin(18, 19, 23);
  rfid.PCD_Init();
  delay(50);
  byte version = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  rfidOk = version != 0x00 && version != 0xFF;
  Serial.printf("RC522: %s (version 0x%02X)\n", rfidOk ? "OK" : "NOT FOUND (check soldering, 3.3V, SDA=5 SCK=18 MOSI=23 MISO=19 RST=27)", version);

  for (uint32_t baud : {57600UL, 9600UL, 115200UL}) {
    finger.begin(baud);
    Serial2.begin(baud, SERIAL_8N1, 16, 17);
    if (finger.verifyPassword()) {
      fingerOk = true;
      Serial.printf("R307S/AS608: OK at %lu baud\n", (unsigned long)baud);
      break;
    }
  }
  if (fingerOk && finger.getParameters() == FINGERPRINT_OK) fingerCapacity = finger.capacity;
  Serial.printf("R307S/AS608: %s, capacity %d\n", fingerOk ? "OK" : "NOT FOUND", fingerCapacity);

  if (!LittleFS.begin(true)) Serial.println("LittleFS failed: offline queue disabled");
  queued = countQueue();

  showMessage(configMissing ? C_RED : C_INK, configMissing ? "config.h MISSING" : "Connecting Wi-Fi", WIFI_SSID,
              String("RF:") + (rfidOk ? "OK" : "ERR") + " FP:" + (fingerOk ? "OK" : "ERR"));
  for (int i = 0; i < 30 && WiFi.status() != WL_CONNECTED; i++) delay(500);
  if (WiFi.status() == WL_CONNECTED) Serial.printf("Wi-Fi: connected, ESP32 IP %s\n", WiFi.localIP().toString().c_str());
  else Serial.printf("Wi-Fi: %s. Will keep retrying.\n", wifiReason(WiFi.status()));
  beep(120);  // confirms buzzer still works after Wi-Fi & sensors start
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
  handleBootButton();
  if (rfidOk) pollCard();
  if (fingerOk) pollFinger();
}
