import { createServer } from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { createApi, setPersistFlush } from './api/routes';
import { createSocketServer } from './sockets';
import { prisma } from './database/prisma';

const app = express();
app.set('trust proxy', 1); // Render está detrás de un proxy
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: config.clientOrigins, allowedHeaders: ['Content-Type', 'Authorization', 'X-Room-Id'], methods: ['GET', 'POST', 'PUT', 'DELETE'] }));

const http = createServer(app);
const { io, persistence } = createSocketServer(http);
setPersistFlush((id) => persistence.flush(id));
app.use('/api', createApi(io));
app.get('/', (_req, res) => {
  res.type('text/plain').send('La Corona — servidor del tablero en funcionamiento.');
});

http.listen(config.port, () => {
  console.log(`[la-corona] servidor en el puerto ${config.port}; orígenes permitidos: ${config.clientOrigins.join(', ')}`);
});

// Al apagar (deploy o reinicio en Render) se guarda lo pendiente.
async function shutdown(signal: string) {
  console.log(`[la-corona] ${signal}: guardando partidas…`);
  try {
    await persistence.flushAll();
    io.close();
    await prisma.$disconnect();
  } finally {
    process.exit(0);
  }
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
