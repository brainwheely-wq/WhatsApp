import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bookmark,
  Compass,
  FolderOpen,
  Hash,
  Home,
  Lock,
  Megaphone,
  MessageSquarePlus,
  Newspaper,
  Phone,
  Plus,
  Search,
  Settings,
  Shield,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './utils/api';
import { wsClient } from './utils/wsClient';
import { desktopBridge } from './utils/desktopBridge';
import { getOrCreateIdentityKeyPair } from './utils/e2ee';
import type {
  CallSession,
  Conversation,
  CustomSticker,
  FriendshipEntry,
  NotificationItem,
  PresenceStatus,
  Server,
  UserProfile,
} from './shared/types';
import { AuthScreen } from './components/AuthScreen';
import { AvatarView } from './components/AvatarView';
import { ProfileEditorModal } from './components/ProfileEditorModal';
import { UserProfileModal } from './components/UserProfileModal';
import { ChatViewport } from './components/ChatViewport';
import { FriendsPanel } from './components/FriendsPanel';
import { CreateServerModal, DiscoverServersModal, GroupModal, ServerSettingsModal } from './components/ServerGroupModals';
import { CallOverlay } from './components/CallOverlay';
import { MediaLibraryView } from './components/MediaLibraryView';
import { SearchModal } from './components/SearchModal';
import { NotesAndSavedView } from './components/NotesAndSavedView';
import { SettingsModal } from './components/SettingsModal';
import { AdminPanelView } from './components/AdminPanelView';

