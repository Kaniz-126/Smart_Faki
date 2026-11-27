# Smart_Faki: Smart Biometric Attendance System

University attendance system. An ESP32 terminal reads RFID cards and fingerprints, the laptop's webcam does face recognition, and a Node.js + MongoDB server records attendance shown live on a React admin dashboard.

| Folder | What |
|---|---|
| `backend/` | Node.js + Express API, MongoDB (Atlas) |
| `admin-dashboard/` | React + Vite admin dashboard |
| `face-service/` | Python + OpenCV face recognition (USB webcam on the laptop) |
| `firmware/terminal/` | ESP32 terminal firmware (Arduino) |

Project status and how to run the software: [docs/PROGRESS.md](docs/PROGRESS.md).

---

## Hardware wiring

> Pin plan for the parts below. The firmware compiles against it, but it has **not yet been tested on real hardware**. Check every module's printed labels against these tables before powering on.

### Components

| Part | Model | Interface | Supply |
|---|---|---|---|
| Controller | ESP32 DevKit V1 (30 or 38 pin) | – | USB 5 V from the laptop |
| Display | 3.5" TFT SPI 480×320 V1.0 (same board as LCDWiki MSP3520), ILI9488 driver | SPI | 3.3 V |
| Touch | XPT2046 (on the display board, chip U2) | SPI | 3.3 V |
| RFID | MFRC522 / RC522 | SPI | 3.3 V only |
| Fingerprint | AS608, 6-wire, 3.3 V | UART 57600 baud | 3.3 V |
| Buzzer | Active buzzer | GPIO through NPN transistor | 5 V (VIN) |
| Status light | RGB LED, common anode | 3 GPIO + 220 Ω | 3.3 V |
| Camera | USB webcam | **Laptop USB, not the ESP32** | – |

Extra parts: 1 × NPN transistor (2N2222 or BC547), 1 × 1 kΩ, 3 × 220 Ω, breadboard, jumper wires.

### Block diagram

```mermaid
flowchart LR
  LAPTOP_USB["Laptop USB (5 V)"] -->|USB cable| ESP["ESP32 DevKit V1"]
  ESP -->|"SPI bus + CS 21, DC 22, RST 4"| TFT["3.5in TFT (ILI9488)"]
  ESP -->|"SPI bus + T_CS 13"| TOUCH["XPT2046 touch"]
  ESP -->|"SPI bus + SDA 5, RST 27"| RFID["RC522 RFID"]
  ESP -->|"UART2: RX 16, TX 17"| FP["AS608 fingerprint"]
  ESP -->|"GPIO 25 via NPN"| BUZ["Active buzzer"]
  ESP -->|"GPIO 26 / 32 / 33 via 220 Ω"| LED["RGB LED (common anode)"]
  ESP <-.->|"Wi-Fi 2.4 GHz"| ROUTER["Wi-Fi router"]
  ROUTER <--> LAPTOP["Laptop: backend :5000, dashboard, face service"]
  CAM["USB webcam"] -->|USB| LAPTOP
```

### Complete wiring diagram

```
                              ESP32 DevKit V1
                        ┌──────────────────────────┐
   Laptop USB ─────────►│ USB                      │
                        │                          │
     3.3 V rail ◄───────┤ 3V3                  VIN ├───────► 5 V rail (buzzer only)
     GND rail   ◄───────┤ GND                  GND ├───────► GND rail
                        │                          │
   SPI SCK  (shared) ◄──┤ GPIO18            GPIO21 ├──► TFT CS
   SPI MOSI (shared) ◄──┤ GPIO23            GPIO22 ├──► TFT DC/RS
   SPI MISO (shared) ──►┤ GPIO19             GPIO4 ├──► TFT RESET
                        │                   GPIO13 ├──► Touch T_CS
                        │                    GPIO5 ├──► RC522 SDA (SS)
                        │                   GPIO27 ├──► RC522 RST
   AS608 TX ───────────►┤ GPIO16 (RX2)             │
   AS608 RX ◄───────────┤ GPIO17 (TX2)      GPIO25 ├──[1 kΩ]──► NPN base (buzzer)
                        │                   GPIO26 ├──[220 Ω]──► LED Red
                        │                   GPIO32 ├──[220 Ω]──► LED Green
                        │                   GPIO33 ├──[220 Ω]──► LED Blue
                        └──────────────────────────┘

   3.3 V rail ──► TFT VCC, TFT LED, RC522 3.3V, AS608 V+, RGB LED common (long leg)
   GND rail   ──► TFT GND, RC522 GND, AS608 GND, NPN emitter
   5 V rail   ──► Buzzer (+)          Buzzer (−) ──► NPN collector
```

### Shared SPI bus

The display, touch controller and RC522 share one SPI bus (ESP32 VSPI). Each device has its own chip-select pin.

```
ESP32 GPIO 18 (SCK)  ──┬── TFT SCK ──────── T_CLK ──── RC522 SCK
ESP32 GPIO 23 (MOSI) ──┼── TFT SDI(MOSI) ── T_DIN ──── RC522 MOSI
ESP32 GPIO 19 (MISO) ──┴─────────────────── T_DO ───── RC522 MISO
                         TFT SDO(MISO): NOT CONNECTED (ILI9488 does not release MISO)
```

### Display + touch (14-pin header)

| Display pin | Connect to | Note |
|---|---|---|
| VCC | 3.3 V | |
| GND | GND | |
| CS | GPIO 21 | |
| RESET | GPIO 4 | |
| DC/RS | GPIO 22 | |
| SDI(MOSI) | GPIO 23 | shared |
| SCK | GPIO 18 | shared |
| LED | 3.3 V | Backlight always on |
| SDO(MISO) | **not connected** | Would corrupt touch and RFID reads |
| T_CLK | GPIO 18 | shared |
| T_CS | GPIO 13 | |
| T_DIN | GPIO 23 | shared |
| T_DO | GPIO 19 | shared |
| T_IRQ | not connected | The firmware polls the touch controller |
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

