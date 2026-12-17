import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

/**
 * Two builds:
 *   npm run dev            local app, /api proxied to CH_BASE with a bearer token (both in .env.local)
 *   npm run build          dist/channel-simulator.js, the ES module bundle for a Content Hub External component
 */
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'CH_');
  if (command === 'serve') {
    return {
      plugins: [react()],
      server: {
        port: 5180,
        proxy: env.CH_BASE
          ? {
              '/api': {
                target: env.CH_BASE,
                changeOrigin: true,
                headers: env.CH_TOKEN ? { Authorization: `Bearer ${env.CH_TOKEN}` } : {},
              },
            }
          : undefined,
      },
    };
  }
  return {
    plugins: [react()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      target: 'es2020',
      lib: { entry: 'src/external.tsx', formats: ['es'], fileName: () => 'channel-simulator.js' },
      cssCodeSplit: false,
      sourcemap: true,
      minify: true,
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  };
});
