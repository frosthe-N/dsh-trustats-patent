/**
 * Small helpers for the plugin's loopback HTTP routes.
 *
 * The routes are served by the DSH web server, which is loopback-only by
 * default.  They never return a secret; the API key is written straight into
 * the credential store by the Host.  POST requests additionally refuse a
 * cross-site browser origin so a random web page cannot drive the flow.
 */

const MAX_BODY_BYTES = 8192;

export function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

export function sendNoContent(response) {
  response.writeHead(204, { 'cache-control': 'no-store' });
  response.end();
}

export async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('请求体过大。');
      error.code = 'body_too_large';
      throw error;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const error = new Error('请求体必须是 JSON 对象。');
      error.code = 'invalid_body';
      throw error;
    }
    return parsed;
  } catch (error) {
    if (error.code) throw error;
    const invalid = new Error('请求体不是合法 JSON。');
    invalid.code = 'invalid_body';
    throw invalid;
  }
}

/**
 * Whether a request may run a state-changing operation.
 *
 * - `sec-fetch-site: cross-site` is always refused.
 * - A missing Origin is accepted: browsers send Origin on same-origin POSTs,
 *   while the Desktop proxy strips it (the same trade-off dsh-market records).
 * - Otherwise the Origin must be loopback or the Desktop `dsh-app:` scheme.
 */
export function isTrustedRequest(request) {
  const headers = request.headers || {};
  if (headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = headers.origin;
  if (origin === undefined || origin === '') return true;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol === 'dsh-app:') return true;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const name = parsed.hostname;
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]' || name === '::1';
}

export function svgDataUrl(svg) {
  if (typeof svg !== 'string' || !svg.includes('<svg')) return null;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}