import mongoose from 'mongoose';

const studentSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 30 },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    batch: { type: String, required: true, trim: true, maxlength: 20 },
    section: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, match: [/^\S+@\S+\.\S+$/, 'Invalid email'] },
    phone: { type: String, trim: true, maxlength: 20 },
    // Small JPEG data URL (resized in the browser). Not selected in lists to keep them light.
    photo: {
      type: String,
      select: false,
      maxlength: [200_000, 'Photo is too large'],
      match: [/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Photo must be a JPEG, PNG or WebP image'],
    },
    // archived = removed from the university list; attendance history stays.
    status: { type: String, enum: ['active', 'inactive', 'archived'], default: 'active' },
    // Only references live here: the fingerprint template stays inside the sensor, face data inside the face service.
    enrollment: {
      rfidUid: String,
      rfidAt: Date,
      fingerprintSensor: String, // deviceId of the terminal whose sensor holds the template
      fingerprintId: Number,
      fingerprintAt: Date,
      faceAt: Date,
    },
  },
  { timestamps: true }
);

studentSchema.index({ department: 1, batch: 1, section: 1 });
studentSchema.index({ 'enrollment.rfidUid': 1 }, { unique: true, partialFilterExpression: { 'enrollment.rfidUid': { $type: 'string' } } });
studentSchema.index(
  { 'enrollment.fingerprintSensor': 1, 'enrollment.fingerprintId': 1 },
  { unique: true, partialFilterExpression: { 'enrollment.fingerprintId': { $type: 'number' } } }
);

export default mongoose.model('Student', studentSchema);
