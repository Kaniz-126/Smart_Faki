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

---

## Step-by-Step Wiring Guide (Your Exact Hardware List)

> **Your confirmed parts:** ESP32 DevKit V1, **R307S** fingerprint sensor, **RFID-RC522**, **1.3" I2C OLED (SH1106, 128×64)**, **Active Buzzer**, **DS3231 AT24C32 I2C RTC**, and **Laptop Webcam** (no ESP32-CAM needed). RGB LED is off (`USE_RGB_LED = false` in `terminal.ino`) so `GPIO 32` & `33` run the shared I2C bus (OLED + RTC). Note: If the 1.3" OLED is not plugged in yet, `terminal.ino` runs headless automatically and enables the screen as soon as you plug it in.

### 1. Visual Connection Diagrams

#### Option A: Device-by-Device Block Diagram (Which wire goes to which device)

```mermaid
flowchart LR
  ESP["ESP32 DevKit V1"]

  subgraph PWR["Power Rails (Breadboard)"]
    V3["3.3V Rail (from ESP32 3V3)"]
    V5["5V Rail (from ESP32 VIN)"]
    GND["Common GND Rail (from ESP32 GND)"]
  end

  subgraph OLED["1.3in I2C OLED (SH1106 128x64)"]
    OLED_PINS["GND=GND | VCC=3V3 | SCL=GPIO33 | SDA=GPIO32 (0x3C)"]
  end

  subgraph RTC["DS3231 AT24C32 RTC"]
    RTC_PINS["VCC=3V3 | GND=GND | SDA=GPIO32 | SCL=GPIO33 (0x68)"]
  end

  subgraph RFID["RFID-RC522 (3.3V ONLY)"]
    RFID_PINS["3.3V=3V3 | GND=GND | SDA=5 | RST=27 | SCK=18 | MOSI=23 | MISO=19"]
  end

  subgraph FP["R307S Fingerprint Sensor"]
    FP_PINS["Pin1 5V(Red)=VIN | Pin2 GND(Black)=GND | Pin3 TXD(Yellow)=GPIO16 | Pin4 RXD(White)=GPIO17"]
  end

  subgraph BUZ["Active Buzzer"]
    BUZ_PINS["SIG/+=GPIO25 | GND=GND"]
  end

  ESP --- PWR
  ESP -->|"Shared I2C: GPIO 32 (SDA), 33 (SCL) + 3V3"| OLED
  ESP -->|"Shared I2C: GPIO 32 (SDA), 33 (SCL) + 3V3"| RTC
  ESP -->|"SPI: GPIO 5, 27, 18, 23, 19"| RFID
  ESP -->|"UART2: GPIO 16, 17 + VIN 5V"| FP
  ESP -->|"GPIO 25"| BUZ
```

#### Option B: Physical ESP32 DevKit V1 Board Map (Left & Right Pins, Top to Bottom)

```
                               ┌────────────────────────┐
                               │    ESP32 DevKit V1     │
                               │      (USB at bottom)   │
                               ├──────────┬─────────────┤
              (unused)    EN  ─┤ 1     30 ├─ D23 (GPIO23)├──► RFID-RC522: MOSI
              (unused)    VP  ─┤ 2     29 ├─ D22 (GPIO22)│    (unused)
              (unused)    VN  ─┤ 3     28 ├─ TX0         │    (USB serial - leave free)
              (unused)   D34  ─┤ 4     27 ├─ RX0         │    (USB serial - leave free)
              (unused)   D35  ─┤ 5     26 ├─ D21 (GPIO21)│    (unused)
I2C SDA: OLED + DS3231 ◄► D32 ─┤ 6     25 ├─ D19 (GPIO19)◄──┤ RFID-RC522: MISO
I2C SCL: OLED + DS3231 ◄── D33 ─┤ 7     24 ├─ D18 (GPIO18)├──► RFID-RC522: SCK
    Active Buzzer: +   ◄── D25 ─┤ 8     23 ├─ D5  (GPIO5) ├──► RFID-RC522: SDA (SS)
              (unused)   D26  ─┤ 9     22 ├─ TX2 (GPIO17)├──► R307S Fingerprint: RXD (Pin 4)
      RFID-RC522: RST  ◄── D27 ─┤10     21 ├─ RX2 (GPIO16)◄──┤ R307S Fingerprint: TXD (Pin 3)
              (unused)   D14  ─┤11     20 ├─ D4  (GPIO4) │    (unused)
              (unused)   D12  ─┤12     19 ├─ D2          │    (unused)
              (unused)   D13  ─┤13     18 ├─ D15         │    (unused)
      Common GND Rail  ◄── GND ─┤14     17 ├─ GND         ├──► Common GND Rail (all module GNDs)
  5V Rail (R307S Red)  ◄── VIN ─┤15     16 ├─ 3V3         ├──► 3.3V Rail (OLED + DS3231 + RC522)
                               └──────────┴─────────────┘
                                          │USB│
                                          └───┘
```

