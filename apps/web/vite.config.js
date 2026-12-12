import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The console is served separately from the service in development. There is no proxy: the
// service answers with permissive CORS headers, and a proxy would hide which origin a call
// actually reached.
export default defineConfig({
  plugins: [react()],
  server: { port: 5290, strictPort: false },
  build: { outDir: "dist", sourcemap: true },
});
