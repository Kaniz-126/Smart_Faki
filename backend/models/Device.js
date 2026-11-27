import mongoose from 'mongoose';

export const HEARTBEAT_TIMEOUT_MS = 30_000;

const deviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: ['terminal', 'face-service'], default: 'terminal' },
    keyHash: { type: String, required: true, select: false }, // sha256 of the device API key
    isActive: { type: Boolean, default: true },
    ipAddress: String,
    firmwareVersion: String,
    lastHeartbeat: Date,
    modules: { type: mongoose.Schema.Types.Mixed, default: {} }, // reported by the device, e.g. { rfid: 'ok', fingerprint: 'error' }
    fingerprintCapacity: { type: Number, default: 127 },
    // One pending enrollment command at a time; the device picks it up with its next heartbeat.
    command: {
      id: String,
      type: { type: String, enum: ['enroll_rfid', 'enroll_fingerprint', 'enroll_face'] },
      student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
      templateId: Number,
      issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
      issuedAt: Date,
      expiresAt: Date,
      status: { type: String, enum: ['pending', 'done', 'failed', 'cancelled', 'expired'] },
      message: String,
    },
  },
  { timestamps: true }
);

deviceSchema.virtual('online').get(function () {
  return Boolean(this.lastHeartbeat && Date.now() - this.lastHeartbeat.getTime() < HEARTBEAT_TIMEOUT_MS);
});
deviceSchema.set('toJSON', { virtuals: true });

export default mongoose.model('Device', deviceSchema);
