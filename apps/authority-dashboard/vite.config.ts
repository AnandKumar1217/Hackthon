import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Lightweight dev-only in-memory state bridge so Citizen App (:8081)
 * and Authority Dashboard (:5173) reflect shared demo mutations in real time
 * during local evaluation without implementing a Phase 2 backend.
 */
function demoSyncBridgePlugin(): Plugin {
  let latestStateJson: string | null = null;
  return {
    name: 'floodguard-demo-sync-bridge',
    configureServer(server) {
      server.middlewares.use('/__demo_sync', (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          res.end(latestStateJson ?? 'null');
          return;
        }

        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', () => {
            if (body) {
              latestStateJson = body;
            }
            res.setHeader('Content-Type', 'application/json');
            res.end('{"ok":true}');
          });
          return;
        }

        res.statusCode = 405;
        res.end();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), demoSyncBridgePlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
