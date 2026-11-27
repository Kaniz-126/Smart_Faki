// Copy this file to config.h (same folder) and fill in your values. config.h is not committed to git.
#pragma once

#define WIFI_SSID     "your-wifi-name"      // 2.4 GHz network; the ESP32 cannot join 5 GHz
#define WIFI_PASSWORD "your-wifi-password"

// The laptop's IP on the Wi-Fi network (ipconfig > IPv4 Address), NOT localhost.
#define SERVER_URL "http://192.168.1.100:5000"

// Register the terminal on the dashboard (Devices > ESP32 terminal) and paste its ID and the key shown once.
#define DEVICE_ID  "TERMINAL-001"
#define DEVICE_KEY "paste-the-device-key-here"
