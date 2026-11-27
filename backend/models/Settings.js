import mongoose from 'mongoose';

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    methods: {
      rfid: { type: Boolean, default: true },
      fingerprint: { type: Boolean, default: true },
      face: { type: Boolean, default: true },
    },
    multiFactor: {
      enabled: { type: Boolean, default: false },
      factors: [{ type: String, enum: ['rfid', 'fingerprint', 'face'] }],
    },
    lateAfterMinutes: { type: Number, default: 10, min: 0, max: 180 },
  },
  { timestamps: true, collection: 'attendanceSettings' }
);

const Settings = mongoose.model('Settings', settingsSchema);

export async function getSettings() {
  return (await Settings.findOne({ key: 'global' })) ?? (await Settings.create({ key: 'global' }));
}

export default Settings;
