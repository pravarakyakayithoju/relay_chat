import { createApp } from './app';
import { config } from './config';
import { closePools } from './db/pool';
import { logger } from './lib/logger';
import { redis } from './lib/redis';

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info({ port: config.port, nodeId: config.nodeId }, 'api listening');
});

// Nginx keeps idle connections to the API open for 60 s so it can reuse them.
// Node closes them after about 5 s by default, so now and then Node closed a
// connection just as Nginx sent a request on it, and the user got a 502.
// Nginx does not retry a failed POST, so a sent message could fail this way.
// Waiting longer than Nginx means Nginx is always the side that closes first.
server.keepAliveTimeout = 65_000;

/**
 * Graceful shutdown. On a deploy or scale-down the orchestrator sends SIGTERM:
 * stop accepting new connections, let in-flight requests finish, then close
 * the database and Redis connections. Killing the process outright would drop
 * requests that were halfway through.
 */
let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  // Safety net: never hang forever on a stuck connection.
  setTimeout(() => process.exit(1), 10_000).unref();

  // A connection that is still busy closes about a second after its request is
  // answered, instead of staying open for the 65 s set above.
  server.keepAliveTimeout = 1;
  server.close(() => {
    Promise.allSettled([closePools(), redis.quit()]).then(() => process.exit(0));
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
