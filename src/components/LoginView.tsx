import { useState } from 'react';
import { signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { Camera, Check, Copy, FileSpreadsheet, Lock, School as SchoolIcon, Wallet } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

interface LoginViewProps {
  initialError?: string;
  onOpenAdmin?: () => void;
}

function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  const msg = err instanceof Error ? err.message : '';
  const match = msg.match(/auth\/[a-z0-9-]+/i);
  return match ? match[0].toLowerCase() : '';
}

export function LoginView({ initialError = '', onOpenAdmin }: LoginViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [errorCode, setErrorCode] = useState('');
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname : '';
  const activeError = error || initialError;
  const isUnauthorizedDomain = errorCode === 'auth/unauthorized-domain';
  const isPopupBlocked = errorCode === 'auth/popup-blocked';

  async function handleGoogleLogin() {
    setLoading(true);
    setError('');
    setErrorCode('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = getAuthErrorCode(err);
      console.error('Erro no login Google:', code || err);
      setErrorCode(code);

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('A janela de login foi fechada antes da conclusão.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          `O domínio "${currentHostname}" ainda não está autorizado no Firebase Authentication. Adicione-o em Domínios autorizados no Console do Firebase.`
        );
      } else if (code === 'auth/popup-blocked') {
        setError(
          'O navegador bloqueou a janela pop-up de login. Libere os pop-ups para este site ou use o botão de redirecionamento abaixo.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'O login com Google não está ativado no Firebase Authentication deste projeto.'
        );
      } else if (code === 'auth/network-request-failed') {
        setError(
          'Falha de conexão com o servidor de autenticação do Google. Verifique sua internet e tente novamente.'
        );
      } else {
        setError(
          code
            ? `Não foi possível autenticar (${code}). Tente novamente.`
            : 'Não foi possível autenticar. Tente novamente.'
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRedirectLogin() {
    setLoading(true);
    setError('');
    setErrorCode('');
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const code = getAuthErrorCode(err);
      setErrorCode(code);
      setError(
        code
          ? `Não foi possível iniciar o redirecionamento (${code}).`
          : 'Não foi possível iniciar o login por redirecionamento.'
      );
      setLoading(false);
    }
  }

  async function handleCopyDomain() {
    if (!currentHostname) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 lg:px-10 py-3.5 bg-white border-b border-slate-200">
        <img
          src="/assets/aistudio/Logotipo_Colorido_da_Momentai_66a6059b.png"
          alt="MOMENTAI"
          referrerPolicy="no-referrer"
          className="h-9 sm:h-10 w-auto object-contain shrink-0"
        />
        <div className="hidden md:flex items-center gap-6 text-sm text-slate-600">
          <span className="whitespace-nowrap shrink-0">Escolas e Turmas</span>
          <span className="whitespace-nowrap shrink-0">Controle de Pacotes</span>
          <span className="whitespace-nowrap shrink-0">Fluxo Financeiro</span>
          <span className="whitespace-nowrap shrink-0">Excel e PDF</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              title="Área Administrativa"
              aria-label="Área Administrativa"
              className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-blue-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? 'Entrando...' : 'Entrar com Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-10 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-blue-800 tracking-wide">
              Gestão de Fotografia Escolar
            </p>
            <h1 className="font-display text-3xl lg:text-4xl font-bold text-slate-900 tracking-tight leading-tight [text-wrap:balance]">
              Organize escolas, turmas, pacotes e finanças em um único lugar.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Cadastre cada escola e sala de aula, acompanhe quais alunos já tiraram foto,
              quem escolheu foto individual ou kit completo, controle pagamentos e exporte
              relatórios prontos em Excel e PDF.
            </p>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-start gap-3">
              <SchoolIcon className="w-4 h-4 text-blue-800 mt-1 shrink-0" />
              <p className="text-sm text-slate-700">
                <strong className="font-semibold text-slate-900">Escolas, salas e alunos:</strong>{' '}
                cadastro individual ou importação rápida de listas inteiras por turma.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Camera className="w-4 h-4 text-blue-800 mt-1 shrink-0" />
              <p className="text-sm text-slate-700">
                <strong className="font-semibold text-slate-900">Fotos e pagamentos:</strong>{' '}
                marcação rápida de foto tirada, escolha entre foto individual ou kit e status pago/não pago.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Wallet className="w-4 h-4 text-blue-800 mt-1 shrink-0" />
              <p className="text-sm text-slate-700">
                <strong className="font-semibold text-slate-900">Área financeira integrada:</strong>{' '}
                receitas automáticas dos alunos pagos somadas às despesas do estúdio.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-4 h-4 text-blue-800 mt-1 shrink-0" />
              <p className="text-sm text-slate-700">
                <strong className="font-semibold text-slate-900">Planilhas e PDFs:</strong>{' '}
                geração imediata de arquivos Excel (.xlsx) e PDF de alunos e finanças.
              </p>
            </div>
          </div>

          {activeError && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 space-y-2.5">
              <p>{activeError}</p>
              {isUnauthorizedDomain && currentHostname && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <code className="px-2 py-1 text-xs font-mono bg-white border border-red-200 rounded text-slate-900 select-all">
                    {currentHostname}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyDomain()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-900 bg-white border border-red-200 hover:bg-red-100 rounded cursor-pointer"
                  >
                    {copiedDomain ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar domínio</span>
                      </>
                    )}
                  </button>
                </div>
              )}
              {isPopupBlocked && (
                <button
                  type="button"
                  onClick={() => void handleRedirectLogin()}
                  disabled={loading}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 hover:bg-red-100 rounded-md cursor-pointer"
                >
                  Entrar por redirecionamento
                </button>
              )}
            </div>
          )}

          <div className="pt-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="inline-flex items-center justify-center gap-3 px-6 py-3 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <span>{loading ? 'Conectando...' : 'Acessar com conta Google'}</span>
              </button>
              {onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  title="Área Administrativa"
                  aria-label="Área Administrativa"
                  className="inline-flex items-center justify-center p-3 text-slate-600 hover:text-blue-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <Lock className="w-5 h-5" />
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-2.5">
              Seus registros ficam salvos na nuvem e sincronizados apenas com a sua conta.
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 flex">
          <div className="w-full rounded-xl overflow-hidden border border-slate-200 bg-white flex flex-col">
            {!imgFailed ? (
              <img
                src="/src/assets/images/lumina_studio_hero_1796416126296.jpg"
                alt="Mesa de trabalho de fotografia escolar com câmera e álbum aberto exibindo o emblema MOMENTAI"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-72 lg:h-full object-cover"
              />
            ) : (
              <div className="w-full h-72 lg:h-full bg-slate-100 flex flex-col items-center justify-center p-8 text-center">
                <Camera className="w-10 h-10 text-slate-400 mb-3" />
                <p className="font-display text-base font-semibold text-slate-700">
                  Estúdio de Fotografia Escolar
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Controle completo de turmas, pedidos e faturamento.
                </p>
              </div>
            )}
          </div>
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
