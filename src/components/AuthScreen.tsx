import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Mail, Phone, ShieldCheck, UserPlus } from 'lucide-react';
import { apiFetch, setAuthToken } from '../utils/api';
import type { UserProfile } from '../shared/types';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

type AuthMode = 'login' | 'register' | 'recover';
type RegisterMethod = 'email' | 'phone' | 'google';

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [regMethod, setRegMethod] = useState<RegisterMethod>('email');
  const [hasUsers, setHasUsers] = useState<boolean | null>(null);

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);

  // Register fields
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [fullName, setFullName] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Recovery fields
  const [recTarget, setRecTarget] = useState('');
  const [recCode, setRecCode] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recStep, setRecStep] = useState<'request' | 'reset'>('request');
  const [recInfo, setRecInfo] = useState('');

  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ hasUsers: boolean }>('/api/auth/bootstrap-status')
      .then((res) => {
        setHasUsers(res.hasUsers);
        if (!res.hasUsers) setMode('register');
      })
      .catch(() => setHasUsers(true));
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token?: string; user?: UserProfile; requires2FA?: boolean }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password, totpCode: requires2FA ? totpCode : undefined }),
      });
      if (res.requires2FA) {
        setRequires2FA(true);
        setLoading(false);
        return;
      }
      if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          method: regMethod,
          email: regMethod === 'email' ? email : undefined,
          phone: regMethod === 'phone' ? phone : undefined,
          googleEmail: regMethod === 'google' ? googleEmail : undefined,
          username,
          displayName,
          fullName,
          password: regPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar el registro.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestRecovery(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setRecInfo('');
    setLoading(true);
    try {
      const res = await apiFetch<{ previewCode?: string }>('/api/auth/request-code', {
        method: 'POST',
        body: JSON.stringify({ target: recTarget, purpose: 'password_reset' }),
      });
      setRecStep('reset');
      setRecInfo(
        res.previewCode
          ? `Código de verificación generado (modo local): ${res.previewCode}`
          : 'Código enviado. Revisa tu bandeja o notificaciones.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al solicitar recuperación.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ target: recTarget, code: recCode, newPassword: recNewPassword }),
      });
      setMode('login');
      setRecStep('request');
      setRecInfo('');
      setIdentifier(recTarget);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo restablecer la contraseña.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-slate-100 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-[#111722] shadow-2xl">
        {/* Left editorial identity panel */}
        <div className="lg:col-span-5 relative flex flex-col justify-between p-8 bg-slate-900 text-white overflow-hidden">
          <img
            src="/src/assets/images/banner_workspace_default_1796740172097.jpg"
            alt="Nexo Escritorio"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-8">
              <img
                src="/src/assets/images/nexo_brand_mark_1796740171114.jpg"
                alt="Nexo"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-cover border border-white/15"
              />
              <span className="font-display text-2xl font-bold tracking-tight">Nexo</span>
            </div>
            <h1 className="font-display text-3xl font-bold leading-tight mb-4 [text-wrap:balance]">
              Comunicación directa, comunidades y perfiles en un solo escritorio.
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Mensajería privada cifrada de extremo a extremo, servidores con roles y canales especializados, llamadas de voz, video y pantalla compartida para Windows 10 y Windows 11.
            </p>
          </div>

          <div className="relative z-10 mt-10 pt-6 border-t border-white/15 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Cifrado E2EE local, 2FA TOTP y gestión remota de dispositivos</span>
            </div>
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Identificador permanente único y privacidad por campo</span>
            </div>
          </div>
        </div>

        {/* Right authentication forms */}
        <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
          {hasUsers === false && (
            <div className="mb-5 p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-200">
              Primer inicio del sistema: la primera cuenta registrada recibirá el rol de administración inicial para configurar Nexo.
            </div>
          )}

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/70 rounded-lg mb-6 w-fit">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Crear cuenta
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('recover');
                setError('');
              }}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'recover'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Recuperar acceso
            </button>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
          {recInfo && (
            <div className="mb-4 p-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
              {recInfo}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold mb-1">Bienvenido de nuevo</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Accede con tu nombre de usuario, correo electrónico o número telefónico.
                </p>
              </div>

              <div>
                <label htmlFor="login-identifier" className="block text-xs font-medium mb-1.5 text-slate-700 dark:text-slate-300">
                  Usuario, correo o teléfono
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ejemplo@correo.com o @usuario"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium mb-1.5 text-slate-700 dark:text-slate-300">
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tu contraseña segura"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {requires2FA && (
                <div>
                  <label htmlFor="login-2fa" className="block text-xs font-medium mb-1.5 text-emerald-600 dark:text-emerald-400">
                    Código de verificación en dos pasos (6 dígitos)
                  </label>
                  <input
                    id="login-2fa"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-lg border border-emerald-500 bg-white dark:bg-slate-900/70 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Verificando...' : 'Entrar a Nexo'}</span>
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold mb-1">Crear cuenta nueva</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Elige tu método de registro y define un nombre de usuario único.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setRegMethod('email')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    regMethod === 'email'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Correo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRegMethod('phone')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    regMethod === 'phone'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Teléfono</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRegMethod('google')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    regMethod === 'google'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <span>Google</span>
                </button>
              </div>

              {regMethod === 'email' && (
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium mb-1">Correo electrónico</label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@dominio.com"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                  />
                </div>
              )}

              {regMethod === 'phone' && (
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-medium mb-1">Número telefónico (con código de país)</label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+525512345678"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                  />
                </div>
              )}

              {regMethod === 'google' && (
                <div>
                  <label htmlFor="reg-google" className="block text-xs font-medium mb-1">Cuenta de Google</label>
                  <input
                    id="reg-google"
                    type="email"
                    required
                    value={googleEmail}
                    onChange={(e) => setGoogleEmail(e.target.value)}
                    placeholder="usuario@gmail.com"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-username" className="block text-xs font-medium mb-1">Nombre de usuario único</label>
                  <input
                    id="reg-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="carlos_dev"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                  />
                </div>
                <div>
                  <label htmlFor="reg-display" className="block text-xs font-medium mb-1">Nombre visible</label>
                  <input
                    id="reg-display"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Carlos Mendoza"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-fullname" className="block text-xs font-medium mb-1">Nombre completo (opcional)</label>
                <input
                  id="reg-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Carlos Mendoza Ruiz"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium mb-1">
                  Contraseña segura (mín. 8 caracteres, mayúscula, minúscula y número)
                </label>
                <input
                  id="reg-password"
                  type={showPass ? 'text' : 'password'}
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>{loading ? 'Creando cuenta...' : 'Registrar cuenta'}</span>
              </button>
            </form>
          )}

          {mode === 'recover' && (
            <form onSubmit={recStep === 'request' ? handleRequestRecovery : handleResetPassword} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold mb-1">Recuperación de contraseña</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Genera un código de seguridad para restablecer el acceso y cerrar sesiones anteriores.
                </p>
              </div>
              <div>
                <label htmlFor="rec-target" className="block text-xs font-medium mb-1">Usuario, correo o teléfono</label>
                <input
                  id="rec-target"
                  type="text"
                  required
                  value={recTarget}
                  onChange={(e) => setRecTarget(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                />
              </div>
              {recStep === 'reset' && (
                <>
                  <div>
                    <label htmlFor="rec-code" className="block text-xs font-medium mb-1">Código de 6 dígitos</label>
                    <input
                      id="rec-code"
                      type="text"
                      required
                      value={recCode}
                      onChange={(e) => setRecCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3.5 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                    />
                  </div>
                  <div>
                    <label htmlFor="rec-new-pass" className="block text-xs font-medium mb-1">Nueva contraseña segura</label>
                    <input
                      id="rec-new-pass"
                      type="password"
                      required
                      value={recNewPassword}
                      onChange={(e) => setRecNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70"
                    />
                  </div>
                </>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
              >
                {recStep === 'request' ? 'Solicitar código de recuperación' : 'Actualizar contraseña'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
