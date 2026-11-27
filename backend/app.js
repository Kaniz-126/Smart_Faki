import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import authRoutes from './routes/auth.js';
import apiRoutes from './routes/api.js';
import deviceRoutes from './routes/device.js';
import { errorHandler } from './middleware/error.js';

const app = express();
const distDir = join(dirname(fileURLToPath(import.meta.url)), '../admin-dashboard/dist');
app.use(express.json({ limit: '300kb' })); // room for a small student photo

app.get('/api/health', (req, res) => {
  res.json({ success: true, data: { server: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' } });
});
app.use('/api/auth', authRoutes);
app.use('/api/device', deviceRoutes);
app.use('/api', apiRoutes);

app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'API route not found' }));
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(join(distDir, 'index.html')) : next()));
}
app.use(errorHandler);

export default app;
