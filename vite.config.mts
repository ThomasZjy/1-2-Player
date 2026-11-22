import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src-react',
  base: './',
  plugins: [react()],
  resolve: {
    // pnpm 的虚拟仓库可能让 react / react-dom 各自解析到不同副本，
    // 导致 hooks dispatcher 为 null；显式去重保证只有一份 React。
    dedupe: ['react', 'react-dom'],
  },
  build: {
    outDir: '../dist-react',
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
