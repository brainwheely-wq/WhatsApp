import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  Contact,
  Download,
  Edit3,
  FileArchive,
  FileText,
  Forward,
  Info,
  Languages,
  Lock,
  MapPin,
  Mic,
  Paperclip,
  Phone,
  Pin,
  Search,
  Send,
  Settings,
  Smile,
  Square,
  Trash2,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaFile } from '../utils/api';
import { decryptE2eeText, deriveDeterministicScopeKey, encryptE2eeText } from '../utils/e2ee';
import { wsClient } from '../utils/wsClient';
import type {
  Conversation,
  CustomSticker,
  FriendshipEntry,
  Message,
  MessageType,
  PublicUserSummary,
  Server,
  UserProfile,
} from '../shared/types';
import { AvatarView } from './AvatarView';

interface ChatViewportProps {
  currentUser: UserProfile;
  scopeType: 'conversation' | 'channel';
  scopeId: string;
  conversation?: Conversation;
  server?: Server;
  friends: FriendshipEntry[];
  conversations: Conversation[];
  customStickers: CustomSticker[];
  onOpenProfile: (userId: string) => void;
  onStartCall: (scopeType: 'conversation' | 'channel', scopeId: string, scopeName: string, callType: 'voice' | 'video') => void;
  onOpenGroupSettings?: () => void;
  onOpenServerSettings?: () => void;
  onToggleRightPanel: () => void;
  rightPanelOpen: boolean;
}

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '👏', '🎉', '👀', '✅'];
const BUILTIN_STICKERS = [
  { id: 'stk_ok', label: 'Listo y confirmado', text: '✅ Confirmado' },
  { id: 'stk_coffee', label: 'Pausa de café', text: '☕ Pausa breve' },
  { id: 'stk_ship', label: 'Despliegue listo', text: '🚀 Enviado' },
  { id: 'stk_call', label: 'En llamada', text: '🎧 En audio' },
];

