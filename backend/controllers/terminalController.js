// API used by ESP32 terminals and the face service (authenticated with middleware/deviceAuth.js).
import AuditLog from '../models/AuditLog.js';
import { getSettings } from '../models/Settings.js';
import Student from '../models/Student.js';
import { recordVerification } from '../services/attendance.js';
import { httpError } from '../utils/helpers.js';
import { broadcast } from '../utils/live.js';

const MODULE_STATES = ['ok', 'error', 'missing', 'disabled'];

export async function heartbeat(req, res) {
  const device = req.device;
  const { firmwareVersion, modules, fingerprintCapacity } = req.body ?? {};
  const wasOnline = device.online;

  device.lastHeartbeat = new Date();
  device.ipAddress = req.ip?.replace(/^::ffff:/, '');
  if (typeof firmwareVersion === 'string') device.firmwareVersion = firmwareVersion.slice(0, 40);
  if (modules && typeof modules === 'object') {
    device.modules = Object.fromEntries(
      Object.entries(modules).slice(0, 10).filter(([, v]) => MODULE_STATES.includes(v)).map(([k, v]) => [k.slice(0, 20), v])
    );
  }
  if (Number.isInteger(fingerprintCapacity) && fingerprintCapacity > 0 && fingerprintCapacity <= 3000) device.fingerprintCapacity = fingerprintCapacity;

  const cmd = device.command;
  if (cmd?.status === 'pending' && cmd.expiresAt < new Date()) {
    cmd.status = 'expired';
    cmd.message = 'Nobody scanned in time';
  }
  await device.save();
  if (!wasOnline) broadcast('device', { id: device._id, online: true });

  const settings = await getSettings();
  const pending = cmd?.status === 'pending';
  const student = pending ? await Student.findById(cmd.student, 'studentId fullName') : null;
  res.json({
    success: true,
    data: {
      serverTime: Date.now(), // the terminal sets its clock from this (no internet NTP on the LAN)
      methods: settings.methods,
      multiFactor: settings.multiFactor,
      command: pending ? { id: cmd.id, type: cmd.type, templateId: cmd.templateId, studentId: student?.studentId, studentName: student?.fullName } : null,
    },
  });
}

// One identity read from a sensor or camera.
export async function event(req, res) {
  const device = req.device;
  const { eventId, type, rfidUid, templateId, studentId, capturedAt } = req.body ?? {};
  if (typeof eventId !== 'string' || eventId.length < 8 || eventId.length > 64) throw httpError(400, 'eventId (8-64 chars) is required');

  let student = null;
  if (type === 'rfid' && device.type === 'terminal') {
    if (typeof rfidUid !== 'string' || !/^[0-9A-F]{8,20}$/i.test(rfidUid)) throw httpError(400, 'rfidUid must be hex');
    student = await Student.findOne({ 'enrollment.rfidUid': rfidUid.toUpperCase() });
  } else if (type === 'fingerprint' && device.type === 'terminal') {
    if (!Number.isInteger(templateId)) throw httpError(400, 'templateId must be an integer');
    student = await Student.findOne({ 'enrollment.fingerprintSensor': device.deviceId, 'enrollment.fingerprintId': templateId });
  } else if (type === 'face' && device.type === 'face-service') {
    if (typeof studentId !== 'string') throw httpError(400, 'studentId is required');
    student = await Student.findOne({ studentId: studentId.toUpperCase(), 'enrollment.faceAt': { $ne: null } });
  } else {
    throw httpError(400, 'Event type not allowed for this device');
  }

  const outcome = await recordVerification({ student, method: type, device, eventId, capturedAt });
  const reply = {
    result: outcome.result,
    student: outcome.student ? { studentId: outcome.student.studentId, fullName: outcome.student.fullName } : null,
    status: outcome.attendance?.status ?? null,
    remaining: outcome.remaining ?? null,
  };
  broadcast('verification', { ...reply, method: type, device: device.deviceId, at: new Date() });
  res.json({ success: true, data: reply });
}

// The device reports how an enrollment command ended.
export async function enrollResult(req, res) {
  const device = req.device;
  const { commandId, success, rfidUid, templateId, message } = req.body ?? {};
  const cmd = device.command;
  if (!cmd || cmd.id !== commandId) throw httpError(404, 'Unknown command');
  if (cmd.status !== 'pending') throw httpError(409, `Command already ${cmd.status}`);

  const student = await Student.findById(cmd.student);
  let failure = success ? null : String(message || 'Enrollment failed on the device').slice(0, 200);

  if (!failure && student?.status !== 'active') failure = 'Student is no longer active';
  if (!failure && cmd.type === 'enroll_rfid') {
    if (typeof rfidUid !== 'string' || !/^[0-9A-F]{8,20}$/i.test(rfidUid)) failure = 'Invalid card UID';
    else {
      const owner = await Student.findOne({ 'enrollment.rfidUid': rfidUid.toUpperCase(), _id: { $ne: student._id } });
      if (owner) failure = `Card already belongs to ${owner.studentId}`;
      else student.set({ 'enrollment.rfidUid': rfidUid.toUpperCase(), 'enrollment.rfidAt': new Date() });
    }
  }
  if (!failure && cmd.type === 'enroll_fingerprint') {
    if (templateId !== cmd.templateId) failure = 'Device stored the fingerprint in a different slot';
    else student.set({ 'enrollment.fingerprintSensor': device.deviceId, 'enrollment.fingerprintId': templateId, 'enrollment.fingerprintAt': new Date() });
  }
  if (!failure && cmd.type === 'enroll_face') student.set('enrollment.faceAt', new Date());

  if (!failure) {
    try {
      await student.save();
    } catch (err) {
      if (err.code !== 11000) throw err;
      failure = 'Already registered to another student';
    }
  }

  cmd.status = failure ? 'failed' : 'done';
  cmd.message = failure ?? 'Enrolled';
  await device.save();
  await AuditLog.create({
    actor: cmd.issuedBy,
    action: `enrollment.${cmd.type.replace('enroll_', '')}_${cmd.status}`,
    targetType: 'Student',
    targetId: String(cmd.student),
    details: { device: device.deviceId, commandId: cmd.id, message: cmd.message },
    ip: req.ip,
  });
  broadcast('enrollment', { device: String(device._id), commandId: cmd.id, status: cmd.status, message: cmd.message });
  res.json({ success: true, data: { status: cmd.status, message: cmd.message } });
}