> **Shared I2C bus (`D32`, `D33`):** Put `D32 (SDA)` in one breadboard row and `D33 (SCL)` in another row, then plug both the **1.3" OLED** and **DS3231 RTC** into those two rows. Press the ESP32 **BOOT** button (`GPIO 0`) any time to view the Device Info screen on the OLED.

### 2. Wire-by-Wire Connection Table (Connect One Module at a Time)

#### A. Power Rails (Breadboard)
| Breadboard Rail | Connect to ESP32 | What uses this rail |
|---|---|---|
| **3.3V (+) Rail** | `3V3` pin | 1.3" OLED `VCC`, DS3231 `VCC`, RC522 `3.3V` |
| **5V Rail** | `VIN` pin | R307S `5V` (Pin 1 / Red), 5V Active Buzzer `VCC` (if 3-pin module) |
| **GND (−) Rail** | `GND` pin | **Every module's `GND` must connect here** |

> **Warning:** **Never connect RC522 to `VIN` (5V).** It is strictly a **3.3V** device.

#### B. 1.3" I2C OLED Display (SH1106, 128×64)
> Check the label order on the PCB carefully (`GND, VCC, SCL, SDA`).

| OLED Pin | Connect to ESP32 | Purpose |
|---|---|---|
| `GND` | `GND` | Ground |
| `VCC` | `3V3` | Display power |
| `SCL` | `GPIO 33` (`D33`) | Shared I2C Clock (with DS3231) |
| `SDA` | `GPIO 32` (`D32`) | Shared I2C Data (with DS3231) |

#### C. RFID-RC522 Module
| RC522 Pin | Connect to ESP32 | Purpose |
|---|---|---|
| `3.3V` | `3V3` | **3.3V ONLY (never 5V!)** |
| `GND` | `GND` | Ground |
| `SDA` (SS) | `GPIO 5` | RFID Chip Select |
| `SCK` | `GPIO 18` | SPI Clock |
| `MOSI` | `GPIO 23` | SPI Data Out |
| `MISO` | `GPIO 19` | SPI Data In |
| `RST` | `GPIO 27` | RFID Reset |
| `IRQ` | Leave Unconnected | Not used |

#### D. R307S Fingerprint Sensor (6-Wire Cable)
> **Important difference from AS608:** Out of the box, the **R307S** uses **5V** on Pin 1 (`5V` / Red wire), not 3.3V. Always count pins 1–6 from the Red wire side on the white plug.

| R307S Pin | Position on Plug | Connect to ESP32 | Note |
|---|---|---|---|
| Pin 1 (`5V`) | 1st (Red) | `VIN` (5V) | Powers the R307S internal regulator |
| Pin 2 (`GND`) | 2nd (Black) | `GND` | Ground |
| Pin 3 (`TXD`) | 3rd wire | `GPIO 16` (`RX2`) | Sensor TX → ESP32 RX2 |
| Pin 4 (`RXD`) | 4th wire | `GPIO 17` (`TX2`) | ESP32 TX2 → Sensor RX |
| Pin 5 (`TOUCH`) | 5th wire | Leave Unconnected | Not needed |
| Pin 6 (`3.3V`) | 6th wire | Leave Unconnected | Not needed |

