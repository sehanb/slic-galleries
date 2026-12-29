import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/* Development: Vite on :5173 forwards /api and /media to the .NET API on :5080 (dotnet run), so the app only ever uses
   relative URLs. Production: the build goes into the API's wwwroot and both are served by one IIS site. */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5080',
      '/media': 'http://localhost:5080'
    }
  },
  build: {
    outDir: '../backend/SLIC.Galleries.Api/wwwroot',
    emptyOutDir: true
  }
});
