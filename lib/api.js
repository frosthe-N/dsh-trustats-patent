/**
 * HTTP client for the TruStats DSH API.
 *
 * Every call goes to `${baseUrl}/api/...`; the DSH plugin never talks to the
 * website's cookie-bound /site-api/* endpoints.  This module is deliberately
 * free of Cordis and DOM dependencies so it can be unit-tested with Node's
 * built-in test runner against `dev/mock-server.mjs`.
 */

export class ApiError extends Error {
  constructor(status, code, message, payload) {
    super(message || code || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || `http_${status}`;
    this.payload = payload;
  }
}

const CLIENT_HEADER = 'x-trustats-client';

export function createApi({ baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  if (typeof baseUrl !== 'string' || !/^https?:\/\//.test(baseUrl)) {
    throw new TypeError('baseUrl must be an absolute http(s) URL');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetch is not available in this runtime');
  }
  const base = baseUrl.replace(/\/+$/, '');

  async function request(path, { method = 'GET', token, body, signal } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
    const forwardAbort = () => controller.abort(signal.reason);
    if (signal) {
      if (signal.aborted) forwardAbort();
      else signal.addEventListener('abort', forwardAbort, { once: true });
    }
    const headers = {
      accept: 'application/json',
      [CLIENT_HEADER]: 'dsh',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;

    let response;
    try {
      response = await fetchImpl(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ApiError(0, 'timeout', '请求超时，请稍后重试。', null);
      }
      throw new ApiError(0, 'network', '网络不可达，请检查网络后重试。', null);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', forwardAbort);
    }

    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      const error = payload && typeof payload === 'object' ? payload.error : null;
      throw new ApiError(
        response.status,
        (error && error.code) || `http_${response.status}`,
        (error && error.message) || text || response.statusText,
        payload,
      );
    }
    return payload;
  }

  return {
    baseUrl: base,
    deviceStart({ clientId, clientVersion, deviceName } = {}) {
      return request('/api/device/start', {
        method: 'POST',
        body: {
          client_id: clientId || 'dsh-plugin',
          client_version: clientVersion || '',
          device_name: deviceName || '',
        },
      });
    },
    deviceToken(deviceCode) {
      return request('/api/device/token', {
        method: 'POST',
        body: { device_code: deviceCode },
      });
    },
    me(token) {
      return request('/api/me', { token });
    },
    createOrder(token, { plan = 'monthly' } = {}) {
      return request('/api/orders', { method: 'POST', token, body: { plan } });
    },
    orderStatus(token, orderId) {
      return request(`/api/orders/${encodeURIComponent(orderId)}`, { token });
    },
    issueKey(token) {
      return request('/api/key', { method: 'POST', token, body: { replace: true } });
    },
    logout(token) {
      return request('/api/logout', { method: 'POST', token });
    },
  };
}