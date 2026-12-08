import { useRef, useState } from 'react';
import { Check, Crop, Eye, Globe, Lock, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, uploadMediaFile } from '../utils/api';
import type { CustomProfileField, ProfileTheme, SocialLink, UserProfile } from '../shared/types';
import { AvatarView } from './AvatarView';

interface ProfileEditorModalProps {
  user: UserProfile;
  onClose: () => void;
  onSaved: (updated: UserProfile) => void;
}

export function ProfileEditorModal({ user, onClose, onSaved }: ProfileEditorModalProps) {
  const [tab, setTab] = useState<'identity' | 'visual' | 'links' | 'privacy'>('identity');

  const [fullName, setFullName] = useState(user.fullName);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [description, setDescription] = useState(user.description);
  const [bio, setBio] = useState(user.bio);
  const [customStatusText, setCustomStatusText] = useState(user.customStatusText);
  const [customStatusEmoji, setCustomStatusEmoji] = useState(user.customStatusEmoji);
  const [birthDate, setBirthDate] = useState(user.birthDate || '');
  const [country, setCountry] = useState(user.country);
  const [city, setCity] = useState(user.city);
  const [languagesText, setLanguagesText] = useState(user.languages.join(', '));
  const [pronouns, setPronouns] = useState(user.pronouns);
  const [website, setWebsite] = useState(user.website);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [bannerUrl, setBannerUrl] = useState(user.bannerUrl);
  const [socialLinks, setSocialLinks] = useState<SocialLink[]>(user.socialLinks);
  const [customFields, setCustomFields] = useState<CustomProfileField[]>(user.customFields);
  const [profileTheme, setProfileTheme] = useState<ProfileTheme>(user.profileTheme);
  const [fieldVis, setFieldVis] = useState(user.privacy.fieldVisibility);

  // Interactive Canvas Image Cropper state
  const [cropTarget, setCropTarget] = useState<'avatar' | 'banner' | null>(null);
  const [cropSourceUrl, setCropSourceUrl] = useState('');
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffsetX, setCropOffsetX] = useState(0);
  const [cropOffsetY, setCropOffsetY] = useState(0);
  const cropImgRef = useRef<HTMLImageElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function handleSelectLocalImage(target: 'avatar' | 'banner', file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCropTarget(target);
      setCropSourceUrl(String(reader.result || ''));
      setCropZoom(1);
      setCropOffsetX(0);
      setCropOffsetY(0);
    };
    reader.readAsDataURL(file);
  }

  async function applyCropAndUpload() {
    if (!cropTarget || !cropImgRef.current) return;
    setSaving(true);
    setError('');
    try {
      const img = cropImgRef.current;
      const canvas = document.createElement('canvas');
      const w = cropTarget === 'avatar' ? 400 : 1200;
      const h = cropTarget === 'avatar' ? 400 : 420;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo inicializar el lienzo de recorte.');

      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * cropZoom;
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const dx = (w - drawW) / 2 + cropOffsetX;
      const dy = (h - drawH) / 2 + cropOffsetY;
      ctx.drawImage(img, dx, dy, drawW, drawH);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png', 0.92));
      if (!blob) throw new Error('Error al generar la imagen recortada.');

      const uploaded = await uploadMediaFile(blob, `${cropTarget}-${Date.now()}.png`, 'profile', user.id);
      if (cropTarget === 'avatar') setAvatarUrl(uploaded.url);
      else setBannerUrl(uploaded.url);
      setCropTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir la imagen.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError('');
    try {
      const languages = languagesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<{ user: UserProfile }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          displayName,
          username,
          description,
          bio,
          customStatusText,
          customStatusEmoji,
          birthDate: birthDate || null,
          country,
          city,
          languages,
          pronouns,
          website,
          avatarUrl,
          bannerUrl,
          socialLinks,
          customFields,
          profileTheme,
          privacy: {
            ...user.privacy,
            fieldVisibility: fieldVis,
          },
        }),
      });
      onSaved(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil.');
    } finally {
      setSaving(false);
    }
  }

  const previewHeaderStyle: React.CSSProperties =
    profileTheme.backgroundStyle === 'solid'
      ? { backgroundColor: profileTheme.primaryColor }
      : profileTheme.backgroundStyle === 'gradient'
      ? { backgroundImage: `linear-gradient(135deg, ${profileTheme.primaryColor}, ${profileTheme.secondaryColor})` }
      : profileTheme.backgroundStyle === 'mesh'
      ? {
          backgroundImage: `radial-gradient(circle at 20% 30%, ${profileTheme.primaryColor}, transparent 60%), radial-gradient(circle at 80% 70%, ${profileTheme.secondaryColor}, #0f172a 70%)`,
        }
      : {};

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-6xl max-h-[90vh] bg-white dark:bg-[#111722] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold">Editor de Perfil Personal</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identificador permanente: <span className="font-mono">{user.permanentUid}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-6 mt-4 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Body: Left Editor + Right Live Preview */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 overflow-y-auto p-6 border-r border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/70 rounded-lg w-fit">
              {(
                [
                  ['identity', 'Datos e Identidad'],
                  ['visual', 'Imágenes y Estilo'],
                  ['links', 'Redes y Campos'],
                  ['privacy', 'Visibilidad'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    tab === id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {cropTarget && (
              <div className="p-4 rounded-xl border border-emerald-500/40 bg-slate-50 dark:bg-slate-900/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Crop className="w-4 h-4 text-emerald-500" />
                    Ajustar y recortar {cropTarget === 'avatar' ? 'foto de perfil' : 'portada'}
                  </span>
                  <button type="button" onClick={() => setCropTarget(null)} className="text-slate-400 hover:text-slate-200">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="relative overflow-hidden rounded-lg bg-black/50 flex items-center justify-center max-h-56">
                  <img
                    ref={cropImgRef}
                    src={cropSourceUrl}
                    alt="Recorte"
                    style={{
                      transform: `translate(${cropOffsetX}px, ${cropOffsetY}px) scale(${cropZoom})`,
                    }}
                    className="max-h-52 object-contain transition-transform"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <label className="block">
                    Zoom ({cropZoom.toFixed(1)}x)
                    <input type="range" min="1" max="3" step="0.1" value={cropZoom} onChange={(e) => setCropZoom(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="block">
                    Posición X
                    <input type="range" min="-150" max="150" value={cropOffsetX} onChange={(e) => setCropOffsetX(Number(e.target.value))} className="w-full" />
                  </label>
                  <label className="block">
                    Posición Y
                    <input type="range" min="-150" max="150" value={cropOffsetY} onChange={(e) => setCropOffsetY(Number(e.target.value))} className="w-full" />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={applyCropAndUpload}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
                >
                  Recortar y subir imagen
                </button>
              </div>
            )}

            {tab === 'identity' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Nombre visible</label>
                    <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Nombre de usuario (@)</label>
                    <input value={username} onChange={(e) => setUsername(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Nombre completo</label>
                    <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Pronombres (opcional)</label>
                    <input value={pronouns} onChange={(e) => setPronouns(e.target.value)} placeholder="él / ella / elle" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Descripción corta</label>
                  <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ingeniero de sistemas · Creador en Nexo" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Biografía completa</label>
                  <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                </div>

                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Emoji estado</label>
                    <input value={customStatusEmoji} onChange={(e) => setCustomStatusEmoji(e.target.value)} placeholder="🎧" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                  <div className="col-span-3">
                    <label className="block text-xs font-medium mb-1">Estado personalizado</label>
                    <input value={customStatusText} onChange={(e) => setCustomStatusText(e.target.value)} placeholder="Disponible para colaborar" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">País</label>
                    <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="México" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Ciudad (opcional)</label>
                    <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Monterrey" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Fecha nacimiento</label>
                    <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Idiomas (separados por coma)</label>
                    <input value={languagesText} onChange={(e) => setLanguagesText(e.target.value)} placeholder="Español, Inglés" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Página web</label>
                    <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://tusitio.com" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70" />
                  </div>
                </div>
              </div>
            )}

            {tab === 'visual' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="text-xs font-semibold">Foto de perfil</div>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Subir y recortar desde PC</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleSelectLocalImage('avatar', e.target.files?.[0])} />
                    </label>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="text-xs font-semibold">Banner o portada</div>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Subir y ajustar portada</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleSelectLocalImage('banner', e.target.files?.[0])} />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Color principal del perfil</label>
                    <input
                      type="color"
                      value={profileTheme.primaryColor}
                      onChange={(e) => setProfileTheme((p) => ({ ...p, primaryColor: e.target.value }))}
                      className="w-full h-10 rounded-lg cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Color secundario</label>
                    <input
                      type="color"
                      value={profileTheme.secondaryColor}
                      onChange={(e) => setProfileTheme((p) => ({ ...p, secondaryColor: e.target.value }))}
                      className="w-full h-10 rounded-lg cursor-pointer"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Fondo de portada</label>
                    <select
                      value={profileTheme.backgroundStyle}
                      onChange={(e) => setProfileTheme((p) => ({ ...p, backgroundStyle: e.target.value as ProfileTheme['backgroundStyle'] }))}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="image">Imagen personalizada</option>
                      <option value="gradient">Degradado dual</option>
                      <option value="mesh">Malla atmosférica</option>
                      <option value="solid">Color sólido</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Marco de avatar</label>
                    <select
                      value={profileTheme.frameStyle}
                      onChange={(e) => setProfileTheme((p) => ({ ...p, frameStyle: e.target.value as ProfileTheme['frameStyle'] }))}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="none">Sin marco</option>
                      <option value="minimal">Minimalista</option>
                      <option value="emerald">Esmeralda</option>
                      <option value="gold">Dorado</option>
                      <option value="obsidian">Obsidiana</option>
                      <option value="double">Doble acento</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Decoración</label>
                    <select
                      value={profileTheme.decoration}
                      onChange={(e) => setProfileTheme((p) => ({ ...p, decoration: e.target.value as ProfileTheme['decoration'] }))}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="none">Ninguna</option>
                      <option value="geometric">Líneas geométricas</option>
                      <option value="corner-accent">Acento de esquina</option>
                      <option value="verified-ring">Anillo limpio</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {tab === 'links' && (
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold">Enlaces a redes sociales</h3>
                    <button
                      type="button"
                      onClick={() => setSocialLinks((prev) => [...prev, { platform: 'GitHub', url: 'https://github.com/' }])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar enlace
                    </button>
                  </div>
                  {socialLinks.map((link, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        value={link.platform}
                        onChange={(e) => setSocialLinks((prev) => prev.map((l, i) => (i === idx ? { ...l, platform: e.target.value } : l)))}
                        placeholder="Red (GitHub, X, YouTube)"
                        className="col-span-4 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <input
                        value={link.url}
                        onChange={(e) => setSocialLinks((prev) => prev.map((l, i) => (i === idx ? { ...l, url: e.target.value } : l)))}
                        placeholder="https://..."
                        className="col-span-7 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        aria-label="Eliminar enlace"
                        onClick={() => setSocialLinks((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 p-1.5 text-rose-500 hover:bg-rose-500/10 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold">Información adicional personalizada</h3>
                    <button
                      type="button"
                      onClick={() => setCustomFields((prev) => [...prev, { key: 'Especialidad', value: '', isPublic: true }])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar campo
                    </button>
                  </div>
                  {customFields.map((cf, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        value={cf.key}
                        onChange={(e) => setCustomFields((prev) => prev.map((c, i) => (i === idx ? { ...c, key: e.target.value } : c)))}
                        placeholder="Etiqueta"
                        className="col-span-4 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <input
                        value={cf.value}
                        onChange={(e) => setCustomFields((prev) => prev.map((c, i) => (i === idx ? { ...c, value: e.target.value } : c)))}
                        placeholder="Valor"
                        className="col-span-5 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setCustomFields((prev) => prev.map((c, i) => (i === idx ? { ...c, isPublic: !c.isPublic } : c)))}
                        className="col-span-2 px-2 py-1.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 flex items-center justify-center gap-1"
                      >
                        {cf.isPublic ? <Globe className="w-3 h-3 text-emerald-500" /> : <Lock className="w-3 h-3 text-slate-400" />}
                        <span>{cf.isPublic ? 'Público' : 'Privado'}</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Eliminar campo"
                        onClick={() => setCustomFields((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 p-1.5 text-rose-500 hover:bg-rose-500/10 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'privacy' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Decide qué campos de tu perfil son visibles públicamente y cuáles se mantienen privados.
                </p>
                {(
                  [
                    ['fullName', 'Nombre completo'],
                    ['bio', 'Biografía'],
                    ['birthDate', 'Fecha de nacimiento'],
                    ['country', 'País'],
                    ['city', 'Ciudad'],
                    ['languages', 'Idiomas'],
                    ['pronouns', 'Pronombres'],
                    ['website', 'Página web'],
                    ['socialLinks', 'Redes sociales'],
                    ['activity', 'Actividad en tiempo real'],
                  ] as Array<[keyof typeof fieldVis, string]>
                ).map(([k, label]) => (
                  <label
                    key={k}
                    className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50"
                  >
                    <span className="text-xs font-medium">{label}</span>
                    <input
                      type="checkbox"
                      checked={fieldVis[k]}
                      onChange={(e) => setFieldVis((prev) => ({ ...prev, [k]: e.target.checked }))}
                      className="w-4 h-4 accent-emerald-600"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Right Live Profile Preview */}
          <div className="lg:col-span-5 p-6 bg-slate-50 dark:bg-[#0D121B] overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
              <Eye className="w-3.5 h-3.5" />
              <span>Vista previa antes de guardar</span>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] overflow-hidden">
              <div className="h-32 relative overflow-hidden" style={previewHeaderStyle}>
                {profileTheme.backgroundStyle === 'image' && bannerUrl && (
                  <img src={bannerUrl} alt="Banner" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                )}
                {profileTheme.decoration === 'corner-accent' && (
                  <div className="absolute top-3 right-3 w-8 h-8 border-t-2 border-r-2 border-white/70" />
                )}
              </div>

              <div className="px-5 pb-5">
                <div className="-mt-10 mb-3 flex items-end justify-between">
                  <AvatarView
                    src={avatarUrl}
                    name={displayName}
                    size="xl"
                    presence={user.effectivePresence}
                    frameStyle={profileTheme.frameStyle}
                    primaryColor={profileTheme.primaryColor}
                  />
                  <span className="text-xs font-mono text-slate-500">{user.permanentUid}</span>
                </div>

                <h3 className="font-display text-lg font-bold">{displayName || username}</h3>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                  <span>@{username}</span>
                  {pronouns && fieldVis.pronouns && (
                    <>
                      <span>·</span>
                      <span>{pronouns}</span>
                    </>
                  )}
                  {fullName && fieldVis.fullName && (
                    <>
                      <span>·</span>
                      <span>{fullName}</span>
                    </>
                  )}
                </div>

                {(customStatusEmoji || customStatusText) && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 mb-2">
                    {customStatusEmoji} {customStatusText}
                  </p>
                )}

                {description && <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">{description}</p>}
                {bio && fieldVis.bio && <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-pre-line mb-3">{bio}</p>}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {(country || city) && (fieldVis.country || fieldVis.city) && (
                    <div>Ubicación: {[fieldVis.city ? city : '', fieldVis.country ? country : ''].filter(Boolean).join(', ')}</div>
                  )}
                  {languagesText && fieldVis.languages && <div>Idiomas: {languagesText}</div>}
                  {website && fieldVis.website && <div className="truncate text-emerald-600 dark:text-emerald-400">{website}</div>}
                  <div>Miembro desde: {new Date(user.createdAt).toLocaleDateString('es-ES')}</div>
                </div>

                {customFields.filter((c) => c.value).length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
                    {customFields
                      .filter((c) => c.value)
                      .map((cf, i) => (
                        <div key={i} className="flex justify-between text-xs">
                          <span className="text-slate-500">{cf.key}</span>
                          <span className="font-medium">{cf.value}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
