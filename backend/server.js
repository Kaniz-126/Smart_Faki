import mongoose from 'mongoose';
import app from './app.js';

for (const key of ['MONGODB_URI', 'JWT_SECRET']) {
  if (!process.env[key]) {
    console.error(`Missing ${key} in backend/.env`);
    process.exit(1);
  }
}

await mongoose.connect(process.env.MONGODB_URI);
console.log('MongoDB connected');

const port = Number(process.env.PORT) || 5000;
const host = process.env.HOST || '0.0.0.0'; // 0.0.0.0 so the ESP32 on the LAN can reach it later
app.listen(port, host, () => console.log(`Backend running on http://${host}:${port}`));
