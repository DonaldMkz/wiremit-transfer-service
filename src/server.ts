import { app } from './app';
import { pool } from './config/database';
import { env } from './config/env';

async function startServer(): Promise<void> {
  // Catch a bad database connection before accepting requests.
  await pool.query('SELECT 1');

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`API listening on port ${env.PORT}.`);
  });

  server.on('error', () => {
    console.error('The HTTP server could not start.');
    void pool.end().then(
      () => process.exit(1),
      () => process.exit(1),
    );
  });

  const shutdown = (): void => {
    // Finish active requests before closing the database connections.
    server.close(() => {
      void pool.end().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });

    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void startServer().catch(async () => {
  console.error('Startup failed. Check the database connection settings and availability.');
  await pool.end();
  process.exitCode = 1;
});
