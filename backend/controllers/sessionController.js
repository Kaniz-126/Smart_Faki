import Attendance from '../models/Attendance.js';
import Class from '../models/Class.js';
import ClassSession from '../models/ClassSession.js';
import Course from '../models/Course.js';
import { closeSession, openSession, rosterFilter } from '../services/attendance.js';
import { audit, httpError, objectId } from '../utils/helpers.js';
import { broadcast } from '../utils/live.js';

export async function list(req, res) {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.class) filter.class = objectId(req.query.class, 'class');
  const sessions = await ClassSession.find(filter)
    .populate({ path: 'class', select: 'batch section course', populate: { path: 'course', select: 'code title' } })
    .sort({ startTime: -1 })
    .limit(Math.min(Number(req.query.limit) || 50, 200))
    .lean();

  const counts = await Attendance.aggregate([
    { $match: { session: { $in: sessions.map((s) => s._id) } } },
    { $group: { _id: { session: '$session', status: '$status' }, n: { $sum: 1 } } },
  ]);
  for (const s of sessions) {
    s.counts = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const c of counts) if (String(c._id.session) === String(s._id)) s.counts[c._id.status] = c.n;
  }
  res.json({ success: true, data: sessions });
}

export async function open(req, res) {
  const classId = objectId(req.body?.class, 'class');
  const cls = await Class.findById(classId);
  if (!cls?.isActive) throw httpError(400, 'Class not found or inactive');
  const roster = await rosterFilter(classId);
  const courseIds = await Course.find({ department: roster.department }).distinct('_id');
  const siblingClasses = await Class.find({ course: { $in: courseIds }, batch: roster.batch, section: roster.section }).distinct('_id');
  const openConflict = await ClassSession.findOne({ class: { $in: siblingClasses }, status: 'open' }).populate({
    path: 'class',
    populate: { path: 'course', select: 'code' },
  });
  if (openConflict) {
    throw httpError(
      409,
      openConflict.class._id.equals(classId)
        ? 'This class already has an open session'
        : `Close the open session for ${openConflict.class.course?.code ?? 'another course'} (${roster.batch}/${roster.section}) first`
    );
  }

  const session = await openSession(classId, req.admin._id);
  await audit(req, 'session.open', 'ClassSession', session._id, { class: classId });
  broadcast('session', { id: session._id, status: 'open' });
  res.status(201).json({ success: true, data: session });
}

export async function close(req, res) {
  const session = await ClassSession.findById(objectId(req.params.id));
  if (!session) throw httpError(404, 'Session not found');
  if (session.status !== 'open') throw httpError(400, 'Session is already closed');

  const result = await closeSession(session, req.admin._id);
  await audit(req, 'session.close', 'ClassSession', session._id, { absentMarked: result.absent });
  res.json({ success: true, data: result });
}
