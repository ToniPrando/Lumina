import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Camera, FileSpreadsheet, School as SchoolIcon, Wallet } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export function LoginView() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  async function handleGoogleLogin() {
    setLoading(true);
    setError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao entrar com Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('A janela de login foi fechada antes da conclusão.');
      } else {
        setError('Não foi possível autenticar. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 lg:px-10 py-3.5 bg-white border-b border-slate-200">
        <img
          src="/assets/aistudio/Logotipo_LUMINA_com__ris_Colorida_6dc116cd.png"
          alt="LUMINA"
          referrerPolicy="no-referrer"
          className="h-9 sm:h-10 w-auto object-contain shrink-0"
        />
        <div className="hidden md:flex items-center gap-6 text-sm text-slate-600">
          <span className="whitespace-nowrap shrink-0">Escolas e Turmas</span>
          <span className="whitespace-nowrap shrink-0">Controle de Pacotes</span>
          <span className="whitespace-nowrap shrink-0">Fluxo Financeiro</span>
          <span className="whitespace-nowrap shrink-0">Excel e PDF</span>
        </div>
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="px-4 py-2 text-xs font-medium text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {loading ? 'Entrando...' : 'Entrar com Google'}
        </button>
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
                marcação rápida de foto tirada, escolha entre foto individual ou kit e status pago/pendente.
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

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="inline-flex items-center justify-center gap-3 px-6 py-3 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <span>{loading ? 'Conectando...' : 'Acessar com conta Google'}</span>
            </button>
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
                alt="Mesa de trabalho de fotografia escolar com câmera e álbum aberto exibindo o emblema LUMINA"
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
    </div>
  );
}
