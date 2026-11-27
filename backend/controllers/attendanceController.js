import Attendance, { STATUSES } from '../models/Attendance.js';
import Class from '../models/Class.js';
import ClassSession from '../models/ClassSession.js';
import Course from '../models/Course.js';
import Department from '../models/Department.js';
import Device from '../models/Device.js';
import Student from '../models/Student.js';
import { classIdsFor, populateForLive, rosterFilter } from '../services/attendance.js';
import { audit, dateKey, httpError, objectId, page } from '../utils/helpers.js';
import { broadcast } from '../utils/live.js';

const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;

// Shared filter parsing for history and reports.
async function buildFilter(q) {
  const filter = {};
  if (q.from || q.to) {
    if ((q.from && !DATE_RX.test(q.from)) || (q.to && !DATE_RX.test(q.to))) throw httpError(400, 'Dates must be YYYY-MM-DD');
    filter.attendanceDate = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) };
  }
  if (q.status) {
    if (!STATUSES.includes(q.status)) throw httpError(400, 'Invalid status');
    filter.status = q.status;
  }
  if (q.student) filter.student = objectId(q.student, 'student');
  if (q.session) filter.session = objectId(q.session, 'session');
  const classIds = await classIdsFor({
    department: q.department && objectId(q.department, 'department'),
    course: q.course && objectId(q.course, 'course'),
    class: q.class && objectId(q.class, 'class'),
  });
  if (classIds) filter.class = { $in: classIds };
  return filter;
}

export async function list(req, res) {
  const filter = await buildFilter(req.query);
  const { limit, skip, page: pageNo } = page(req.query);
  const [items, total] = await Promise.all([
    populateForLive(Attendance.find(filter).sort({ attendanceDate: -1, checkInTime: -1, _id: -1 }).skip(skip).limit(limit)).populate('correctedBy', 'name'),
    Attendance.countDocuments(filter),
  ]);
  res.json({ success: true, data: { items, total, page: pageNo, limit } });
}

export async function correct(req, res) {
  const { status, note } = req.body ?? {};
  if (!STATUSES.includes(status)) throw httpError(400, 'Status must be present, late, absent or excused');
  if (typeof note !== 'string' || !note.trim()) throw httpError(400, 'A reason is required for every correction');

  const record = await Attendance.findById(objectId(req.params.id));
  if (!record) throw httpError(404, 'Attendance record not found');
  const before = record.status;
  record.status = status;
  record.correctedBy = req.admin._id;
  record.correctionNote = note.trim();
  await record.save();

  await audit(req, 'attendance.correct', 'Attendance', record._id, { before, after: status, note: record.correctionNote });
  const populated = await populateForLive(Attendance.findById(record._id)).populate('correctedBy', 'name');
  broadcast('attendance', populated);
  res.json({ success: true, data: populated });
}

// Admin marks a student by hand (e.g. card forgotten). Same one-record-per-session rule as the terminals.
export async function manual(req, res) {
  const { session: sessionId, studentId, status, note } = req.body ?? {};
  if (!STATUSES.includes(status)) throw httpError(400, 'Status must be present, late, absent or excused');
  if (typeof note !== 'string' || !note.trim()) throw httpError(400, 'A reason is required for a manual entry');

  const session = await ClassSession.findById(objectId(sessionId, 'session'));
  if (!session) throw httpError(404, 'Session not found');
  const student = await Student.findOne({ studentId: String(studentId ?? '').trim().toUpperCase() });
  if (!student) throw httpError(404, 'No student with that ID');
  const roster = await rosterFilter(session.class);
  const inClass = student.status === 'active' && student.department.equals(roster.department) && student.batch === roster.batch && student.section === roster.section;
  if (!inClass) throw httpError(400, `${student.studentId} is not an active student of this class`);

  const now = new Date();
  let record;
  try {
    record = await Attendance.create({
      student: student._id,
      session: session._id,
      class: session.class,
      attendanceDate: session.date,
      checkInTime: ['present', 'late'].includes(status) ? now : undefined,
      receivedAt: now,
      methods: ['manual'],
      status,
      correctedBy: req.admin._id,
      correctionNote: note.trim().slice(0, 300),
    });
  } catch (err) {
    if (err.code === 11000) throw httpError(409, `${student.studentId} already has a record for this session. Use Correct in Attendance history.`);
    throw err;
  }
  await audit(req, 'attendance.manual', 'Attendance', record._id, { student: student.studentId, session: session._id, status, note: record.correctionNote });
  const populated = await populateForLive(Attendance.findById(record._id)).populate('correctedBy', 'name');
  broadcast('attendance', populated);
  res.status(201).json({ success: true, data: populated });
}

