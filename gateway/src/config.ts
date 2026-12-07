export function config(env: NodeJS.ProcessEnv = process.env) {
  function integer(name: string, fallback: number, min: number, max: number) {
    const raw = env[name] ?? String(fallback);
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max)
      throw new Error(`Invalid ${name}`);
    return value;
  }
  function host(name: string, fallback: string) {
    const value = env[name] ?? fallback;
    if (!/^[\w.:%-]+$/.test(value)) throw new Error(`Invalid ${name}`);
    return value;
  }
  const origins = new Set((env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map(raw => {
      const value = raw.trim();
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value)
        throw new Error('Invalid ALLOWED_ORIGINS');
      return value;
    }));
  return {
    host: host('GATEWAY_HOST', '127.0.0.1'), port: integer('GATEWAY_PORT', 3001, 0, 65535),
    tcpHost: host('TCP_HOST', '127.0.0.1'), tcpPort: integer('TCP_PORT', 8080, 1, 65535),
    origins, maxPayload: integer('WS_MAX_PAYLOAD', 65535, 1, 65535),
    connectMs: integer('TCP_CONNECT_TIMEOUT_MS', 3000, 1, 60000),
    queueBytes: integer('QUEUE_BYTES', 262144, 65536, 2097152),
    heartbeatMs: integer('WS_HEARTBEAT_MS', 15000, 100, 120000),
    maxConnections: integer('MAX_CONNECTIONS', 100, 1, 1000),
    requestsPerSecond: integer('REQUESTS_PER_SECOND', 30, 1, 1000)
  };
}
export type Config = ReturnType<typeof config>;
