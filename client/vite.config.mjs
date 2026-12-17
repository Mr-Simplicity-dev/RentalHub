import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import apiBaseUrlConfig from './config/apiBaseUrl.cjs';

const testEnvDir = fileURLToPath(new URL('./config/test-env/', import.meta.url));

export default defineConfig(({ mode, command }) => {
  const envDir = mode === 'test' ? testEnvDir : process.cwd();
  const clientEnv = loadEnv(mode, envDir, 'REACT_APP_');
  const define = Object.fromEntries(
    Object.entries(clientEnv).map(([key, value]) => [
      `process.env.${key}`,
      JSON.stringify(value),
    ]),
  );

  define['process.env.REACT_APP_API_URL'] = JSON.stringify(
    apiBaseUrlConfig.resolveApiBaseUrl(clientEnv.REACT_APP_API_URL, { production: command === 'build' }),
  );

  define['process.env.TURN_URL'] = 'undefined';
  define['process.env.TURN_USERNAME'] = 'undefined';
  define['process.env.TURN_PASSWORD'] = 'undefined';

  return {
    plugins: [tailwindcss(), react()],
    resolve: {
      alias: [{
        find: /^@tensorflow-models\/face-detection$/,
        replacement: fileURLToPath(new URL('./src/utils/faceDetectionTfjs.js', import.meta.url)),
      }],
    },
    define,
    envDir,
    envPrefix: ['VITE_', 'REACT_APP_'],
    build: {
      outDir: 'build',
      emptyOutDir: true,
      sourcemap: false,
      // Split heavy vendors into their own cacheable chunks so no single
      // chunk exceeds the 500 kB warning and lazy routes (dashboards,
      // verification, calls) don't bloat the entry bundle. No catch-all
      // vendor group: that would pull lazy-only deps into the entry preload.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-react', test: /node_modules\/(react|react-dom|scheduler)\//, priority: 30 },
              { name: 'vendor-charts', test: /node_modules\/(recharts|d3-[^/]+|victory-vendor)\//, priority: 20 },
              { name: 'vendor-maps', test: /node_modules\/(@react-google-maps|@googlemaps)\//, priority: 20 },
              { name: 'vendor-voice', test: /node_modules\/@twilio\//, priority: 20 },
              { name: 'vendor-tfjs-core', test: /node_modules\/@tensorflow\/tfjs-core\//, priority: 21 },
              { name: 'vendor-tfjs-webgl', test: /node_modules\/@tensorflow\/tfjs-backend-webgl\//, priority: 21 },
              { name: 'vendor-tfjs-cpu', test: /node_modules\/@tensorflow\/tfjs-backend-cpu\//, priority: 21 },
              { name: 'vendor-tfjs-converter', test: /node_modules\/@tensorflow\/tfjs-converter\//, priority: 21 },
              { name: 'vendor-face', test: /node_modules\/(@tensorflow-models|@mediapipe)\//, priority: 20 },
              { name: 'vendor-socket', test: /node_modules\/(socket\.io-client|engine\.io-client|socket\.io-parser|engine\.io-parser)\//, priority: 20 },
              { name: 'vendor-i18n', test: /node_modules\/(i18next|react-i18next)\//, priority: 20 },
              { name: 'vendor-motion', test: /node_modules\/(framer-motion|motion-dom|motion-utils)\//, priority: 20 },
              { name: 'vendor-icons', test: /node_modules\/react-icons\//, priority: 20 },
              { name: 'vendor-router', test: /node_modules\/(react-router|react-router-dom|react-query|@reduxjs)\//, priority: 20 },
            ],
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      proxy: {
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
        '/socket.io': {
          target: 'http://localhost:5000',
          changeOrigin: true,
          ws: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './src/setupTests.js',
      testTimeout: 15000,
    },
  };
});