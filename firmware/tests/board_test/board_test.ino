// Phase 0 check: proves driver, board selection and upload all work.
void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("=== ESP32 BOARD TEST ===");
  Serial.printf("Chip: %s rev %d, %d cores\n", ESP.getChipModel(), ESP.getChipRevision(), ESP.getChipCores());
  Serial.printf("Flash: %u bytes\n", ESP.getFlashChipSize());
  Serial.printf("Free heap: %u bytes\n", ESP.getFreeHeap());
  Serial.printf("PSRAM: %u bytes\n", ESP.getPsramSize());
}

void loop() {
  Serial.printf("alive, uptime %lu s\n", millis() / 1000);
  delay(2000);
}
