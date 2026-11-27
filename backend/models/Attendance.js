import mongoose from 'mongoose';

export const STATUSES = ['present', 'late', 'absent', 'excused'];
export const METHODS = ['rfid', 'fingerprint', 'face'];

const attendanceSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    session: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSession', required: true },
    class: { type: mongoose.Schema.Types.ObjectId, ref: 'Class', required: true },
    attendanceDate: { type: String, required: true }, // YYYY-MM-DD in APP_TIMEZONE
    checkInTime: Date, // empty for students marked absent at session close
    receivedAt: Date, // when the server got it; differs from checkInTime for offline-queued events
    methods: [{ type: String, enum: [...METHODS, 'manual'] }],
    status: { type: String, enum: STATUSES, required: true },
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device' },
    eventId: String,
    correctedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    correctionNote: { type: String, maxlength: 300 },
  },
  { timestamps: true }
);

attendanceSchema.index({ student: 1, session: 1 }, { unique: true }); // one record per student per session
attendanceSchema.index({ eventId: 1 }, { unique: true, partialFilterExpression: { eventId: { $type: 'string' } } });
attendanceSchema.index({ attendanceDate: 1, status: 1 });
attendanceSchema.index({ session: 1 });

export default mongoose.model('Attendance', attendanceSchema);
