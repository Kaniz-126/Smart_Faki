"""Face recognition service for the Smart Attendance backend.

USB webcam -> YuNet (find faces) -> SFace (128-number face fingerprint) -> match -> head-turn liveness -> backend.
The service logs in to the backend as a 'face-service' device, so it uses the same heartbeat / events / enroll API as the ESP32.

Run:   .venv\\Scripts\\python face_service.py           (opens a window, press Q to quit)
Check: .venv\\Scripts\\python face_service.py --check   (camera + models + backend, no window)
"""
import json
import math
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
DETECTOR_MODEL = HERE / 'models' / 'face_detection_yunet_2023mar.onnx'
RECOGNIZER_MODEL = HERE / 'models' / 'face_recognition_sface_2021dec.onnx'
# shortcut: embeddings are stored unencrypted on this laptop only (never sent to the server); encrypt the file if the laptop is shared.
FACES_FILE = HERE / 'data' / 'faces.npz'

ENROLL_SAMPLES = 5
LIVENESS_SECONDS = 4.0
LIVENESS_MIN_TURN = 0.45  # spread of log(yaw ratio) needed; about a 20-25 degree head turn
COOLDOWN_SECONDS = 15
HEARTBEAT_SECONDS = 5


def load_env(path):
    """Minimal KEY=VALUE reader for face-service/.env."""
    env = {}
    if path.exists():
        for line in path.read_text(encoding='utf-8-sig').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                key, value = line.split('=', 1)
                env[key.strip()] = value.strip()
    return env


# ---------- pure helpers (unit-tested in test_face_service.py) ----------

def cosine(a, b):
    return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))


def best_match(embedding, gallery):
    """Return (studentId, score) of the closest enrolled face, or (None, 0.0) when nobody is enrolled."""
    best_id, best_score = None, 0.0
    for student_id, samples in gallery.items():
        score = max(cosine(embedding, s) for s in samples)
        if score > best_score:
            best_id, best_score = student_id, score
    return best_id, best_score


def yaw(face):
    """Head turn from YuNet landmarks: log(nose-to-right-eye / nose-to-left-eye). 0 = looking straight."""
    right_eye_x, left_eye_x, nose_x = face[4], face[6], face[8]
    to_right, to_left = nose_x - right_eye_x, left_eye_x - nose_x
    if to_right <= 1 or to_left <= 1:  # nose outside the eyes: turned a lot
        return 1.5 if to_right <= 1 else -1.5
    return math.log(to_right / to_left)


def liveness_passed(yaws):
    """A flat photo cannot turn its head: require the yaw to swing by LIVENESS_MIN_TURN."""
    return len(yaws) >= 5 and max(yaws) - min(yaws) >= LIVENESS_MIN_TURN


# ---------- storage ----------

def load_gallery():
    if not FACES_FILE.exists():
        return {}
    with np.load(FACES_FILE) as data:
        return {key: data[key] for key in data.files}


def save_gallery(gallery):
    FACES_FILE.parent.mkdir(exist_ok=True)
    tmp = FACES_FILE.with_name('faces.tmp.npz')
    np.savez(tmp, **gallery)
    tmp.replace(FACES_FILE)  # atomic swap: a crash mid-write never corrupts the enrolled faces


# ---------- backend ----------

class Backend:
    def __init__(self, url, device_id, key):
        self.url, self.headers = url.rstrip('/'), {'Content-Type': 'application/json', 'X-Device-Id': device_id, 'X-Device-Key': key}

    def post(self, path, body):
        req = urllib.request.Request(f'{self.url}/api/device/{path}', json.dumps(body).encode(), self.headers, method='POST')
        try:
            with urllib.request.urlopen(req, timeout=5) as res:
                return json.load(res)['data']
        except urllib.error.HTTPError as err:
            message = json.load(err).get('message', err.reason) if err.headers.get_content_type() == 'application/json' else err.reason
            raise RuntimeError(f'{err.code} {message}') from None
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            raise RuntimeError('Server unreachable') from None


# ---------- the service ----------

