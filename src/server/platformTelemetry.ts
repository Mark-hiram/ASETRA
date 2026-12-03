import type { NextFunction, Request, Response } from 'express';

export interface ApiErrorSample {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  summary: string;
}

export interface ApiTelemetrySnapshot {
  startedAt: string;
  uptimeSeconds: number;
  totalRequests: number;
  status2xx: number;
  status4xx: number;
  status5xx: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  availabilityPercent: number | null;
  recentErrors: ApiErrorSample[];
}

const MAX_RECENT_ERRORS = 40;

const telemetryState = {
  startedAt: new Date().toISOString(),
  totalRequests: 0,
  status2xx: 0,
  status4xx: 0,
  status5xx: 0,
  latencySumMs: 0,
  maxLatencyMs: 0,
  errorSeq: 0,
  recentErrors: [] as ApiErrorSample[],
};

function sanitizeApiPath(rawUrl: string): string {
  const withoutQuery = rawUrl.split('?')[0] || '/';
  return withoutQuery.slice(0, 160);
}

export function recordApiRequestMetric(input: {
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
}) {
  telemetryState.totalRequests += 1;
  telemetryState.latencySumMs += input.durationMs;
  if (input.durationMs > telemetryState.maxLatencyMs) {
    telemetryState.maxLatencyMs = input.durationMs;
  }

  if (input.statusCode >= 500) {
    telemetryState.status5xx += 1;
    telemetryState.errorSeq += 1;
    telemetryState.recentErrors.unshift({
      id: `err-${telemetryState.errorSeq}`,
      timestamp: new Date().toISOString(),
      method: input.method,
      path: sanitizeApiPath(input.path),
      statusCode: input.statusCode,
      durationMs: Math.round(input.durationMs),
      summary: `HTTP ${input.statusCode} returned on ${input.method} ${sanitizeApiPath(input.path)}`,
    });
    if (telemetryState.recentErrors.length > MAX_RECENT_ERRORS) {
      telemetryState.recentErrors.length = MAX_RECENT_ERRORS;
    }
  } else if (input.statusCode >= 400) {
    telemetryState.status4xx += 1;
  } else if (input.statusCode >= 200) {
    telemetryState.status2xx += 1;
  }
}

export function platformTelemetryMiddleware(req: Request, res: Response, next: NextFunction) {
  const start = Date.now();
  res.on('finish', () => {
    recordApiRequestMetric({
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: res.statusCode,
      durationMs: Date.now() - start,
    });
  });
  next();
}

export function getPlatformTelemetrySnapshot(): ApiTelemetrySnapshot {
  const total = telemetryState.totalRequests;
  const avgLatencyMs = total > 0 ? Math.round(telemetryState.latencySumMs / total) : 0;
  const availabilityPercent =
    total > 0
      ? Number((((total - telemetryState.status5xx) / total) * 100).toFixed(2))
      : null;

  return {
    startedAt: telemetryState.startedAt,
    uptimeSeconds: Math.round(process.uptime()),
    totalRequests: total,
    status2xx: telemetryState.status2xx,
    status4xx: telemetryState.status4xx,
    status5xx: telemetryState.status5xx,
    avgLatencyMs,
    maxLatencyMs: Math.round(telemetryState.maxLatencyMs),
    availabilityPercent,
    recentErrors: [...telemetryState.recentErrors],
  };
}
