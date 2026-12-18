// GET /api/health — public, returns no data. Used to confirm the API is deployed.
import { app } from '@azure/functions';
import { healthResponse } from '../lib/health.js';

app.http('health', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'health',
  handler: async () => healthResponse()
});
