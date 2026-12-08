import { useEffect, useState } from 'react';
import { Ban, Copy, Globe, Hash, Lock, Plus, Shield, Trash2, UserX, VolumeX, X } from 'lucide-react';
import { apiFetch, uploadMediaFile } from '../utils/api';
import type { AuditLogItem, ChannelType, Conversation, FriendshipEntry, Server, ServerPermissions } from '../shared/types';

export function CreateServerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (server: Server) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch<{ server: Server }>('/api/servers', {
        method: 'POST',
        body: JSON.stringify({ name, description, customSlug, isPublic }),
      });
      onCreated(res.server);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la comunidad.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold">Crear comunidad o servidor</h3>
          <button type="button" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>
        {error && <div className="p-2.5 rounded-lg bg-rose-500/10 text-xs text-rose-500">{error}</div>}
        <div>
          <label className="block text-xs font-medium mb-1">Nombre de la comunidad</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Estudio Nexo" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Descripción</label>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Propósito y temas principales..." className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Enlace personalizado (slug)</label>
          <input value={customSlug} onChange={(e) => setCustomSlug(e.target.value)} placeholder="estudio-nexo" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent font-mono" />
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="accent-emerald-600" />
          <span>Comunidad pública (visible en el explorador)</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-slate-700">Cancelar</button>
          <button type="submit" className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white hover:bg-emerald-500">Crear servidor</button>
        </div>
      </form>
    </div>
  );
}

