// Usage: npm run create-admin -- <username> "<Full Name>" [superadmin|admin]
import readline from 'node:readline/promises';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import Admin from '../models/Admin.js';

const [username, name, role = 'superadmin'] = process.argv.slice(2);
if (!username || !name) {
  console.error('Usage: npm run create-admin -- <username> "<Full Name>" [superadmin|admin]');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const password = await rl.question('Password (min 8 characters): ');
rl.close();
if (password.length < 8) {
  console.error('Password must be at least 8 characters');
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
try {
  const admin = await Admin.create({ username, name, role, passwordHash: await bcrypt.hash(password, 12) });
  console.log(`Created ${admin.role} "${admin.username}"`);
} catch (err) {
  console.error(err.code === 11000 ? `Username "${username}" already exists` : err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
