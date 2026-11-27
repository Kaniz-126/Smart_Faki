import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Proxy instead of CORS: the browser only ever talks to the Vite origin.
  server: { proxy: { '/api': 'http://localhost:5000' } },
});
