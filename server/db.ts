import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AppearanceSettings,
  Badge,
  DesktopSettings,
  NotificationSettings,
  PrivacySettings,
  ProfileTheme,
  PublicUserSummary,
  ServerPermissions,
  UserActivity,
  UserProfile,
} from '../src/shared/types';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export const UPLOADS_DIR = uploadsDir;
export const db = new DatabaseSync(path.join(dataDir, 'nexo.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    permanent_uid TEXT UNIQUE NOT NULL,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    google_sub TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL DEFAULT '',
    display_name TEXT NOT NULL,
    avatar_url TEXT NOT NULL DEFAULT '/src/assets/images/avatar_studio_portrait_1796740172422.jpg',
    banner_url TEXT NOT NULL DEFAULT '/src/assets/images/banner_workspace_default_1796740172097.jpg',
    description TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    custom_status_text TEXT NOT NULL DEFAULT '',
    custom_status_emoji TEXT NOT NULL DEFAULT '',
    custom_status_expires_at TEXT,
    custom_status_visibility TEXT NOT NULL DEFAULT 'everyone',
    presence TEXT NOT NULL DEFAULT 'online',
    activity_json TEXT NOT NULL DEFAULT '{}',
    birth_date TEXT,
    country TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    languages_json TEXT NOT NULL DEFAULT '["Español"]',
    pronouns TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    social_links_json TEXT NOT NULL DEFAULT '[]',
    custom_fields_json TEXT NOT NULL DEFAULT '[]',
    profile_theme_json TEXT NOT NULL DEFAULT '{}',
    privacy_json TEXT NOT NULL DEFAULT '{}',
    appearance_json TEXT NOT NULL DEFAULT '{}',
    notifications_json TEXT NOT NULL DEFAULT '{}',
    desktop_json TEXT NOT NULL DEFAULT '{}',
    e2ee_public_key TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0,
    phone_verified INTEGER NOT NULL DEFAULT 0,
    totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL DEFAULT 'user',
    is_verified INTEGER NOT NULL DEFAULT 0,
    is_suspended INTEGER NOT NULL DEFAULT 0,
    suspended_reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    device_name TEXT NOT NULL,
    os_info TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    is_suspicious INTEGER NOT NULL DEFAULT 0,
    last_active_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS verification_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target TEXT NOT NULL,
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS friendships (
    id TEXT PRIMARY KEY,
    user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_favorite_a INTEGER NOT NULL DEFAULT 0,
    is_favorite_b INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(user_a, user_b)
  );

  CREATE TABLE IF NOT EXISTS servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon_url TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '/src/assets/images/banner_community_dev_1796740171979.jpg',
    is_public INTEGER NOT NULL DEFAULT 1,
    custom_slug TEXT UNIQUE NOT NULL,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    anti_spam_enabled INTEGER NOT NULL DEFAULT 1,
    max_messages_per_10s INTEGER NOT NULL DEFAULT 6,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS server_roles (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#10b981',
    position INTEGER NOT NULL DEFAULT 0,
    permissions_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS server_members (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_ids_json TEXT NOT NULL DEFAULT '[]',
    muted_until TEXT,
    joined_at TEXT NOT NULL,
    UNIQUE(server_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS server_bans (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    banned_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(server_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS server_invites (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    code TEXT UNIQUE NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    max_uses INTEGER,
    uses INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'General',
    name TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT 'text',
    position INTEGER NOT NULL DEFAULT 0,
    allowed_role_ids_json TEXT NOT NULL DEFAULT '[]',
    is_e2ee INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    icon_url TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    is_e2ee INTEGER NOT NULL DEFAULT 0,
    ephemeral_seconds INTEGER,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversation_members (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    can_pin INTEGER NOT NULL DEFAULT 0,
    can_invite INTEGER NOT NULL DEFAULT 0,
    can_remove INTEGER NOT NULL DEFAULT 0,
    last_read_message_id TEXT,
    joined_at TEXT NOT NULL,
    UNIQUE(conversation_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    scope_type TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    message_type TEXT NOT NULL DEFAULT 'text',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    reply_to_id TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    edited_at TEXT,
    deleted_at TEXT,
    expires_at TEXT,
    scheduled_for TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_scope ON messages(scope_type, scope_id, created_at);

  CREATE TABLE IF NOT EXISTS message_reactions (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(message_id, user_id, emoji)
  );

  CREATE TABLE IF NOT EXISTS saved_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(user_id, message_id)
  );

  CREATE TABLE IF NOT EXISTS personal_notes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    reminder_at TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auto_replies (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trigger_keyword TEXT NOT NULL,
    response_text TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS custom_stickers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    image_url TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope_type TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    message_id TEXT,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    category TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS calls (
    id TEXT PRIMARY KEY,
    scope_type TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    scope_name TEXT NOT NULL,
    initiator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    call_type TEXT NOT NULL,
    status TEXT NOT NULL,
    participants_json TEXT NOT NULL DEFAULT '[]',
    started_at TEXT NOT NULL,
    ended_at TEXT
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    link_scope_type TEXT,
    link_scope_id TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS badges (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_badges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge_id TEXT NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
    awarded_at TEXT NOT NULL,
    UNIQUE(user_id, badge_id)
  );

  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    resolved_by TEXT,
    resolution_note TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope_type TEXT NOT NULL,
    scope_id TEXT,
    action TEXT NOT NULL,
    target_id TEXT,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS downloadable_themes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    author TEXT NOT NULL,
    description TEXT NOT NULL,
    theme_mode TEXT NOT NULL,
    primary_color TEXT NOT NULL,
    secondary_color TEXT NOT NULL,
    surface_transparency INTEGER NOT NULL DEFAULT 96,
    downloads INTEGER NOT NULL DEFAULT 0
  );
`);

export const DEFAULT_PROFILE_THEME: ProfileTheme = {
  primaryColor: '#10b981',
  secondaryColor: '#0ea5e9',
  backgroundStyle: 'gradient',
  frameStyle: 'minimal',
  decoration: 'none',
};

export const DEFAULT_PRIVACY: PrivacySettings = {
  whoCanMessage: 'everyone',
  whoCanAddFriend: 'everyone',
  whoCanViewProfile: 'everyone',
  whoCanViewStatus: 'everyone',
  whoCanViewActivity: 'everyone',
  spamFilterLevel: 'standard',
  readReceipts: true,
  typingIndicators: true,
  fieldVisibility: {
    fullName: true,
    email: false,
    phone: false,
    birthDate: false,
    country: true,
    city: true,
    languages: true,
    pronouns: true,
    website: true,
    socialLinks: true,
    bio: true,
    activity: true,
  },
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  themeMode: 'dark',
  primaryColor: '#10b981',
  secondaryColor: '#0ea5e9',
  surfaceTransparency: 98,
  fontSizePx: 15,
  compactMode: false,
  animationsEnabled: true,
  soundsEnabled: true,
  sidebarOrder: ['dms', 'friends', 'servers', 'media', 'notes'],
  hiddenSections: [],
  activeThemeId: 'theme_obsidian',
};

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  desktopPopups: true,
  soundEnabled: true,
  soundPreset: 'subtle',
  quietHoursEnabled: false,
  quietHoursStart: '23:00',
  quietHoursEnd: '07:00',
  mutedScopes: {},
};

export const DEFAULT_DESKTOP: DesktopSettings = {
  minimizeToTray: true,
  autoStartWindows: false,
  backgroundConnections: true,
  hardwareAcceleration: true,
  ramLimitMb: 512,
  lowResourceMode: false,
  shortcuts: {
    quickSearch: 'Ctrl+K',
    toggleMute: 'Ctrl+Shift+M',
    toggleDeafen: 'Ctrl+Shift+D',
    focusComposer: 'Ctrl+L',
  },
};

export const DEFAULT_PERMISSIONS: ServerPermissions = {
  manageServer: false,
  manageChannels: false,
  manageRoles: false,
  kickMembers: false,
  banMembers: false,
  muteMembers: false,
  deleteMessages: false,
  pinMessages: false,
  createInvites: true,
  sendMessages: true,
  uploadFiles: true,
  startCalls: true,
};

export const ADMIN_PERMISSIONS: ServerPermissions = {
  manageServer: true,
  manageChannels: true,
  manageRoles: true,
  kickMembers: true,
  banMembers: true,
  muteMembers: true,
  deleteMessages: true,
  pinMessages: true,
  createInvites: true,
  sendMessages: true,
  uploadFiles: true,
  startCalls: true,
};

// Seed catalog definitions (badges & downloadable themes — zero fake users or fake messages)
function seedCatalog() {
  const badges: Badge[] = [
    { id: 'badge_verified', code: 'verified', name: 'Cuenta Verificada', description: 'Identidad verificada por el equipo de Nexo.', category: 'role', icon: 'shield-check', color: '#10b981' },
    { id: 'badge_founder', code: 'founder', name: 'Miembro Fundador', description: 'Usuario fundador de la plataforma Nexo.', category: 'role', icon: 'crown', color: '#f59e0b' },
    { id: 'badge_developer', code: 'developer', name: 'Desarrollador', description: 'Contribuidor de herramientas e integraciones.', category: 'role', icon: 'code', color: '#0ea5e9' },
    { id: 'badge_admin', code: 'admin', name: 'Administrador', description: 'Administrador oficial del sistema.', category: 'role', icon: 'shield', color: '#ef4444' },
    { id: 'badge_creator', code: 'creator', name: 'Creador de Contenido', description: 'Creador activo de comunidades y eventos.', category: 'role', icon: 'sparkles', color: '#8b5cf6' },
    { id: 'badge_event', code: 'event_participant', name: 'Participante de Eventos', description: 'Asistió o organizó un evento en comunidad.', category: 'achievement', icon: 'calendar', color: '#14b8a6' },
    { id: 'badge_ach_first_msg', code: 'first_message', name: 'Primera Conversación', description: 'Envió su primer mensaje real en Nexo.', category: 'achievement', icon: 'message-square', color: '#38bdf8' },
    { id: 'badge_ach_community', code: 'community_builder', name: 'Arquitecto de Comunidad', description: 'Creó un servidor o comunidad activa.', category: 'achievement', icon: 'layers', color: '#22c55e' },
    { id: 'badge_ach_security', code: 'security_guardian', name: 'Guardián de Seguridad', description: 'Activó la autenticación en dos pasos (2FA).', category: 'achievement', icon: 'lock', color: '#10b981' },
    { id: 'badge_ach_media', code: 'media_sharer', name: 'Biblioteca Activa', description: 'Compartió archivos multimedia en conversaciones.', category: 'achievement', icon: 'folder', color: '#f97316' },
  ];

  const insertBadge = db.prepare(`
    INSERT OR IGNORE INTO badges (id, code, name, description, category, icon, color)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const b of badges) {
    insertBadge.run(b.id, b.code, b.name, b.description, b.category, b.icon, b.color);
  }

  const themes = [
    { id: 'theme_obsidian', name: 'Obsidiana Esmeralda', author: 'Nexo Studio', description: 'Tema oscuro de alto contraste con acento esmeralda neutro.', mode: 'dark', primary: '#10b981', secondary: '#0ea5e9', alpha: 98 },
    { id: 'theme_daylight', name: 'Papel Técnico Claro', author: 'Nexo Studio', description: 'Interfaz diurna limpia de baja fatiga visual para escritorios Windows.', mode: 'light', primary: '#0f766e', secondary: '#0284c7', alpha: 100 },
    { id: 'theme_nordic', name: 'Pizarra Nórdica', author: 'Comunidad Nexo', description: 'Tonos grafito templados con acentos azul acero y transparencia sutil.', mode: 'custom', primary: '#38bdf8', secondary: '#818cf8', alpha: 92 },
    { id: 'theme_amber', name: 'Estudio Ámbar', author: 'Comunidad Nexo', description: 'Oscuro cálido para sesiones nocturnas de trabajo y audio.', mode: 'custom', primary: '#f59e0b', secondary: '#10b981', alpha: 94 },
  ];
  const insertTheme = db.prepare(`
    INSERT OR IGNORE INTO downloadable_themes (id, name, author, description, theme_mode, primary_color, secondary_color, surface_transparency, downloads)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);
  for (const t of themes) {
    insertTheme.run(t.id, t.name, t.author, t.description, t.mode, t.primary, t.secondary, t.alpha);
  }
}

seedCatalog();

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof fallback === 'object' && !Array.isArray(fallback) && !Array.isArray(parsed)) {
      return { ...fallback, ...parsed };
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function getUserBadges(userId: string): Badge[] {
  const rows = db.prepare(`
    SELECT b.*, ub.awarded_at
    FROM user_badges ub
    JOIN badges b ON b.id = ub.badge_id
    WHERE ub.user_id = ?
    ORDER BY ub.awarded_at ASC
  `).all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    description: String(r.description),
    category: r.category as 'role' | 'achievement',
    icon: String(r.icon),
    color: String(r.color),
    awardedAt: String(r.awarded_at),
  }));
}

export function awardBadgeByCode(userId: string, code: string): Badge | null {
  const badge = db.prepare('SELECT * FROM badges WHERE code = ?').get(code) as Record<string, unknown> | undefined;
  if (!badge) return null;
  const existing = db.prepare('SELECT id FROM user_badges WHERE user_id = ? AND badge_id = ?').get(userId, String(badge.id));
  if (existing) return null;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO user_badges (id, user_id, badge_id, awarded_at) VALUES (?, ?, ?, ?)').run(
    `ub_${crypto.randomUUID()}`,
    userId,
    String(badge.id),
    now
  );
  return {
    id: String(badge.id),
    code: String(badge.code),
    name: String(badge.name),
    description: String(badge.description),
    category: badge.category as 'role' | 'achievement',
    icon: String(badge.icon),
    color: String(badge.color),
    awardedAt: now,
  };
}

export function rowToUserProfile(row: Record<string, unknown>, onlineUserIds?: Set<string>): UserProfile {
  const id = String(row.id);
  const rawPresence = String(row.presence || 'online') as UserProfile['presence'];
  const isConnected = onlineUserIds ? onlineUserIds.has(id) : true;
  const effectivePresence: UserProfile['presence'] =
    rawPresence === 'invisible' || !isConnected ? 'offline' : rawPresence;

  let customStatusText = String(row.custom_status_text || '');
  let customStatusEmoji = String(row.custom_status_emoji || '');
  const expiresAt = row.custom_status_expires_at ? String(row.custom_status_expires_at) : null;
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
    customStatusText = '';
    customStatusEmoji = '';
  }

  return {
    id,
    permanentUid: String(row.permanent_uid),
    username: String(row.username),
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null,
    fullName: String(row.full_name || ''),
    displayName: String(row.display_name),
    avatarUrl: String(row.avatar_url),
    bannerUrl: String(row.banner_url),
    description: String(row.description || ''),
    bio: String(row.bio || ''),
    customStatusText,
    customStatusEmoji,
    customStatusExpiresAt: expiresAt,
    customStatusVisibility: (row.custom_status_visibility as UserProfile['customStatusVisibility']) || 'everyone',
    presence: rawPresence,
    effectivePresence,
    activity: parseJson<UserActivity>(row.activity_json as string, { type: 'none', name: '', details: '' }),
    birthDate: row.birth_date ? String(row.birth_date) : null,
    country: String(row.country || ''),
    city: String(row.city || ''),
    languages: parseJson<string[]>(row.languages_json as string, ['Español']),
    pronouns: String(row.pronouns || ''),
    website: String(row.website || ''),
    socialLinks: parseJson(row.social_links_json as string, []),
    customFields: parseJson(row.custom_fields_json as string, []),
    profileTheme: parseJson(row.profile_theme_json as string, DEFAULT_PROFILE_THEME),
    privacy: parseJson(row.privacy_json as string, DEFAULT_PRIVACY),
    appearance: parseJson(row.appearance_json as string, DEFAULT_APPEARANCE),
    notifications: parseJson(row.notifications_json as string, DEFAULT_NOTIFICATIONS),
    desktop: parseJson(row.desktop_json as string, DEFAULT_DESKTOP),
    e2eePublicKey: row.e2ee_public_key ? String(row.e2ee_public_key) : null,
    emailVerified: Boolean(row.email_verified),
    phoneVerified: Boolean(row.phone_verified),
    totpEnabled: Boolean(row.totp_enabled),
    role: (row.role as UserProfile['role']) || 'user',
    isVerified: Boolean(row.is_verified),
    isSuspended: Boolean(row.is_suspended),
    badges: getUserBadges(id),
    createdAt: String(row.created_at),
  };
}

export function rowToPublicUser(
  row: Record<string, unknown>,
  viewerId: string | null,
  onlineUserIds?: Set<string>
): PublicUserSummary {
  const full = rowToUserProfile(row, onlineUserIds);
  const isSelf = viewerId === full.id;

  let isFriend = false;
  if (viewerId && !isSelf) {
    const [a, b] = [viewerId, full.id].sort();
    const f = db.prepare("SELECT status FROM friendships WHERE user_a = ? AND user_b = ? AND status = 'accepted'").get(a, b);
    isFriend = Boolean(f);
  }

  const canSee = (audience: string) =>
    isSelf || audience === 'everyone' || (audience === 'friends' && isFriend);

  const fv = full.privacy.fieldVisibility;
  const showProfile = canSee(full.privacy.whoCanViewProfile);

  return {
    id: full.id,
    permanentUid: full.permanentUid,
    username: full.username,
    displayName: full.displayName,
    fullName: showProfile && (isSelf || fv.fullName) ? full.fullName : undefined,
    avatarUrl: full.avatarUrl,
    bannerUrl: full.bannerUrl,
    description: showProfile ? full.description : '',
    bio: showProfile && (isSelf || fv.bio) ? full.bio : undefined,
    customStatusText: canSee(full.customStatusVisibility) ? full.customStatusText : '',
    customStatusEmoji: canSee(full.customStatusVisibility) ? full.customStatusEmoji : '',
    presence: canSee(full.privacy.whoCanViewStatus) ? full.effectivePresence : 'offline',
    activity: canSee(full.privacy.whoCanViewActivity) && (isSelf || fv.activity) ? full.activity : undefined,
    birthDate: showProfile && (isSelf || fv.birthDate) ? full.birthDate : undefined,
    country: showProfile && (isSelf || fv.country) ? full.country : undefined,
    city: showProfile && (isSelf || fv.city) ? full.city : undefined,
    languages: showProfile && (isSelf || fv.languages) ? full.languages : undefined,
    pronouns: showProfile && (isSelf || fv.pronouns) ? full.pronouns : undefined,
    website: showProfile && (isSelf || fv.website) ? full.website : undefined,
    socialLinks: showProfile && (isSelf || fv.socialLinks) ? full.socialLinks : undefined,
    customFields: showProfile ? full.customFields.filter((f) => isSelf || f.isPublic) : [],
    profileTheme: full.profileTheme,
    e2eePublicKey: full.e2eePublicKey,
    role: full.role,
    isVerified: full.isVerified,
    badges: full.badges,
    createdAt: full.createdAt,
  };
}
