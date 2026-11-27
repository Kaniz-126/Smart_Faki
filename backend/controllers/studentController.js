import Student from '../models/Student.js';
import { audit, escapeRegex, httpError, objectId, page, pick } from '../utils/helpers.js';

const FIELDS = ['studentId', 'fullName', 'department', 'batch', 'section', 'email', 'phone', 'photo'];

function cleanBody(body) {
  const data = pick(body, FIELDS);
  for (const k of ['email', 'phone', 'photo']) if (data[k] === '') data[k] = undefined; // empty input clears the optional field
  return data;
}

export async function list(req, res) {
  const { q, department, batch, section, status } = req.query;
  const filter = { status: status || { $ne: 'archived' } };
  if (department) filter.department = objectId(department, 'department');
  if (batch) filter.batch = batch;
  if (section) filter.section = String(section).toUpperCase();
  if (q) {
    const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
    filter.$or = [{ studentId: rx }, { fullName: rx }];
  }
  const { limit, skip, page: pageNo } = page(req.query);
  const [items, total] = await Promise.all([
    Student.find(filter).populate('department', 'code name').sort({ studentId: 1 }).skip(skip).limit(limit),
    Student.countDocuments(filter),
  ]);
  res.json({ success: true, data: { items, total, page: pageNo, limit } });
}

export async function get(req, res) {
  const student = await Student.findById(objectId(req.params.id)).select('+photo').populate('department', 'code name');
  if (!student) throw httpError(404, 'Student not found');
  res.json({ success: true, data: student });
}

export async function create(req, res) {
  const student = await Student.create(cleanBody(req.body));
  await audit(req, 'student.create', 'Student', student._id, { ...pick(student.toObject(), FIELDS), photo: student.photo && '(set)' });
  res.status(201).json({ success: true, data: student });
}

export async function update(req, res) {
  const student = await Student.findById(objectId(req.params.id));
  if (!student) throw httpError(404, 'Student not found');
  if (student.status === 'archived') throw httpError(400, 'Archived students cannot be edited');
  const changes = cleanBody(req.body);
  student.set(changes);
  await student.save();
  await audit(req, 'student.update', 'Student', student._id, { ...changes, ...('photo' in changes && { photo: changes.photo ? '(updated)' : '(removed)' }) });
  res.json({ success: true, data: student });
}

export async function setStatus(req, res) {
  const { status } = req.body ?? {};
  if (!['active', 'inactive', 'archived'].includes(status)) throw httpError(400, 'Status must be active, inactive or archived');
  const student = await Student.findById(objectId(req.params.id));
  if (!student) throw httpError(404, 'Student not found');
  if (student.status === 'archived') throw httpError(400, 'Archived students cannot be changed');

  const before = student.status;
  student.status = status;
  if (status === 'archived') {
    // Free the card and the sensor slot so they can be reused; attendance history is untouched.
    student.set('enrollment.rfidUid', undefined);
    student.set('enrollment.fingerprintSensor', undefined);
    student.set('enrollment.fingerprintId', undefined);
  }
  await student.save();
  await audit(req, 'student.status', 'Student', student._id, { before, after: status });
  res.json({ success: true, data: student });
}
