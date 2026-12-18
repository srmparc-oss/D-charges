import React, { useState } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, KeyRound, Lock, LogOut } from 'lucide-react';
import { auth, googleProvider, OWNER_EMAIL } from '../lib/firebase';
import { DEFAULT_COMPANY_LOGO, DEFAULT_COMPANY_NAME } from '../utils/format';

interface LoginPageProps {
  unauthorizedUser: User | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({ unauthorizedUser }) => {
  const [mode, setMode] = useState<'main' | 'email' | 'reset'>('main');
  const [email, setEmail] = useState(OWNER_EMAIL);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('La fenêtre de connexion a été fermée avant la validation.');
      } else {
        setError(
          err instanceof Error ? err.message : 'Échec de la connexion avec le compte Google.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (email.trim().toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
      setError(
        `Accès restreint : seul le compte propriétaire (${OWNER_EMAIL}) est autorisé.`
      );
      return;
    }
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'La connexion par e-mail/mot de passe n’est pas encore activée dans Firebase Authentication. Utilisez « Se connecter avec Google » ou activez le fournisseur E-mail/Mot de passe dans la console Firebase.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setError('Identifiants invalides. Vérifiez votre mot de passe.');
      } else {
        setError(err instanceof Error ? err.message : 'Erreur d’authentification.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const targetEmail = email.trim();
    if (targetEmail.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
      setError(`La réinitialisation est réservée au compte propriétaire (${OWNER_EMAIL}).`);
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setInfo(
        `Un lien de réinitialisation du mot de passe a été envoyé à l’adresse ${targetEmail}.`
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Le fournisseur E-mail/Mot de passe doit être activé dans la console Firebase pour envoyer un e-mail de réinitialisation.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible d’envoyer l’e-mail de réinitialisation.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    setError(null);
    await signOut(auth);
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-[#0F1E36] px-8 py-7 text-white">
          <div className="flex items-center gap-3.5 mb-3">
            <div className="bg-white rounded-lg p-1.5 shrink-0">
              <img
                src={DEFAULT_COMPANY_LOGO}
                alt={DEFAULT_COMPANY_NAME}
                className="h-12 w-auto object-contain"
              />
            </div>
            <div>
              <p className="text-xs text-slate-300 font-medium">Espace d’administration</p>
              <h1 className="text-lg font-bold tracking-tight">GESTION DES DÉCHARGES</h1>
            </div>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Accès sécurisé réservé au propriétaire unique pour la gestion des remises d’articles et des décharges.
          </p>
        </div>

        <div className="p-8">
          {unauthorizedUser ? (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div className="text-sm text-red-900">
                  <p className="font-semibold">Compte non autorisé</p>
                  <p className="mt-1 text-red-800">
                    Vous êtes connecté avec <strong>{unauthorizedUser.email}</strong>. Cette application autorise uniquement le compte propriétaire configuré (<strong>{OWNER_EMAIL}</strong>).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F1E36] text-white text-sm font-medium rounded-lg hover:bg-[#193054] transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Se déconnecter et changer de compte
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  <span>{error}</span>
                </div>
              )}

              {info && (
                <div className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-sm text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                  <span>{info}</span>
                </div>
              )}

              {mode === 'main' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                    Compte propriétaire autorisé :{' '}
                    <span className="font-mono font-medium text-slate-900">{OWNER_EMAIL}</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 bg-[#0F1E36] text-white text-sm font-medium rounded-lg hover:bg-[#193054] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    {loading ? 'Connexion en cours...' : 'Se connecter avec Google'}
                  </button>

                  <div className="relative py-2">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-2.5 text-slate-500">ou par identifiants</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setInfo(null);
                        setMode('email');
                      }}
                      className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
                    >
                      Connexion par e-mail et mot de passe
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setInfo(null);
                        setMode('reset');
                      }}
                      className="text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                </div>
              )}

              {mode === 'email' && (
                <form onSubmit={handleEmailSignIn} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Adresse e-mail du propriétaire
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Mot de passe
                    </label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Saisissez votre mot de passe"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#0F1E36] text-white text-sm font-medium rounded-lg hover:bg-[#193054] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loading ? 'Vérification...' : 'Se connecter'}
                  </button>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('main');
                      }}
                      className="text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                    >
                      Retour à Google Sign-In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('reset');
                      }}
                      className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
                    >
                      Réinitialiser le mot de passe
                    </button>
                  </div>
                </form>
              )}

              {mode === 'reset' && (
                <form onSubmit={handlePasswordReset} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      E-mail du propriétaire
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#0F1E36] text-white text-sm font-medium rounded-lg hover:bg-[#193054] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    {loading ? 'Envoi...' : 'Envoyer le lien de réinitialisation'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setInfo(null);
                      setMode('main');
                    }}
                    className="w-full text-center text-xs text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    Retour à la connexion
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