type MainView =
  | { kind: 'friends' }
  | { kind: 'chat'; scopeType: 'conversation' | 'channel'; scopeId: string }
  | { kind: 'media' }
  | { kind: 'notes' }
  | { kind: 'notifications' }
  | { kind: 'calls' }
  | { kind: 'admin' };

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [servers, setServers] = useState<Server[]>([]);
  const [discoverServers, setDiscoverServers] = useState<Array<{ id: string; name: string; description: string; customSlug: string; memberCount: number }>>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [friends, setFriends] = useState<FriendshipEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [callsHistory, setCallsHistory] = useState<CallSession[]>([]);
  const [customStickers, setCustomStickers] = useState<CustomSticker[]>([]);

  // Navigation & layout state
  const [activeServerId, setActiveServerId] = useState<string | null>(() => sessionStorage.getItem('nexo_srv') || null);
  const [mainView, setMainView] = useState<MainView>(() => {
    try {
      const saved = sessionStorage.getItem('nexo_view');
      return saved ? (JSON.parse(saved) as MainView) : { kind: 'friends' };
    } catch {
      return { kind: 'friends' };
    }
  });
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Modals
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(null);
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [showDiscoverServers, setShowDiscoverServers] = useState(false);
  const [serverSettingsTarget, setServerSettingsTarget] = useState<Server | null>(null);
  const [groupModalState, setGroupModalState] = useState<{ mode: 'create' | 'manage'; conv?: Conversation } | null>(null);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showPresenceMenu, setShowPresenceMenu] = useState(false);

  // Active calls
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);

  const loadWorkspace = useCallback(async () => {
    const [srvRes, convRes, frRes, notifRes, callsRes, stkRes] = await Promise.all([
      apiFetch<{ myServers: Server[]; discoverServers: typeof discoverServers }>('/api/servers'),
      apiFetch<{ conversations: Conversation[] }>('/api/conversations'),
      apiFetch<{ friends: FriendshipEntry[] }>('/api/friends'),
      apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
      apiFetch<{ calls: CallSession[] }>('/api/calls'),
      apiFetch<{ stickers: CustomSticker[] }>('/api/users/me/stickers'),
    ]);
    setServers(srvRes.myServers);
    setDiscoverServers(srvRes.discoverServers);
    setConversations(convRes.conversations);
    setFriends(frRes.friends);
    setNotifications(notifRes.notifications);
    setCallsHistory(callsRes.calls);
    setCustomStickers(stkRes.stickers);
  }, []);

  useEffect(() => {
    if (activeServerId) sessionStorage.setItem('nexo_srv', activeServerId);
    else sessionStorage.removeItem('nexo_srv');
  }, [activeServerId]);

  useEffect(() => {
    sessionStorage.setItem('nexo_view', JSON.stringify(mainView));
  }, [mainView]);

  // Restore session via HttpOnly cookie on initial load without 401 noise
  useEffect(() => {
    apiFetch<{ user: UserProfile | null }>('/api/auth/session')
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, []);

  // Sync theme, CSS variables, and E2EE keypair
  useEffect(() => {
    if (!user) return;
    const html = document.documentElement;
    if (user.appearance.themeMode === 'light') {
      html.classList.remove('dark');
    } else {
      html.classList.add('dark');
    }
    html.style.setProperty('--nexo-accent', user.appearance.primaryColor || '#10b981');
    html.style.setProperty('--nexo-accent-secondary', user.appearance.secondaryColor || '#0ea5e9');
    html.style.setProperty('--nexo-font-scale', `${user.appearance.fontSizePx || 15}px`);

    if (!user.e2eePublicKey && window.crypto?.subtle) {
      getOrCreateIdentityKeyPair(user.id)
        .then((kp) =>
          apiFetch<{ user: UserProfile }>('/api/users/me', {
            method: 'PATCH',
            body: JSON.stringify({ e2eePublicKey: kp.publicKeyJwk }),
          })
        )
        .then((res) => setUser(res.user))
        .catch(() => {});
    }
  }, [user]);

  // Connect WebSocket & workspace data when authenticated
  useEffect(() => {
    if (!user) {
      wsClient.disconnect();
      return;
    }

    loadWorkspace();

    const offPresence = wsClient.on('presence:update', (payload) => {
      const data = payload as { userId: string; presence: PresenceStatus; customStatusText: string; customStatusEmoji: string };
      setUser((curr) => (curr && curr.id === data.userId ? { ...curr, effectivePresence: data.presence } : curr));
      setFriends((prev) =>
        prev.map((f) =>
          f.user.id === data.userId
            ? { ...f, user: { ...f.user, presence: data.presence, customStatusText: data.customStatusText, customStatusEmoji: data.customStatusEmoji } }
            : f
        )
      );
      setServers((prev) =>
        prev.map((s) => ({
          ...s,
          members: s.members.map((m) =>
            m.user.id === data.userId ? { ...m, user: { ...m.user, presence: data.presence } } : m
          ),
        }))
      );
    });

    const offConv = wsClient.on('conversation:updated', () => loadWorkspace());
    const offSrv = wsClient.on('server:updated', () => loadWorkspace());
    const offFriendReq = wsClient.on('friend:request', () => loadWorkspace());
    const offFriendAcc = wsClient.on('friend:accepted', () => loadWorkspace());
    const offNotif = wsClient.on('notification:new', (payload) => {
      const notif = payload as NotificationItem;
      setNotifications((prev) => [notif, ...prev]);
      if (user.notifications.desktopPopups) {
        desktopBridge.notify(notif.title, notif.body);
      }
    });
    const offCallIn = wsClient.on('call:incoming', (payload) => {
      const call = payload as CallSession;
      setIncomingCall(call);
      desktopBridge.notify('Llamada entrante en Nexo', call.scopeName);
    });
    const offCallUpd = wsClient.on('call:updated', (payload) => {
      const call = payload as CallSession;
      setActiveCall((curr) => (curr && curr.id === call.id ? call : curr));
    });
    const offCallEnd = wsClient.on('call:ended', (payload) => {
      const data = payload as { id: string };
      setActiveCall((curr) => (curr && curr.id === data.id ? null : curr));
      setIncomingCall((curr) => (curr && curr.id === data.id ? null : curr));
      loadWorkspace();
    });
    const offRevoked = wsClient.on('session:revoked', () => {
      setAuthToken(null);
      setUser(null);
    });

    wsClient.connect();

    return () => {
      offPresence();
      offConv();
      offSrv();
      offFriendReq();
      offFriendAcc();
      offNotif();
      offCallIn();
      offCallUpd();
      offCallEnd();
      offRevoked();
    };
  }, [user?.id, loadWorkspace]);

  // Global keyboard shortcuts (Ctrl+K search, Ctrl+L focus input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowSearchModal((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeServer = useMemo(() => servers.find((s) => s.id === activeServerId), [servers, activeServerId]);
  const activeConversation = useMemo(
    () => (mainView.kind === 'chat' && mainView.scopeType === 'conversation' ? conversations.find((c) => c.id === mainView.scopeId) : undefined),
    [mainView, conversations]
  );

  async function openOrCreateDm(targetUserId: string) {
    const res = await apiFetch<{ conversation: Conversation }>('/api/conversations/dm', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
    await loadWorkspace();
    setActiveServerId(null);
    setMainView({ kind: 'chat', scopeType: 'conversation', scopeId: res.conversation.id });
  }

  async function startCallInScope(
    scopeType: 'conversation' | 'channel',
    scopeId: string,
    scopeName: string,
    callType: 'voice' | 'video'
  ) {
    const res = await apiFetch<{ call: CallSession }>('/api/calls/start', {
      method: 'POST',
      body: JSON.stringify({ scopeType, scopeId, scopeName, callType }),
    });
    setActiveCall(res.call);
  }

  async function startDirectCall(targetUserId: string, callType: 'voice' | 'video') {
    const res = await apiFetch<{ conversation: Conversation }>('/api/conversations/dm', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
    await loadWorkspace();
    const peerName = res.conversation.members.find((m) => m.user.id === targetUserId)?.user.displayName || 'Llamada';
    await startCallInScope('conversation', res.conversation.id, peerName, callType);
  }

  async function acceptIncomingCall(call: CallSession) {
    const res = await apiFetch<{ call: CallSession }>(`/api/calls/${call.id}/join`, { method: 'POST' });
    setIncomingCall(null);
    setActiveCall(res.call);
  }

  async function rejectIncomingCall(call: CallSession) {
    await apiFetch(`/api/calls/${call.id}/end`, { method: 'POST', body: JSON.stringify({ missed: true }) });
    setIncomingCall(null);
  }

  async function changePresence(presence: PresenceStatus) {
    const res = await apiFetch<{ user: UserProfile }>('/api/users/me', {
      method: 'PATCH',
      body: JSON.stringify({ presence }),
    });
    setUser(res.user);
    setShowPresenceMenu(false);
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    wsClient.disconnect();
    setUser(null);
    setShowSettingsModal(false);
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-[#0B0F17] text-sm text-slate-400">
        Iniciando Nexo...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const unreadNotifsCount = notifications.filter((n) => !n.isRead).length;
  const isSystemAdmin = ['moderator', 'admin', 'superadmin'].includes(user.role);

  const groupedChannels = activeServer
    ? activeServer.channels.reduce<Record<string, typeof activeServer.channels>>((acc, ch) => {
        if (!acc[ch.category]) acc[ch.category] = [];
        acc[ch.category].push(ch);
        return acc;
      }, {})
    : {};

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-100 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Column 1: Server & Navigation Rail */}
      <nav aria-label="Comunidades y secciones" className="w-[68px] shrink-0 bg-slate-200/80 dark:bg-[#090D14] border-r border-slate-300 dark:border-slate-800/80 flex flex-col items-center py-3 gap-2">
        <button
          type="button"
          title="Inicio · Mensajes y Amigos"
          onClick={() => {
            setActiveServerId(null);
            setMainView({ kind: 'friends' });
          }}
          className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
            activeServerId === null && mainView.kind !== 'admin'
              ? 'bg-emerald-600 text-white rounded-xl'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-emerald-600 hover:text-white'
          }`}
        >
          <Home className="w-5 h-5" />
        </button>

        <div className="w-8 h-px bg-slate-300 dark:bg-slate-800 my-1" />

        {/* Server list */}
        <div className="flex-1 w-full overflow-y-auto flex flex-col items-center gap-2 px-2">
          {servers.map((srv) => {
            const selected = activeServerId === srv.id;
            return (
              <button
                key={srv.id}
                type="button"
                title={srv.name}
                onClick={() => {
                  setActiveServerId(srv.id);
                  if (srv.channels[0]) {
                    setMainView({ kind: 'chat', scopeType: 'channel', scopeId: srv.channels[0].id });
                  }
                }}
                className={`w-11 h-11 rounded-2xl overflow-hidden flex items-center justify-center font-display font-bold text-sm transition-all border ${
                  selected
                    ? 'border-emerald-500 bg-emerald-600 text-white rounded-xl'
                    : 'border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-800/80 hover:border-emerald-500'
                }`}
              >
                {srv.iconUrl ? (
                  <img src={srv.iconUrl} alt={srv.name} className="w-full h-full object-cover" />
                ) : (
                  <span>{srv.name.slice(0, 2).toUpperCase()}</span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            title="Crear comunidad o servidor"
            onClick={() => setShowCreateServer(true)}
            className="w-11 h-11 rounded-2xl border border-dashed border-slate-400 dark:border-slate-700 flex items-center justify-center text-emerald-500 hover:bg-emerald-500/10"
          >
            <Plus className="w-5 h-5" />
          </button>

          <button
            type="button"
            title="Explorar o unirse con código"
            onClick={() => setShowDiscoverServers(true)}
            className="w-11 h-11 rounded-2xl border border-slate-300 dark:border-slate-800 flex items-center justify-center text-sky-500 hover:bg-sky-500/10"
          >
            <Compass className="w-5 h-5" />
          </button>
        </div>

        <div className="w-8 h-px bg-slate-300 dark:bg-slate-800 my-1" />

        <button
          type="button"
          title="Notificaciones"
          onClick={() => {
            setActiveServerId(null);
            setMainView({ kind: 'notifications' });
          }}
          className="relative w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-300 dark:hover:bg-slate-800"
        >
          <Bell className="w-4 h-4" />
          {unreadNotifsCount > 0 && (
            <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-mono flex items-center justify-center">
              {unreadNotifsCount}
            </span>
          )}
        </button>

        {isSystemAdmin && (
          <button
            type="button"
            title="Panel administrativo"
            onClick={() => {
              setActiveServerId(null);
              setMainView({ kind: 'admin' });
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-300 dark:hover:bg-slate-800 ${
              mainView.kind === 'admin' ? 'text-emerald-500 bg-emerald-500/10' : ''
            }`}
          >
            <Shield className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          title="Ajustes generales"
          onClick={() => setShowSettingsModal(true)}
          className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-300 dark:hover:bg-slate-800"
        >
          <Settings className="w-4 h-4" />
        </button>
      </nav>

      {/* Column 2: Channels / Conversations & User Status Bar */}
      <aside className={`${mobileNavOpen ? 'flex fixed inset-y-0 left-[68px] z-40 shadow-2xl' : 'hidden md:flex'} w-[270px] shrink-0 bg-slate-50 dark:bg-[#101520] border-r border-slate-200 dark:border-slate-800 flex-col`}>
        <div className="p-3 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowSearchModal(true)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 text-xs text-slate-500 flex items-center justify-between hover:border-emerald-500/50"
          >
            <span className="flex items-center gap-2"><Search className="w-3.5 h-3.5" /> Buscar en Nexo...</span>
            <span className="font-mono text-[10px]">Ctrl+K</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          {activeServer ? (
            <>
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
                <div className="h-20 relative">
                  <img src={activeServer.bannerUrl} alt={activeServer.name} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                  <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between text-white">
                    <span className="font-display text-sm font-semibold truncate">{activeServer.name}</span>
                    <button
                      type="button"
                      title="Configurar comunidad"
                      onClick={() => setServerSettingsTarget(activeServer)}
                      className="p-1 rounded bg-black/40 hover:bg-black/70"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {Object.entries(groupedChannels).map(([category, chs]) => (
                <div key={category} className="space-y-1">
                  <div className="px-2 text-[11px] font-semibold text-slate-400">{category}</div>
                  {chs.map((ch) => {
                    const active = mainView.kind === 'chat' && mainView.scopeType === 'channel' && mainView.scopeId === ch.id;
                    const Icon =
                      ch.type === 'voice'
                        ? Volume2
                        : ch.type === 'private'
                        ? Lock
                        : ch.type === 'announcements'
                        ? Megaphone
                        : ch.type === 'news'
                        ? Newspaper
                        : Hash;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setMainView({ kind: 'chat', scopeType: 'channel', scopeId: ch.id })}
                        className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{ch.name}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="space-y-1">
                {!user.appearance.hiddenSections.includes('friends') && (
                  <button
                    type="button"
                    onClick={() => setMainView({ kind: 'friends' })}
                    className={`w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-medium ${
                      mainView.kind === 'friends' ? 'bg-emerald-600 text-white' : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>Amigos y Contactos</span>
                  </button>
                )}
                {!user.appearance.hiddenSections.includes('media') && (
                  <button
                    type="button"
                    onClick={() => setMainView({ kind: 'media' })}
                    className={`w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-medium ${
                      mainView.kind === 'media' ? 'bg-emerald-600 text-white' : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>Biblioteca Multimedia</span>
                  </button>
                )}
                {!user.appearance.hiddenSections.includes('notes') && (
                  <button
                    type="button"
                    onClick={() => setMainView({ kind: 'notes' })}
                    className={`w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-medium ${
                      mainView.kind === 'notes' ? 'bg-emerald-600 text-white' : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" />
                    <span>Notas, Guardados y Stickers</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMainView({ kind: 'calls' })}
                  className={`w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-medium ${
                    mainView.kind === 'calls' ? 'bg-emerald-600 text-white' : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  <Phone className="w-4 h-4" />
                  <span>Historial de Llamadas</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="px-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">Mensajes Directos y Grupos</span>
                  <button
                    type="button"
                    title="Crear grupo privado"
                    onClick={() => setGroupModalState({ mode: 'create' })}
                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-emerald-500"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {conversations.length === 0 ? (
                  <div className="px-2 py-3 text-xs text-slate-500">
                    Sin conversaciones todavía. Busca un amigo o crea un grupo privado.
                  </div>
                ) : (
                  conversations.map((c) => {
                    const peer = c.type === 'dm' ? c.members.find((m) => m.user.id !== user.id)?.user : undefined;
                    const title = c.type === 'group' ? c.name : peer?.displayName || 'Chat privado';
                    const active = mainView.kind === 'chat' && mainView.scopeType === 'conversation' && mainView.scopeId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setMainView({ kind: 'chat', scopeType: 'conversation', scopeId: c.id })}
                        className={`w-full px-2.5 py-2 rounded-lg flex items-center gap-2.5 text-left transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <AvatarView
                          src={c.type === 'group' ? c.iconUrl : peer?.avatarUrl || ''}
                          name={title}
                          size="sm"
                          presence={peer?.presence || 'offline'}
                          showPresence={c.type === 'dm'}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-medium truncate">{title}</span>
                            {c.unreadCount > 0 && !active && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-mono">
                                {c.unreadCount}
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] truncate ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                            {c.lastMessage?.content || (c.type === 'group' ? `${c.members.length} participantes` : 'Sin mensajes')}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Bottom Current User Bar */}
        <div className="relative p-3 border-t border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#0C1018] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowPresenceMenu((v) => !v)}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <AvatarView
              src={user.avatarUrl}
              name={user.displayName}
              size="sm"
              presence={user.effectivePresence}
              frameStyle={user.profileTheme.frameStyle}
              primaryColor={user.profileTheme.primaryColor}
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{user.displayName}</div>
              <div className="text-[11px] text-slate-500 truncate">
                {user.customStatusText ? `${user.customStatusEmoji} ${user.customStatusText}` : user.presence}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowProfileEditor(true)}
            className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            Perfil
          </button>

          {showPresenceMenu && (
            <div className="absolute bottom-16 left-3 right-3 z-40 p-2 rounded-xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 shadow-xl space-y-1 text-xs">
              {(
                [
                  ['online', 'Disponible'],
                  ['busy', 'Ocupado'],
                  ['away', 'Ausente'],
                  ['dnd', 'No molestar'],
                  ['invisible', 'Invisible'],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => changePresence(st)}
                  className={`w-full text-left px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${
                    user.presence === st ? 'text-emerald-500 font-semibold' : ''
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Column 3: Main Viewport + Call Overlay */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 h-full">
        <div className="md:hidden px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-[#101520]">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
          >
            {mobileNavOpen ? 'Cerrar menú' : 'Canales y chats'}
          </button>
          <span className="font-display text-xs font-semibold">Nexo</span>
        </div>
        <CallOverlay
          activeCall={activeCall}
          incomingCall={incomingCall}
          currentUserId={user.id}
          onAcceptIncoming={acceptIncomingCall}
          onRejectIncoming={rejectIncomingCall}
          onUpdateCall={setActiveCall}
        />

        {mainView.kind === 'friends' && (
          <FriendsPanel
            friends={friends}
            onRefresh={loadWorkspace}
            onStartDm={openOrCreateDm}
            onStartCall={startDirectCall}
            onOpenProfile={(uid) => setInspectedUserId(uid)}
          />
        )}

        {mainView.kind === 'chat' && (
          <ChatViewport
            currentUser={user}
            scopeType={mainView.scopeType}
            scopeId={mainView.scopeId}
            conversation={activeConversation}
            server={activeServer}
            friends={friends}
            conversations={conversations}
            customStickers={customStickers}
            onOpenProfile={(uid) => setInspectedUserId(uid)}
            onStartCall={startCallInScope}
            onOpenGroupSettings={
              activeConversation?.type === 'group' ? () => setGroupModalState({ mode: 'manage', conv: activeConversation }) : undefined
            }
            onOpenServerSettings={activeServer ? () => setServerSettingsTarget(activeServer) : undefined}
            onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
            rightPanelOpen={rightPanelOpen}
          />
        )}

        {mainView.kind === 'media' && <MediaLibraryView />}

        {mainView.kind === 'notes' && (
          <NotesAndSavedView stickers={customStickers} onStickersChanged={loadWorkspace} />
        )}

        {mainView.kind === 'notifications' && (
          <div className="flex-1 flex flex-col bg-white dark:bg-[#0E131D]">
            <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold">Centro de Notificaciones</h2>
                <p className="text-xs text-slate-500">Mensajes, menciones, llamadas perdidas, invitaciones y alertas de seguridad.</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/notifications/read-all', { method: 'POST' });
                  loadWorkspace();
                }}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Marcar todo leído
              </button>
            </header>
            <div className="flex-1 overflow-y-auto p-6 space-y-2 max-w-3xl">
              {notifications.length === 0 ? (
                <div className="text-xs text-slate-500 py-12 text-center">No tienes notificaciones pendientes.</div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                      n.isRead ? 'border-slate-200 dark:border-slate-800 opacity-75' : 'border-emerald-500/40 bg-emerald-500/5'
                    }`}
                  >
                    <div>
                      <div className="font-semibold">{n.title}</div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">{n.body}</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-1">{new Date(n.createdAt).toLocaleString('es-ES')}</div>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' });
                          loadWorkspace();
                        }}
                        className="text-emerald-500 hover:underline shrink-0"
                      >
                        Leído
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {mainView.kind === 'calls' && (
          <div className="flex-1 flex flex-col bg-white dark:bg-[#0E131D]">
            <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-lg font-semibold">Historial de Llamadas y Videollamadas</h2>
            </header>
            <div className="flex-1 overflow-y-auto p-6 space-y-2 max-w-3xl">
              {callsHistory.length === 0 ? (
                <div className="text-xs text-slate-500 py-12 text-center">No hay llamadas registradas todavía.</div>
              ) : (
                callsHistory.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold">{c.scopeName} ({c.callType === 'video' ? 'Videollamada' : 'Voz'})</div>
                      <div className="text-slate-400">
                        Estado: {c.status} · Participantes: {c.participants.length}
                      </div>
                    </div>
                    <span className="font-mono text-slate-400">{new Date(c.startedAt).toLocaleString('es-ES')}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {mainView.kind === 'admin' && isSystemAdmin && <AdminPanelView currentUserRole={user.role} />}
      </main>

      {/* Column 4: Optional Right Contextual Panel */}
      {rightPanelOpen && mainView.kind === 'chat' && (
        <aside className="hidden xl:flex w-[280px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101520] flex-col">
          <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold">Detalles y Participantes</span>
            <button type="button" onClick={() => setRightPanelOpen(false)} className="text-slate-400 hover:text-slate-200">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {activeConversation && (
              <>
                {activeConversation.description && <p className="text-slate-500 dark:text-slate-400">{activeConversation.description}</p>}
                <div className="space-y-2">
                  <div className="font-semibold text-slate-400">Participantes ({activeConversation.members.length})</div>
                  {activeConversation.members.map((m) => (
                    <button
                      key={m.user.id}
                      type="button"
                      onClick={() => setInspectedUserId(m.user.id)}
                      className="w-full p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center gap-2.5 text-left"
                    >
                      <AvatarView src={m.user.avatarUrl} name={m.user.displayName} size="sm" presence={m.user.presence} />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{m.user.displayName}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {activeConversation.type === 'group' ? m.role : m.user.presence}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {activeServer && (
              <div className="space-y-2">
                <div className="font-semibold text-slate-400">Miembros de {activeServer.name} ({activeServer.members.length})</div>
                {activeServer.members.map((m) => (
                  <button
                    key={m.user.id}
                    type="button"
                    onClick={() => setInspectedUserId(m.user.id)}
                    className="w-full p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center gap-2.5 text-left"
                  >
                    <AvatarView src={m.user.avatarUrl} name={m.user.displayName} size="sm" presence={m.user.presence} />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{m.user.displayName}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {m.user.customStatusText || m.user.presence}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Modals */}
      {showProfileEditor && (
        <ProfileEditorModal user={user} onClose={() => setShowProfileEditor(false)} onSaved={(updated) => setUser(updated)} />
      )}

      {inspectedUserId && (
        <UserProfileModal
          targetUserId={inspectedUserId}
          currentUserId={user.id}
          myServers={servers}
          onClose={() => setInspectedUserId(null)}
          onStartDm={openOrCreateDm}
          onStartCall={startDirectCall}
          onFriendChanged={loadWorkspace}
        />
      )}

      {showCreateServer && (
        <CreateServerModal
          onClose={() => setShowCreateServer(false)}
          onCreated={(srv) => {
            loadWorkspace();
            setActiveServerId(srv.id);
            if (srv.channels[0]) setMainView({ kind: 'chat', scopeType: 'channel', scopeId: srv.channels[0].id });
          }}
        />
      )}

      {showDiscoverServers && (
        <DiscoverServersModal
          discoverServers={discoverServers}
          onClose={() => setShowDiscoverServers(false)}
          onJoined={(srv) => {
            loadWorkspace();
            setActiveServerId(srv.id);
            if (srv.channels[0]) setMainView({ kind: 'chat', scopeType: 'channel', scopeId: srv.channels[0].id });
          }}
        />
      )}

      {serverSettingsTarget && (
        <ServerSettingsModal
          server={serverSettingsTarget}
          onClose={() => setServerSettingsTarget(null)}
          onUpdated={(srv) => {
            setServerSettingsTarget(srv);
            loadWorkspace();
          }}
        />
      )}

      {groupModalState && (
        <GroupModal
          mode={groupModalState.mode}
          conversation={groupModalState.conv}
          friends={friends}
          currentUserId={user.id}
          onClose={() => setGroupModalState(null)}
          onSaved={(conv) => {
            loadWorkspace();
            setActiveServerId(null);
            setMainView({ kind: 'chat', scopeType: 'conversation', scopeId: conv.id });
          }}
        />
      )}

      {showSearchModal && (
        <SearchModal
          onClose={() => setShowSearchModal(false)}
          onSelectUser={(uid) => setInspectedUserId(uid)}
          onJoinServer={async (srvId) => {
            const res = await apiFetch<{ server: Server }>(`/api/servers/join/${srvId}`, { method: 'POST' });
            await loadWorkspace();
            setActiveServerId(res.server.id);
            if (res.server.channels[0]) setMainView({ kind: 'chat', scopeType: 'channel', scopeId: res.server.channels[0].id });
          }}
          onNavigateScope={(scopeType, scopeId) => {
            if (scopeType === 'conversation') setActiveServerId(null);
            setMainView({ kind: 'chat', scopeType, scopeId });
          }}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          user={user}
          onClose={() => setShowSettingsModal(false)}
          onUpdated={setUser}
          onLogoutCurrent={handleLogout}
        />
      )}
    </div>
  );
}