> If Serial Monitor prints `NOT FOUND` for the fingerprint sensor, swap the 3rd and 4th wires (`GPIO 16` ↔ `GPIO 17`). Default R307S baud rate is `57600` (already set in `terminal.ino`).

#### E. Active Buzzer
- **If you have a 3-pin Active Buzzer module (`VCC`, `GND`, `I/O` or `SIG`):**
  - `VCC` → `3V3` (or `VIN` 5V if labeled 5V)
  - `GND` → `GND`
  - `I/O` / `SIG` → `GPIO 25`
  *(Note: Some cheap 3-pin buzzer modules are active-LOW; if yours beeps continuously when idle, use a 2-pin buzzer or NPN transistor circuit from the main diagram above.)*
- **If you have a bare 2-pin Active Buzzer (`+` and `−`):**
  - **Safest (with NPN transistor):** `GPIO 25` → `1 kΩ` → NPN Base, Buzzer `(+)` → `VIN` (5V), Buzzer `(−)` → NPN Collector, NPN Emitter → `GND`.
  - **Quick test (3.3V buzzer only):** Buzzer `(+)` → `GPIO 25`, Buzzer `(−)` → `GND` (only if it draws < 20 mA).

#### F. DS3231 AT24C32 Real Time Clock (I2C)
> Shares `GPIO 32 (SDA)` and `GPIO 33 (SCL)` with the 1.3" OLED. Keep the battery installed so offline check-ins keep exact timestamps even if the server is unreachable on boot.

| DS3231 Pin | Connect to ESP32 | Note |
|---|---|---|
| `VCC` | `3V3` | 3.3V power |
| `GND` | `GND` | Ground |
| `SDA` | `GPIO 32` | Shared I2C Data |
| `SCL` | `GPIO 33` | Shared I2C Clock |
| `SQW` / `32K` | Leave Unconnected | Not used |

