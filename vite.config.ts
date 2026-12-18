import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// `vite build --mode artifact` builds the single-folder version hosted as a Claude artifact.
// In that build the MediaPipe library is not bundled: it is imported from a CDN at runtime,
// and the app falls back to manual markers + edge-based background removal if it cannot load.
const MP_VERSION = '1.2.3';
const MP_CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: mode === 'artifact' ? false : 'public',
  plugins: [react(), tailwindcss()],
  define: {
    __AI_MODE__: JSON.stringify(mode === 'artifact' ? 'cdn' : 'local'),
    __MP_CDN__: JSON.stringify(MP_CDN),
  },
  // The detection Web Worker is built separately; in the artifact build it also loads MediaPipe from the CDN.
  worker: {
    format: 'es' as const,
    rollupOptions:
      mode === 'artifact'
        ? { external: ['@mediapipe/tasks-vision'], output: { paths: { '@mediapipe/tasks-vision': `${MP_CDN}/vision_bundle.mjs` } } }
        : {},
  },
  build: {
    outDir: mode === 'artifact' ? 'dist-artifact' : 'dist',
    rollupOptions:
      mode === 'artifact'
        ? { external: ['@mediapipe/tasks-vision'], output: { paths: { '@mediapipe/tasks-vision': `${MP_CDN}/vision_bundle.mjs` } } }
        : {},
  },
  // ONNX Runtime finds its WebAssembly file next to its own module: keep it out of the dev
  // pre-bundle so that path works in `vite dev` too (the build emits the file as an asset).
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  test: { environment: 'node' },
}));
