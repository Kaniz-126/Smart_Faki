import Attendance from '../models/Attendance.js';
import Class from '../models/Class.js';
import ClassSession from '../models/ClassSession.js';
import Course from '../models/Course.js';
import Student from '../models/Student.js';
import { getSettings } from '../models/Settings.js';
import { dateKey } from '../utils/helpers.js';
import { broadcast } from '../utils/live.js';

const FACTOR_WINDOW_MS = 2 * 60_000;
// shortcut: multi-factor progress lives in memory, so a server restart drops half-finished verifications (students just scan again).
const pendingFactors = new Map();

// Students who belong to a class: active, same department as the course, same batch and section.
export async function rosterFilter(classId) {
  const cls = await Class.findById(classId).populate('course', 'department');
  if (!cls) return null;
  return { department: cls.course.department, batch: cls.batch, section: cls.section, status: 'active' };
}

// Class ids matching optional department/course/class filters; null means "no filter".
export async function classIdsFor({ department, course, class: classId }) {
  if (classId) return [classId];
  if (!department && !course) return null;
  const courseIds = course ? [course] : await Course.find({ department }).distinct('_id');
  return Class.find({ course: { $in: courseIds } }).distinct('_id');
}

async function openSessionFor(student) {
  const courseIds = await Course.find({ department: student.department }).distinct('_id');
  const classIds = await Class.find({ course: { $in: courseIds }, batch: student.batch, section: student.section, isActive: true }).distinct('_id');
  return ClassSession.findOne({ class: { $in: classIds }, status: 'open' }).sort({ startTime: -1 });
}

function checkInTimeFrom(capturedAt, session, now) {
  const t = capturedAt ? new Date(capturedAt) : null;
  // Device clocks are synced from the server; trust them only inside the session window (offline-queued events).
  return t && !Number.isNaN(t.getTime()) && t >= session.startTime && t <= now ? t : now;
}

export function populateForLive(query) {
  return query
    .populate('student', 'studentId fullName')
    .populate({ path: 'class', select: 'batch section course', populate: { path: 'course', select: 'code title' } })
    .populate('device', 'deviceId name');
}

/**
 * The single entry point for every verified identity (RFID, fingerprint, face).
 * Returns { result, student?, attendance?, remaining? } where result is one of:
 * marked, already_marked, duplicate_event, unknown, inactive, method_disabled, no_session, need_more_factors
 */
export async function recordVerification({ student, method, device, eventId, capturedAt }) {
  if (eventId) {
    const replay = await Attendance.findOne({ eventId });
    if (replay) return { result: 'duplicate_event', student, attendance: replay };
  }
  if (!student) return { result: 'unknown' };
  if (student.status !== 'active') return { result: 'inactive', student };

  const settings = await getSettings();
  const mf = settings.multiFactor;
  const factors = mf.enabled ? mf.factors.filter((f) => settings.methods[f]) : [];
  if (!settings.methods[method] || (factors.length > 1 && !factors.includes(method))) return { result: 'method_disabled', student };

  const session = await openSessionFor(student);
  if (!session) return { result: 'no_session', student };

  const existing = await Attendance.findOne({ student: student._id, session: session._id });
  if (existing) return { result: 'already_marked', student, attendance: existing };

  let methods = [method];
  if (factors.length > 1) {
    const key = `${session._id}:${student._id}`;
    const now = Date.now();
    const entry = pendingFactors.get(key);
    const got = entry && entry.expires > now ? entry.methods : new Set();
    got.add(method);
    const remaining = factors.filter((f) => !got.has(f));
    if (remaining.length) {
      if (pendingFactors.size > 200) {
        for (const [k, v] of pendingFactors) if (v.expires <= now) pendingFactors.delete(k);
      }
      pendingFactors.set(key, { methods: got, expires: now + FACTOR_WINDOW_MS });
      return { result: 'need_more_factors', student, remaining };
    }
    pendingFactors.delete(key);
    methods = factors;
  }

  const now = new Date();
  const checkInTime = checkInTimeFrom(capturedAt, session, now);
  const lateAt = session.startTime.getTime() + settings.lateAfterMinutes * 60_000;

  let attendance;
  try {
    attendance = await Attendance.create({
      student: student._id,
      session: session._id,
      class: session.class,
      attendanceDate: session.date,
      checkInTime,
      receivedAt: now,
      methods,
      status: checkInTime.getTime() > lateAt ? 'late' : 'present',
      device: device?._id,
      eventId,
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Lost a race with a parallel event for the same student/session or the same eventId.
    const winner = await Attendance.findOne(eventId ? { $or: [{ eventId }, { student: student._id, session: session._id }] } : { student: student._id, session: session._id });
    return { result: winner?.eventId === eventId ? 'duplicate_event' : 'already_marked', student, attendance: winner };
  }

  broadcast('attendance', await populateForLive(Attendance.findById(attendance._id)));
  return { result: 'marked', student, attendance };
}

export async function openSession(classId, adminId) {
  const now = new Date();
  return ClassSession.create({ class: classId, date: dateKey(now), startTime: now, openedBy: adminId });
}

// Closing marks every rostered student without a record as absent.
export async function closeSession(session, adminId) {
  session.status = 'closed';
  session.endTime = new Date();
  session.closedBy = adminId;
  await session.save();

  const filter = await rosterFilter(session.class);
  const roster = await Student.find(filter).distinct('_id');
  const marked = new Set((await Attendance.find({ session: session._id }).distinct('student')).map(String));
  const absent = roster.filter((id) => !marked.has(String(id)));
  if (absent.length) {
    await Attendance.insertMany(
      absent.map((student) => ({ student, session: session._id, class: session.class, attendanceDate: session.date, methods: [], status: 'absent' })),
      { ordered: false }
    ).catch((err) => {
      if (err.code !== 11000) throw err; // a student checked in during the close: keep their real record
    });
  }
  broadcast('session', { id: session._id, status: 'closed' });
  return { session, absent: absent.length };
}
