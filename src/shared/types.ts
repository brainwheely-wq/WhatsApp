export type PresenceStatus = 'online' | 'busy' | 'away' | 'dnd' | 'invisible' | 'offline';
export type SystemRole = 'user' | 'moderator' | 'admin' | 'superadmin';
export type ChannelType =
  | 'text'
  | 'voice'
  | 'private'
  | 'announcements'
  | 'news'
  | 'media'
  | 'files'
  | 'welcome'
  | 'support'
  | 'events';

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'voice_note'
  | 'document'
  | 'pdf'
  | 'zip'
  | 'sticker'
  | 'gif'
  | 'link'
  | 'location'
  | 'contact'
  | 'poll'
  | 'event'
  | 'system';

export type PrivacyAudience = 'everyone' | 'friends' | 'nobody';

export interface SocialLink {
  platform: string;
  url: string;
  label?: string;
}

export interface CustomProfileField {
  key: string;
  value: string;
  isPublic: boolean;
}

export interface ProfileTheme {
  primaryColor: string;
  secondaryColor: string;
  backgroundStyle: 'solid' | 'gradient' | 'mesh' | 'image';
  frameStyle: 'none' | 'minimal' | 'emerald' | 'gold' | 'obsidian' | 'double';
  decoration: 'none' | 'verified-ring' | 'geometric' | 'corner-accent';
}

export interface FieldVisibility {
  fullName: boolean;
  email: boolean;
  phone: boolean;
  birthDate: boolean;
  country: boolean;
  city: boolean;
  languages: boolean;
  pronouns: boolean;
  website: boolean;
  socialLinks: boolean;
  bio: boolean;
  activity: boolean;
}

export interface PrivacySettings {
  whoCanMessage: PrivacyAudience;
  whoCanAddFriend: PrivacyAudience;
  whoCanViewProfile: PrivacyAudience;
  whoCanViewStatus: PrivacyAudience;
  whoCanViewActivity: PrivacyAudience;
  spamFilterLevel: 'off' | 'standard' | 'strict';
  readReceipts: boolean;
  typingIndicators: boolean;
  fieldVisibility: FieldVisibility;
}

export interface AppearanceSettings {
  themeMode: 'dark' | 'light' | 'custom';
  primaryColor: string;
  secondaryColor: string;
  surfaceTransparency: number; // 70-100
  fontSizePx: number; // 13-18
  compactMode: boolean;
  animationsEnabled: boolean;
  soundsEnabled: boolean;
  sidebarOrder: string[];
  hiddenSections: string[];
  activeThemeId?: string;
}

export interface NotificationSettings {
  desktopPopups: boolean;
  soundEnabled: boolean;
  soundPreset: 'subtle' | 'chime' | 'crisp' | 'silent';
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  mutedScopes: Record<string, boolean>;
}

export interface DesktopSettings {
  minimizeToTray: boolean;
  autoStartWindows: boolean;
  backgroundConnections: boolean;
  hardwareAcceleration: boolean;
  ramLimitMb: number;
  lowResourceMode: boolean;
  shortcuts: {
    quickSearch: string;
    toggleMute: string;
    toggleDeafen: string;
    focusComposer: string;
  };
}

export interface UserActivity {
  type: 'playing' | 'listening' | 'app' | 'streaming' | 'none';
  name: string;
  details: string;
  startedAt?: string;
}

export interface Badge {
  id: string;
  code: string;
  name: string;
  description: string;
  category: 'role' | 'achievement';
  icon: string;
  color: string;
  awardedAt?: string;
}

export interface UserProfile {
  id: string;
  permanentUid: string;
  username: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  displayName: string;
  avatarUrl: string;
  bannerUrl: string;
  description: string;
  bio: string;
  customStatusText: string;
  customStatusEmoji: string;
  customStatusExpiresAt: string | null;
  customStatusVisibility: PrivacyAudience;
  presence: PresenceStatus;
  effectivePresence: PresenceStatus;
  activity: UserActivity;
  birthDate: string | null;
  country: string;
  city: string;
  languages: string[];
  pronouns: string;
  website: string;
  socialLinks: SocialLink[];
  customFields: CustomProfileField[];
  profileTheme: ProfileTheme;
  privacy: PrivacySettings;
  appearance: AppearanceSettings;
  notifications: NotificationSettings;
  desktop: DesktopSettings;
  e2eePublicKey: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  totpEnabled: boolean;
  role: SystemRole;
  isVerified: boolean;
  isSuspended: boolean;
  badges: Badge[];
  createdAt: string;
}

export interface PublicUserSummary {
  id: string;
  permanentUid: string;
  username: string;
  displayName: string;
  fullName?: string;
  avatarUrl: string;
  bannerUrl: string;
  description: string;
  bio?: string;
  customStatusText: string;
  customStatusEmoji: string;
  presence: PresenceStatus;
  activity?: UserActivity;
  birthDate?: string | null;
  country?: string;
  city?: string;
  languages?: string[];
  pronouns?: string;
  website?: string;
  socialLinks?: SocialLink[];
  customFields?: CustomProfileField[];
  profileTheme: ProfileTheme;
  e2eePublicKey: string | null;
  role: SystemRole;
  isVerified: boolean;
  badges: Badge[];
  createdAt: string;
}

export interface DeviceSession {
  id: string;
  deviceName: string;
  osInfo: string;
  ipAddress: string;
  userAgent: string;
  isSuspicious: boolean;
  isCurrent: boolean;
  lastActiveAt: string;
  createdAt: string;
}

export interface FriendshipEntry {
  id: string;
  user: PublicUserSummary;
  status: 'pending' | 'accepted' | 'blocked';
  direction: 'incoming' | 'outgoing' | 'mutual';
  isFavorite: boolean;
  createdAt: string;
}

