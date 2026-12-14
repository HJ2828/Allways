const baseUrl = import.meta.env?.VITE_API_BASE_URL?.trim();
export const liveApiEnabled = Boolean(baseUrl);

export class ApiError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export async function requestJson(
  url,
  { method = 'GET', query, body, headers, signal, timeoutMs = 10000 } = {},
) {
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value != null) url.searchParams.set(key, String(value));
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await fetch(url, {
      method,
      signal: requestSignal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    if (response.status === 204) return null;
    const result = await response.json().catch((error) => {
      if (requestSignal.aborted) throw error;
      if (response.ok)
        throw new ApiError(
          'invalid_response',
          '서버 응답을 읽을 수 없어요.',
          response.status,
        );
      return null;
    });
    if (response.ok) return result;
    throw new ApiError(
      result?.error?.code ?? result?.error_code ?? 'request_failed',
      result?.error?.message ??
        '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.',
      response.status,
    );
  } catch (error) {
    signal?.throwIfAborted();
    if (timeout.aborted)
      throw new ApiError(
        'timeout',
        '응답이 늦어지고 있어요. 다시 시도해 주세요.',
      );
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      'network_error',
      '서버에 연결하지 못했어요. 다시 시도해 주세요.',
    );
  }
}

export function apiRequest(path, { token, ...options } = {}) {
  let url;
  try {
    url = new URL(baseUrl);
    const localHttp =
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      !(url.protocol === 'https:' || localHttp) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    url.pathname = url.pathname.replace(/\/+$/, '') + '/api/' + path;
  } catch {
    throw new ApiError('api_configuration', '서버 연결 주소를 확인해 주세요.');
  }
  return requestJson(url, {
    ...options,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}
