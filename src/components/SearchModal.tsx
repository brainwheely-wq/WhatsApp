import { useEffect, useState } from 'react';
import { FileText, Hash, MessageSquare, Search, User, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { PublicUserSummary } from '../shared/types';
import { AvatarView } from './AvatarView';

interface SearchModalProps {
  onClose: () => void;
  onSelectUser: (userId: string) => void;
  onJoinServer: (serverId: string) => void;
  onNavigateScope: (scopeType: 'conversation' | 'channel', scopeId: string) => void;
}

export function SearchModal({ onClose, onSelectUser, onJoinServer, onNavigateScope }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [results, setResults] = useState<{
    users: PublicUserSummary[];
    servers: Array<{ id: string; name: string; description: string; customSlug: string }>;
    messages: Array<{ id: string; scopeType: string; scopeId: string; senderName: string; content: string; createdAt: string }>;
    files: Array<{ id: string; originalName: string; url: string; category: string; uploaderName: string }>;
  }>({ users: [], servers: [], messages: [], files: [] });

  useEffect(() => {
    if (!query.trim()) {
      setResults({ users: [], servers: [], messages: [], files: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      const qs = new URLSearchParams({
        q: query.trim(),
        type: typeFilter,
        fromDate,
        toDate,
      }).toString();
      apiFetch<typeof results>(`/api/search?${qs}`)
        .then(setResults)
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, typeFilter, fromDate, toDate]);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-16 p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <Search className="w-4 h-4 text-emerald-500" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar usuarios, comunidades, mensajes, fotografías, videos o documentos..."
            className="flex-1 bg-transparent text-sm focus:outline-none"
          />
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-2.5 py-1 rounded border border-slate-700 bg-transparent">
            <option value="all">Todo</option>
            <option value="users">Usuarios</option>
            <option value="servers">Comunidades</option>
            <option value="messages">Mensajes</option>
            <option value="files">Archivos</option>
          </select>
          <input type="date" aria-label="Desde fecha" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2 py-1 rounded border border-slate-700 bg-transparent" />
          <input type="date" aria-label="Hasta fecha" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2 py-1 rounded border border-slate-700 bg-transparent" />
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-4 space-y-5">
          {results.users.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> Usuarios</div>
              {results.users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    onSelectUser(u.id);
                    onClose();
                  }}
                  className="w-full p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-left text-xs"
                >
                  <AvatarView src={u.avatarUrl} name={u.displayName} size="sm" presence={u.presence} />
                  <div>
                    <div className="font-semibold">{u.displayName}</div>
                    <div className="text-slate-400">@{u.username} · {u.permanentUid}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {results.servers.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5"><Hash className="w-3.5 h-3.5" /> Comunidades</div>
              {results.servers.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onJoinServer(s.id);
                    onClose();
                  }}
                  className="w-full p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs"
                >
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-slate-400">{s.description || s.customSlug}</div>
                </button>
              ))}
            </div>
          )}

          {results.messages.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" /> Mensajes</div>
              {results.messages.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onNavigateScope(m.scopeType as 'conversation' | 'channel', m.scopeId);
                    onClose();
                  }}
                  className="w-full p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs"
                >
                  <div className="flex justify-between">
                    <span className="font-semibold">{m.senderName}</span>
                    <span className="font-mono text-slate-400">{new Date(m.createdAt).toLocaleDateString('es-ES')}</span>
                  </div>
                  <div className="text-slate-300 truncate">{m.content}</div>
                </button>
              ))}
            </div>
          )}

          {results.files.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" /> Archivos</div>
              {results.files.map((f) => (
                <a
                  key={f.id}
                  href={f.url}
                  download={f.originalName}
                  className="block p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
                >
                  <div className="font-semibold">{f.originalName}</div>
                  <div className="text-slate-400">{f.category} · {f.uploaderName}</div>
                </a>
              ))}
            </div>
          )}

          {query.trim() &&
            results.users.length === 0 &&
            results.servers.length === 0 &&
            results.messages.length === 0 &&
            results.files.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500">Sin resultados para “{query}”.</div>
            )}
        </div>
      </div>
    </div>
  );
}
