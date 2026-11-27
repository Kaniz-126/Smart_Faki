import mongoose from 'mongoose';

const classSessionSchema = new mongoose.Schema(
  {
    class: { type: mongoose.Schema.Types.ObjectId, ref: 'Class', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD in APP_TIMEZONE
    startTime: { type: Date, required: true },
    endTime: Date,
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  },
  { timestamps: true }
);

classSessionSchema.index({ class: 1, date: -1 });
// At most one open session per class.
classSessionSchema.index({ class: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });

export default mongoose.model('ClassSession', classSessionSchema);
