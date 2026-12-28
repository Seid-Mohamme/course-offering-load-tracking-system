import serverless from 'serverless-http';
import { app } from '../../server/src/app.js';

// Binary types must be listed so Word files and uploads are not corrupted.
export const handler = serverless(app, { binary: ['application/vnd.*', 'application/pdf', 'application/zip', 'image/*'] });
