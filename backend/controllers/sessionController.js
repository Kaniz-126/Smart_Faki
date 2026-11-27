import Attendance from '../models/Attendance.js';
import Class from '../models/Class.js';
import ClassSession from '../models/ClassSession.js';
import { closeSession, openSession } from '../services/attendance.js';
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
  if (await ClassSession.exists({ class: classId, status: 'open' })) throw httpError(409, 'This class already has an open session');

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
