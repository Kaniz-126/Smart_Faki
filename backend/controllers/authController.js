import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.js';
import AuditLog from '../models/AuditLog.js';

export async function login(req, res) {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ success: false, message: 'Username and password are required' });
  }

  const admin = await Admin.findOne({ username: username.toLowerCase().trim() }).select('+passwordHash');
  const ok = admin?.isActive && (await bcrypt.compare(password, admin.passwordHash));

  if (!ok) {
    await AuditLog.create({ action: 'auth.login_failed', details: { username }, ip: req.ip });
    // Same message for every failure so attackers cannot learn which usernames exist.
    return res.status(401).json({ success: false, message: 'Wrong username or password' });
  }

  admin.lastLoginAt = new Date();
  await admin.save();
  await AuditLog.create({ actor: admin._id, action: 'auth.login', ip: req.ip });

  const token = jwt.sign({ sub: admin._id.toString(), role: admin.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  });
  res.json({
    success: true,
    data: { token, admin: { id: admin._id, username: admin.username, name: admin.name, role: admin.role } },
  });
}

export function me(req, res) {
  const { _id, username, name, role } = req.admin;
  res.json({ success: true, data: { id: _id, username, name, role } });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ success: false, message: 'New password must be at least 8 characters' });
  }
  const admin = await Admin.findById(req.admin._id).select('+passwordHash');
  if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, admin.passwordHash))) {
    return res.status(400).json({ success: false, message: 'Current password is wrong' });
  }
  admin.passwordHash = await bcrypt.hash(newPassword, 12);
  await admin.save();
  await AuditLog.create({ actor: admin._id, action: 'auth.password_change', ip: req.ip });
  res.json({ success: true, data: null });
}

// shortcut: JWT is stateless, so logout = client deletes the token (it still works until expiry); add a token blocklist if that matters.
export async function logout(req, res) {
  await AuditLog.create({ actor: req.admin._id, action: 'auth.logout', ip: req.ip });
  res.json({ success: true, data: null });
}
