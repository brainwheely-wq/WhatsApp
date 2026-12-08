import { useEffect, useState } from 'react';
import { Award, Ban, CheckCircle, Shield, Trash2 } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { AuditLogItem, ReportItem, SystemRole } from '../shared/types';

interface AdminUserRow {
  id: string;
  permanentUid: string;
  username: string;
  displayName: string;
  email: string | null;
  role: SystemRole;
  isVerified: boolean;
  isSuspended: boolean;
  suspendedReason: string;
}

export function AdminPanelView({ currentUserRole }: { currentUserRole: SystemRole }) {
  const [tab, setTab] = useState<'overview' | 'users' | 'reports' | 'servers' | 'logs'>('overview');
  const [stats, setStats] = useState<{
    usersCount: number;
    serversCount: number;
    messagesCount: number;
    filesCount: number;
    openReportsCount: number;
    onlineUsersCount: number;
  } | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [servers, setServers] = useState<Array<{ id: string; name: string; customSlug: string; ownerName: string; memberCount: number }>>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);

  const loadData = () => {
    apiFetch<{ stats: typeof stats }>('/api/admin/overview').then((r) => setStats(r.stats));
    apiFetch<{ users: AdminUserRow[] }>('/api/admin/users').then((r) => setUsers(r.users));
    apiFetch<{ reports: ReportItem[] }>('/api/admin/reports').then((r) => setReports(r.reports));
    apiFetch<{ servers: typeof servers }>('/api/admin/servers').then((r) => setServers(r.servers));
    apiFetch<{ logs: AuditLogItem[] }>('/api/admin/audit-logs').then((r) => setLogs(r.logs));
  };

  useEffect(() => {
    loadData();
  }, []);

  async function updateUser(id: string, patch: Record<string, unknown>) {
    await apiFetch(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    loadData();
  }

  async function resolveReport(id: string, status: 'resolved' | 'dismissed') {
    await apiFetch(`/api/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolutionNote: 'Revisado por administración' }),
    });
    loadData();
  }

  async function deleteServer(id: string) {
    await apiFetch(`/api/admin/servers/${id}`, { method: 'DELETE' });
    loadData();
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-white dark:bg-[#0E131D]">
      <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-500" /> Panel Administrativo del Sistema
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Nivel de acceso: <span className="font-mono">{currentUserRole}</span>
          </p>
        </div>
      </header>

      <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1">
        {(
          [
            ['overview', 'Resumen'],
            ['users', 'Usuarios y Verificaciones'],
            ['reports', 'Reportes y Denuncias'],
            ['servers', 'Comunidades'],
            ['logs', 'Registros de Moderación'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
              tab === id ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'overview' && stats && (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 max-w-4xl">
            {[
              ['Usuarios registrados', stats.usersCount],
              ['Conectados ahora', stats.onlineUsersCount],
              ['Comunidades activas', stats.serversCount],
              ['Mensajes almacenados', stats.messagesCount],
              ['Archivos multimedia', stats.filesCount],
              ['Reportes abiertos', stats.openReportsCount],
            ].map(([label, val]) => (
              <div key={String(label)} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="font-mono text-2xl font-bold mt-1 tabular-nums">{val}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-2 max-w-5xl">
            {users.map((u) => (
              <div key={u.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold">
                    {u.displayName} (@{u.username}) · <span className="font-mono text-slate-400">{u.permanentUid}</span>
                  </div>
                  <div className="text-slate-500">
                    {u.email || 'Sin correo'} · Rol: {u.role} {u.isVerified ? '· Verificado' : ''} {u.isSuspended ? '· SUSPENDIDO' : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={u.role}
                    onChange={(e) => updateUser(u.id, { role: e.target.value })}
                    className="px-2 py-1 rounded border border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="user">Usuario</option>
                    <option value="moderator">Moderador</option>
                    <option value="admin">Admin</option>
                    <option value="superadmin">Superadmin</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => updateUser(u.id, { isVerified: !u.isVerified })}
                    className="px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-500 flex items-center gap-1"
                  >
                    <CheckCircle className="w-3.5 h-3.5" /> {u.isVerified ? 'Quitar verificación' : 'Verificar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateUser(u.id, { badgeCode: 'developer' })}
                    className="px-2.5 py-1 rounded border border-sky-500/40 text-sky-500 flex items-center gap-1"
                  >
                    <Award className="w-3.5 h-3.5" /> Insignia Dev
                  </button>
                  <button
                    type="button"
                    onClick={() => updateUser(u.id, { isSuspended: !u.isSuspended, suspendedReason: 'Suspensión administrativa' })}
                    className="px-2.5 py-1 rounded border border-rose-500/40 text-rose-500 flex items-center gap-1"
                  >
                    <Ban className="w-3.5 h-3.5" /> {u.isSuspended ? 'Reactivar' : 'Suspender'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'reports' && (
          <div className="space-y-2 max-w-4xl">
            {reports.length === 0 ? (
              <div className="text-xs text-slate-500 py-10 text-center">No hay reportes registrados.</div>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold">
                      [{r.targetType}] {r.reason} · <span className="text-amber-500">{r.status}</span>
                    </div>
                    <div className="text-slate-400">Reportado por {r.reporterName} · {r.details}</div>
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => resolveReport(r.id, 'resolved')} className="px-3 py-1 rounded bg-emerald-600 text-white">
                        Resolver
                      </button>
                      <button type="button" onClick={() => resolveReport(r.id, 'dismissed')} className="px-3 py-1 rounded border border-slate-700">
                        Descartar
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'servers' && (
          <div className="space-y-2 max-w-4xl">
            {servers.map((s) => (
              <div key={s.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">{s.name} ({s.customSlug})</div>
                  <div className="text-slate-400">Propietario: {s.ownerName} · {s.memberCount} miembros</div>
                </div>
                <button type="button" onClick={() => deleteServer(s.id)} className="px-3 py-1.5 rounded border border-rose-500/40 text-rose-500 flex items-center gap-1">
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-1.5 max-w-4xl">
            {logs.map((l) => (
              <div key={l.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex justify-between text-xs">
                <span>
                  <strong>{l.actorName}</strong> · {l.action} ({l.targetId || 'sistema'})
                </span>
                <span className="font-mono text-slate-400">{new Date(l.createdAt).toLocaleString('es-ES')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
