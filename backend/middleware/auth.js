import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.js';

export async function requireAuth(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ success: false, message: 'Login required' });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ success: false, message: 'Session expired or invalid, please login again' });
  }

  // DB check so a deactivated admin loses access immediately, not when the token expires.
  const admin = await Admin.findById(payload.sub).select('role isActive name username');
  if (!admin?.isActive) return res.status(401).json({ success: false, message: 'Account disabled' });

  req.admin = admin;
  next();
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.admin.role) ? next() : res.status(403).json({ success: false, message: 'Not allowed' });
