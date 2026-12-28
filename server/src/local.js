import './env.js';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { app } from './app.js';

const server = express();
server.use(app);
server.use(express.static(fileURLToPath(new URL('../../client/dist', import.meta.url))));
const port = process.env.PORT || 5000;
const listener = server.listen(port, () => console.log(`API on http://localhost:${port}`));
listener.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`\nPort ${port} is already in use, probably by an earlier "npm run dev" that is still running.\n`
    + 'Close that terminal (or press Ctrl+C in it) and start again. On Windows: netstat -ano | findstr :' + port + ' then taskkill /PID <number> /F\n');
  process.exit(1);
});
