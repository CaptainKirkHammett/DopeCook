// GET /api/link-title?url=… — fetches a page's title for a recipe link (editors only).
// Changes nothing, but it makes the server fetch a page, so viewers can't use it.
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { fetchLinkTitle } from '../lib/linktitle.js';
import { cleanUrl } from '../lib/recipe.js';

app.http('linkTitle', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'link-title',
  handler: requireAuth(async (request) => {
    const raw = request.query.get('url');
    if (!cleanUrl(raw)) return { status: 400, jsonBody: { error: 'Not a valid web address' } };
    return { status: 200, jsonBody: await fetchLinkTitle(raw) };
  }, { write: true })
});
