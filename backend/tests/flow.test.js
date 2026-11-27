// End-to-end check of the attendance rules against a throwaway database (<your db>_test, dropped before and after).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../app.js';
import Admin from '../models/Admin.js';

const skip = !process.env.MONGODB_URI && 'MONGODB_URI not set';
let server, base, adminToken;

async function req(method, path, body, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(adminToken && { Authorization: `Bearer ${adminToken}` }), ...headers },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}

before(async () => {
  if (skip) return;
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = `${uri.pathname.replace('/', '') || 'smart_attendance'}_test`;
  process.env.JWT_SECRET ||= 'test-secret';
  await mongoose.connect(uri.toString());
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  const admin = await Admin.create({ username: 'tester', name: 'Tester', passwordHash: 'x', role: 'superadmin' });
  adminToken = jwt.sign({ sub: admin._id.toString(), role: 'superadmin' }, process.env.JWT_SECRET);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  server?.close();
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('full attendance flow', { skip, timeout: 120_000 }, async () => {
  const dept = (await req('POST', '/api/departments', { code: 'cse', name: 'Computer Science' })).data;
  assert.equal(dept.code, 'CSE');
  const course = (await req('POST', '/api/courses', { code: 'CSE-101', title: 'Programming', department: dept._id })).data;
  const cls = (await req('POST', '/api/classes', { course: course._id, batch: '2024', section: 'a' })).data;
  const s1 = (await req('POST', '/api/students', { studentId: 'cse-001', fullName: 'Rahim Ahmed', department: dept._id, batch: '2024', section: 'A' })).data;
  const s2 = (await req('POST', '/api/students', { studentId: 'CSE-002', fullName: 'Karim Hasan', department: dept._id, batch: '2024', section: 'A', email: '' })).data;
  assert.equal((await req('POST', '/api/students', { studentId: 'CSE-001', fullName: 'Dup', department: dept._id, batch: '2024', section: 'A' })).status, 409);

  const { device, apiKey } = (await req('POST', '/api/devices', { deviceId: 'terminal-001', name: 'Room 301' })).data;
  const dev = { 'X-Device-Id': 'TERMINAL-001', 'X-Device-Key': apiKey };
  assert.equal((await req('POST', '/api/device/heartbeat', {}, { 'X-Device-Id': 'TERMINAL-001', 'X-Device-Key': 'wrong' })).status, 401);
  assert.equal((await req('POST', '/api/device/heartbeat', { modules: { rfid: 'ok' } }, dev)).data.command, null);

  // RFID enrollment through the command handshake
  const cmd = (await req('POST', '/api/enrollment', { student: s1._id, device: device._id, method: 'rfid' })).data;
  assert.equal((await req('POST', '/api/device/heartbeat', {}, dev)).data.command.id, cmd.id);
  assert.equal((await req('POST', '/api/device/enroll', { commandId: cmd.id, success: true, rfidUid: 'a1b2c3d4' }, dev)).data.status, 'done');
  const cmd2 = (await req('POST', '/api/enrollment', { student: s2._id, device: device._id, method: 'rfid' })).data;
  const dupCard = (await req('POST', '/api/device/enroll', { commandId: cmd2.id, success: true, rfidUid: 'A1B2C3D4' }, dev)).data;
  assert.equal(dupCard.status, 'failed');
  assert.match(dupCard.message, /CSE-001/);

  // Fingerprint slot allocation
  const fcmd = (await req('POST', '/api/enrollment', { student: s2._id, device: device._id, method: 'fingerprint' })).data;
  assert.equal(fcmd.templateId, 1);
  assert.equal((await req('POST', '/api/device/enroll', { commandId: fcmd.id, success: true, templateId: 1 }, dev)).data.status, 'done');

  const scan = (eventId, body) => req('POST', '/api/device/events', { eventId, ...body }, dev);
  assert.equal((await scan('evt-00000001', { type: 'rfid', rfidUid: 'A1B2C3D4' })).data.result, 'no_session');

  const session = (await req('POST', '/api/sessions', { class: cls._id })).data;
  assert.equal((await req('POST', '/api/sessions', { class: cls._id })).status, 409);
  const course2 = (await req('POST', '/api/courses', { code: 'CSE-102', title: 'Lab', department: dept._id })).data;
  const cls2 = (await req('POST', '/api/classes', { course: course2._id, batch: '2024', section: 'A' })).data;
  assert.equal((await req('POST', '/api/sessions', { class: cls2._id })).status, 409);

  const marked = (await scan('evt-00000002', { type: 'rfid', rfidUid: 'A1B2C3D4' })).data;
  assert.equal(marked.result, 'marked');
  assert.equal(marked.status, 'present');
  assert.equal(marked.student.studentId, 'CSE-001');
  assert.equal((await scan('evt-00000002', { type: 'rfid', rfidUid: 'A1B2C3D4' })).data.result, 'duplicate_event');
  assert.equal((await scan('evt-00000003', { type: 'rfid', rfidUid: 'A1B2C3D4' })).data.result, 'already_marked');
  assert.equal((await scan('evt-00000004', { type: 'rfid', rfidUid: 'FFFFFFFF' })).data.result, 'unknown');
  assert.equal((await scan('evt-00000005', { type: 'face', studentId: 'CSE-001' })).status, 400); // terminals cannot send face results

  // Inactive student is refused
  await req('PATCH', `/api/students/${s2._id}/status`, { status: 'inactive' });
  assert.equal((await scan('evt-00000006', { type: 'fingerprint', templateId: 1 })).data.result, 'inactive');
  await req('PATCH', `/api/students/${s2._id}/status`, { status: 'active' });

  // Closing marks the missing student absent
  assert.equal((await req('POST', `/api/sessions/${session._id}/close`)).data.absent, 1);
  assert.equal((await scan('evt-00000007', { type: 'fingerprint', templateId: 1 })).data.result, 'no_session');

  const report = (await req('GET', '/api/reports?groupBy=student')).data;
  assert.deepEqual(report.map((r) => [r.label.split(' ')[0], r.present, r.absent]), [['CSE-001', 1, 0], ['CSE-002', 0, 1]]);

  const absentRec = (await req('GET', '/api/attendance?status=absent')).data.items[0];
  assert.equal((await req('PATCH', `/api/attendance/${absentRec._id}`, { status: 'excused' })).status, 400); // reason required
  assert.equal((await req('PATCH', `/api/attendance/${absentRec._id}`, { status: 'excused', note: 'Medical' })).data.status, 'excused');

  const summary = (await req('GET', '/api/dashboard/summary')).data;
  assert.equal(summary.students.active, 2);
  assert.equal(summary.devices[0].online, true);

  // Settings validation
  assert.equal((await req('PUT', '/api/settings', { methods: { rfid: false, fingerprint: false, face: false } })).status, 400);
  assert.equal((await req('PUT', '/api/settings', { lateAfterMinutes: 5 })).data.lateAfterMinutes, 5);

  // Multi-factor: RFID + fingerprint both needed
  const f2 = (await req('POST', '/api/enrollment', { student: s1._id, device: device._id, method: 'fingerprint' })).data;
  assert.equal(f2.templateId, 2);
  await req('POST', '/api/device/enroll', { commandId: f2.id, success: true, templateId: 2 }, dev);
  await req('PUT', '/api/settings', { multiFactor: { enabled: true, factors: ['rfid', 'fingerprint'] } });
  await req('POST', '/api/sessions', { class: cls._id });
  const first = (await scan('evt-00000010', { type: 'rfid', rfidUid: 'A1B2C3D4' })).data;
  assert.equal(first.result, 'need_more_factors');
  assert.deepEqual(first.remaining, ['fingerprint']);
  assert.equal((await scan('evt-00000011', { type: 'fingerprint', templateId: 2 })).data.result, 'marked');

  // Manual entry by an admin
  const open = (await req('GET', '/api/sessions?status=open')).data[0];
  const manual = (body) => req('POST', '/api/attendance/manual', { session: open._id, ...body });
  assert.equal((await manual({ studentId: 'cse-002', status: 'present' })).status, 400); // reason required
  assert.equal((await manual({ studentId: 'XYZ-999', status: 'present', note: 'x' })).status, 404);
  const m = await manual({ studentId: 'cse-002', status: 'present', note: 'Forgot card' });
  assert.equal(m.status, 201);
  assert.deepEqual(m.data.methods, ['manual']);
  assert.equal((await manual({ studentId: 'CSE-002', status: 'late', note: 'again' })).status, 409);

  // Admin management: nobody can lock themselves out
  const me = (await req('GET', '/api/admins')).data[0];
  assert.equal((await req('PATCH', `/api/admins/${me._id}`, { isActive: false })).status, 400);
  assert.equal((await req('POST', '/api/admins', { username: 'clerk', name: 'Clerk', password: 'short' })).status, 400);
  assert.equal((await req('POST', '/api/admins', { username: 'clerk', name: 'Clerk', password: 'longenough' })).data.role, 'admin');
  assert.ok((await req('GET', '/api/audit?action=attendance.')).data.items.some((l) => l.action === 'attendance.manual'));

  // Photo validation
  assert.equal((await req('PATCH', `/api/students/${s1._id}`, { photo: 'data:text/html;base64,PHNjcmlwdD4=' })).status, 400);
  assert.equal((await req('PATCH', `/api/students/${s1._id}`, { photo: 'data:image/jpeg;base64,/9j/4AAQ' })).status, 200);

  // Device removal
  const tempDev = (await req('POST', '/api/devices', { deviceId: 'TEMP-01', name: 'Temp' })).data.device;
  assert.equal((await req('DELETE', `/api/devices/${tempDev._id}`)).status, 200);
  assert.equal((await req('DELETE', `/api/devices/${tempDev._id}`)).status, 404);

  adminToken = null;
  assert.equal((await req('GET', '/api/students')).status, 401);
});
