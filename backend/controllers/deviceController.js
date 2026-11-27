import { createHash, randomBytes } from 'node:crypto';
import Device from '../models/Device.js';
import { audit, httpError, objectId, pick } from '../utils/helpers.js';
import { broadcast } from '../utils/live.js';

export const hashKey = (key) => createHash('sha256').update(key).digest('hex');
const newKey = () => randomBytes(24).toString('hex');

export async function list(req, res) {
  res.json({ success: true, data: await Device.find().sort({ isActive: -1, deviceId: 1 }) });
}

// The plain key is returned once only; the database keeps its hash.
export async function create(req, res) {
  const key = newKey();
  const device = await Device.create({ ...pick(req.body, ['deviceId', 'name', 'type']), keyHash: hashKey(key) });
  await audit(req, 'device.create', 'Device', device._id, { deviceId: device.deviceId, type: device.type });
  res.status(201).json({ success: true, data: { device, apiKey: key } });
}

export async function update(req, res) {
  const device = await Device.findById(objectId(req.params.id));
  if (!device) throw httpError(404, 'Device not found');
  const changes = pick(req.body, ['name', 'isActive']);
  device.set(changes);
  await device.save();
  await audit(req, 'device.update', 'Device', device._id, changes);
  res.json({ success: true, data: device });
}

export async function rotateKey(req, res) {
  const device = await Device.findById(objectId(req.params.id));
  if (!device) throw httpError(404, 'Device not found');
  const key = newKey();
  device.keyHash = hashKey(key);
  await device.save();
  await audit(req, 'device.rotate_key', 'Device', device._id);
  res.json({ success: true, data: { device, apiKey: key } });
}

export async function remove(req, res) {
  const device = await Device.findByIdAndDelete(objectId(req.params.id));
  if (!device) throw httpError(404, 'Device not found');
  await audit(req, 'device.delete', 'Device', device._id, { deviceId: device.deviceId });
  broadcast('device', { id: device._id, deleted: true });
  res.json({ success: true, data: null });
}