class FaceService:
    def __init__(self, env):
        self.backend = Backend(env.get('SERVER_URL', 'http://localhost:5000'), env.get('DEVICE_ID', ''), env.get('DEVICE_KEY', ''))
        self.camera_index = int(env.get('CAMERA_INDEX', '0'))
        self.threshold = float(env.get('MATCH_THRESHOLD', '0.40'))
        self.detector = cv2.FaceDetectorYN.create(str(DETECTOR_MODEL), '', (320, 240), 0.85)
        self.recognizer = cv2.FaceRecognizerSF.create(str(RECOGNIZER_MODEL), '')
        self.gallery = load_gallery()
        self.camera = None
        self.face_enabled = True
        self.command = None  # pending enroll_face command from the backend
        self.samples = []
        self.samples_at = 0.0
        self.challenge = None  # {'student', 'yaws', 'until'} while waiting for a head turn
        self.cooldown = {}  # studentId -> time until which repeat check-ins are skipped
        self.status = ('Starting...', (200, 200, 200))  # OpenCV's built-in font is ASCII only
        self.next_heartbeat = 0.0

    # --- camera ---
    def open_camera(self):
        self.camera = cv2.VideoCapture(self.camera_index, cv2.CAP_DSHOW if sys.platform == 'win32' else cv2.CAP_ANY)
        if not self.camera.isOpened():
            self.camera = None
            return
        # Cap at 640x480 so YuNet stays fast on 1080p webcams
        self.camera.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
        self.camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    def read_frame(self):
        if self.camera is None:
            self.open_camera()
        ok, frame = self.camera.read() if self.camera else (False, None)
        if not ok:
            if self.camera:
                self.camera.release()
            self.camera = None
            return None
        return frame

    def detect(self, frame):
        h, w = frame.shape[:2]
        self.detector.setInputSize((w, h))
        _, faces = self.detector.detect(frame)
        return [] if faces is None else list(faces)

    def embed(self, frame, face):
        return self.recognizer.feature(self.recognizer.alignCrop(frame, face)).flatten()

    # --- backend ---
    def heartbeat(self, camera_ok):
        if time.time() < self.next_heartbeat:
            return
        self.next_heartbeat = time.time() + HEARTBEAT_SECONDS
        try:
            data = self.backend.post('heartbeat', {'firmwareVersion': 'face-service 1.0', 'modules': {'camera': 'ok' if camera_ok else 'error'}})
        except RuntimeError as err:
            self.status = (f'Backend: {err}', (0, 0, 255))
            return
        self.face_enabled = data['methods']['face']
        cmd = data.get('command')
        if cmd and cmd['type'] == 'enroll_face' and (not self.command or self.command['id'] != cmd['id']):
            self.command, self.samples, self.challenge = cmd, [], None
        elif not cmd:
            self.command = None  # cancelled or expired on the dashboard

    def finish_enrollment(self, success, message):
        cmd, self.command = self.command, None
        if success:
            self.gallery[cmd['studentId']] = np.array(self.samples, dtype=np.float32)
            save_gallery(self.gallery)
        try:
            reply = self.backend.post('enroll', {'commandId': cmd['id'], 'success': success, 'message': message})
            self.status = (f"{cmd['studentName']}: {reply['message']}", (0, 160, 0) if reply['status'] == 'done' else (0, 0, 255))
        except RuntimeError as err:
            self.status = (f'Enrollment not confirmed: {err}', (0, 0, 255))

    # --- one frame ---
    def step(self, frame):
        faces = self.detect(frame)
        now = time.time()

        if self.command:  # enrollment mode
            if len(faces) != 1:
                self.status = ('Enrolling: exactly one face please' if faces else 'Enrolling: no face detected', (0, 165, 255))
                return faces
            if not self.samples or now - self.samples_at > 0.4:  # spread samples over a couple of seconds
                self.samples.append(self.embed(frame, faces[0]))
                self.samples_at = now
            self.status = (f"Enrolling {self.command['studentName']}: {len(self.samples)}/{ENROLL_SAMPLES}, move your head slightly", (255, 160, 0))
            if len(self.samples) >= ENROLL_SAMPLES:
                self.finish_enrollment(True, 'Face enrolled')
            return faces

        if not self.face_enabled:
            self.status = ('Face attendance is turned off in settings', (160, 160, 160))
            return faces
        if not faces:
            self.challenge = None
            self.status = ('No face detected', (200, 200, 200))
            return faces
        if len(faces) > 1:
            self.challenge = None
            self.status = ('Multiple faces detected: one person at a time', (0, 165, 255))
            return faces
        if not self.gallery:
            self.status = ('No faces enrolled yet', (160, 160, 160))
            return faces

        student, score = best_match(self.embed(frame, faces[0]), self.gallery)
        if score < self.threshold:
            self.challenge = None
            self.status = ('Low confidence, come closer' if score >= self.threshold - 0.1 else 'Unknown person', (0, 0, 255))
            return faces
        if self.cooldown.get(student, 0) > now:
            self.status = (f'{student}: already checked in', (0, 160, 0))
            return faces

        if not self.challenge or self.challenge['student'] != student:
            self.challenge = {'student': student, 'yaws': [], 'until': now + LIVENESS_SECONDS}
        self.challenge['yaws'].append(yaw(faces[0]))
        if liveness_passed(self.challenge['yaws']):
            self.challenge = None
            self.check_in(student)
        elif now > self.challenge['until']:
            self.challenge = None
            self.status = ('Liveness failed: turn your head left and right', (0, 0, 255))
        else:
            self.status = (f'Face detected ({score:.2f}). Turn your head slowly left and right', (255, 160, 0))
        return faces

    def check_in(self, student):
        try:
            reply = self.backend.post('events', {'eventId': str(uuid.uuid4()), 'type': 'face', 'studentId': student})
        except RuntimeError as err:
            self.status = (f'Not saved: {err}', (0, 0, 255))  # never claim success without the server
            return
        name = (reply.get('student') or {}).get('fullName', student)
        status = (reply.get('status') or '').upper()
        remaining = ', '.join(reply.get('remaining') or [])
        messages = {
            'marked': (f'{name}: {status}', (0, 160, 0)),
            'already_marked': (f'{name}: already checked in', (0, 160, 0)),
            'need_more_factors': (f'{name}: now use {remaining}', (255, 160, 0)),
            'no_session': (f'{name}: no open session', (0, 0, 255)),
            'inactive': (f'{name}: student is inactive', (0, 0, 255)),
            'method_disabled': ('Face check-in is turned off', (0, 0, 255)),
            'unknown': ('Not enrolled on the server', (0, 0, 255)),
        }
        self.status = messages.get(reply['result'], (reply['result'], (0, 0, 255)))
        if reply['result'] in ('marked', 'already_marked'):
            self.cooldown[student] = time.time() + COOLDOWN_SECONDS
        elif reply['result'] in ('inactive', 'no_session'):
            self.cooldown[student] = time.time() + 5

    def draw(self, frame, faces):
        for f in faces:
            x, y, w, h = map(int, f[:4])
            cv2.rectangle(frame, (x, y), (x + w, y + h), self.status[1], 2)
        cv2.rectangle(frame, (0, 0), (frame.shape[1], 34), (0, 0, 0), -1)
        cv2.putText(frame, self.status[0], (10, 23), cv2.FONT_HERSHEY_SIMPLEX, 0.6, self.status[1], 2)
        return frame

    def run(self):
        while True:
            frame = self.read_frame()
            self.heartbeat(frame is not None)
            if frame is None:
                self.status = ('Camera unavailable: check the USB webcam', (0, 0, 255))
                frame = np.zeros((240, 640, 3), np.uint8)
                faces = []
                time.sleep(1)
            else:
                faces = self.step(frame)
            cv2.imshow('Smart Attendance - Face', self.draw(frame, faces))
            if cv2.waitKey(1) & 0xFF in (ord('q'), ord('Q')):
                break
        if self.camera:
            self.camera.release()
        cv2.destroyAllWindows()


def check(service):
    """Startup self-test: models, camera, backend. Exit code 0 only if all pass."""
    ok = True
    frame = service.read_frame()
    print('Camera :', 'OK' if frame is not None else 'NOT AVAILABLE')
    ok &= frame is not None
    if frame is not None:
        print('Faces in one frame:', len(service.detect(frame)))
    try:
        data = service.backend.post('heartbeat', {'firmwareVersion': 'face-service 1.0', 'modules': {'camera': 'ok' if frame is not None else 'error'}})
        print('Backend: OK, face method', 'enabled' if data['methods']['face'] else 'DISABLED')
    except RuntimeError as err:
        print('Backend:', err)
        ok = False
    print('Enrolled faces on this laptop:', len(service.gallery))
    if service.camera:
        service.camera.release()
    return ok


if __name__ == '__main__':
    env = load_env(HERE / '.env')
    if not env.get('DEVICE_ID') or not env.get('DEVICE_KEY'):
        sys.exit('Set DEVICE_ID and DEVICE_KEY in face-service/.env (register a "Face recognition service" device on the dashboard Devices page).')
    service = FaceService(env)
    if '--check' in sys.argv:
        sys.exit(0 if check(service) else 1)
    service.run()
