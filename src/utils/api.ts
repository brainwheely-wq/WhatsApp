import type { MediaFile } from '../shared/types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    throw new Error(String(data.error || `Error ${res.status} al comunicarse con el servidor.`));
  }
  return data as T;
}

export function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaFile(
  file: File | Blob,
  filename: string,
  scopeType: string,
  scopeId: string
): Promise<MediaFile> {
  const base64Data = await readFileAsBase64(file);
  const res = await apiFetch<{ file: MediaFile }>('/api/media/upload', {
    method: 'POST',
    body: JSON.stringify({
      filename,
      mimeType: file.type || 'application/octet-stream',
      base64Data,
      scopeType,
      scopeId,
    }),
  });
  return res.file;
}