export interface ServerPermissions {
  manageServer: boolean;
  manageChannels: boolean;
  manageRoles: boolean;
  kickMembers: boolean;
  banMembers: boolean;
  muteMembers: boolean;
  deleteMessages: boolean;
  pinMessages: boolean;
  createInvites: boolean;
  sendMessages: boolean;
  uploadFiles: boolean;
  startCalls: boolean;
}

export interface ServerRole {
  id: string;
  serverId: string;
  name: string;
  color: string;
  position: number;
  permissions: ServerPermissions;
}

export interface Channel {
  id: string;
  serverId: string;
  category: string;
  name: string;
  topic: string;
  type: ChannelType;
  position: number;
  allowedRoleIds: string[];
  isE2ee: boolean;
  createdAt: string;
}

export interface ServerMember {
  user: PublicUserSummary;
  roleIds: string[];
  mutedUntil: string | null;
  joinedAt: string;
}

export interface ServerInvite {
  id: string;
  serverId: string;
  code: string;
  createdBy: string;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface Server {
  id: string;
  name: string;
  description: string;
  iconUrl: string;
  bannerUrl: string;
  isPublic: boolean;
  customSlug: string;
  ownerId: string;
  antiSpamEnabled: boolean;
  maxMessagesPer10s: number;
  channels: Channel[];
  roles: ServerRole[];
  members: ServerMember[];
  invites: ServerInvite[];
  createdAt: string;
}

export interface ConversationMember {
  user: PublicUserSummary;
  role: 'owner' | 'admin' | 'moderator' | 'member';
  canPin: boolean;
  canInvite: boolean;
  canRemove: boolean;
  lastReadMessageId: string | null;
  joinedAt: string;
}

export interface Conversation {
  id: string;
  type: 'dm' | 'group';
  name: string;
  description: string;
  iconUrl: string;
  bannerUrl: string;
  ownerId: string | null;
  isE2ee: boolean;
  ephemeralSeconds: number | null;
  members: ConversationMember[];
  lastMessage?: Message | null;
  unreadCount: number;
  createdAt: string;
}

export interface PollOption {
  id: string;
  text: string;
  voterIds: string[];
}

export interface MessageMetadata {
  fileId?: string;
  fileName?: string;
  fileUrl?: string;
  fileMime?: string;
  fileSize?: number;
  durationSec?: number;
  stickerId?: string;
  gifUrl?: string;
  linkUrl?: string;
  linkTitle?: string;
  location?: { lat: number; lng: number; label: string };
  contact?: { userId: string; displayName: string; username: string; permanentUid: string };
  poll?: { question: string; allowMultiple: boolean; options: PollOption[] };
  event?: { title: string; dateIso: string; location: string; rsvpIds: string[] };
  forwardedFrom?: { senderName: string; originalScope: string };
  mentions?: string[];
  translations?: Record<string, string>;
  isEncrypted?: boolean;
  iv?: string;
  ciphertext?: string;
}

export interface MessageReaction {
  emoji: string;
  userIds: string[];
}

export interface Message {
  id: string;
  scopeType: 'channel' | 'conversation';
  scopeId: string;
  senderId: string;
  sender?: PublicUserSummary;
  content: string;
  messageType: MessageType;
  metadata: MessageMetadata;
  replyToId: string | null;
  replyPreview?: { id: string; senderName: string; content: string; messageType: MessageType } | null;
  isPinned: boolean;
  isSavedByMe?: boolean;
  reactions: MessageReaction[];
  editedAt: string | null;
  deletedAt: string | null;
  expiresAt: string | null;
  scheduledFor: string | null;
  status: 'sent' | 'delivered' | 'read' | 'scheduled';
  createdAt: string;
}

export interface MediaFile {
  id: string;
  uploaderId: string;
  uploaderName?: string;
  scopeType: 'channel' | 'conversation';
  scopeId: string;
  scopeLabel?: string;
  messageId: string | null;
  originalName: string;
  url: string;
  mimeType: string;
  category: 'image' | 'video' | 'audio' | 'document' | 'archive';
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

export interface CallSession {
  id: string;
  scopeType: 'channel' | 'conversation';
  scopeId: string;
  scopeName: string;
  initiatorId: string;
  callType: 'voice' | 'video';
  status: 'ringing' | 'active' | 'ended' | 'missed';
  participants: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string;
    muted: boolean;
    cameraOn: boolean;
    screenSharing: boolean;
    speaking: boolean;
  }>;
  startedAt: string;
  endedAt: string | null;
}

export interface NotificationItem {
  id: string;
  type: 'message' | 'call_missed' | 'mention' | 'friend_request' | 'invite' | 'community' | 'event' | 'security';
  title: string;
  body: string;
  linkScopeType: string | null;
  linkScopeId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'user' | 'message' | 'server';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  resolvedBy: string | null;
  resolutionNote: string | null;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  actorId: string;
  actorName: string;
  scopeType: 'system' | 'server';
  scopeId: string | null;
  action: string;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  author: string;
  description: string;
  themeMode: 'dark' | 'light' | 'custom';
  primaryColor: string;
  secondaryColor: string;
  surfaceTransparency: number;
  downloads: number;
}

export interface PersonalNote {
  id: string;
  title: string;
  content: string;
  reminderAt: string | null;
  completed: boolean;
  createdAt: string;
}

export interface AutoReplyRule {
  id: string;
  triggerKeyword: string;
  responseText: string;
  enabled: boolean;
  createdAt: string;
}

export interface CustomSticker {
  id: string;
  name: string;
  imageUrl: string;
  createdAt: string;
}
