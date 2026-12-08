import { useState } from 'react';
import { Ban, Check, MessageSquare, Phone, Search, Star, Upload, UserMinus, UserPlus, Video, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { FriendshipEntry, PublicUserSummary } from '../shared/types';
import { AvatarView } from './AvatarView';

interface FriendsPanelProps {
  friends: FriendshipEntry[];
  onRefresh: () => void;
  onStartDm: (userId: string) => void;
  onStartCall: (userId: string, callType: 'voice' | 'video') => void;
  onOpenProfile: (userId: string) => void;
}

export function FriendsPanel({ friends, onRefresh, onStartDm, onStartCall, onOpenProfile }: FriendsPanelProps) {
  const [tab, setTab] = useState<'all' | 'online' | 'favorites' | 'pending' | 'blocked' | 'search'>('all');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setError('');
    try {
      const res = await apiFetch<{ users: PublicUserSummary[] }>(`/api/users/search?q=${encodeURIComponent(query.trim())}`);
      setSearchResults(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error buscando usuarios.');
    }
  }

  async function sendRequest(targetUserId: string) {
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setFeedback('Solicitud de amistad procesada.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    }
  }

  async function acceptRequest(id: string) {
    await apiFetch(`/api/friends/${id}/accept`, { method: 'POST' });
    onRefresh();
  }

  async function toggleFavorite(id: string) {
    await apiFetch(`/api/friends/${id}/favorite`, { method: 'POST' });
    onRefresh();
  }

  async function removeFriend(id: string) {
    await apiFetch(`/api/friends/${id}`, { method: 'DELETE' });
    onRefresh();
  }

  async function handleImportContacts(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/[\r\n,;]+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 3);
    let sent = 0;
    for (const token of lines.slice(0, 15)) {
      try {
        const res = await apiFetch<{ users: PublicUserSummary[] }>(`/api/users/search?q=${encodeURIComponent(token)}`);
        if (res.users[0]) {
          await apiFetch('/api/friends/request', { method: 'POST', body: JSON.stringify({ targetUserId: res.users[0].id }) });
          sent++;
        }
      } catch {
        // Ignore unmatched or existing contacts
      }
    }
    setFeedback(`Importación completada: ${sent} contactos procesados.`);
    onRefresh();
    e.target.value = '';
  }

  const filtered = friends.filter((f) => {
    if (tab === 'all') return f.status === 'accepted';
    if (tab === 'online') return f.status === 'accepted' && f.user.presence !== 'offline';
    if (tab === 'favorites') return f.status === 'accepted' && f.isFavorite;
    if (tab === 'pending') return f.status === 'pending';
    if (tab === 'blocked') return f.status === 'blocked';
    return false;
  });

  return (
    <div className="flex-1 flex flex-col h-full bg-white dark:bg-[#0E131D]">
      <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Amigos y Contactos</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Administra conexiones, favoritos, solicitudes y búsqueda por nombre, usuario, identificador o teléfono.
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
          <Upload className="w-3.5 h-3.5" />
          <span>Importar contactos (.csv/.txt)</span>
          <input type="file" accept=".csv,.txt,.json" className="hidden" onChange={handleImportContacts} />
        </label>
      </header>

      <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1">
        {(
          [
            ['all', 'Todos'],
            ['online', 'Conectados'],
            ['favorites', 'Favoritos'],
            ['pending', 'Solicitudes'],
            ['blocked', 'Bloqueados'],
            ['search', 'Buscar personas'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              tab === id
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {feedback && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-500">{feedback}</div>}
        {error && <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">{error}</div>}

        {tab === 'search' ? (
          <div className="space-y-4 max-w-2xl">
            <form onSubmit={handleSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Nombre, @usuario, NX-123456 o teléfono..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white">
                Buscar
              </button>
            </form>

            <div className="space-y-2">
              {searchResults.map((u) => (
                <div key={u.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <button type="button" onClick={() => onOpenProfile(u.id)} className="flex items-center gap-3 text-left">
                    <AvatarView src={u.avatarUrl} name={u.displayName} size="md" presence={u.presence} />
                    <div>
                      <div className="text-sm font-semibold">{u.displayName}</div>
                      <div className="text-xs text-slate-500">@{u.username} · <span className="font-mono">{u.permanentUid}</span></div>
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => sendRequest(u.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Agregar
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDm(u.id)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Mensaje
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No hay usuarios en esta categoría. Usa “Buscar personas” para conectar con otros usuarios registrados.
          </div>
        ) : (
          <div className="space-y-2 max-w-3xl">
            {filtered.map((f) => (
              <div key={f.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <button type="button" onClick={() => onOpenProfile(f.user.id)} className="flex items-center gap-3 text-left min-w-0">
                  <AvatarView src={f.user.avatarUrl} name={f.user.displayName} size="md" presence={f.user.presence} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{f.user.displayName}</div>
                    <div className="text-xs text-slate-500 truncate">
                      @{f.user.username} · {f.user.presence}
                      {f.user.customStatusText ? ` · ${f.user.customStatusEmoji} ${f.user.customStatusText}` : ''}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {f.status === 'accepted' && (
                    <>
                      <button
                        type="button"
                        aria-label="Marcar favorito"
                        onClick={() => toggleFavorite(f.id)}
                        className={`p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${f.isFavorite ? 'text-amber-400' : 'text-slate-400'}`}
                      >
                        <Star className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label="Enviar mensaje" onClick={() => onStartDm(f.user.id)} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <MessageSquare className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label="Llamada" onClick={() => onStartCall(f.user.id, 'voice')} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <Phone className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label="Videollamada" onClick={() => onStartCall(f.user.id, 'video')} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <Video className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label="Eliminar amigo" onClick={() => removeFriend(f.id)} className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10">
                        <UserMinus className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  {f.status === 'pending' && f.direction === 'incoming' && (
                    <>
                      <button type="button" onClick={() => acceptRequest(f.id)} className="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 text-white flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Aceptar
                      </button>
                      <button type="button" onClick={() => removeFriend(f.id)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 flex items-center gap-1">
                        <X className="w-3.5 h-3.5" /> Rechazar
                      </button>
                    </>
                  )}
                  {f.status === 'pending' && f.direction === 'outgoing' && (
                    <button type="button" onClick={() => removeFriend(f.id)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 text-slate-400">
                      Cancelar solicitud
                    </button>
                  )}
                  {f.status === 'blocked' && (
                    <button type="button" onClick={() => removeFriend(f.id)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 flex items-center gap-1">
                      <Ban className="w-3.5 h-3.5" /> Desbloquear
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