#### G. Face Recognition (Laptop Webcam — No ESP32-CAM Needed)
1. Plug your USB webcam into the laptop (or use the laptop's built-in webcam).
2. In the Admin Dashboard (**Devices**), register a device with ID `FACE-01` and type **Face recognition service**, then copy the API key.
3. Copy `face-service/.env.example` to `face-service/.env` and paste the key into `DEVICE_KEY`.
4. Run `face-service`:
   ```powershell
   cd f:\X\Smart_Faki\face-service
   .venv\Scripts\python.exe face_service.py --check
   .venv\Scripts\python.exe face_service.py
   ```
   A live webcam window opens on the laptop. When a student looks at the camera and turns their head slightly left/right, attendance is sent straight to the backend (`http://localhost:5000`).

---

## Complete Software Setup Guide (Any New PC / University Demo)

### Prerequisites
- **Node.js** (v20+ / v24)
- **Python 3.12** (recommended for OpenCV `face-service`)
- **Arduino IDE** with **ESP32 board package** installed

---

### Step 1: Backend & Database (`backend/`)
```powershell
cd backend
npm install
copy .env.example .env
```
1. Open `backend/.env` and set:
   - `MONGODB_URI` (your MongoDB Atlas connection string — make sure your current public IP is whitelisted in **MongoDB Atlas → Network Access**, and turn off VPN / Cloudflare WARP if you see `SSL alert number 80` or `MongooseServerSelectionError`).
   - `JWT_SECRET` (any long random string).
2. Create the first superadmin account (once per database):
   ```powershell
   npm run create-admin -- admin "Admin Name" superadmin
   ```
3. Start the backend server:
   ```powershell
   npm run dev
   ```
   *(Keep this terminal running. Once `admin-dashboard` is built in Step 2, the backend serves both the API and the dashboard at `http://localhost:5000`.)*

---

### Step 2: Admin Dashboard (`admin-dashboard/`)
```powershell
cd admin-dashboard
npm install
npm run build
```
- After `npm run build`, open **`http://localhost:5000`** in your browser and sign in.
- *(For frontend development with hot reload, run `npm run dev` and open `http://localhost:5173` instead.)*

---

### Step 3: Allow Port `5000` in Windows Firewall (Once per PC)
Without this rule, the ESP32 connects to Wi-Fi but shows **Offline** on the dashboard. Run once in an **Administrator PowerShell**:
```powershell
New-NetFirewallRule -DisplayName "Smart Attendance backend" -Direction Inbound -Protocol TCP -LocalPort 5000 -Action Allow -Profile Any
```

---

### Step 4: Register Devices in the Dashboard
Open **Devices** on the dashboard and register two devices:
1. **ESP32 Terminal:** Device ID `TERMINAL-001` (or `XDS`), Type **`ESP32 terminal`** → copy the generated API key.
2. **Webcam Face Service:** Device ID `FACE-01`, Type **`Face recognition service`** → copy the generated API key.

---

### Step 5: ESP32 Firmware (`firmware/terminal/`)
1. In **Arduino IDE → Library Manager**, install:
   - `Adafruit SH110X` (and accept `Adafruit GFX Library` dependency)
   - `MFRC522`
   - `Adafruit Fingerprint Sensor Library`
   - `ArduinoJson` (v7)
2. Copy `firmware/terminal/config.example.h` to `firmware/terminal/config.h` and fill in:
   - `WIFI_SSID` & `WIFI_PASSWORD` (**must be 2.4 GHz**; ESP32 cannot join 5 GHz).
   - `SERVER_URL`: run `ipconfig` on the laptop running `backend`, take its **IPv4 Address**, and set `"http://<LAPTOP_IPV4>:5000"`.
   - `DEVICE_ID` & `DEVICE_KEY` from Step 4.
3. Open `firmware/terminal/terminal.ino`, select **ESP32 Dev Module** and the COM port, then click **Upload**.
4. Open **Serial Monitor** at `115200` baud and press **EN** to confirm `RC522: OK`, `R307S/AS608: OK`, `DS3231 RTC: OK`, and `Server: online`.

---

### Step 6: Face Recognition Service (`face-service/`)
```powershell
cd face-service
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
mkdir models
Invoke-WebRequest https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx -OutFile models\face_detection_yunet_2023mar.onnx
Invoke-WebRequest https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx -OutFile models\face_recognition_sface_2021dec.onnx
copy .env.example .env
```
1. Open `face-service/.env` and paste the `FACE-01` key into `DEVICE_KEY`.
2. Close OBS / virtual camera or any other app using the webcam.
3. Verify and start:
   ```powershell
   .venv\Scripts\python.exe face_service.py --check
   .venv\Scripts\python.exe face_service.py
   ```
   *(If `--check` opens a black/virtual camera instead of your webcam, try `CAMERA_INDEX=1` or `2` in `face-service/.env`.)*

---

### Moving to Another PC / University Demo Checklist
When switching laptops or Wi-Fi networks (e.g. university viva):
1. **Use a 2.4 GHz mobile hotspot:** Connect both the host laptop and ESP32 to the same phone hotspot (campus Wi-Fi often blocks device-to-device traffic via Client/AP Isolation).
2. **Update IP & re-upload ESP32:** Run `ipconfig` on the new laptop → put the new IPv4 into `firmware/terminal/config.h` (`SERVER_URL`) → **re-upload `terminal.ino`**.
3. **Firewall:** Run the Step 3 `New-NetFirewallRule` command on the new laptop.
4. **MongoDB Atlas:** Ensure the hotspot's IP is allowed in Atlas **Network Access** (or temporarily allow `0.0.0.0/0` during the demo).
5. **Match Device Keys:** Use the same `backend/.env` Atlas DB (or update `config.h` and `face-service/.env` if registering new devices).
