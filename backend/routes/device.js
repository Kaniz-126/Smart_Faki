// Endpoints for ESP32 terminals and the face service.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { deviceAuth } from '../middleware/deviceAuth.js';
import { enrollResult, event, heartbeat } from '../controllers/terminalController.js';

const router = Router();

router.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false })); // per IP, slows key guessing
router.use(deviceAuth);
router.post('/heartbeat', heartbeat);
router.post('/events', event);
router.post('/enroll', enrollResult);

export default router;
