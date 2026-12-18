import { defineConfig } from 'vite'
export default defineConfig({
  optimizeDeps: { include: ['phaser', 'socket.io-client', 'lucide'] },
  build: { rollupOptions: { output: { manualChunks: { phaser: ['phaser'] } } }, chunkSizeWarningLimit: 1600 },
})
