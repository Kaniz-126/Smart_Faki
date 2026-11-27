# Smart Biometric Attendance System — Progress

## Current phase: Software-first (user's choice, 2026-11-27)

Hardware phases 1–6 wait. Software is built first, in this order:

| Step | Content | Status |
|---|---|---|
| S1 | Backend foundation: Express, MongoDB, admin login (JWT + bcrypt), roles, rate limit, audit log | ✅ Done 2026-11-27: running on Atlas, admin login verified in the dashboard |
| S2 | Departments, courses, classes, class sessions, students (CRUD, soft delete) | ✅ Done 2026-11-27 |
| S3 | Attendance core: settings, rules, duplicate prevention, multi-factor, devices API, enrollment handshake | ✅ Done 2026-11-27, covered by tests/flow.test.js |
| S4 | Dashboard: login, layout, students, enrollment | ✅ Done 2026-11-27. Runs on Vite 7 (Vite 8's native binary is blocked by Windows Smart App Control) |
| S5 | Dashboard: classes/sessions, live attendance (SSE), history + corrections, reports (CSV, print to PDF) | ✅ Done 2026-11-27 |
| S6 | Dashboard: devices (key shown once), settings, admin profile + password change | ✅ Done 2026-11-27. Audit log is written but has no viewer page yet |
| S7 | Python face service (OpenCV YuNet + SFace, head-turn liveness) | ✅ Code done 2026-11-27: 7 unit tests + backend integration pass with fake embeddings. Not yet tried with a real webcam |

### Face service: first run
1. Dashboard → Devices: register `FACE-01`, type "Face recognition service", copy the key.
2. `cd face-service`, copy `.env.example` to `.env`, paste the key into `DEVICE_KEY`.
3. Models (once, ~38 MB):
   `Invoke-WebRequest https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx -OutFile models\face_detection_yunet_2023mar.onnx`
   `Invoke-WebRequest https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx -OutFile models\face_recognition_sface_2021dec.onnx`
   (venv: `python -m venv .venv` then `.venv\Scripts\python -m pip install -r requirements.txt`)
4. `.venv\Scripts\python face_service.py --check` → camera, backend, enrolled count.
5. `.venv\Scripts\python face_service.py` → window opens. Enroll from dashboard → Biometric enrollment → Face → Start.
6. Tests: `.venv\Scripts\python -m unittest test_face_service`.

### Web part: how to test without hardware
1. Dashboard: Departments → Courses → Classes → Students.
2. Devices: register `TERMINAL-001`, copy the key.
3. `cd backend` then `npm run device -- TERMINAL-001 <key> heartbeat` (repeat every <30 s to stay online).
4. Enrollment: start "RFID card", then `npm run device -- TERMINAL-001 <key> enroll A1B2C3D4`.
5. Live attendance: open a session, then `npm run device -- TERMINAL-001 <key> rfid A1B2C3D4`.
6. Tests: `npm test` in backend (uses a throwaway `<db>_test` database on the same cluster).

Original phase list (hardware phases resume after S7):

| Phase | Status |
|---|---|
| 0 Planning & environment | In progress |
| 1 ESP32 + RC522 | Not started |
| 2 ESP32 + AS608 | Not started |
| 3 TFT touchscreen | Blocked: waiting for 3.5" ILI9488 SPI module |
| 4 Firmware integration | Not started |
| 5 Local Wi-Fi (+ minimal backend skeleton) | Not started |
| 6 Face recognition | Not started |
| 7 Backend | Not started |
| 8 Admin dashboard | Not started |
| 9 Integration | Not started |
| 10 Testing | Not started |
| 11 Deployment | Not started |

## Decisions
- TFT: the 2.4" Uno parallel shield is rejected (too many GPIOs, touch needs ADC2, 5V buffers). Replacement: 3.5" ILI9488 SPI module, 3.3V. TFT SDO/MISO stays unconnected (ILI9488 does not release MISO).
- Display identified from photos (2026-11-27): "3.5'' TFT SPI 480X320 V1.0" board, XPT2046 touch, ILI9488 per seller (same PCB as LCDWiki MSP3520).
- Hardware confirmed by user (2026-11-27): AS608 6-wire 3.3 V, active buzzer, common-anode RGB LED, power from laptop USB. Full wiring + bring-up order in README.md.
- Terminal firmware (firmware/terminal/terminal.ino) written as one integrated sketch and compiled with ESP32 core 3.3.12 (86% flash). Not yet run on hardware. Wire and test one module at a time (README bring-up table).
- Face recognition: OpenCV YuNet + SFace (Python).
- Database: MongoDB Atlas (cloud), chosen 2026-11-27 because Smart App Control blocks the unsigned local mongod.exe. Consequence: the laptop server needs internet to save attendance; the ESP32 offline queue covers short outages. Switching back to local MongoDB = change MONGODB_URI only.
- Device auth: per-device API key + unique eventId. Plain HTTP on a trusted LAN only (documented limitation).
- Live updates: Server-Sent Events instead of Socket.IO (one-way server → dashboard, no extra library).
- Biometric data: the DB holds only references (card UID, sensor slot, face-enrolled date). Fingerprint templates stay in the AS608; face data will stay in the face service.
- Absent records are created when a session is closed (roster = active students of the course's department with the class's batch + section).
- Device protocol (for the ESP32 firmware): POST /api/device/heartbeat, /api/device/events, /api/device/enroll with X-Device-Id + X-Device-Key headers. See backend/controllers/terminalController.js.

## Environment (checked 2026-11-27)
- Arduino IDE installed, ESP32 core 3.3.12
- Node.js v24.19.0
- Python 3.14.3 (face service may need a 3.12 venv)
- Git: not installed
- MongoDB: Atlas (local mongod.exe blocked by Smart App Control)

## Pending hardware info
- AS608 pin labels and voltage
- ESP32 DevKit V1: 30 or 38 pins
- Buzzer type (active/passive, voltage), RGB LED type (common anode/cathode)
- Power supply details
