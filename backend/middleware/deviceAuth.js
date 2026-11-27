import { timingSafeEqual } from 'node:crypto';
import Device from '../models/Device.js';
import { hashKey } from '../controllers/deviceController.js';

// Devices send X-Device-Id and X-Device-Key on every request. An id alone proves nothing.
export async function deviceAuth(req, res, next) {
  const id = req.get('x-device-id');
  const key = req.get('x-device-key');
  const deny = () => res.status(401).json({ success: false, message: 'Device not authorized' });
  if (!id || !key) return deny();

  const device = await Device.findOne({ deviceId: String(id).toUpperCase(), isActive: true }).select('+keyHash');
  const given = Buffer.from(hashKey(key), 'hex');
  const stored = Buffer.from(device?.keyHash ?? '', 'hex');
  if (!device || stored.length !== given.length || !timingSafeEqual(stored, given)) return deny();

  req.device = device;
  next();
}
