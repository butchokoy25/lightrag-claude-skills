/**
 * rag-prime.mjs — SessionStart hook
 *
 * Queries LightRAG for user context on session start.
 * Prints context to stdout for Claude to consume.
 * Status/debug messages go to stderr to avoid polluting context.
 * Silent fail if server unreachable.
 */

const BASE_URL = process.env.LIGHTRAG_SERVER_URL || 'http://YOUR_LIGHTRAG_HOST:YOUR_PERSONAL_PORT';

async function getToken() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${BASE_URL}/auth-status`, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const token = data.access_token;
    if (!token || typeof token !== 'string') return null;
    return token;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function queryContext(token) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${BASE_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        query: 'user context, preferences, recent decisions, active projects',
        mode: 'hybrid',
        only_need_context: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const context = typeof data === 'string' ? data : data.response || data.context || null;
    if (!context || typeof context !== 'string') return null;
    return context.slice(0, 3000);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const token = await getToken();
  if (!token) return;
  const context = await queryContext(token);
  if (context) {
    process.stderr.write(`[LightRAG] Memory context loaded (${context.length} chars)\n`);
    console.log(context);
  }
}

main().catch(() => {});
