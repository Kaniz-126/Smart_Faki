# Smart_Faki: Smart Biometric Attendance System

University attendance system. An ESP32 terminal reads RFID cards and fingerprints, the laptop's webcam does face recognition, and a Node.js + MongoDB server records attendance shown live on a React admin dashboard.

Project status and how to run the software: [docs/PROGRESS.md](docs/PROGRESS.md).

---

## Hardware wiring

> **Status: draft pin plan, not yet tested on hardware.** Rows marked ⚠️ depend on module details still to be confirmed. Check every module's printed labels against these tables before powering on.

### Components

| Part | Model | Interface | Logic |
|---|---|---|---|
| Controller | ESP32 DevKit V1 (30 or 38 pin) | – | 3.3 V |
| Display | 3.5" TFT SPI 480×320 V1.0 (same board as LCDWiki MSP3520), ILI9488 driver | SPI | 3.3 V |
| Touch | XPT2046 (on the display board, chip U2) | SPI | 3.3 V |
| RFID | MFRC522 / RC522 | SPI | 3.3 V only |
| Fingerprint | AS608 ⚠️ exact module not yet identified | UART, 57600 baud | ⚠️ |
| Buzzer | ⚠️ active or passive not yet known | GPIO through NPN transistor | – |
| Status light | RGB LED ⚠️ common cathode assumed | 3 GPIO + 220 Ω | – |
| Camera | USB webcam | **Laptop USB, not the ESP32** | – |

### Block diagram

```mermaid
flowchart LR
  PSU["5 V / 2 A supply"] -->|5 V to VIN| ESP["ESP32 DevKit V1"]
  ESP -->|"SPI bus + CS 21, DC 22, RST 4"| TFT["3.5in TFT (ILI9488)"]
  ESP -->|"SPI bus + T_CS 13"| TOUCH["XPT2046 touch"]
  ESP -->|"SPI bus + SDA 5, RST 27"| RFID["RC522 RFID"]
  ESP -->|"UART2: RX 16, TX 17"| FP["AS608 fingerprint"]
  ESP -->|"GPIO 25 via NPN"| BUZ["Buzzer"]
  ESP -->|"GPIO 26 / 32 / 33 via 220 Ω"| LED["RGB LED"]
  ESP <-.->|"Wi-Fi 2.4 GHz"| ROUTER["Wi-Fi router"]
  ROUTER <--> LAPTOP["Laptop: backend, MongoDB link, dashboard, face service"]
  CAM["USB webcam"] -->|USB| LAPTOP
```

### Shared SPI bus

The display, touch controller and RC522 share one SPI bus (ESP32 VSPI). Each device has its own chip-select pin.

```
ESP32 GPIO 18 (SCK)  ──┬── TFT SCK ──── T_CLK ──── RC522 SCK
ESP32 GPIO 23 (MOSI) ──┼── TFT SDI(MOSI) ── T_DIN ── RC522 MOSI
ESP32 GPIO 19 (MISO) ──┴────────────── T_DO ──── RC522 MISO
                         TFT SDO(MISO): NOT CONNECTED (ILI9488 does not release MISO)

ESP32 GPIO 21 ── TFT CS        ESP32 GPIO 13 ── T_CS        ESP32 GPIO 5 ── RC522 SDA (SS)
```

### Display + touch (14-pin header)

| Display pin | Connect to | Note |
|---|---|---|
| VCC | 3.3 V | Seller spec: 3.3 V supply |
| GND | GND | |
| CS | GPIO 21 | |
| RESET | GPIO 4 | |
| DC/RS | GPIO 22 | |
| SDI(MOSI) | GPIO 23 | shared |
| SCK | GPIO 18 | shared |
| LED | 3.3 V | Backlight always on; transistor Q1 on the board switches it |
| SDO(MISO) | **not connected** | Would corrupt touch and RFID reads |
| T_CLK | GPIO 18 | shared |
| T_CS | GPIO 13 | |
| T_DIN | GPIO 23 | shared |
| T_DO | GPIO 19 | shared |
| T_IRQ | not connected | Optional, TFT_eSPI polls the touch controller |
| SD_CS / SD_MOSI / SD_MISO / SD_SCK | not connected | SD card not used |

