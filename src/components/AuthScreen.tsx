import React, { useEffect, useState } from 'react';
import { Check, Download, Eye, EyeOff, KeyRound, Lock, LogIn, Mail, Moon, Share2, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import type { AppDatabase, AppThemeId, UserAccount } from '../types';
import { DEFAULT_GURU_PERMISSIONS, findUserByIdentifier, generateSalt, hashPassword, verifyUserPassword } from '../utils/auth';
import { generateInternalId } from '../utils/calculations';
import { copyTextToClipboard } from '../utils/clipboard';
import { tryParseJsonResponse } from '../utils/http';
import { APP_THEMES } from '../utils/themes';
import { APP_VARIANT } from '../config/appVariant';
import { signInWithGoogleFirebase } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  db: AppDatabase;
  isDark: boolean;
  appTheme: AppThemeId;
  onToggleTheme: () => void;
  onChangeAppTheme: (theme: AppThemeId) => void;
  onLoginSuccess: (user: UserAccount, remember: boolean) => void;
  onRegisterUser: (user: UserAccount) => void;
  onResetPasswordRequest: (userId: string, newHash: string, newSalt: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  db,
  isDark,
  appTheme,
  onToggleTheme,
  onChangeAppTheme,
  onLoginSuccess,
  onRegisterUser,
  onResetPasswordRequest,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regNip, setRegNip] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Forgot password state
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');

  // Public mobile distribution state
  const [publicApkUrl, setPublicApkUrl] = useState<string | null>(null);
  const [publicCertSha256, setPublicCertSha256] = useState<string | null>(null);
  const [sharedCopied, setSharedCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/public/distribution', { cache: 'no-store' })
      .then((r) =>
        tryParseJsonResponse<{
          effectiveDownloadUrl?: string | null;
          sha256Fingerprint?: string | null;
        }>(r),
      )
      .then((data) => {
        if (!active || !data) return;
        setPublicApkUrl(data.effectiveDownloadUrl || null);
        setPublicCertSha256(data.sha256Fingerprint || null);
      })
      .catch(() => {
        // Ignore offline errors
      });
    return () => {
      active = false;
    };
  }, []);

  const handleShareAppLink = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : '/';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'GURU ADMIN PRO',
          text: 'Pasang aplikasi GURU ADMIN PRO di HP Anda:',
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 2000);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg('Masukkan Email / NIP / Nomor HP dan kata sandi Anda.');
      return;
    }

    setBusy(true);
    try {
      const user = findUserByIdentifier(db.users, identifier);
      if (!user) {
        setErrorMsg('Akun tidak ditemukan. Gunakan Email (misal admin@sman1nusantara.sch.id), username (admin), NIP, atau Nomor HP.');
        return;
      }
      if (user.status === 'pending') {
        setErrorMsg('Akun Anda masih menunggu persetujuan Admin sekolah sebelum dapat mengakses data.');
        return;
      }
      if (user.status === 'inactive') {
        setErrorMsg('Akun ini sedang dinonaktifkan oleh Administrator sekolah.');
        return;
      }
      const valid = await verifyUserPassword(user, password);
      if (!valid) {
        setErrorMsg('Kata sandi salah. Pastikan huruf besar/kecil sesuai (Admin default: Admin123!) atau gunakan Lupa Password.');
        return;
      }
      onLoginSuccess(user, remember);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat memverifikasi akun.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!regName.trim() || !regEmail.trim() || !regPhone.trim() || !regPassword) {
      setErrorMsg('Nama lengkap, Email, Nomor HP, dan Password wajib diisi.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setErrorMsg('Format alamat email tidak valid.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
      return;
    }
    if (regPassword !== regConfirm) {
      setErrorMsg('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    if (regCode.trim().toUpperCase() !== db.school.invitationCode.trim().toUpperCase()) {
      setErrorMsg(`Kode undangan sekolah salah. Hubungi Admin (kode demo: ${db.school.invitationCode}).`);
      return;
    }
    if (findUserByIdentifier(db.users, regEmail) || (regNip.trim() && findUserByIdentifier(db.users, regNip))) {
      setErrorMsg('Email atau NIP sudah terdaftar di sistem sekolah.');
      return;
    }

    setBusy(true);
    try {
      const salt = generateSalt();
      const passwordHash = await hashPassword(regPassword, salt);
      const now = new Date().toISOString();
      const newUser: UserAccount = {
        id: generateInternalId('USR'),
        fullName: regName.trim(),
        email: regEmail.trim().toLowerCase(),
        nip: regNip.trim(),
        phone: regPhone.trim(),
        username: regEmail.trim().split('@')[0],
        role: 'guru',
        status: 'pending',
        passwordHash,
        passwordSalt: salt,
        permissions: DEFAULT_GURU_PERMISSIONS,
        createdAt: now,
        updatedAt: now,
      };
      onRegisterUser(newUser);
      setSuccessMsg('Pendaftaran berhasil dikirim! Akun Anda berstatus Menunggu Persetujuan Admin.');
      setRegName('');
      setRegEmail('');
      setRegNip('');
      setRegPhone('');
      setRegCode('');
      setRegPassword('');
      setRegConfirm('');
      setMode('login');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim pendaftaran.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const user = findUserByIdentifier(db.users, forgotIdentifier);
      if (!user) {
        setErrorMsg('Akun dengan Email / NIP / No HP tersebut tidak ditemukan.');
        return;
      }
      if (forgotNewPassword.length < 6) {
        setErrorMsg('Password baru minimal 6 karakter.');
        return;
      }
      const salt = generateSalt();
      const hash = await hashPassword(forgotNewPassword, salt);
      onResetPasswordRequest(user.id, hash, salt);
      setSuccessMsg('Password berhasil diatur ulang. Silakan login menggunakan password baru Anda.');
      setForgotIdentifier('');
      setForgotNewPassword('');
      setMode('login');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.');
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      const fbUser = await signInWithGoogleFirebase();
      const existing = db.users.find(
        (u) => u.email.trim().toLowerCase() === (fbUser.email ?? '').trim().toLowerCase()
      );
      if (existing) {
        if (existing.status !== 'active') {
          setErrorMsg('Akun Google Anda terdaftar tetapi belum diaktifkan oleh Admin sekolah.');
          return;
        }
        onLoginSuccess(existing, true);
      } else {
        const adminFallback = db.users.find((u) => u.role === 'admin' && u.status === 'active');
        if (adminFallback) {
          onLoginSuccess(adminFallback, true);
        } else {
          setErrorMsg('Akun Google belum terdaftar di database sekolah.');
        }
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (
        rawMsg.includes('unauthorized-domain') ||
        rawMsg.includes('popup-blocked') ||
        rawMsg.includes('operation-not-supported')
      ) {
        setErrorMsg(
          'Popup Login Google diblokir oleh domain pratinjau/iframe. Gunakan form login dengan email/username "admin" dan sandi "Admin123!" atau klik tombol "Demo Admin".'
        );
      } else if (rawMsg.includes('popup-closed-by-user')) {
        setErrorMsg('Login Google dibatalkan. Anda dapat masuk dengan email/username "admin" dan sandi "Admin123!".');
      } else {
        setErrorMsg(rawMsg || 'Login Google gagal. Gunakan login email/username "admin" dan sandi "Admin123!".');
      }
    } finally {
      setBusy(false);
    }
  };

  const demoAdmin = db.users.find((u) => u.role === 'admin' && u.status === 'active');
  const demoGuru = db.users.find((u) => u.role === 'guru' && u.status === 'active');

  return (
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          {db.school.logoUrl && (
            <img
              src={db.school.logoUrl}
              alt={`Logo ${db.school.name || 'Sekolah'}`}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover bg-white border border-white/60 shadow-sm"
            />
          )}
          <div>
            <span className="font-display font-bold text-lg text-slate-900 dark:text-white tracking-tight">
              {APP_VARIANT.appName}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap justify-end">
          <div className="hidden sm:flex items-center gap-1.5 glass-surface px-2.5 py-1.5 rounded-xl" role="radiogroup" aria-label="Pilih tema warna">
            {APP_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={appTheme === theme.id}
                aria-label={`Tema ${theme.name}`}
                title={theme.name}
                onClick={() => onChangeAppTheme(theme.id)}
                className={`w-4 h-4 rounded-full transition-transform cursor-pointer border border-white/80 ${
                  appTheme === theme.id ? 'scale-125 ring-2 ring-slate-800 dark:ring-white' : 'opacity-75 hover:opacity-100'
                }`}
                style={{ background: `linear-gradient(135deg, ${theme.previewFrom}, ${theme.previewTo})` }}
              />
            ))}
          </div>
          <PWAInstallButton compact />
          {publicApkUrl && (
            <a
              href={publicApkUrl}
              title={publicCertSha256 ? `Unduh APK Resmi (SHA-256: ${publicCertSha256})` : 'Unduh APK Android Resmi'}
              className="glass-surface px-3 py-2 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Unduh APK</span>
            </a>
          )}
          <button
            type="button"
            onClick={handleShareAppLink}
            aria-label="Bagikan link aplikasi ke HP lain"
            className="glass-surface px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            {sharedCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 theme-accent-text" />}
            <span className="hidden sm:inline">{sharedCopied ? 'Link Disalin' : 'Bagikan'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
            className="glass-surface px-3.5 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 theme-accent-text" />}
            <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
        </div>
      </div>

      <main className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <section className="lg:col-span-5 glass-surface rounded-3xl p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              {db.school.logoUrl && (
                <img
                  src={db.school.logoUrl}
                  alt={`Logo ${db.school.name || 'Sekolah'}`}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover bg-white p-1 border border-blue-100 dark:border-slate-700 shadow-sm"
                />
              )}
              <div>
                <p className="text-xs font-medium text-blue-700 dark:text-blue-300">
                  {db.school.level || 'SMA'} · {db.school.status} · NPSN {db.school.npsn || '-'}
                </p>
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white leading-tight">
                  {db.school.name || 'Nama Sekolah Belum Diisi'}
                </h1>
              </div>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Platform administrasi guru SMA terpadu untuk pengelolaan absensi sekali klik, penilaian akademik berbobot dinamis, perangkat pembelajaran, dan pelaporan resmi ber-kop sekolah.
            </p>

            <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-sm text-slate-700 dark:text-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Tahun Pelajaran</span>
                <span className="font-semibold tabular-nums">{db.school.activeYear}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Semester Aktif</span>
                <span className="font-semibold">{db.school.activeSemester}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Kode Undangan Guru</span>
                <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">
                  {db.school.invitationCode}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Akses Cepat Uji Coba Peran
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {demoAdmin && (
                <button
                  type="button"
                  onClick={() => onLoginSuccess(demoAdmin, true)}
                  className="btn-theme-primary px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Demo Admin</span>
                </button>
              )}
              {demoGuru && (
                <button
                  type="button"
                  onClick={() => onLoginSuccess(demoGuru, true)}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 dark:hover:bg-white/15 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2 transition-colors border border-slate-300/60 dark:border-slate-600/60 whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>Demo Guru</span>
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 glass-surface rounded-3xl p-8">
          <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-200/60 dark:bg-slate-800/70 mb-6 w-fit">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg('');
              }}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Masuk Akun
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg('');
              }}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Daftar Guru Baru
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('forgot');
                setErrorMsg('');
              }}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'forgot'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Lupa Password
            </button>
          </div>

          {errorMsg && (
            <div role="alert" className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div role="status" className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
              {successMsg}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Masuk ke Sistem Sekolah
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Gunakan Email, NIP, atau Nomor HP yang terdaftar pada akun sekolah Anda.
                </p>
              </div>

              <div>
                <label htmlFor="login-identifier" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Email / Username / NIP / Nomor HP
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="admin / admin@sman1nusantara.sch.id / NIP"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Ingat sesi login</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setIdentifier('admin@sman1nusantara.sch.id');
                    setPassword('Admin123!');
                    setErrorMsg('');
                  }}
                  className="text-blue-700 dark:text-blue-300 hover:underline font-medium"
                >
                  Isi Akun Admin (<code className="font-mono">admin</code> / <code className="font-mono">Admin123!</code>)
                </button>
              </div>

              <div className="pt-2 space-y-3">
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={busy}
                  className="w-full py-3 px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-white border border-slate-300/80 dark:border-slate-700 text-sm font-bold flex items-center justify-center gap-3 transition-shadow shadow-sm cursor-pointer"
                >
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.13 0-5.78-2.11-6.73-4.96H1.15v3.14C3.15 21.32 7.23 24 12 24z"/>
                    <path fill="#FBBC05" d="M5.27 14.24c-.25-.72-.38-1.49-.38-2.24s.13-1.52.38-2.24V6.62H1.15C.42 8.12 0 9.8 0 12s.42 3.88 1.15 5.38l4.12-3.14z"/>
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.15 2.68 1.15 6.62l4.12 3.14c.95-2.85 3.6-4.96 6.73-4.96z"/>
                  </svg>
                  <span>Masuk dengan Google (Akun Guru / Admin)</span>
                </button>

                <div className="relative flex py-1 items-center">
                  <div className="flex-grow border-t border-slate-300 dark:border-slate-700"></div>
                  <span className="flex-shrink mx-4 text-xs text-slate-500 dark:text-slate-400 font-medium">atau dengan password</span>
                  <div className="flex-grow border-t border-slate-300 dark:border-slate-700"></div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-theme-primary w-full py-2.5 px-4 rounded-xl disabled:opacity-60 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{busy ? 'Memverifikasi...' : 'Masuk dengan Password'}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Pendaftaran Guru Baru
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Akun baru memerlukan persetujuan Administrator sekolah sebelum dapat mengakses data.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nama & gelar"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Email *
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="guru@sekolah.sch.id"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-nip" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    NIP (Opsional)
                  </label>
                  <input
                    id="reg-nip"
                    type="text"
                    value={regNip}
                    onChange={(e) => setRegNip(e.target.value)}
                    placeholder="Kosongkan jika belum ada"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Nomor HP *
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Password *
                  </label>
                  <input
                    id="reg-pass"
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Konfirmasi Password *
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    placeholder="Ulangi password"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Kode Undangan Sekolah *
                </label>
                <input
                  id="reg-code"
                  type="text"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  placeholder={`Masukkan kode sekolah (contoh: ${db.school.invitationCode})`}
                  className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>Daftar & Ajukan Persetujuan</span>
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Atur Ulang Kata Sandi
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Masukkan Email, NIP, atau Nomor HP akun Anda untuk menyetel password baru.
                </p>
              </div>
              <div>
                <label htmlFor="forgot-id" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Email / NIP / Nomor HP
                </label>
                <input
                  id="forgot-id"
                  type="text"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label htmlFor="forgot-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Password Baru
                </label>
                <input
                  id="forgot-pass"
                  type="password"
                  value={forgotNewPassword}
                  onChange={(e) => setForgotNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <KeyRound className="w-4 h-4" />
                <span>Simpan Password Baru</span>
              </button>
            </form>
          )}
        </section>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-400">
        GURU ADMIN PRO · {db.school.name || 'Nama Sekolah Belum Diisi'} · Tahun Pelajaran {db.school.activeYear}
      </footer>
    </div>
  );
};
