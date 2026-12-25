import http from 'http';
import { env } from './config/env';
import { initializeSqlite, prisma } from './db/prisma';
import { seedSystemCatalog } from './db/seedCatalog';
import { createApp } from './app';
import { initSocketIO } from './socket';

async function bootstrap() {
  try {
    await prisma.$connect();
    await initializeSqlite();
    await seedSystemCatalog();

    const app = createApp();
    const server = http.createServer(app);
    initSocketIO(server);

    server.listen(env.port, env.host, () => {
      console.log(`AssetFlow server running on http://${env.host}:${env.port} (${env.nodeEnv})`);
    });

    const shutdown = async () => {
      console.log('Shutting down AssetFlow gracefully...');
      server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
      });
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (err) {
    console.error('Failed to start AssetFlow server:', err);
    process.exit(1);
  }
}

bootstrap();