export function ChatViewport({
  currentUser,
  scopeType,
  scopeId,
  conversation,
  server,
  friends,
  conversations,
  customStickers,
  onOpenProfile,
  onStartCall,
  onOpenGroupSettings,
  onOpenServerSettings,
  onToggleRightPanel,
  rightPanelOpen,
}: ChatViewportProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<Message | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showPinnedOnly, setShowPinnedOnly] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Record<string, number>>({});
  const [error, setError] = useState('');

  // Rich Composer modals/popovers
  const [showPicker, setShowPicker] = useState<'emoji' | 'sticker' | 'gif' | 'poll' | 'event' | 'location' | 'contact' | 'schedule' | null>(null);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['Opción A', 'Opción B']);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [gifInputUrl, setGifInputUrl] = useState('');
  const [locLat, setLocLat] = useState('19.4326');
  const [locLng, setLocLng] = useState('-99.1332');
  const [locLabel, setLocLabel] = useState('Ubicación actual');
  const [scheduledFor, setScheduledFor] = useState('');
  const [recording, setRecording] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingCooldownRef = useRef<number>(0);

  const channel = useMemo(
    () => (scopeType === 'channel' && server ? server.channels.find((c) => c.id === scopeId) : undefined),
    [scopeType, server, scopeId]
  );

  const isE2ee = Boolean(scopeType === 'conversation' ? conversation?.isE2ee : channel?.isE2ee);
  const peerUser: PublicUserSummary | undefined = useMemo(() => {
    if (scopeType !== 'conversation' || !conversation || conversation.type !== 'dm') return undefined;
    return conversation.members.find((m) => m.user.id !== currentUser.id)?.user;
  }, [scopeType, conversation, currentUser.id]);

  const scopeTitle = useMemo(() => {
    if (scopeType === 'channel' && channel) return `# ${channel.name}`;
    if (conversation?.type === 'group') return conversation.name;
    return peerUser?.displayName || 'Conversación privada';
  }, [scopeType, channel, conversation, peerUser]);

  const scopeSubtitle = useMemo(() => {
    if (scopeType === 'channel' && channel) return channel.topic || `${server?.name} · Canal de ${channel.type}`;
    if (conversation?.type === 'group') return `${conversation.members.length} participantes`;
    return peerUser ? `@${peerUser.username} · ${peerUser.presence}` : '';
  }, [scopeType, channel, server, conversation, peerUser]);

  // Load messages
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setReplyTo(null);
    setEditingMsg(null);

    const qs = searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : '';
    apiFetch<{ messages: Message[] }>(`/api/messages?scopeType=${scopeType}&scopeId=${scopeId}${qs}`)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.messages);
        if (res.messages.length > 0 && scopeType === 'conversation') {
          const last = res.messages[res.messages.length - 1];
          apiFetch('/api/messages/read', {
            method: 'POST',
            body: JSON.stringify({ scopeType, scopeId, messageId: last.id }),
          }).catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Error cargando mensajes.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [scopeType, scopeId, searchQuery]);

  // Decrypt E2EE messages client-side
  useEffect(() => {
    if (!isE2ee || messages.length === 0) return;
    let active = true;
    (async () => {
      const aesKey = await deriveDeterministicScopeKey(scopeId, conversation?.createdAt || channel?.createdAt || scopeId);
      const nextMap: Record<string, string> = {};
      for (const m of messages) {
        if (m.metadata?.isEncrypted && m.metadata.ciphertext && m.metadata.iv) {
          try {
            nextMap[m.id] = await decryptE2eeText(m.metadata.ciphertext, m.metadata.iv, aesKey);
          } catch {
            nextMap[m.id] = '[Mensaje cifrado — clave no disponible]';
          }
        }
      }
      if (active) setDecryptedMap(nextMap);
    })();
    return () => {
      active = false;
    };
  }, [isE2ee, messages, scopeId, conversation?.createdAt, channel?.createdAt]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Real-time WebSocket message/typing subscriptions
  useEffect(() => {
    const offNew = wsClient.on('message:new', (payload) => {
      const msg = payload as Message;
      if (msg.scopeType === scopeType && msg.scopeId === scopeId) {
        setMessages((prev) => (prev.some((p) => p.id === msg.id) ? prev : [...prev, msg]));
        if (scopeType === 'conversation' && msg.senderId !== currentUser.id) {
          apiFetch('/api/messages/read', {
            method: 'POST',
            body: JSON.stringify({ scopeType, scopeId, messageId: msg.id }),
          }).catch(() => {});
        }
      }
    });
    const offUpd = wsClient.on('message:updated', (payload) => {
      const msg = payload as Message;
      if (msg.scopeType === scopeType && msg.scopeId === scopeId) {
        setMessages((prev) => prev.map((p) => (p.id === msg.id ? msg : p)));
      }
    });
    const offDel = wsClient.on('message:deleted', (payload) => {
      const data = payload as { id: string; scopeType: string; scopeId: string };
      if (data.scopeType === scopeType && data.scopeId === scopeId) {
        setMessages((prev) => prev.map((p) => (p.id === data.id ? { ...p, content: 'Mensaje eliminado', deletedAt: new Date().toISOString() } : p)));
      }
    });
    const offReact = wsClient.on('message:reaction', (payload) => {
      const data = payload as { id: string; reactions: Message['reactions'] };
      setMessages((prev) => prev.map((p) => (p.id === data.id ? { ...p, reactions: data.reactions } : p)));
    });
    const offPin = wsClient.on('message:pinned', (payload) => {
      const data = payload as { id: string; isPinned: boolean };
      setMessages((prev) => prev.map((p) => (p.id === data.id ? { ...p, isPinned: data.isPinned } : p)));
    });
    const offTypeStart = wsClient.on('typing:start', (payload) => {
      const data = payload as { scopeType: string; scopeId: string; userId: string };
      if (data.scopeType === scopeType && data.scopeId === scopeId && data.userId !== currentUser.id) {
        setTypingUsers((prev) => ({ ...prev, [data.userId]: Date.now() }));
      }
    });
    const offTypeStop = wsClient.on('typing:stop', (payload) => {
      const data = payload as { scopeType: string; scopeId: string; userId: string };
      if (data.scopeType === scopeType && data.scopeId === scopeId) {
        setTypingUsers((prev) => {
          const copy = { ...prev };
          delete copy[data.userId];
          return copy;
        });
      }
    });
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 4000;
      setTypingUsers((prev) => {
        const next: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v > cutoff) next[k] = v;
        }
        return next;
      });
    }, 2000);

    return () => {
      offNew();
      offUpd();
      offDel();
      offReact();
      offPin();
      offTypeStart();
      offTypeStop();
      window.clearInterval(timer);
    };
  }, [scopeType, scopeId, currentUser.id]);

  async function sendPayload(
    content: string,
    messageType: MessageType = 'text',
    metadata: Message['metadata'] = {}
  ) {
    setError('');
    try {
      let finalContent = content;
      const finalMetadata = { ...metadata };

      if (isE2ee && messageType === 'text' && content.trim()) {
        const aesKey = await deriveDeterministicScopeKey(scopeId, conversation?.createdAt || channel?.createdAt || scopeId);
        const enc = await encryptE2eeText(content, aesKey);
        finalContent = 'Mensaje cifrado (E2EE)';
        finalMetadata.isEncrypted = true;
        finalMetadata.ciphertext = enc.ciphertext;
        finalMetadata.iv = enc.iv;
      }

      const res = await apiFetch<{ message: Message }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          scopeType,
          scopeId,
          content: finalContent,
          messageType,
          metadata: finalMetadata,
          replyToId: replyTo?.id || null,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        }),
      });
      setMessages((prev) => (prev.some((p) => p.id === res.message.id) ? prev : [...prev, res.message]));
      setText('');
      setReplyTo(null);
      setScheduledFor('');
      setShowPicker(null);
      wsClient.send('typing:stop', { scopeType, scopeId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el mensaje.');
    }
  }

  async function handleSubmitText(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    if (editingMsg) {
      try {
        const res = await apiFetch<{ message: Message }>(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ content: text.trim() }),
        });
        setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? res.message : m)));
        setEditingMsg(null);
        setText('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al editar.');
      }
      return;
    }
    const isUrl = /^https?:\/\/\S+$/i.test(text.trim());
    await sendPayload(text.trim(), isUrl ? 'link' : 'text', isUrl ? { linkUrl: text.trim() } : {});
  }

  async function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const uploaded = await uploadMediaFile(file, file.name, scopeType, scopeId);
      let msgType: MessageType = 'document';
      if (uploaded.category === 'image') msgType = 'image';
      else if (uploaded.category === 'video') msgType = 'video';
      else if (uploaded.category === 'audio') msgType = 'audio';
      else if (uploaded.category === 'archive') msgType = 'zip';
      else if (uploaded.originalName.toLowerCase().endsWith('.pdf')) msgType = 'pdf';

      await sendPayload(uploaded.originalName, msgType, {
        fileId: uploaded.id,
        fileName: uploaded.originalName,
        fileUrl: uploaded.url,
        fileMime: uploaded.mimeType,
        fileSize: uploaded.sizeBytes,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir archivo.');
    } finally {
      e.target.value = '';
    }
  }

  async function toggleVoiceRecording() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) {
          try {
            const uploaded = await uploadMediaFile(blob, `nota-de-voz-${Date.now()}.webm`, scopeType, scopeId);
            await sendPayload('Nota de voz', 'voice_note', {
              fileId: uploaded.id,
              fileName: uploaded.originalName,
              fileUrl: uploaded.url,
              fileMime: uploaded.mimeType,
              fileSize: uploaded.sizeBytes,
            });
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Error subiendo nota de voz.');
          }
        }
      };
      rec.start();
      mediaRecorderRef.current = rec;
      setRecording(true);
    } catch {
      setError('No se detectó micrófono o se denegó el permiso para grabar audio.');
    }
  }

  async function toggleReaction(messageId: string, emoji: string) {
    const res = await apiFetch<{ reactions: Message['reactions'] }>(`/api/messages/${messageId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: res.reactions } : m)));
  }

  async function togglePin(messageId: string) {
    const res = await apiFetch<{ isPinned: boolean }>(`/api/messages/${messageId}/pin`, { method: 'POST' });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, isPinned: res.isPinned } : m)));
  }

  async function toggleSave(messageId: string) {
    const res = await apiFetch<{ saved: boolean }>(`/api/messages/${messageId}/save`, { method: 'POST' });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, isSavedByMe: res.saved } : m)));
  }

  async function deleteMsg(messageId: string) {
    await apiFetch(`/api/messages/${messageId}`, { method: 'DELETE' });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, content: 'Mensaje eliminado', deletedAt: new Date().toISOString() } : m)));
  }

  async function votePoll(messageId: string, optionId: string) {
    const res = await apiFetch<{ message: Message }>(`/api/messages/${messageId}/poll-vote`, {
      method: 'POST',
      body: JSON.stringify({ optionId }),
    });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
  }

  async function rsvpEvent(messageId: string) {
    const res = await apiFetch<{ message: Message }>(`/api/messages/${messageId}/event-rsvp`, { method: 'POST' });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
  }

  async function translateMsg(messageId: string) {
    try {
      const res = await apiFetch<{ translated: string; targetLang: string }>(`/api/messages/${messageId}/translate`, {
        method: 'POST',
        body: JSON.stringify({ targetLang: 'Español' }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, metadata: { ...m.metadata, translations: { ...(m.metadata.translations || {}), [res.targetLang]: res.translated } } }
            : m
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo traducir.');
    }
  }

  async function forwardMessageTo(targetConvId: string) {
    if (!forwardingMsg) return;
    const displayContent = decryptedMap[forwardingMsg.id] || forwardingMsg.content;
    await apiFetch('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        scopeType: 'conversation',
        scopeId: targetConvId,
        content: displayContent,
        messageType: forwardingMsg.messageType,
        metadata: {
          ...forwardingMsg.metadata,
          forwardedFrom: { senderName: forwardingMsg.sender?.displayName || 'Usuario', originalScope: scopeTitle },
        },
      }),
    });
    setForwardingMsg(null);
  }

  async function updateEphemeral(seconds: number | null) {
    if (scopeType !== 'conversation') return;
    await apiFetch(`/api/conversations/${scopeId}`, {
      method: 'PATCH',
      body: JSON.stringify({ ephemeralSeconds: seconds }),
    });
  }

  async function toggleConversationE2ee() {
    if (scopeType !== 'conversation') return;
    await apiFetch(`/api/conversations/${scopeId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isE2ee: !isE2ee }),
    });
  }

  const displayedMessages = showPinnedOnly ? messages.filter((m) => m.isPinned) : messages;
  const activeTypingCount = Object.keys(typingUsers).length;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-white dark:bg-[#0E131D]">
      {/* Chat Header */}
      <header className="min-h-14 py-2 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {peerUser && (
            <button type="button" onClick={() => onOpenProfile(peerUser.id)} className="shrink-0">
              <AvatarView src={peerUser.avatarUrl} name={peerUser.displayName} size="sm" presence={peerUser.presence} />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-semibold truncate">{scopeTitle}</h2>
              {isE2ee && (
                <span title="Cifrado de extremo a extremo activo" className="text-emerald-500 flex items-center gap-1 text-[11px]">
                  <Lock className="w-3 h-3" /> E2EE
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{scopeSubtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {scopeType === 'conversation' && (
            <>
              <button
                type="button"
                title={isE2ee ? 'Desactivar cifrado E2EE' : 'Activar cifrado E2EE'}
                onClick={toggleConversationE2ee}
                className={`p-2 rounded-lg text-xs hover:bg-slate-100 dark:hover:bg-slate-800 ${isE2ee ? 'text-emerald-500' : 'text-slate-500'}`}
              >
                {isE2ee ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              </button>
              <select
                aria-label="Mensajes temporales"
                value={conversation?.ephemeralSeconds || ''}
                onChange={(e) => updateEphemeral(e.target.value ? Number(e.target.value) : null)}
                className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="">Sin expiración</option>
                <option value="30">Temp. 30s</option>
                <option value="300">Temp. 5m</option>
                <option value="3600">Temp. 1h</option>
                <option value="86400">Temp. 24h</option>
              </select>
            </>
          )}

          <button
            type="button"
            aria-label="Llamada de voz"
            onClick={() => onStartCall(scopeType, scopeId, scopeTitle, 'voice')}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <Phone className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Videollamada"
            onClick={() => onStartCall(scopeType, scopeId, scopeTitle, 'video')}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <Video className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Mensajes fijados"
            onClick={() => setShowPinnedOnly((v) => !v)}
            className={`p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${showPinnedOnly ? 'text-emerald-500 bg-emerald-500/10' : 'text-slate-600 dark:text-slate-300'}`}
          >
            <Pin className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Buscar en conversación"
            onClick={() => setSearchOpen((v) => !v)}
            className={`p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${searchOpen ? 'text-emerald-500' : 'text-slate-600 dark:text-slate-300'}`}
          >
            <Search className="w-4 h-4" />
          </button>
          <a
            href={`/api/messages/export?scopeType=${scopeType}&scopeId=${scopeId}&format=txt`}
            aria-label="Exportar conversación"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <Download className="w-4 h-4" />
          </a>
          {(onOpenGroupSettings || onOpenServerSettings) && (
            <button
              type="button"
              aria-label="Configuración del espacio"
              onClick={scopeType === 'channel' ? onOpenServerSettings : onOpenGroupSettings}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            aria-label="Panel lateral derecho"
            onClick={onToggleRightPanel}
            className={`p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${rightPanelOpen ? 'text-emerald-500' : 'text-slate-600 dark:text-slate-300'}`}
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 bg-slate-50 dark:bg-slate-900/60">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar mensajes dentro de esta conversación..."
            className="flex-1 bg-transparent text-xs focus:outline-none"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} className="text-xs text-slate-400 hover:text-slate-200">
              Limpiar
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="mx-4 mt-2 p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-500 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {scopeType === 'channel' && channel?.type === 'voice' && (
        <div className="mx-4 mt-3 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>Canal de voz y video: conéctate con audio, cámara o pantalla compartida.</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onStartCall('channel', scopeId, scopeTitle, 'voice')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
            >
              Unirse por voz
            </button>
            <button
              type="button"
              onClick={() => onStartCall('channel', scopeId, scopeTitle, 'video')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-slate-700"
            >
              Conectar con video
            </button>
          </div>
        </div>
      )}

      {/* Message List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {loading ? (
          <div className="text-xs text-slate-500 py-8 text-center">Cargando historial...</div>
        ) : displayedMessages.length === 0 ? (
          <div className="py-16 text-center max-w-sm mx-auto space-y-2">
            <h3 className="font-display text-sm font-semibold">
              {showPinnedOnly ? 'No hay mensajes fijados todavía' : `Inicio de ${scopeTitle}`}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {showPinnedOnly
                ? 'Fija mensajes importantes desde el menú de cada mensaje.'
                : 'Envía un mensaje, archivo, nota de voz o encuesta para comenzar.'}
            </p>
          </div>
        ) : (
          displayedMessages.map((msg) => {
            const isMine = msg.senderId === currentUser.id;
            const visibleContent = decryptedMap[msg.id] || msg.content;
            const meta = msg.metadata || {};

            return (
              <div
                key={msg.id}
                id={`msg-${msg.id}`}
                className={`group relative flex gap-3 p-2.5 rounded-xl hover:bg-slate-100/70 dark:hover:bg-slate-800/40 transition-colors ${
                  msg.isPinned ? 'bg-amber-500/5 border border-amber-500/20' : ''
                }`}
              >
                <button type="button" onClick={() => onOpenProfile(msg.senderId)} className="shrink-0 self-start mt-0.5">
                  <AvatarView
                    src={msg.sender?.avatarUrl || ''}
                    name={msg.sender?.displayName || 'Usuario'}
                    size="sm"
                    showPresence={false}
                  />
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(msg.senderId)}
                      className="text-xs font-semibold hover:underline"
                    >
                      {msg.sender?.displayName || 'Usuario'}
                    </button>
                    <span className="text-[11px] font-mono text-slate-400">
                      {new Date(msg.createdAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {msg.editedAt && <span className="text-[11px] text-slate-400">(editado)</span>}
                    {msg.isPinned && <span className="text-[11px] text-amber-500">· Fijado</span>}
                    {msg.status === 'scheduled' && (
                      <span className="text-[11px] text-sky-500">
                        · Programado ({msg.scheduledFor ? new Date(msg.scheduledFor).toLocaleString('es-ES') : ''})
                      </span>
                    )}
                    {msg.expiresAt && <span className="text-[11px] text-rose-400">· Temporal</span>}
                    {meta.forwardedFrom && (
                      <span className="text-[11px] text-slate-400">· Reenviado de {meta.forwardedFrom.senderName}</span>
                    )}
                    {isMine && !msg.deletedAt && (
                      <span className="text-slate-400" title={msg.status === 'read' ? 'Leído' : 'Entregado'}>
                        {msg.status === 'read' ? <CheckCheck className="w-3.5 h-3.5 text-emerald-500" /> : <Check className="w-3.5 h-3.5" />}
                      </span>
                    )}
                  </div>

                  {/* Reply Quote */}
                  {msg.replyPreview && (
                    <a
                      href={`#msg-${msg.replyPreview.id}`}
                      className="mb-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs block truncate"
                    >
                      <span className="font-semibold text-emerald-500">Respondiendo a {msg.replyPreview.senderName}: </span>
                      <span className="text-slate-500 dark:text-slate-400">{msg.replyPreview.content}</span>
                    </a>
                  )}

                  {/* Message Content by Type */}
                  {msg.deletedAt ? (
                    <p className="text-xs italic text-slate-400">{visibleContent}</p>
                  ) : msg.messageType === 'image' && meta.fileUrl ? (
                    <button type="button" onClick={() => setLightboxUrl(meta.fileUrl!)} className="mt-1 block">
                      <img
                        src={meta.fileUrl}
                        alt={meta.fileName || 'Imagen'}
                        referrerPolicy="no-referrer"
                        className="max-w-xs max-h-64 rounded-xl border border-slate-200 dark:border-slate-700 object-cover"
                      />
                    </button>
                  ) : msg.messageType === 'video' && meta.fileUrl ? (
                    <video src={meta.fileUrl} controls className="mt-1 max-w-sm rounded-xl border border-slate-700" />
                  ) : (msg.messageType === 'audio' || msg.messageType === 'voice_note') && meta.fileUrl ? (
                    <div className="mt-1 p-2 rounded-xl border border-slate-200 dark:border-slate-700 max-w-xs">
                      <div className="text-[11px] text-slate-400 mb-1">{msg.messageType === 'voice_note' ? 'Nota de voz' : meta.fileName}</div>
                      <audio src={meta.fileUrl} controls className="w-full h-8" />
                    </div>
                  ) : (msg.messageType === 'pdf' || msg.messageType === 'document' || msg.messageType === 'zip') && meta.fileUrl ? (
                    <a
                      href={meta.fileUrl}
                      download={meta.fileName}
                      className="mt-1 inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
                    >
                      {msg.messageType === 'zip' ? <FileArchive className="w-4 h-4 text-amber-500" /> : <FileText className="w-4 h-4 text-sky-500" />}
                      <div>
                        <div className="font-medium">{meta.fileName}</div>
                        <div className="text-[11px] font-mono text-slate-400">{Math.round((meta.fileSize || 0) / 1024)} KB</div>
                      </div>
                      <Download className="w-3.5 h-3.5 text-slate-400" />
                    </a>
                  ) : msg.messageType === 'gif' && meta.gifUrl ? (
                    <img src={meta.gifUrl} alt="GIF" referrerPolicy="no-referrer" className="mt-1 max-w-xs rounded-xl" />
                  ) : msg.messageType === 'sticker' ? (
                    <div className="mt-1 inline-block px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-base font-medium">
                      {meta.fileUrl ? <img src={meta.fileUrl} alt={visibleContent} className="w-24 h-24 object-contain" /> : visibleContent}
                    </div>
                  ) : msg.messageType === 'location' && meta.location ? (
                    <div className="mt-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 max-w-xs text-xs space-y-1">
                      <div className="font-semibold flex items-center gap-1.5 text-emerald-500">
                        <MapPin className="w-3.5 h-3.5" /> {meta.location.label}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {meta.location.lat}, {meta.location.lng}
                      </div>
                      <a
                        href={`https://maps.google.com/?q=${meta.location.lat},${meta.location.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-500 hover:underline inline-block"
                      >
                        Abrir coordenadas en mapa
                      </a>
                    </div>
                  ) : msg.messageType === 'contact' && meta.contact ? (
                    <button
                      type="button"
                      onClick={() => onOpenProfile(meta.contact!.userId)}
                      className="mt-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left text-xs"
                    >
                      <div className="font-semibold">{meta.contact.displayName}</div>
                      <div className="text-slate-400">@{meta.contact.username} · {meta.contact.permanentUid}</div>
                    </button>
                  ) : msg.messageType === 'poll' && meta.poll ? (
                    <div className="mt-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 max-w-sm space-y-2">
                      <div className="text-xs font-semibold">{meta.poll.question}</div>
                      {meta.poll.options.map((opt) => {
                        const totalVotes = meta.poll!.options.reduce((a, o) => a + o.voterIds.length, 0);
                        const pct = totalVotes > 0 ? Math.round((opt.voterIds.length / totalVotes) * 100) : 0;
                        const voted = opt.voterIds.includes(currentUser.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => votePoll(msg.id, opt.id)}
                            className={`w-full text-left p-2 rounded-lg border text-xs transition-colors ${
                              voted ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex justify-between">
                              <span>{opt.text}</span>
                              <span className="font-mono text-slate-400">{opt.voterIds.length} ({pct}%)</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : msg.messageType === 'event' && meta.event ? (
                    <div className="mt-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 max-w-sm space-y-2 text-xs">
                      <div className="font-semibold flex items-center gap-1.5 text-emerald-500">
                        <Calendar className="w-3.5 h-3.5" /> {meta.event.title}
                      </div>
                      <div className="text-slate-400">
                        {new Date(meta.event.dateIso).toLocaleString('es-ES')} · {meta.event.location}
                      </div>
                      <button
                        type="button"
                        onClick={() => rsvpEvent(msg.id)}
                        className={`px-3 py-1 rounded-md text-xs font-medium ${
                          meta.event.rsvpIds.includes(currentUser.id)
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white'
                        }`}
                      >
                        {meta.event.rsvpIds.includes(currentUser.id) ? 'Asistencia confirmada' : 'Confirmar asistencia'} ({meta.event.rsvpIds.length})
                      </button>
                    </div>
                  ) : msg.messageType === 'link' && meta.linkUrl ? (
                    <a href={meta.linkUrl} target="_blank" rel="noreferrer" className="text-sm text-sky-500 hover:underline break-all">
                      {visibleContent}
                    </a>
                  ) : (
                    <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{visibleContent}</p>
                  )}

                  {meta.translations && Object.entries(meta.translations).map(([lang, tr]) => (
                    <div key={lang} className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                      Traducción ({lang}): {tr}
                    </div>
                  ))}

                  {/* Reactions */}
                  {msg.reactions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {msg.reactions.map((r) => (
                        <button
                          key={r.emoji}
                          type="button"
                          onClick={() => toggleReaction(msg.id, r.emoji)}
                          className={`px-2 py-0.5 rounded-md border text-xs flex items-center gap-1 ${
                            r.userIds.includes(currentUser.id)
                              ? 'border-emerald-500 bg-emerald-500/10'
                              : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span>{r.emoji}</span>
                          <span className="font-mono text-[11px]">{r.userIds.length}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Hover Message Actions */}
                {!msg.deletedAt && (
                  <div className="absolute right-2 -top-3 z-10 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity flex items-center gap-0.5 bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-0.5 shadow-md">
                    {QUICK_EMOJIS.slice(0, 3).map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => toggleReaction(msg.id, em)}
                        className="p-1 text-xs hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
                      >
                        {em}
                      </button>
                    ))}
                    <button
                      type="button"
                      title="Responder"
                      onClick={() => setReplyTo(msg)}
                      className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Smile className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Reenviar"
                      onClick={() => setForwardingMsg(msg)}
                      className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Forward className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Fijar mensaje"
                      onClick={() => togglePin(msg.id)}
                      className="p-1.5 text-slate-400 hover:text-amber-500 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Guardar mensaje"
                      onClick={() => toggleSave(msg.id)}
                      className={`p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 ${msg.isSavedByMe ? 'text-emerald-500' : 'text-slate-400'}`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Traducir mensaje"
                      onClick={() => translateMsg(msg.id)}
                      className="p-1.5 text-slate-400 hover:text-sky-500 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Languages className="w-3.5 h-3.5" />
                    </button>
                    {isMine && (
                      <button
                        type="button"
                        title="Editar"
                        onClick={() => {
                          setEditingMsg(msg);
                          setText(visibleContent);
                        }}
                        className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Eliminar"
                      onClick={() => deleteMsg(msg.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-500 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Typing Bar */}
      {activeTypingCount > 0 && (
        <div className="px-5 py-1 text-[11px] text-emerald-500">
          {activeTypingCount === 1 ? 'Alguien está escribiendo...' : `${activeTypingCount} personas están escribiendo...`}
        </div>
      )}

      {/* Composer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
        {replyTo && (
          <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-between text-xs">
            <span className="truncate">Respondiendo a <strong>{replyTo.sender?.displayName}</strong>: {replyTo.content}</span>
            <button type="button" onClick={() => setReplyTo(null)}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
        {editingMsg && (
          <div className="px-3 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-between text-xs">
            <span>Editando mensaje</span>
            <button type="button" onClick={() => { setEditingMsg(null); setText(''); }}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* Popovers */}
        {showPicker === 'emoji' && (
          <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] flex flex-wrap gap-2">
            {[...QUICK_EMOJIS, '🚀', '💡', '🎯', '🤝', '⚡', '🎧', '📌', '🛡️'].map((em) => (
              <button key={em} type="button" onClick={() => setText((t) => t + em)} className="text-lg hover:scale-110 transition-transform">
                {em}
              </button>
            ))}
          </div>
        )}
        {showPicker === 'sticker' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] flex flex-wrap gap-2">
            {BUILTIN_STICKERS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => sendPayload(s.text, 'sticker', { stickerId: s.id })}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs hover:bg-emerald-600 hover:text-white"
              >
                {s.text}
              </button>
            ))}
            {customStickers.map((cs) => (
              <button
                key={cs.id}
                type="button"
                onClick={() => sendPayload(cs.name, 'sticker', { fileUrl: cs.imageUrl, stickerId: cs.id })}
                className="p-1.5 rounded-lg border border-slate-700 hover:border-emerald-500"
              >
                <img src={cs.imageUrl} alt={cs.name} className="w-10 h-10 object-contain" />
              </button>
            ))}
          </div>
        )}
        {showPicker === 'gif' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] flex gap-2">
            <input
              value={gifInputUrl}
              onChange={(e) => setGifInputUrl(e.target.value)}
              placeholder="URL directa del GIF (https://...)"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
            />
            <button
              type="button"
              onClick={() => gifInputUrl.trim() && sendPayload('GIF', 'gif', { gifUrl: gifInputUrl.trim() })}
              className="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 text-white"
            >
              Enviar GIF
            </button>
          </div>
        )}
        {showPicker === 'poll' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] space-y-2 text-xs">
            <input
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Pregunta de la encuesta..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
            />
            {pollOptions.map((opt, idx) => (
              <input
                key={idx}
                value={opt}
                onChange={(e) => setPollOptions((p) => p.map((o, i) => (i === idx ? e.target.value : o)))}
                placeholder={`Opción ${idx + 1}`}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            ))}
            <div className="flex gap-2">
              <button type="button" onClick={() => setPollOptions((p) => [...p, `Opción ${p.length + 1}`])} className="px-2.5 py-1 rounded bg-slate-800 text-white">
                + Opción
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!pollQuestion.trim()) return;
                  sendPayload(pollQuestion.trim(), 'poll', {
                    poll: {
                      question: pollQuestion.trim(),
                      allowMultiple: false,
                      options: pollOptions.filter((o) => o.trim()).map((o, idx) => ({ id: `opt_${idx}`, text: o.trim(), voterIds: [] })),
                    },
                  });
                  setPollQuestion('');
                }}
                className="px-3 py-1 rounded bg-emerald-600 text-white"
              >
                Publicar encuesta
              </button>
            </div>
          </div>
        )}
        {showPicker === 'event' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <input value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="Título del evento" className="px-2.5 py-1.5 rounded border border-slate-700 bg-transparent" />
            <input type="datetime-local" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="px-2.5 py-1.5 rounded border border-slate-700 bg-transparent" />
            <input value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} placeholder="Sala o enlace" className="px-2.5 py-1.5 rounded border border-slate-700 bg-transparent" />
            <button
              type="button"
              onClick={() => {
                if (!eventTitle.trim() || !eventDate) return;
                sendPayload(eventTitle.trim(), 'event', {
                  event: { title: eventTitle.trim(), dateIso: new Date(eventDate).toISOString(), location: eventLocation || 'Sala de voz', rsvpIds: [currentUser.id] },
                });
                setEventTitle('');
              }}
              className="sm:col-span-3 py-1.5 rounded bg-emerald-600 text-white"
            >
              Crear evento
            </button>
          </div>
        )}
        {showPicker === 'location' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] space-y-2 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <input value={locLabel} onChange={(e) => setLocLabel(e.target.value)} placeholder="Etiqueta" className="px-2 py-1.5 rounded border border-slate-700 bg-transparent" />
              <input value={locLat} onChange={(e) => setLocLat(e.target.value)} placeholder="Latitud" className="px-2 py-1.5 rounded border border-slate-700 bg-transparent font-mono" />
              <input value={locLng} onChange={(e) => setLocLng(e.target.value)} placeholder="Longitud" className="px-2 py-1.5 rounded border border-slate-700 bg-transparent font-mono" />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.geolocation?.getCurrentPosition((pos) => {
                    setLocLat(pos.coords.latitude.toFixed(5));
                    setLocLng(pos.coords.longitude.toFixed(5));
                  });
                }}
                className="px-3 py-1.5 rounded bg-slate-800 text-white"
              >
                Usar GPS del dispositivo
              </button>
              <button
                type="button"
                onClick={() =>
                  sendPayload(locLabel, 'location', {
                    location: { lat: Number(locLat), lng: Number(locLng), label: locLabel },
                  })
                }
                className="px-3 py-1.5 rounded bg-emerald-600 text-white"
              >
                Compartir ubicación
              </button>
            </div>
          </div>
        )}
        {showPicker === 'contact' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] flex flex-wrap gap-2 text-xs">
            {friends.filter((f) => f.status === 'accepted').length === 0 ? (
              <span className="text-slate-400">Agrega amigos para compartir tarjetas de contacto.</span>
            ) : (
              friends
                .filter((f) => f.status === 'accepted')
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() =>
                      sendPayload(`Contacto: ${f.user.displayName}`, 'contact', {
                        contact: {
                          userId: f.user.id,
                          displayName: f.user.displayName,
                          username: f.user.username,
                          permanentUid: f.user.permanentUid,
                        },
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white"
                  >
                    {f.user.displayName} (@{f.user.username})
                  </button>
                ))
            )}
          </div>
        )}
        {showPicker === 'schedule' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] flex items-center gap-2 text-xs">
            <span>Programar envío:</span>
            <input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} className="px-2.5 py-1 rounded border border-slate-700 bg-transparent" />
            {scheduledFor && (
              <button type="button" onClick={() => setScheduledFor('')} className="text-rose-400">Quitar</button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmitText} className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex flex-wrap items-center gap-0.5">
            <label title="Adjuntar archivo (foto, video, audio, PDF, ZIP)" className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer">
              <Paperclip className="w-4 h-4" />
              <input type="file" className="hidden" onChange={handleFileInput} />
            </label>
            <button
              type="button"
              title="Grabar nota de voz"
              onClick={toggleVoiceRecording}
              className={`p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${recording ? 'text-rose-500 bg-rose-500/10' : 'text-slate-500'}`}
            >
              {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button type="button" title="Emojis" onClick={() => setShowPicker((p) => (p === 'emoji' ? null : 'emoji'))} className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              <Smile className="w-4 h-4" />
            </button>
            <button type="button" title="Stickers" onClick={() => setShowPicker((p) => (p === 'sticker' ? null : 'sticker'))} className="px-2 py-1 text-[11px] font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              Sticker
            </button>
            <button type="button" title="GIF" onClick={() => setShowPicker((p) => (p === 'gif' ? null : 'gif'))} className="px-2 py-1 text-[11px] font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              GIF
            </button>
            <button type="button" title="Crear encuesta" onClick={() => setShowPicker((p) => (p === 'poll' ? null : 'poll'))} className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              <BarChart3 className="w-4 h-4" />
            </button>
            <button type="button" title="Crear evento" onClick={() => setShowPicker((p) => (p === 'event' ? null : 'event'))} className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              <Calendar className="w-4 h-4" />
            </button>
            <button type="button" title="Compartir ubicación" onClick={() => setShowPicker((p) => (p === 'location' ? null : 'location'))} className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              <MapPin className="w-4 h-4" />
            </button>
            <button type="button" title="Compartir contacto" onClick={() => setShowPicker((p) => (p === 'contact' ? null : 'contact'))} className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
              <Contact className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Programar mensaje"
              onClick={() => setShowPicker((p) => (p === 'schedule' ? null : 'schedule'))}
              className={`p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${scheduledFor ? 'text-sky-500' : 'text-slate-500'}`}
            >
              <Clock className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-0">
            <input
              aria-label="Escribir mensaje"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                const now = Date.now();
                if (currentUser.privacy.typingIndicators && now - typingCooldownRef.current > 2000) {
                  typingCooldownRef.current = now;
                  wsClient.send('typing:start', { scopeType, scopeId });
                }
              }}
              placeholder={
                scheduledFor
                  ? `Mensaje programado para ${new Date(scheduledFor).toLocaleString('es-ES')}...`
                  : `Enviar mensaje a ${scopeTitle}...`
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              aria-label="Enviar mensaje"
              className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>

      {/* Forward Modal */}
      {forwardingMsg && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111722] border border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold">Reenviar mensaje a...</h3>
              <button type="button" onClick={() => setForwardingMsg(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {conversations.map((c) => {
                const label = c.type === 'group' ? c.name : c.members.find((m) => m.user.id !== currentUser.id)?.user.displayName || 'Chat';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => forwardMessageTo(c.id)}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6" onClick={() => setLightboxUrl(null)}>
          <img src={lightboxUrl} alt="Vista ampliada" className="max-w-full max-h-full rounded-xl" />
        </div>
      )}
    </div>
  );
}
