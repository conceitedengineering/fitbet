import { handleApi } from './api.js';
export { LiveRoom } from './live.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    // Everything else is the web app, served by Workers static assets.
    return env.ASSETS.fetch(request);
  },
};
