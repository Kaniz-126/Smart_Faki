import mongoose from 'mongoose';

// A course taught to one batch + section. Its roster = active students of the course's department with that batch and section.
const classSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    batch: { type: String, required: true, trim: true, maxlength: 20 },
    section: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

classSchema.index({ course: 1, batch: 1, section: 1 }, { unique: true });

export default mongoose.model('Class', classSchema);
