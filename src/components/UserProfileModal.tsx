import { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Flag,
  MessageSquare,
  Phone,
  QrCode,
  ShieldAlert,
  Share2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { PublicUserSummary, Server } from '../shared/types';
import { AvatarView } from './AvatarView';

interface UserProfileModalProps {
  targetUserId: string;
  currentUserId: string;
  myServers: Server[];
  onClose: () => void;
  onStartDm: (userId: string) => void;
  onStartCall: (userId: string, callType: 'voice' | 'video') => void;
  onFriendChanged: () => void;
}

export function UserProfileModal({
  targetUserId,
  currentUserId,
  myServers,
  onClose,
  onStartDm,
  onStartCall,
  onFriendChanged,
}: UserProfileModalProps) {
  const [profile, setProfile] = useState<PublicUserSummary | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [showInviteMenu, setShowInviteMenu] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('Comportamiento inapropiado');
  const [reportDetails, setReportDetails] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ profile: PublicUserSummary; shareUrl: string; qrDataUrl: string }>(`/api/users/${targetUserId}`)
      .then((res) => {
        setProfile(res.profile);
        setShareUrl(res.shareUrl);
        setQrDataUrl(res.qrDataUrl);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo cargar el perfil.'));
  }, [targetUserId]);

  async function handleAddFriend() {
    setError('');
    try {
      await apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setFeedback('Solicitud de amistad enviada.');
      onFriendChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al enviar solicitud.');
    }
  }

  async function handleBlock() {
    try {
      await apiFetch(`/api/friends/block/${targetUserId}`, { method: 'POST' });
      setFeedback('Usuario bloqueado.');
      onFriendChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo bloquear.');
    }
  }

  async function handleInviteToServer(serverId: string) {
    try {
      await apiFetch(`/api/servers/${serverId}/invites`, {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setFeedback('Invitación enviada a su centro de notificaciones.');
      setShowInviteMenu(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo invitar.');
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'user',
          targetId: targetUserId,
          reason: reportReason,
          details: reportDetails,
        }),
      });
      setShowReport(false);
      setFeedback('Reporte enviado al equipo de moderación.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el reporte.');
    }
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setFeedback('Enlace de perfil copiado al portapapeles.');
    } catch {
      setFeedback(shareUrl);
    }
  }

  if (!profile && !error) {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
        <div className="p-6 rounded-2xl bg-white dark:bg-[#111722] border border-slate-800 text-sm">Cargando perfil...</div>
      </div>
    );
  }

  const isSelf = profile?.id === currentUserId;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 shadow-2xl">
        {profile && (
          <>
            <div
              className="h-36 relative overflow-hidden"
              style={
                profile.profileTheme.backgroundStyle === 'gradient'
                  ? { backgroundImage: `linear-gradient(135deg, ${profile.profileTheme.primaryColor}, ${profile.profileTheme.secondaryColor})` }
                  : { backgroundColor: profile.profileTheme.primaryColor }
              }
            >
              {profile.profileTheme.backgroundStyle === 'image' && profile.bannerUrl && (
                <img src={profile.bannerUrl} alt="Banner" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              )}
              <button
                type="button"
                aria-label="Cerrar perfil"
                onClick={onClose}
                className="absolute top-3 right-3 p-2 rounded-lg bg-black/50 text-white hover:bg-black/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pb-6">
              <div className="-mt-12 mb-4 flex flex-wrap items-end justify-between gap-4">
                <AvatarView
                  src={profile.avatarUrl}
                  name={profile.displayName}
                  size="xl"
                  presence={profile.presence}
                  frameStyle={profile.profileTheme.frameStyle}
                  primaryColor={profile.profileTheme.primaryColor}
                />

                {!isSelf && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddFriend}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Agregar amigo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartDm(profile.id);
                        onClose();
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Mensaje</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Llamada de voz"
                      onClick={() => {
                        onStartCall(profile.id, 'voice');
                        onClose();
                      }}
                      className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Videollamada"
                      onClick={() => {
                        onStartCall(profile.id, 'video');
                        onClose();
                      }}
                      className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Video className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {feedback && (
                <div className="mb-3 p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  <span>{feedback}</span>
                </div>
              )}
              {error && (
                <div className="mb-3 p-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-500">{error}</div>
              )}

              <div className="mb-4">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-xl font-bold">{profile.displayName}</h2>
                  {profile.isVerified && (
                    <span className="text-xs font-medium text-emerald-500">· Verificado</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>@{profile.username}</span>
                  <span>·</span>
                  <span className="font-mono">{profile.permanentUid}</span>
                  {profile.pronouns && (
                    <>
                      <span>·</span>
                      <span>{profile.pronouns}</span>
                    </>
                  )}
                  {profile.fullName && (
                    <>
                      <span>·</span>
                      <span>{profile.fullName}</span>
                    </>
                  )}
                </div>
              </div>

              {(profile.customStatusEmoji || profile.customStatusText) && (
                <p className="text-xs text-slate-700 dark:text-slate-300 mb-3">
                  {profile.customStatusEmoji} {profile.customStatusText}
                </p>
              )}

              {profile.activity && profile.activity.type !== 'none' && profile.activity.name && (
                <div className="mb-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs">
                  <span className="font-semibold">Actividad:</span> {profile.activity.name}
                  {profile.activity.details ? ` — ${profile.activity.details}` : ''}
                </div>
              )}

              {profile.description && <p className="text-sm font-medium mb-2">{profile.description}</p>}
              {profile.bio && <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line mb-4">{profile.bio}</p>}

              {profile.badges.length > 0 && (
                <div className="mb-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-semibold mb-2">Insignias y logros</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {profile.badges.map((b) => (
                      <div key={b.id} className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                        <div className="font-medium" style={{ color: b.color }}>{b.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.description}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400 mb-4">
                {(profile.city || profile.country) && (
                  <div>Ubicación: {[profile.city, profile.country].filter(Boolean).join(', ')}</div>
                )}
                {profile.languages && profile.languages.length > 0 && <div>Idiomas: {profile.languages.join(', ')}</div>}
                {profile.website && (
                  <a href={profile.website} target="_blank" rel="noreferrer" className="text-emerald-500 hover:underline truncate">
                    Web: {profile.website}
                  </a>
                )}
                <div>Cuenta creada: {new Date(profile.createdAt).toLocaleDateString('es-ES')}</div>
                {profile.socialLinks?.map((s, i) => (
                  <a key={i} href={s.url} target="_blank" rel="noreferrer" className="text-sky-500 hover:underline truncate">
                    {s.platform}: {s.url}
                  </a>
                ))}
                {profile.customFields?.map((cf, i) => (
                  <div key={i}>
                    <span className="font-medium">{cf.key}:</span> {cf.value}
                  </div>
                ))}
              </div>

              {/* Sharing, Invite & Safety actions */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={copyShareLink}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar enlace</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Código QR</span>
                </button>
                {!isSelf && myServers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowInviteMenu((v) => !v)}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Invitar a comunidad</span>
                  </button>
                )}
                {!isSelf && (
                  <>
                    <button
                      type="button"
                      onClick={handleBlock}
                      className="px-3 py-1.5 text-xs rounded-lg border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Bloquear</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowReport((v) => !v)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-amber-500/40 text-amber-500 hover:bg-amber-500/10 flex items-center gap-1.5"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Reportar</span>
                    </button>
                  </>
                )}
              </div>

              {showQr && qrDataUrl && (
                <div className="mt-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center gap-4">
                  <img src={qrDataUrl} alt="Código QR de perfil" className="w-28 h-28 rounded-lg bg-white p-1" />
                  <div className="text-xs space-y-1">
                    <div className="font-semibold">Compartir perfil mediante QR</div>
                    <p className="text-slate-500 dark:text-slate-400">Escanea para abrir el perfil público de @{profile.username}.</p>
                    <div className="font-mono text-[11px] break-all text-slate-500">{shareUrl}</div>
                  </div>
                </div>
              )}

              {showInviteMenu && (
                <div className="mt-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-semibold">Selecciona una comunidad:</div>
                  <div className="flex flex-wrap gap-2">
                    {myServers.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleInviteToServer(s.id)}
                        className="px-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white"
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {showReport && (
                <form onSubmit={handleSubmitReport} className="mt-4 p-4 rounded-xl border border-amber-500/40 space-y-3">
                  <div className="text-xs font-semibold flex items-center gap-1.5 text-amber-500">
                    <ShieldAlert className="w-4 h-4" /> Reportar usuario
                  </div>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option>Comportamiento inapropiado</option>
                    <option>Spam o enlaces maliciosos</option>
                    <option>Suplantación de identidad</option>
                    <option>Acoso o abuso</option>
                  </select>
                  <textarea
                    rows={2}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Detalles adicionales del incidente..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button type="submit" className="px-4 py-1.5 text-xs rounded-lg bg-amber-600 text-white hover:bg-amber-500">
                    Enviar reporte
                  </button>
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
