import { randomUUID } from 'node:crypto';
import Device from '../models/Device.js';
import Student from '../models/Student.js';
import { audit, httpError, objectId } from '../utils/helpers.js';

const COMMAND_TTL_MS = 2 * 60_000;
const DEVICE_TYPE = { rfid: 'terminal', fingerprint: 'terminal', face: 'face-service' };

// Smallest free template slot on this sensor (AS608 slots start at 1).
async function freeTemplateId(device, student) {
  if (student.enrollment?.fingerprintSensor === device.deviceId && student.enrollment.fingerprintId != null) {
    return student.enrollment.fingerprintId; // re-enroll overwrites the student's own slot
  }
  const used = new Set(await Student.find({ 'enrollment.fingerprintSensor': device.deviceId }).distinct('enrollment.fingerprintId'));
  for (let id = 1; id <= device.fingerprintCapacity; id++) if (!used.has(id)) return id;
  throw httpError(409, 'Fingerprint sensor is full');
}

export async function start(req, res) {
  const { student: studentId, device: deviceId, method } = req.body ?? {};
  if (!DEVICE_TYPE[method]) throw httpError(400, 'Method must be rfid, fingerprint or face');

  const [student, device] = await Promise.all([Student.findById(objectId(studentId, 'student')), Device.findById(objectId(deviceId, 'device'))]);
  if (!student || student.status !== 'active') throw httpError(400, 'Student not found or not active');
  if (!device?.isActive) throw httpError(400, 'Device not found or disabled');
  if (device.type !== DEVICE_TYPE[method]) throw httpError(400, method === 'face' ? 'Face enrollment needs the face service' : 'This method needs an attendance terminal');
  if (!device.online) throw httpError(409, 'Device is offline');
  if (device.command?.status === 'pending' && device.command.expiresAt > new Date()) throw httpError(409, 'Device is busy with another enrollment');

  const now = new Date();
  device.command = {
    id: randomUUID(),
    type: `enroll_${method}`,
    student: student._id,
    templateId: method === 'fingerprint' ? await freeTemplateId(device, student) : undefined,
    issuedBy: req.admin._id,
    issuedAt: now,
    expiresAt: new Date(now.getTime() + COMMAND_TTL_MS),
    status: 'pending',
  };
  await device.save();
  await audit(req, `enrollment.start_${method}`, 'Student', student._id, { device: device.deviceId, commandId: device.command.id });
  res.status(201).json({ success: true, data: device.command });
}

export async function status(req, res) {
  const device = await Device.findById(objectId(req.params.deviceId, 'device'));
  if (!device) throw httpError(404, 'Device not found');
  const cmd = device.command;
  if (cmd?.status === 'pending' && cmd.expiresAt < new Date()) {
    cmd.status = 'expired';
    cmd.message = 'Nobody scanned in time';
    await device.save();
  }
  res.json({ success: true, data: cmd?.id ? cmd : null });
}

export async function cancel(req, res) {
  const device = await Device.findById(objectId(req.params.deviceId, 'device'));
  if (device?.command?.status === 'pending') {
    device.command.status = 'cancelled';
    await device.save();
    await audit(req, 'enrollment.cancel', 'Device', device._id, { commandId: device.command.id });
  }
  res.json({ success: true, data: device?.command ?? null });
}
