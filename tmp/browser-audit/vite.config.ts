import { defineConfig } from 'vite'
import base from '../../vite.config'

export default defineConfig({
  ...base,
  plugins: [...(base.plugins ?? []), {
    name: 'local-browser-audit-session',
    configureServer(server) {
      server.middlewares.use('/__audit-session', (_request, response) => {
        response.setHeader('Set-Cookie', '__session=browser-audit-local-session; Path=/; HttpOnly; SameSite=Lax');
        response.setHeader('Location', '/new');
        response.statusCode = 302;
        response.end();
      });
    },
  }],
  server: { ...base.server, proxy: { '/api': { target: 'http://127.0.0.1:8789', changeOrigin: true } } },
})
