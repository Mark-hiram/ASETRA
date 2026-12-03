export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token: string;
    organisationId?: number | null;
    body?: unknown;
  }
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.token}`,
  };

  if (options.organisationId) {
    headers['X-Organisation-Id'] = String(options.organisationId);
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('asetra:session-expired', {
          detail: { message: payload?.error || 'Session expired or revoked.' },
        })
      );
    }
    throw new ApiError(
      payload?.error || `Request failed (${response.status})`,
      response.status
    );
  }

  return payload as T;
}
