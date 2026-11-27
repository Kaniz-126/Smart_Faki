// Every admin endpoint in one place. All of them need a logged-in admin.
import { Router } from 'express';
import Class from '../models/Class.js';
import Course from '../models/Course.js';
import Department from '../models/Department.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { crud } from '../controllers/crudController.js';
import * as students from '../controllers/studentController.js';
import * as sessions from '../controllers/sessionController.js';
import * as attendance from '../controllers/attendanceController.js';
import * as devices from '../controllers/deviceController.js';
import * as enrollment from '../controllers/enrollmentController.js';
import * as settings from '../controllers/settingsController.js';
import * as admins from '../controllers/adminController.js';
import { liveStream } from '../utils/live.js';

const router = Router();
const superadmin = requireRole('superadmin');

// shortcut: EventSource cannot send headers, so the live stream takes the token in the URL; it may appear in local proxy logs.
router.get('/events', (req, res, next) => {
  if (req.query.token) req.headers.authorization = `Bearer ${req.query.token}`;
  next();
}, requireAuth, liveStream);

router.use(requireAuth);

const departments = crud(Department, { fields: ['code', 'name'] });
const courses = crud(Course, { fields: ['code', 'title', 'department'], populate: { path: 'department', select: 'code name' } });
const classes = crud(Class, {
  fields: ['course', 'batch', 'section'],
  populate: { path: 'course', select: 'code title department', populate: { path: 'department', select: 'code name' } },
});
for (const [path, c] of [['departments', departments], ['courses', courses], ['classes', classes]]) {
  router.get(`/${path}`, c.list);
  router.post(`/${path}`, c.create);
  router.patch(`/${path}/:id`, c.update);
}

router.get('/students', students.list);
router.post('/students', students.create);
router.get('/students/:id', students.get);
router.patch('/students/:id', students.update);
router.patch('/students/:id/status', students.setStatus);

router.get('/sessions', sessions.list);
router.post('/sessions', sessions.open);
router.post('/sessions/:id/close', sessions.close);

router.get('/attendance', attendance.list);
router.post('/attendance/manual', attendance.manual);
router.patch('/attendance/:id', attendance.correct);
router.get('/reports', attendance.report);
router.get('/dashboard/summary', attendance.summary);

router.post('/enrollment', enrollment.start);
router.get('/enrollment/:deviceId', enrollment.status);
router.post('/enrollment/:deviceId/cancel', enrollment.cancel);

router.get('/devices', devices.list);
router.post('/devices', superadmin, devices.create);
router.patch('/devices/:id', superadmin, devices.update);
router.post('/devices/:id/rotate-key', superadmin, devices.rotateKey);
router.delete('/devices/:id', superadmin, devices.remove);

router.get('/settings', settings.get);
router.put('/settings', superadmin, settings.update);

router.get('/admins', superadmin, admins.list);
router.post('/admins', superadmin, admins.create);
router.patch('/admins/:id', superadmin, admins.update);
router.get('/audit', superadmin, admins.auditLog);

export default router;
