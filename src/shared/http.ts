export interface ProxyCredentials {
  username?: string;
  password?: string;
}

export function createProxyFetch(
  proxyUrl: string,
  credentials: ProxyCredentials = {},
  request: typeof fetch = fetch,
): typeof fetch {
  if (!proxyUrl) return request;
  const proxy = new URL(proxyUrl);
  if (!["http:", "https:"].includes(proxy.protocol) || !proxy.hostname) throw new Error("invalid_proxy");
  if (credentials.username) proxy.username = credentials.username;
  if (credentials.password) proxy.password = credentials.password;
  const configured = proxy.toString();
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    request(input, { ...(init || {}), proxy: configured } as RequestInit & { proxy: string })) as typeof fetch;
}
