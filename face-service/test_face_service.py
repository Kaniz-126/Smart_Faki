"""Run: .venv\\Scripts\\python -m unittest test_face_service"""
import math
import tempfile
import unittest
from pathlib import Path

import numpy as np

import face_service as fs


def face_row(right_eye_x, nose_x, left_eye_x):
    row = np.zeros(15, np.float32)
    row[4], row[6], row[8] = right_eye_x, left_eye_x, nose_x
    return row


class Matching(unittest.TestCase):
    def test_picks_closest_student(self):
        a, b = np.array([1, 0, 0], np.float32), np.array([0, 1, 0], np.float32)
        gallery = {'CSE-001': np.stack([a]), 'CSE-002': np.stack([b])}
        student, score = fs.best_match(np.array([0.9, 0.1, 0], np.float32), gallery)
        self.assertEqual(student, 'CSE-001')
        self.assertGreater(score, 0.9)

    def test_empty_gallery_matches_nobody(self):
        self.assertEqual(fs.best_match(np.ones(3, np.float32), {}), (None, 0.0))


class Liveness(unittest.TestCase):
    def test_frontal_face_has_zero_yaw(self):
        self.assertAlmostEqual(fs.yaw(face_row(100, 130, 160)), 0.0)

    def test_turned_face_has_large_yaw(self):
        self.assertGreater(abs(fs.yaw(face_row(100, 150, 160))), 1.0)
        self.assertEqual(fs.yaw(face_row(100, 99, 160)), 1.5)  # nose beyond the eye

    def test_still_photo_fails_and_head_turn_passes(self):
        still = [fs.yaw(face_row(100, 130 + d, 160)) for d in (0, 0.5, -0.5, 0.3, 0)]
        self.assertFalse(fs.liveness_passed(still))
        turning = [fs.yaw(face_row(100, 130 + d, 160)) for d in (0, 5, 10, 0, -10)]
        self.assertTrue(fs.liveness_passed(turning))
        self.assertFalse(fs.liveness_passed(turning[:3]))  # too few frames


class Storage(unittest.TestCase):
    def test_gallery_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            fs.FACES_FILE = Path(tmp) / 'data' / 'faces.npz'
            fs.save_gallery({'CSE-001': np.ones((5, 128), np.float32)})
            loaded = fs.load_gallery()
            self.assertEqual(list(loaded), ['CSE-001'])
            self.assertEqual(loaded['CSE-001'].shape, (5, 128))


class Models(unittest.TestCase):
    def test_models_load_and_blank_frame_has_no_face(self):
        service = fs.FaceService({})
        self.assertEqual(service.detect(np.zeros((240, 320, 3), np.uint8)), [])


if __name__ == '__main__':
    unittest.main()
