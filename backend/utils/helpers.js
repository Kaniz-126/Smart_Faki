import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';

const TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Dhaka';

// YYYY-MM-DD of a moment in the app timezone (server-side timezone policy).
export const dateKey = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// Copy only allowed fields from a request body (blocks mass assignment).
export const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function objectId(value, name = 'id') {
  if (!mongoose.isValidObjectId(value)) throw httpError(400, `Invalid ${name}`);
  return new mongoose.Types.ObjectId(String(value));
}

export function page(query) {
  const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 200);
  const pageNo = Math.max(Number(query.page) || 1, 1);
  return { limit, skip: (pageNo - 1) * limit, page: pageNo };
}

export const audit = (req, action, targetType, targetId, details) =>
  AuditLog.create({ actor: req.admin?._id, action, targetType, targetId: targetId?.toString(), details, ip: req.ip });