### AS608 fingerprint (6-wire, 3.3 V)

Wire colours differ between sellers: follow the labels on the sensor board, not the colours.

| AS608 wire | Connect to | Note |
|---|---|---|
| V+ (VCC) | 3.3 V | |
| GND | GND | |
| TX | GPIO 16 (ESP32 RX2) | sensor TX → ESP32 RX |
| RX | GPIO 17 (ESP32 TX2) | ESP32 TX → sensor RX |
| TCH (WAK) | not connected | Finger-touch output, not needed |
| 3.3VT | not connected | Powers only the touch output |

If the firmware reports "Fingerprint: NOT FOUND", swap the TX and RX wires first. That is the most common mistake.

### Active buzzer

```
GPIO 25 ──[1 kΩ]── base ┐
                         NPN (2N2222 / BC547)
   Buzzer (−) ── collector
   NPN emitter ── GND
   Buzzer (+) ── VIN (5 V)
```

The NPN transistor lets the 3.3 V pin switch the 5 V buzzer. On BC547 and 2N2222 the pin order differs, so check the datasheet for E-B-C.

### RGB LED (common anode)

```
Long leg (common) ── 3.3 V
Red   leg ──[220 Ω]── GPIO 26
Green leg ──[220 Ω]── GPIO 32
Blue  leg ──[220 Ω]── GPIO 33
```

With a common-anode LED a pin set LOW lights the colour. The firmware handles this with `LED_COMMON_ANODE = true` in `terminal.ino`.

| Colour | Meaning |
|---|---|
| Blue | Idle, server online |
| Red (steady) | Idle, server offline, or check-in refused |
| Green | Attendance saved |
| Yellow | Saved offline / one more factor needed |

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
| 26 / 32 / 33 | RGB LED red / green / blue | out (LOW = on) |
| 27 | RC522 RST | out |
| Free | 14, 34, 35, 36, 39 | spare |
| Avoid | 0, 2, 12, 15 (boot strapping), 1, 3 (USB serial), 6–11 (flash) | – |

### Power

- Laptop USB powers everything during development. The display (~90 mA), RC522 (~26 mA) and AS608 (~120 mA peak) all run from the ESP32's 3.3 V pin.
- If the board resets when Wi-Fi starts or a finger is scanned (a brownout), use a powered USB hub or a 5 V / 2 A adapter, or give the modules their own 3.3 V regulator.
- **All grounds must be connected together.**
- Never apply 5 V to any ESP32 GPIO or to the RC522.

---

## Firmware setup

### 1. Libraries (Arduino IDE → Library Manager)

`TFT_eSPI` (Bodmer), `MFRC522` (GithubCommunity), `Adafruit Fingerprint Sensor Library`, `ArduinoJson` (v7).

### 2. Display settings

Copy [firmware/terminal/TFT_eSPI_User_Setup.h](firmware/terminal/TFT_eSPI_User_Setup.h) over `Documents\Arduino\libraries\TFT_eSPI\User_Setup.h`. Arduino compiles libraries separately, so these settings cannot live inside the sketch. Repeat this after every TFT_eSPI update.

### 3. Wi-Fi and device key

1. On the dashboard, open **Devices** and register `TERMINAL-001` as an **ESP32 terminal**. Copy the key it shows once.
2. Copy `firmware/terminal/config.example.h` to `config.h` in the same folder. Fill in the Wi-Fi name, password, key, and the laptop's IP (`ipconfig` → IPv4 Address).
3. The ESP32 needs a **2.4 GHz** network. The laptop and ESP32 must be on the same router.
4. Allow the backend through Windows Firewall. Run this once in an Administrator PowerShell:
   `New-NetFirewallRule -DisplayName "Smart Attendance backend" -Direction Inbound -Protocol TCP -LocalPort 5000 -Action Allow -Profile Private`
   The Wi-Fi network must also be set to **Private** in Windows.

### 4. Upload

Arduino IDE: open `firmware/terminal/terminal.ino`, choose board **ESP32 Dev Module** and the COM port, then press Upload. Open the Serial Monitor at 115200 baud.

### 5. Bring-up order (connect one part at a time)

| Step | Connect | Expected |
|---|---|---|
| 1 | ESP32 only, upload `firmware/tests/board_test` | Serial Monitor shows the chip info |
| 2 | + Display and touch, upload `terminal` | Home screen (RFID/Fingerprint show ERROR). Press BOOT once to calibrate touch |
| 3 | + RC522 | Serial `RC522: OK`. Tapping a card prints `Card: <UID>` |
| 4 | + AS608 | Serial `AS608: OK, capacity …`. Enroll a finger from the dashboard |
| 5 | + Buzzer, RGB LED | Beep and green light on a successful check-in |
| 6 | Backend running, session open | Check-ins appear live on the dashboard |

Touch calibration never blocks start-up. On the first boot, press the ESP32's **BOOT** button within 8 seconds and tap the four corners. The result is saved. To redo it later, hold BOOT while the terminal starts.

The Serial Monitor (115200 baud) prints the Wi-Fi name, server, module status and the reason Wi-Fi or the server cannot be reached. Open it, then press the **EN** (reset) button to see the boot log from the start.

If colours or the image are wrong with `ILI9488_DRIVER`, this PCB is also sold with an ST7796S controller. Change it to `ST7796_DRIVER` in the setup file before changing any wiring.