export function DiscoverServersModal({
  discoverServers,
  onClose,
  onJoined,
}: {
  discoverServers: Array<{ id: string; name: string; description: string; customSlug: string; memberCount: number }>;
  onClose: () => void;
  onJoined: (server: Server) => void;
}) {
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');

  async function joinByCode(code: string) {
    setError('');
    try {
      const res = await apiFetch<{ server: Server }>(`/api/servers/join/${encodeURIComponent(code)}`, { method: 'POST' });
      onJoined(res.server);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo unir.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold">Explorar o unirse a comunidades</h3>
          <button type="button" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>
        {error && <div className="p-2.5 rounded-lg bg-rose-500/10 text-xs text-rose-500">{error}</div>}
        <div className="flex gap-2">
          <input
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="Ingresa código de invitación o slug..."
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent font-mono"
          />
          <button type="button" onClick={() => inviteCode.trim() && joinByCode(inviteCode.trim())} className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white">
            Unirse por código
          </button>
        </div>
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {discoverServers.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">No hay más comunidades públicas disponibles en este momento.</div>
          ) : (
            discoverServers.map((s) => (
              <div key={s.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-500" /> {s.name}
                  </div>
                  <div className="text-xs text-slate-500">{s.description || s.customSlug} · {s.memberCount} miembros</div>
                </div>
                <button type="button" onClick={() => joinByCode(s.id)} className="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 text-white">
                  Unirse
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function ServerSettingsModal({
  server,
  onClose,
  onUpdated,
}: {
  server: Server;
  onClose: () => void;
  onUpdated: (server: Server) => void;
}) {
  const [tab, setTab] = useState<'general' | 'channels' | 'roles' | 'members' | 'invites' | 'audit'>('general');
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description);
  const [antiSpam, setAntiSpam] = useState(server.antiSpamEnabled);
  const [maxRate, setMaxRate] = useState(server.maxMessagesPer10s);

  const [newChName, setNewChName] = useState('');
  const [newChCategory, setNewChCategory] = useState('General');
  const [newChType, setNewChType] = useState<ChannelType>('text');
  const [newChE2ee, setNewChE2ee] = useState(false);

  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#0ea5e9');
  const [newRolePerms, setNewRolePerms] = useState<Partial<ServerPermissions>>({ deleteMessages: true, muteMembers: true });

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (tab === 'audit') {
      apiFetch<{ logs: AuditLogItem[] }>(`/api/servers/${server.id}/audit-logs`)
        .then((res) => setAuditLogs(res.logs))
        .catch(() => {});
    }
  }, [tab, server.id]);

  async function saveGeneral() {
    setError('');
    try {
      const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, description, antiSpamEnabled: antiSpam, maxMessagesPer10s: maxRate }),
      });
      onUpdated(res.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando ajustes.');
    }
  }

  async function createChannel() {
    if (!newChName.trim()) return;
    const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}/channels`, {
      method: 'POST',
      body: JSON.stringify({ name: newChName, category: newChCategory, type: newChType, isE2ee: newChE2ee }),
    });
    onUpdated(res.server);
    setNewChName('');
  }

  async function deleteChannel(channelId: string) {
    const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}/channels/${channelId}`, { method: 'DELETE' });
    onUpdated(res.server);
  }

  async function createRole() {
    if (!newRoleName.trim()) return;
    const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}/roles`, {
      method: 'POST',
      body: JSON.stringify({ name: newRoleName, color: newRoleColor, permissions: newRolePerms }),
    });
    onUpdated(res.server);
    setNewRoleName('');
  }

  async function toggleMemberRole(userId: string, roleId: string, currentRoleIds: string[]) {
    const next = currentRoleIds.includes(roleId) ? currentRoleIds.filter((r) => r !== roleId) : [...currentRoleIds, roleId];
    const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}/members/${userId}/roles`, {
      method: 'POST',
      body: JSON.stringify({ roleIds: next }),
    });
    onUpdated(res.server);
  }

  async function moderateMember(userId: string, action: 'mute' | 'kick' | 'ban') {
    const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}/members/${userId}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ minutes: 15, reason: 'Moderación de comunidad' }),
    });
    onUpdated(res.server);
  }

  async function createInvite() {
    const res = await apiFetch<{ server: Server }>(`/api/servers/${server.id}/invites`, {
      method: 'POST',
      body: JSON.stringify({ expiresHours: 72 }),
    });
    onUpdated(res.server);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold">Administración de {server.name}</h3>
          <button type="button" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1">
          {(
            [
              ['general', 'General y Anti-Spam'],
              ['channels', 'Canales'],
              ['roles', 'Roles y Permisos'],
              ['members', 'Miembros y Moderación'],
              ['invites', 'Invitaciones'],
              ['audit', 'Registro de Actividad'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg ${tab === id ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/10 text-xs text-rose-500">{error}</div>}

          {tab === 'general' && (
            <div className="space-y-4 max-w-xl">
              <div>
                <label className="block text-xs font-medium mb-1">Nombre</label>
                <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Descripción</label>
                <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={antiSpam} onChange={(e) => setAntiSpam(e.target.checked)} className="accent-emerald-600" />
                <span>Activar protección automática contra spam</span>
              </label>
              <div>
                <label className="block text-xs font-medium mb-1">Límite mensajes cada 10s ({maxRate})</label>
                <input type="range" min={2} max={25} value={maxRate} onChange={(e) => setMaxRate(Number(e.target.value))} className="w-full" />
              </div>
              <button type="button" onClick={saveGeneral} className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white">
                Guardar configuración
              </button>
            </div>
          )}

          {tab === 'channels' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                <input value={newChName} onChange={(e) => setNewChName(e.target.value)} placeholder="nombre-canal" className="px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
                <input value={newChCategory} onChange={(e) => setNewChCategory(e.target.value)} placeholder="Categoría" className="px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
                <select value={newChType} onChange={(e) => setNewChType(e.target.value as ChannelType)} className="px-2 py-2 text-xs rounded-lg border border-slate-700 bg-white dark:bg-slate-900">
                  <option value="text">Texto</option>
                  <option value="voice">Voz</option>
                  <option value="private">Privado</option>
                  <option value="announcements">Anuncios</option>
                  <option value="news">Noticias</option>
                  <option value="media">Multimedia</option>
                  <option value="files">Archivos</option>
                  <option value="welcome">Bienvenida</option>
                  <option value="support">Soporte</option>
                  <option value="events">Eventos</option>
                </select>
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={newChE2ee} onChange={(e) => setNewChE2ee(e.target.checked)} />
                  <span>E2EE</span>
                </label>
                <button type="button" onClick={createChannel} className="px-3 py-2 text-xs rounded-lg bg-emerald-600 text-white flex items-center justify-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Crear canal
                </button>
              </div>

              <div className="space-y-1.5">
                {server.channels.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      {c.type === 'private' ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <Hash className="w-3.5 h-3.5 text-slate-400" />}
                      <span className="font-medium">{c.name}</span>
                      <span className="text-slate-400">· {c.category} · {c.type}</span>
                    </div>
                    <button type="button" onClick={() => deleteChannel(c.id)} className="text-rose-500 hover:bg-rose-500/10 p-1 rounded">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'roles' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2 items-center">
                <input value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="Nombre del rol" className="px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
                <input type="color" value={newRoleColor} onChange={(e) => setNewRoleColor(e.target.value)} className="h-9 w-12 rounded cursor-pointer" />
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={Boolean(newRolePerms.deleteMessages)} onChange={(e) => setNewRolePerms((p) => ({ ...p, deleteMessages: e.target.checked }))} />
                  Borrar mensajes
                </label>
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={Boolean(newRolePerms.manageChannels)} onChange={(e) => setNewRolePerms((p) => ({ ...p, manageChannels: e.target.checked }))} />
                  Gestionar canales
                </label>
                <button type="button" onClick={createRole} className="px-3 py-2 text-xs rounded-lg bg-emerald-600 text-white">Crear rol</button>
              </div>
              <div className="space-y-2">
                {server.roles.map((r) => (
                  <div key={r.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <Shield className="w-3.5 h-3.5" style={{ color: r.color }} />
                      <span className="font-semibold">{r.name}</span>
                    </div>
                    <span className="text-slate-400">
                      {Object.entries(r.permissions)
                        .filter(([, v]) => v)
                        .map(([k]) => k)
                        .slice(0, 4)
                        .join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'members' && (
            <div className="space-y-2">
              {server.members.map((m) => (
                <div key={m.user.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold">{m.user.displayName} (@{m.user.username})</div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {server.roles.map((r) => {
                        const has = m.roleIds.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => toggleMemberRole(m.user.id, r.id, m.roleIds)}
                            className={`px-2 py-0.5 rounded border text-[11px] ${has ? 'border-emerald-500 bg-emerald-500/10 text-emerald-500' : 'border-slate-700 text-slate-400'}`}
                          >
                            {r.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {m.user.id !== server.ownerId && (
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => moderateMember(m.user.id, 'mute')} className="px-2.5 py-1 rounded border border-amber-500/40 text-amber-500 flex items-center gap-1">
                        <VolumeX className="w-3 h-3" /> Silenciar 15m
                      </button>
                      <button type="button" onClick={() => moderateMember(m.user.id, 'kick')} className="px-2.5 py-1 rounded border border-slate-700 flex items-center gap-1">
                        <UserX className="w-3 h-3" /> Expulsar
                      </button>
                      <button type="button" onClick={() => moderateMember(m.user.id, 'ban')} className="px-2.5 py-1 rounded border border-rose-500/40 text-rose-500 flex items-center gap-1">
                        <Ban className="w-3 h-3" /> Bloquear
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'invites' && (
            <div className="space-y-3">
              <button type="button" onClick={createInvite} className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white">
                Generar nuevo enlace de invitación
              </button>
              <div className="space-y-2">
                {server.invites.map((inv) => (
                  <div key={inv.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-mono">{inv.code}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-400">Usos: {inv.uses}</span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(inv.code)}
                        className="p-1.5 rounded hover:bg-slate-800"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-1.5">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex justify-between">
                  <span>
                    <strong>{log.actorName}</strong> · {log.action}
                  </span>
                  <span className="font-mono text-slate-400">{new Date(log.createdAt).toLocaleString('es-ES')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function GroupModal({
  mode,
  conversation,
  friends,
  currentUserId,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'manage';
  conversation?: Conversation;
  friends: FriendshipEntry[];
  currentUserId: string;
  onClose: () => void;
  onSaved: (conv: Conversation) => void;
}) {
  const [name, setName] = useState(conversation?.name || '');
  const [description, setDescription] = useState(conversation?.description || '');
  const [iconUrl, setIconUrl] = useState(conversation?.iconUrl || '');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isE2ee, setIsE2ee] = useState(conversation?.isE2ee || false);
  const [error, setError] = useState('');

  async function handleUploadIcon(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const uploaded = await uploadMediaFile(file, file.name, 'group', conversation?.id || 'new');
    setIconUrl(uploaded.url);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (mode === 'create') {
        const res = await apiFetch<{ conversation: Conversation }>('/api/conversations/group', {
          method: 'POST',
          body: JSON.stringify({ name, description, iconUrl, memberIds: selectedIds, isE2ee }),
        });
        onSaved(res.conversation);
      } else if (conversation) {
        const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${conversation.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, description, iconUrl, isE2ee }),
        });
        onSaved(res.conversation);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando el grupo.');
    }
  }

  async function changeMemberRole(userId: string, role: 'admin' | 'moderator' | 'member') {
    if (!conversation) return;
    const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${conversation.id}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role, canPin: role !== 'member', canInvite: role !== 'member', canRemove: role === 'admin' }),
    });
    onSaved(res.conversation);
  }

  async function kickMember(userId: string) {
    if (!conversation) return;
    const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${conversation.id}/members/${userId}`, {
      method: 'DELETE',
    });
    onSaved(res.conversation);
  }

  async function addMember(userId: string) {
    if (!conversation) return;
    const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${conversation.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    onSaved(res.conversation);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <form onSubmit={handleSave} className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold">{mode === 'create' ? 'Crear grupo privado' : 'Administrar grupo'}</h3>
          <button type="button" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>
        {error && <div className="p-2.5 rounded-lg bg-rose-500/10 text-xs text-rose-500">{error}</div>}
        <div>
          <label className="block text-xs font-medium mb-1">Nombre del grupo</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Descripción</label>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
        </div>
        <div className="flex items-center gap-4">
          <label className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 cursor-pointer">
            Subir foto de grupo
            <input type="file" accept="image/*" className="hidden" onChange={handleUploadIcon} />
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={isE2ee} onChange={(e) => setIsE2ee(e.target.checked)} className="accent-emerald-600" />
            <span>Cifrado E2EE</span>
          </label>
        </div>

        {mode === 'create' && (
          <div className="space-y-2">
            <div className="text-xs font-semibold">Agregar participantes</div>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {friends
                .filter((f) => f.status === 'accepted')
                .map((f) => (
                  <label key={f.id} className="flex items-center gap-2 p-2 rounded-lg hover:bg-slate-800/40 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(f.user.id)}
                      onChange={(e) =>
                        setSelectedIds((prev) => (e.target.checked ? [...prev, f.user.id] : prev.filter((id) => id !== f.user.id)))
                      }
                    />
                    <span>{f.user.displayName} (@{f.user.username})</span>
                  </label>
                ))}
            </div>
          </div>
        )}

        {mode === 'manage' && conversation && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="text-xs font-semibold">Participantes ({conversation.members.length})</div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {conversation.members.map((m) => (
                <div key={m.user.id} className="flex items-center justify-between p-2 rounded-lg border border-slate-800 text-xs">
                  <span>{m.user.displayName} · <span className="text-slate-400">{m.role}</span></span>
                  {m.user.id !== currentUserId && m.role !== 'owner' && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={m.role}
                        onChange={(e) => changeMemberRole(m.user.id, e.target.value as 'admin' | 'moderator' | 'member')}
                        className="px-2 py-1 rounded border border-slate-700 bg-slate-900"
                      >
                        <option value="member">Miembro</option>
                        <option value="moderator">Moderador</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button type="button" onClick={() => kickMember(m.user.id)} className="text-rose-500 p-1">
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {friends
                .filter((f) => f.status === 'accepted' && !conversation.members.some((m) => m.user.id === f.user.id))
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => addMember(f.user.id)}
                    className="px-2.5 py-1 text-xs rounded-lg bg-slate-800 hover:bg-emerald-600"
                  >
                    + {f.user.displayName}
                  </button>
                ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-slate-700">Cancelar</button>
          <button type="submit" className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white">Guardar</button>
        </div>
      </form>
    </div>
  );
}
