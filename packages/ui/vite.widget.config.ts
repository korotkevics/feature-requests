import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: path.resolve(__dirname, 'src/widget.ts'),
      name: 'FeatureRequestsWidget',
      formats: ['iife'],
      fileName: () => 'widget.iife.js',
    },
  },
});