### RC522 RFID

| RC522 pin | Connect to |
|---|---|
| 3.3V | 3.3 V (**never 5 V**) |
| GND | GND |
| SDA (SS) | GPIO 5 |
| SCK | GPIO 18 |
| MOSI | GPIO 23 |
| MISO | GPIO 19 |
| RST | GPIO 27 |
| IRQ | not connected |

### AS608 fingerprint ⚠️

| AS608 wire | Connect to | Note |
|---|---|---|
| V+ / VCC | 3.3 V **or** 5 V | ⚠️ Use the voltage printed on your module |
| GND | GND | |
| TX | GPIO 16 (ESP32 RX2) | ⚠️ If the module runs on 5 V, measure TX first. Above 3.3 V needs a divider (e.g. 10 kΩ / 20 kΩ) |
| RX | GPIO 17 (ESP32 TX2) | |
| TCH / WAK, 3.3VT | not connected | Finger-touch output, optional |

### Buzzer and RGB LED

```
GPIO 25 ──[1 kΩ]── base   NPN (2N2222 / BC547)
                   collector ── buzzer (−)      buzzer (+) ── 5 V or 3.3 V ⚠️ buzzer rating
                   emitter ──── GND

GPIO 26 ──[220 Ω]── LED Red
GPIO 32 ──[220 Ω]── LED Green
GPIO 33 ──[220 Ω]── LED Blue
                    LED common pin ── GND   (⚠️ common-anode LED: common pin to 3.3 V, logic inverted)
```

### Full ESP32 pin map

| GPIO | Used for | Direction |
|---|---|---|
| 4 | TFT RESET | out |
| 5 | RC522 SDA (SS) | out (boot-strapping pin, OK because the RC522 input keeps it high) |
| 13 | Touch T_CS | out |
| 16 | AS608 TX → ESP32 RX2 | in |
| 17 | ESP32 TX2 → AS608 RX | out |
| 18 | SPI SCK (shared) | out |
| 19 | SPI MISO (touch + RC522) | in |
| 21 | TFT CS | out |
| 22 | TFT DC/RS | out |
| 23 | SPI MOSI (shared) | out |
| 25 | Buzzer (through NPN) | out |
| 26 / 32 / 33 | RGB LED red / green / blue | out |
| 27 | RC522 RST | out |
| Free | 14, 34, 35, 36, 39 | spare |
| Avoid | 0, 2, 12, 15 (boot strapping), 1, 3 (USB serial), 6–11 (flash) | – |

### Power

- Feed the ESP32 a regulated **5 V / 2 A** supply on VIN, or use USB while developing.
- The display (~90 mA), RC522 (~26 mA) and a 3.3 V fingerprint module (~120 mA peak) all run from the ESP32's 3.3 V pin. If the board resets when Wi-Fi starts or a finger is scanned (a brownout), give the modules their own 3.3 V regulator.
- **All grounds must be connected together.**
- Never apply 5 V to any ESP32 GPIO.

### Display software settings (TFT_eSPI)

```cpp
#define ILI9488_DRIVER
#define TFT_MISO 19   // used by touch only; the TFT's own SDO stays unconnected
#define TFT_MOSI 23
#define TFT_SCLK 18
#define TFT_CS   21
#define TFT_DC   22
#define TFT_RST   4
#define TOUCH_CS 13
#define SPI_FREQUENCY       27000000
#define SPI_TOUCH_FREQUENCY  2500000
```

If colours or the image come out wrong with `ILI9488_DRIVER`, this same PCB is also sold with an ST7796S controller. Try `ST7796_DRIVER` before changing any wiring.
