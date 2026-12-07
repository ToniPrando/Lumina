import React, { useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import { KeyRound, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { auth } from '../lib/firebase';
import { normalizeAccessCode, redeemAccessCode } from '../lib/access';

interface AccessCodeGateViewProps {
  user: User;
  blocked: boolean;
  onOpenAdminPortal: () => void;
}

export function AccessCodeGateView({
  user,
  blocked,
  onOpenAdminPortal,
}: AccessCodeGateViewProps) {
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await redeemAccessCode(user, code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível validar o código.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="flex items-center justify-between gap-4 px-6 lg:px-10 py-3.5 bg-white border-b border-slate-200">
        <img
          src="/assets/aistudio/Logotipo_Colorido_da_Momentai_66a6059b.png"
          alt="MOMENTAI"
          referrerPolicy="no-referrer"
          className="h-9 sm:h-10 w-auto object-contain shrink-0"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAdminPortal}
            title="Área Administrativa"
            aria-label="Área Administrativa"
            className="inline-flex items-center justify-center p-2 text-slate-500 hover:text-blue-900 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          {blocked ? (
            <>
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-red-50 text-red-700 rounded-lg shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="font-display text-lg font-bold text-slate-900">
                    Acesso suspenso
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    A conta <strong className="font-medium text-slate-900">{user.email}</strong> está
                    temporariamente bloqueada pelo administrador do sistema.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair da conta</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-800 rounded-lg shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="font-display text-lg font-bold text-slate-900">
                    Ativação por Código de Acesso
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Conectado como{' '}
                    <strong className="font-medium text-slate-900">{user.email}</strong>. Digite o
                    código de liberação fornecido pelo administrador para acessar o sistema.
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="access-code-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Código de Acesso
                  </label>
                  <input
                    id="access-code-input"
                    type="text"
                    required
                    maxLength={24}
                    autoComplete="off"
                    value={code}
                    onChange={(e) => {
                      setCode(normalizeAccessCode(e.target.value));
                      if (error) setError('');
                    }}
                    placeholder="MNT-XXXX-XXXX"
                    className="w-full px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
                  />
                </div>

                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || code.trim().length < 6}
                  className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting ? 'Validando código...' : 'Ativar Acesso'}
                </button>
              </form>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Solicite um código ao administrador do sistema.
                </span>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-4 whitespace-nowrap cursor-pointer"
                >
                  Trocar conta
                </button>
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="py-4 px-6 border-t border-slate-200 bg-white text-center text-xs text-slate-500">
        Criado Por{' '}
        <a
          href="https://toniaepprojetos.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-blue-800 hover:text-blue-900 underline underline-offset-4 transition-colors"
        >
          TonIAep
        </a>
      </footer>
    </div>
  );
}
