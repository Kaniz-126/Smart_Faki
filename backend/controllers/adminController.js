import bcrypt from 'bcryptjs';
import Admin from '../models/Admin.js';
import AuditLog from '../models/AuditLog.js';
import { audit, escapeRegex, httpError, objectId, page, pick } from '../utils/helpers.js';

export async function list(req, res) {
  res.json({ success: true, data: await Admin.find().sort({ isActive: -1, username: 1 }) });
}

export async function create(req, res) {
  const { password } = req.body ?? {};
  if (typeof password !== 'string' || password.length < 8) throw httpError(400, 'Password must be at least 8 characters');
  const admin = await Admin.create({ ...pick(req.body, ['username', 'name', 'role']), passwordHash: await bcrypt.hash(password, 12) });
  await audit(req, 'admin.create', 'Admin', admin._id, { username: admin.username, role: admin.role });
  res.status(201).json({ success: true, data: admin });
}

export async function update(req, res) {
  const admin = await Admin.findById(objectId(req.params.id));
  if (!admin) throw httpError(404, 'Admin not found');
  const changes = pick(req.body, ['name', 'role', 'isActive']);
  if (admin._id.equals(req.admin._id) && (changes.isActive === false || (changes.role && changes.role !== admin.role))) {
    throw httpError(400, 'You cannot disable or demote your own account');
  }
  admin.set(changes);
  const { password } = req.body ?? {};
  if (password !== undefined) {
    if (typeof password !== 'string' || password.length < 8) throw httpError(400, 'Password must be at least 8 characters');
    admin.passwordHash = await bcrypt.hash(password, 12);
  }
  await admin.save();
  await audit(req, 'admin.update', 'Admin', admin._id, { ...changes, ...(password !== undefined && { passwordReset: true }) });
  res.json({ success: true, data: admin });
}

export async function auditLog(req, res) {
  const filter = {};
  if (req.query.action) filter.action = new RegExp(`^${escapeRegex(String(req.query.action))}`);
  const { limit, skip, page: pageNo } = page(req.query);
  const [items, total] = await Promise.all([
    AuditLog.find(filter).populate('actor', 'name username').sort({ createdAt: -1 }).skip(skip).limit(limit),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ success: true, data: { items, total, page: pageNo, limit } });
}
