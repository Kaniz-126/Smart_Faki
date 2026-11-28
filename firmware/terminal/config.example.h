// Copy this file to config.h (same folder) and fill in your values. config.h is not committed to git.
#pragma once

#define WIFI_SSID "X" // 2.4 GHz network; the ESP32 cannot join 5 GHz
#define WIFI_PASSWORD "123456789"

// The laptop's IP on the Wi-Fi network (ipconfig > IPv4 Address), NOT localhost.
#define SERVER_URL "http://192.168.0.101:5000"

// Register the terminal on the dashboard (Devices > ESP32 terminal) and paste its ID and the key shown once.
#define DEVICE_ID "XDS"
#define DEVICE_KEY "f0f613d2aafc30327cf86776b63d1ba50992029fa3fbe69d"