const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.scr',
  '.pif',
  '.sh',
  '.dll',
  '.sys',
  '.hta',
  '.cpl',
  '.jar',
]);

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, reason: 'La contraseña debe tener al menos 8 caracteres.' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
    return { valid: false, reason: 'Incluye letras mayúsculas y minúsculas.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: 'Incluye al menos un número.' };
  }
  return { valid: true };
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
}

export function validateUsername(username: string): { valid: boolean; reason?: string } {
  const clean = normalizeUsername(username);
  if (clean.length < 3 || clean.length > 28) {
    return { valid: false, reason: 'El nombre de usuario debe tener entre 3 y 28 caracteres válidos.' };
  }
  if (clean !== username.trim().toLowerCase()) {
    return { valid: false, reason: 'Solo se permiten letras, números, puntos, guiones y guion bajo.' };
  }
  return { valid: true };
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPhone(phone: string): boolean {
  const cleaned = phone.replace(/[\s()-]/g, '');
  return /^\+?[0-9]{7,15}$/.test(cleaned);
}

export function sanitizeSafeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function classifyUploadedFile(
  filename: string,
  mimeType: string,
  sizeBytes: number,
  maxBytes: number
): {
  allowed: boolean;
  reason?: string;
  category?: 'image' | 'video' | 'audio' | 'document' | 'archive';
} {
  const lower = filename.toLowerCase().trim();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

  if (DANGEROUS_EXTENSIONS.has(ext)) {
    return {
      allowed: false,
      reason: `Archivo bloqueado por seguridad: la extensión ${ext} no está permitida.`,
    };
  }
  if (sizeBytes <= 0) {
    return { allowed: false, reason: 'El archivo está vacío.' };
  }
  if (sizeBytes > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { allowed: false, reason: `El archivo supera el límite máximo de ${mb} MB.` };
  }

  if (mimeType.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) {
    if (ext === '.svg' || mimeType === 'image/svg+xml') {
      return { allowed: false, reason: 'Por seguridad, los SVG activos están bloqueados; usa PNG, JPG o WEBP.' };
    }
    return { allowed: true, category: 'image' };
  }
  if (mimeType.startsWith('video/') || ['.mp4', '.webm', '.mov', '.mkv'].includes(ext)) {
    return { allowed: true, category: 'video' };
  }
  if (mimeType.startsWith('audio/') || ['.mp3', '.wav', '.ogg', '.m4a', '.webm'].includes(ext)) {
    return { allowed: true, category: 'audio' };
  }
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext) || mimeType.includes('zip')) {
    return { allowed: true, category: 'archive' };
  }
  return { allowed: true, category: 'document' };
}

export function evaluateAntiSpam(
  recentTimestampsMs: number[],
  recentContents: string[],
  newContent: string,
  nowMs: number,
  maxPer10s: number
): { allowed: boolean; reason?: string } {
  const windowStart = nowMs - 10_000;
  const inWindow = recentTimestampsMs.filter((ts) => ts >= windowStart);
  if (inWindow.length >= maxPer10s) {
    return {
      allowed: false,
      reason: 'Protección contra spam activa: estás enviando mensajes demasiado rápido. Espera unos segundos.',
    };
  }
  const trimmed = newContent.trim();
  if (trimmed.length > 0 && recentContents.slice(-3).filter((c) => c === trimmed).length >= 3) {
    return {
      allowed: false,
      reason: 'Mensaje repetido detectado por el filtro contra spam.',
    };
  }
  return { allowed: true };
}
