import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api/genie': 'http://127.0.0.1:8001',
      '/api': 'http://127.0.0.1:8000',
      '/mcp': 'http://127.0.0.1:8000',
      '/approve': 'http://127.0.0.1:8000',
      '/onboarding': 'http://127.0.0.1:8000',
    },
  },
});