export async function summary(req, res) {
  const today = dateKey();
  const [byStatus, totalStudents, activeStudents, incomplete, devices, openSessions, recent] = await Promise.all([
    Attendance.aggregate([{ $match: { attendanceDate: today } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Student.countDocuments({ status: { $ne: 'archived' } }),
    Student.countDocuments({ status: 'active' }),
    Student.countDocuments({
      status: 'active',
      $or: [{ 'enrollment.rfidUid': null }, { 'enrollment.fingerprintId': null }, { 'enrollment.faceAt': null }],
    }),
    Device.find({ isActive: true }).sort({ deviceId: 1 }),
    ClassSession.countDocuments({ status: 'open' }),
    populateForLive(Attendance.find({ attendanceDate: today, status: { $in: ['present', 'late'] } }).sort({ checkInTime: -1 }).limit(10)),
  ]);

  const counts = Object.fromEntries(STATUSES.map((s) => [s, byStatus.find((b) => b._id === s)?.n ?? 0]));
  res.json({
    success: true,
    data: {
      date: today,
      today: counts,
      students: { total: totalStudents, active: activeStudents, incomplete },
      devices: devices.map((d) => ({ id: d._id, deviceId: d.deviceId, name: d.name, type: d.type, online: d.online, modules: d.modules })),
      openSessions,
      recent,
    },
  });
}

const GROUP_KEYS = {
  date: '$attendanceDate',
  student: '$student',
  class: '$class',
  course: '$crs._id',
  department: '$crs.department',
};

export async function report(req, res) {
  const groupBy = req.query.groupBy || 'date';
  if (!GROUP_KEYS[groupBy]) throw httpError(400, 'groupBy must be date, student, class, course or department');
  const filter = await buildFilter(req.query);

  const count = (status) => ({ $sum: { $cond: [{ $eq: ['$status', status] }, 1, 0] } });
  const rows = await Attendance.aggregate([
    { $match: filter },
    { $lookup: { from: Class.collection.name, localField: 'class', foreignField: '_id', as: 'cls' } },
    { $unwind: '$cls' },
    { $lookup: { from: Course.collection.name, localField: 'cls.course', foreignField: '_id', as: 'crs' } },
    { $unwind: '$crs' },
    { $group: { _id: GROUP_KEYS[groupBy], present: count('present'), late: count('late'), absent: count('absent'), excused: count('excused'), total: { $sum: 1 } } },
  ]);

  // Turn ids into readable labels.
  const ids = rows.map((r) => r._id);
  const labels = new Map();
  if (groupBy === 'student') for (const s of await Student.find({ _id: { $in: ids } })) labels.set(String(s._id), `${s.studentId} · ${s.fullName}`);
  if (groupBy === 'course') for (const c of await Course.find({ _id: { $in: ids } })) labels.set(String(c._id), `${c.code} · ${c.title}`);
  if (groupBy === 'department') for (const d of await Department.find({ _id: { $in: ids } })) labels.set(String(d._id), `${d.code} · ${d.name}`);
  if (groupBy === 'class') {
    for (const c of await Class.find({ _id: { $in: ids } }).populate('course', 'code')) labels.set(String(c._id), `${c.course?.code ?? 'Unknown'} · Batch ${c.batch} · Sec ${c.section}`);
  }

  const data = rows
    .map((r) => ({
      key: String(r._id),
      label: labels.get(String(r._id)) ?? String(r._id),
      present: r.present,
      late: r.late,
      absent: r.absent,
      excused: r.excused,
      total: r.total,
      rate: r.total ? Math.round(((r.present + r.late) / r.total) * 1000) / 10 : 0, // late still attended
    }))
    .sort((a, b) => (groupBy === 'date' ? b.label.localeCompare(a.label) : a.label.localeCompare(b.label)));

  res.json({ success: true, data });
}
