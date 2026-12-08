import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  Cpu,
  Download,
  KeyRound,
  Laptop,
  LogOut,
  Monitor,
  Palette,
  Shield,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import { desktopBridge } from '../utils/desktopBridge';
import type {
  AppearanceSettings,
  DesktopSettings,
  DeviceSession,
  NotificationSettings,
  PrivacyAudience,
  PrivacySettings,
  ThemePreset,
  UserActivity,
  UserProfile,
} from '../shared/types';

interface SettingsModalProps {
  user: UserProfile;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
  onLogoutCurrent: () => void;
}

export function SettingsModal({ user, onClose, onUpdated, onLogoutCurrent }: SettingsModalProps) {
  const [tab, setTab] = useState<'account' | 'security' | 'privacy' | 'appearance' | 'notifications' | 'desktop'>('appearance');
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [themes, setThemes] = useState<ThemePreset[]>([]);
  const [metrics, setMetrics] = useState<{ rssMb: number; platform: string } | null>(null);

  // Security & Verification
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [verifyPurpose, setVerifyPurpose] = useState<'email_verify' | 'phone_verify' | null>(null);
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyFeedback, setVerifyFeedback] = useState('');

  // Editable sections
  const [privacy, setPrivacy] = useState<PrivacySettings>(user.privacy);
  const [appearance, setAppearance] = useState<AppearanceSettings>(user.appearance);
  const [notifications, setNotifications] = useState<NotificationSettings>(user.notifications);
  const [desktop, setDesktop] = useState<DesktopSettings>(user.desktop);
  const [activity, setActivity] = useState<UserActivity>(user.activity);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (tab === 'security') {
      apiFetch<{ sessions: DeviceSession[] }>('/api/auth/sessions').then((r) => setSessions(r.sessions));
    } else if (tab === 'appearance') {
      apiFetch<{ themes: ThemePreset[] }>('/api/users/themes/catalog').then((r) => setThemes(r.themes));
    } else if (tab === 'desktop') {
      desktopBridge.getSystemMetrics().then(setMetrics).catch(() => {});
    }
  }, [tab]);

  async function savePatch(patch: Record<string, unknown>, msg = 'Configuración guardada.') {
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onUpdated(res.user);
      if (patch.desktop) {
        await desktopBridge.applyDesktopSettings(patch.desktop as DesktopSettings);
      }
      setFeedback(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  }

  async function requestVerification(purpose: 'email_verify' | 'phone_verify') {
    const target = purpose === 'email_verify' ? user.email : user.phone;
    if (!target) {
      setError('No hay correo o teléfono registrado para verificar.');
      return;
    }
    const res = await apiFetch<{ previewCode?: string }>('/api/auth/request-code', {
      method: 'POST',
      body: JSON.stringify({ target, purpose }),
    });
    setVerifyPurpose(purpose);
    setVerifyFeedback(res.previewCode ? `Código generado (modo local): ${res.previewCode}` : 'Código enviado.');
  }

  async function submitVerificationCode() {
    if (!verifyPurpose) return;
    setError('');
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/verify-code', {
        method: 'POST',
        body: JSON.stringify({ purpose: verifyPurpose, code: verifyCodeInput }),
      });
      onUpdated(res.user);
      setVerifyPurpose(null);
      setVerifyCodeInput('');
      setFeedback('Verificación completada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código incorrecto.');
    }
  }

  async function start2faSetup() {
    const res = await apiFetch<{ secret: string; qrDataUrl: string }>('/api/auth/2fa/setup', { method: 'POST' });
    setTotpSetup(res);
  }

  async function confirm2faSetup() {
    setError('');
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      onUpdated(res.user);
      setTotpSetup(null);
      setTotpCode('');
      setFeedback('Autenticación en dos pasos (2FA) activada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código 2FA inválido.');
    }
  }

  async function revokeSession(id: string) {
    await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== id));
  }

  async function revokeOtherSessions() {
    await apiFetch('/api/auth/sessions', { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.isCurrent));
  }

  async function applyThemePreset(themeId: string) {
    const res = await apiFetch<{ user: UserProfile }>(`/api/users/themes/${themeId}/apply`, { method: 'POST' });
    setAppearance(res.user.appearance);
    onUpdated(res.user);
    setFeedback('Tema aplicado y descargado.');
  }

  const moveSidebarItem = (idx: number, dir: -1 | 1) => {
    const next = [...appearance.sidebarOrder];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setAppearance((a) => ({ ...a, sidebarOrder: next }));
  };

  const toggleHiddenSection = (sec: string) => {
    setAppearance((a) => ({
      ...a,
      hiddenSections: a.hiddenSections.includes(sec) ? a.hiddenSections.filter((s) => s !== sec) : [...a.hiddenSections, sec],
    }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[86vh] rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 flex overflow-hidden shadow-2xl">
        {/* Settings Left Rail */}
        <aside className="w-60 border-r border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between bg-slate-50 dark:bg-[#0D121B]">
          <div className="space-y-1">
            <div className="px-3 py-2 text-xs font-semibold text-slate-400">Configuración de Nexo</div>
            {(
              [
                ['account', 'Cuenta y Verificación', KeyRound],
                ['security', 'Seguridad, 2FA y Sesiones', Shield],
                ['privacy', 'Privacidad y Filtros', ShieldAlert],
                ['appearance', 'Apariencia y Temas', Palette],
                ['notifications', 'Notificaciones y Sonido', Bell],
                ['desktop', 'Escritorio Windows y Recursos', Monitor],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-left transition-colors ${
                  tab === id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onLogoutCurrent}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-rose-500 hover:bg-rose-500/10"
          >
            <LogOut className="w-4 h-4" />
            <span>Cerrar sesión actual</span>
          </button>
        </aside>

        {/* Settings Main Pane */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Ajustes y Preferencias</h2>
            <button type="button" aria-label="Cerrar ajustes" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {feedback && (
              <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-500 flex items-center gap-2">
                <Check className="w-4 h-4" /> {feedback}
              </div>
            )}
            {error && <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-500">{error}</div>}

            {tab === 'account' && (
              <div className="space-y-4 max-w-xl text-xs">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div><strong>ID Permanente:</strong> <span className="font-mono">{user.permanentUid}</span></div>
                  <div><strong>Usuario:</strong> @{user.username}</div>
                  <div className="flex items-center justify-between pt-2">
                    <span>
                      <strong>Correo:</strong> {user.email || 'No vinculado'}{' '}
                      {user.email && (user.emailVerified ? '· Verificado' : '· Sin verificar')}
                    </span>
                    {user.email && !user.emailVerified && (
                      <button type="button" onClick={() => requestVerification('email_verify')} className="px-3 py-1 rounded bg-emerald-600 text-white">
                        Verificar correo
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span>
                      <strong>Teléfono:</strong> {user.phone || 'No vinculado'}{' '}
                      {user.phone && (user.phoneVerified ? '· Verificado' : '· Sin verificar')}
                    </span>
                    {user.phone && !user.phoneVerified && (
                      <button type="button" onClick={() => requestVerification('phone_verify')} className="px-3 py-1 rounded bg-emerald-600 text-white">
                        Verificar teléfono
                      </button>
                    )}
                  </div>
                </div>

                {verifyPurpose && (
                  <div className="p-4 rounded-xl border border-emerald-500/40 space-y-3">
                    {verifyFeedback && <div className="text-emerald-500">{verifyFeedback}</div>}
                    <div className="flex gap-2">
                      <input
                        value={verifyCodeInput}
                        onChange={(e) => setVerifyCodeInput(e.target.value)}
                        placeholder="Código de 6 dígitos"
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-700 bg-transparent font-mono"
                      />
                      <button type="button" onClick={submitVerificationCode} className="px-4 py-2 rounded-lg bg-emerald-600 text-white">
                        Confirmar
                      </button>
                    </div>
                  </div>
                )}

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="font-semibold flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-emerald-500" /> Actividad en tiempo real
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={activity.type}
                      onChange={(e) => setActivity((a) => ({ ...a, type: e.target.value as UserActivity['type'] }))}
                      className="px-2.5 py-2 rounded-lg border border-slate-700 bg-transparent"
                    >
                      <option value="none">Sin actividad</option>
                      <option value="playing">Jugando</option>
                      <option value="listening">Escuchando música</option>
                      <option value="app">Usando aplicación</option>
                      <option value="streaming">Transmitiendo</option>
                    </select>
                    <input
                      value={activity.name}
                      onChange={(e) => setActivity((a) => ({ ...a, name: e.target.value }))}
                      placeholder="Juego, app o canción"
                      className="px-2.5 py-2 rounded-lg border border-slate-700 bg-transparent"
                    />
                    <input
                      value={activity.details}
                      onChange={(e) => setActivity((a) => ({ ...a, details: e.target.value }))}
                      placeholder="Detalle / Artista"
                      className="px-2.5 py-2 rounded-lg border border-slate-700 bg-transparent"
                    />
                  </div>
                  <button type="button" onClick={() => savePatch({ activity }, 'Actividad actualizada.')} className="px-4 py-2 rounded-lg bg-emerald-600 text-white">
                    Actualizar actividad
                  </button>
                </div>
              </div>
            )}

            {tab === 'security' && (
              <div className="space-y-6 text-xs">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-sm">Autenticación en dos pasos (2FA TOTP)</div>
                      <div className="text-slate-500">Estado actual: {user.totpEnabled ? 'Activa' : 'Desactivada'}</div>
                    </div>
                    {!user.totpEnabled && (
                      <button type="button" onClick={start2faSetup} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white">
                        Configurar 2FA
                      </button>
                    )}
                  </div>

                  {totpSetup && (
                    <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center gap-4">
                      <img src={totpSetup.qrDataUrl} alt="QR 2FA" className="w-32 h-32 rounded-lg bg-white p-1" />
                      <div className="space-y-2 flex-1 min-w-[200px]">
                        <div>Escanea este QR en tu app autenticadora o usa la clave: <span className="font-mono">{totpSetup.secret}</span></div>
                        <div className="flex gap-2">
                          <input
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value)}
                            placeholder="Código 6 dígitos"
                            className="px-3 py-1.5 rounded-lg border border-slate-700 bg-transparent font-mono"
                          />
                          <button type="button" onClick={confirm2faSetup} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white">
                            Activar 2FA
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-sm">Dispositivos conectados y sesiones remotas</div>
                    <button type="button" onClick={revokeOtherSessions} className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-500 hover:bg-rose-500/10">
                      Cerrar todas las demás sesiones
                    </button>
                  </div>
                  <div className="space-y-2">
                    {sessions.map((s) => (
                      <div key={s.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <Laptop className="w-4 h-4 text-slate-400" />
                          <div>
                            <div className="font-semibold">
                              {s.deviceName} {s.isCurrent ? '· Sesión actual' : ''}
                              {s.isSuspicious ? ' · Acceso inusual detectado' : ''}
                            </div>
                            <div className="text-slate-400 font-mono text-[11px]">
                              IP: {s.ipAddress} · Última actividad: {new Date(s.lastActiveAt).toLocaleString('es-ES')}
                            </div>
                          </div>
                        </div>
                        {!s.isCurrent && (
                          <button type="button" onClick={() => revokeSession(s.id)} className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'privacy' && (
              <div className="space-y-4 max-w-xl text-xs">
                {(
                  [
                    ['whoCanMessage', 'Quién puede enviarme mensajes privados'],
                    ['whoCanAddFriend', 'Quién puede enviarme solicitudes de amistad'],
                    ['whoCanViewProfile', 'Quién puede consultar mi perfil completo'],
                    ['whoCanViewStatus', 'Quién puede ver mi estado y conexión'],
                    ['whoCanViewActivity', 'Quién puede ver mi actividad en tiempo real'],
                  ] as Array<[keyof PrivacySettings, string]>
                ).map(([key, label]) => (
                  <div key={key} className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="font-medium">{label}</span>
                    <select
                      value={privacy[key] as PrivacyAudience}
                      onChange={(e) => setPrivacy((p) => ({ ...p, [key]: e.target.value as PrivacyAudience }))}
                      className="px-3 py-1.5 rounded-lg border border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="everyone">Cualquier usuario</option>
                      <option value="friends">Solo amigos</option>
                      <option value="nobody">Nadie</option>
                    </select>
                  </div>
                ))}

                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="font-medium">Nivel de filtro contra spam</span>
                  <select
                    value={privacy.spamFilterLevel}
                    onChange={(e) => setPrivacy((p) => ({ ...p, spamFilterLevel: e.target.value as PrivacySettings['spamFilterLevel'] }))}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="off">Desactivado</option>
                    <option value="standard">Estándar</option>
                    <option value="strict">Estricto</option>
                  </select>
                </div>

                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Confirmaciones de lectura</span>
                  <input type="checkbox" checked={privacy.readReceipts} onChange={(e) => setPrivacy((p) => ({ ...p, readReceipts: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Mostrar indicador de escritura</span>
                  <input type="checkbox" checked={privacy.typingIndicators} onChange={(e) => setPrivacy((p) => ({ ...p, typingIndicators: e.target.checked }))} />
                </label>

                <button type="button" disabled={saving} onClick={() => savePatch({ privacy })} className="px-4 py-2 rounded-lg bg-emerald-600 text-white">
                  Guardar privacidad
                </button>
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-6 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Modo de interfaz</label>
                    <select
                      value={appearance.themeMode}
                      onChange={(e) => setAppearance((a) => ({ ...a, themeMode: e.target.value as AppearanceSettings['themeMode'] }))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="dark">Modo oscuro</option>
                      <option value="light">Modo claro</option>
                      <option value="custom">Tema personalizado</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Color principal</label>
                    <input type="color" value={appearance.primaryColor} onChange={(e) => setAppearance((a) => ({ ...a, primaryColor: e.target.value }))} className="w-full h-9 rounded cursor-pointer" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Color secundario</label>
                    <input type="color" value={appearance.secondaryColor} onChange={(e) => setAppearance((a) => ({ ...a, secondaryColor: e.target.value }))} className="w-full h-9 rounded cursor-pointer" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium mb-1">Tamaño de texto ({appearance.fontSizePx}px)</label>
                    <input type="range" min={13} max={18} value={appearance.fontSizePx} onChange={(e) => setAppearance((a) => ({ ...a, fontSizePx: Number(e.target.value) }))} className="w-full" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Opacidad de paneles ({appearance.surfaceTransparency}%)</label>
                    <input type="range" min={75} max={100} value={appearance.surfaceTransparency} onChange={(e) => setAppearance((a) => ({ ...a, surfaceTransparency: Number(e.target.value) }))} className="w-full" />
                  </div>
                </div>

                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={appearance.animationsEnabled} onChange={(e) => setAppearance((a) => ({ ...a, animationsEnabled: e.target.checked }))} />
                    <span>Animaciones suaves</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={appearance.compactMode} onChange={(e) => setAppearance((a) => ({ ...a, compactMode: e.target.checked }))} />
                    <span>Modo compacto</span>
                  </label>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="font-semibold">Ordenar y mostrar secciones de la barra lateral</div>
                  {appearance.sidebarOrder.map((sec, idx) => (
                    <div key={sec} className="flex items-center justify-between py-1">
                      <span className="capitalize">{sec}</span>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => moveSidebarItem(idx, -1)} className="px-2 py-0.5 rounded border border-slate-700">Subir</button>
                        <button type="button" onClick={() => moveSidebarItem(idx, 1)} className="px-2 py-0.5 rounded border border-slate-700">Bajar</button>
                        <button type="button" onClick={() => toggleHiddenSection(sec)} className="px-2 py-0.5 rounded border border-slate-700">
                          {appearance.hiddenSections.includes(sec) ? 'Mostrar' : 'Ocultar'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button type="button" disabled={saving} onClick={() => savePatch({ appearance })} className="px-4 py-2 rounded-lg bg-emerald-600 text-white">
                  Aplicar apariencia
                </button>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="font-semibold text-sm">Temas descargables</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {themes.map((t) => (
                      <div key={t.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold">{t.name}</div>
                          <div className="text-slate-400">{t.description}</div>
                          <div className="text-[11px] text-slate-500 mt-1">Por {t.author} · {t.downloads} descargas</div>
                        </div>
                        <button type="button" onClick={() => applyThemePreset(t.id)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-emerald-600 shrink-0 flex items-center gap-1">
                          <Download className="w-3.5 h-3.5" /> Instalar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'notifications' && (
              <div className="space-y-4 max-w-xl text-xs">
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Notificaciones emergentes en escritorio (incluso minimizado)</span>
                  <input type="checkbox" checked={notifications.desktopPopups} onChange={(e) => setNotifications((n) => ({ ...n, desktopPopups: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Sonidos de notificación</span>
                  <input type="checkbox" checked={notifications.soundEnabled} onChange={(e) => setNotifications((n) => ({ ...n, soundEnabled: e.target.checked }))} />
                </label>
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Tono de alerta</span>
                  <select value={notifications.soundPreset} onChange={(e) => setNotifications((n) => ({ ...n, soundPreset: e.target.value as NotificationSettings['soundPreset'] }))} className="px-3 py-1.5 rounded-lg border border-slate-700 bg-white dark:bg-slate-900">
                    <option value="subtle">Sutil</option>
                    <option value="chime">Campana limpia</option>
                    <option value="crisp">Tono corto</option>
                    <option value="silent">Silencio</option>
                  </select>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <label className="flex items-center justify-between">
                    <span className="font-semibold">Horario de silencio programado</span>
                    <input type="checkbox" checked={notifications.quietHoursEnabled} onChange={(e) => setNotifications((n) => ({ ...n, quietHoursEnabled: e.target.checked }))} />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block mb-1">Inicio</label>
                      <input type="time" value={notifications.quietHoursStart} onChange={(e) => setNotifications((n) => ({ ...n, quietHoursStart: e.target.value }))} className="w-full px-3 py-1.5 rounded border border-slate-700 bg-transparent" />
                    </div>
                    <div>
                      <label className="block mb-1">Fin</label>
                      <input type="time" value={notifications.quietHoursEnd} onChange={(e) => setNotifications((n) => ({ ...n, quietHoursEnd: e.target.value }))} className="w-full px-3 py-1.5 rounded border border-slate-700 bg-transparent" />
                    </div>
                  </div>
                </div>
                <button type="button" onClick={() => savePatch({ notifications })} className="px-4 py-2 rounded-lg bg-emerald-600 text-white">
                  Guardar notificaciones
                </button>
              </div>
            )}

            {tab === 'desktop' && (
              <div className="space-y-4 max-w-xl text-xs">
                {metrics && (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-emerald-500" />
                      <span>Entorno: <strong>{metrics.platform}</strong></span>
                    </div>
                    <span className="font-mono">Memoria RSS: {metrics.rssMb} MB</span>
                  </div>
                )}

                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Minimizar a la bandeja del sistema al cerrar ventana</span>
                  <input type="checkbox" checked={desktop.minimizeToTray} onChange={(e) => setDesktop((d) => ({ ...d, minimizeToTray: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Iniciar automáticamente con Windows 10/11</span>
                  <input type="checkbox" checked={desktop.autoStartWindows} onChange={(e) => setDesktop((d) => ({ ...d, autoStartWindows: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Mantener conexiones en segundo plano</span>
                  <input type="checkbox" checked={desktop.backgroundConnections} onChange={(e) => setDesktop((d) => ({ ...d, backgroundConnections: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span>Modo de bajos recursos (reduce consumo de GPU/CPU)</span>
                  <input type="checkbox" checked={desktop.lowResourceMode} onChange={(e) => setDesktop((d) => ({ ...d, lowResourceMode: e.target.checked }))} />
                </label>
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex justify-between">
                    <span>Límite sugerido de RAM</span>
                    <span className="font-mono">{desktop.ramLimitMb} MB</span>
                  </div>
                  <input type="range" min={256} max={2048} step={128} value={desktop.ramLimitMb} onChange={(e) => setDesktop((d) => ({ ...d, ramLimitMb: Number(e.target.value) }))} className="w-full" />
                </div>

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="font-semibold">Atajos de teclado</div>
                  <div className="flex justify-between"><span>Buscador global</span><span className="font-mono">{desktop.shortcuts.quickSearch}</span></div>
                  <div className="flex justify-between"><span>Silenciar micrófono</span><span className="font-mono">{desktop.shortcuts.toggleMute}</span></div>
                  <div className="flex justify-between"><span>Enfocar mensaje</span><span className="font-mono">{desktop.shortcuts.focusComposer}</span></div>
                </div>

                <button type="button" onClick={() => savePatch({ desktop })} className="px-4 py-2 rounded-lg bg-emerald-600 text-white">
                  Guardar configuración de escritorio
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
