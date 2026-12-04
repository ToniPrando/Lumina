import {
  ArrowRight,
  Camera,
  FileSpreadsheet,
  FileText,
  Plus,
  School as SchoolIcon,
  TrendingUp,
} from 'lucide-react';
import type { ActiveView, Classroom, School, Student, Transaction } from '../types';
import { formatCurrency, formatDateBR } from '../lib/format';
import {
  exportFinanceExcel,
  exportFinancePdf,
  exportSchoolsAndStudentsExcel,
  exportSchoolsAndStudentsPdf,
} from '../lib/exports';

interface OverviewViewProps {
  studioName: string;
  schools: School[];
  classrooms: Classroom[];
  students: Student[];
  transactions: Transaction[];
  loading: boolean;
  onNavigate: (view: ActiveView) => void;
  onSelectSchool: (schoolId: string) => void;
  onOpenNewSchool: () => void;
}

export function OverviewView({
  studioName,
  schools,
  classrooms,
  students,
  transactions,
  loading,
  onNavigate,
  onSelectSchool,
  onOpenNewSchool,
}: OverviewViewProps) {
  const totalStudents = students.length;
  const photographedCount = students.filter((s) => s.photoTaken).length;
  const kitCount = students.filter((s) => s.packageType === 'kit').length;
  const individualCount = students.filter((s) => s.packageType === 'individual').length;
  const paidStudentsTotal = students
    .filter((s) => s.paymentStatus === 'paid')
    .reduce((sum, s) => sum + s.amount, 0);
  const pendingStudentsTotal = students
    .filter((s) => s.paymentStatus === 'pending' && s.packageType !== 'none')
    .reduce((sum, s) => sum + s.amount, 0);

  const manualIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalExpense = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalSchoolShare = schools.reduce((sum, school) => {
    const pct = Math.min(100, Math.max(0, Number(school.schoolSharePercent ?? 0) || 0));
    if (pct <= 0) return sum;
    const schoolPaid = students
      .filter((s) => s.schoolId === school.id && s.paymentStatus === 'paid')
      .reduce((acc, s) => acc + s.amount, 0);
    return sum + Math.round(schoolPaid * (pct / 100) * 100) / 100;
  }, 0);
  const totalIncome = paidStudentsTotal + manualIncome;
  const netBalance = totalIncome - totalExpense - totalSchoolShare;

  const photoProgressPct =
    totalStudents > 0 ? Math.round((photographedCount / totalStudents) * 100) : 0;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse p-5"
            />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* KPI Strip */}
      <section aria-label="Indicadores principais">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Escolas e Turmas</span>
              <SchoolIcon className="w-4 h-4 text-slate-400" />
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {schools.length}
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {classrooms.length} {classrooms.length === 1 ? 'sala cadastrada' : 'salas cadastradas'}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Alunos Fotografados</span>
              <Camera className="w-4 h-4 text-slate-400" />
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {photographedCount}{' '}
                <span className="text-sm font-normal text-slate-500">/ {totalStudents}</span>
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {photoProgressPct}% das fotos concluídas
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pacotes Escolhidos</span>
              <FileText className="w-4 h-4 text-slate-400" />
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {kitCount + individualCount}
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {kitCount} kits · {individualCount} individuais
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Saldo Líquido</span>
              <TrendingUp className="w-4 h-4 text-slate-400" />
            </div>
            <div>
              <div
                className={`font-mono text-2xl font-semibold tabular-nums ${
                  netBalance >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatCurrency(netBalance)}
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                A receber: {formatCurrency(pendingStudentsTotal)}
                {totalSchoolShare > 0
                  ? ` · Repasse escolas: ${formatCurrency(totalSchoolShare)}`
                  : ''}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Schools Performance Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Resumo por Escola
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Acompanhamento de turmas, fotos realizadas, pacotes e receita recebida.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportSchoolsAndStudentsExcel({
                  studioName,
                  schools,
                  classrooms,
                  students,
                  filterLabel: 'Todas as escolas',
                })
              }
              disabled={schools.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              <span>Excel Alunos</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportSchoolsAndStudentsPdf({
                  studioName,
                  schools,
                  classrooms,
                  students,
                  filterLabel: 'Todas as escolas',
                })
              }
              disabled={schools.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-red-700" />
              <span>PDF Alunos</span>
            </button>
          </div>
        </div>

        {schools.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              Nenhuma escola cadastrada ainda
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Comece cadastrando sua primeira escola parceira para criar salas de aula,
              registrar os alunos e acompanhar fotos e pagamentos.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenNewSchool}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Cadastrar primeira escola</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Escola</th>
                  <th className="py-3 px-4 text-right">Turmas</th>
                  <th className="py-3 px-4 text-right">Fotografados</th>
                  <th className="py-3 px-4 text-right">Individuais</th>
                  <th className="py-3 px-4 text-right">Kits</th>
                  <th className="py-3 px-4 text-right">Pagos / Pend.</th>
                  <th className="py-3 px-4 text-right">Recebido</th>
                  <th className="py-3 px-6 text-right">Acesso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {schools.map((school) => {
                  const sClassrooms = classrooms.filter((c) => c.schoolId === school.id);
                  const sStudents = students.filter((s) => s.schoolId === school.id);
                  const sPhoto = sStudents.filter((s) => s.photoTaken).length;
                  const sInd = sStudents.filter((s) => s.packageType === 'individual').length;
                  const sKit = sStudents.filter((s) => s.packageType === 'kit').length;
                  const sPaid = sStudents.filter((s) => s.paymentStatus === 'paid').length;
                  const sPend = sStudents.filter(
                    (s) => s.paymentStatus === 'pending' && s.packageType !== 'none'
                  ).length;
                  const sRev = sStudents
                    .filter((s) => s.paymentStatus === 'paid')
                    .reduce((acc, s) => acc + s.amount, 0);

                  return (
                    <tr key={school.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-900">{school.name}</div>
                        <div className="text-xs text-slate-500">
                          {school.city || 'Sem cidade'} · Sessão: {formatDateBR(school.sessionDate)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {sClassrooms.length}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {sPhoto}/{sStudents.length}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {sInd}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {sKit}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        <span className="text-emerald-700">{sPaid}</span>
                        <span className="text-slate-400"> / </span>
                        <span className="text-amber-700">{sPend}</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium tabular-nums text-slate-900">
                        {formatCurrency(sRev)}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSchool(school.id);
                            onNavigate('schools');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:text-blue-950 whitespace-nowrap cursor-pointer"
                        >
                          <span>Gerenciar</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Financial Summary Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Resumo Financeiro Consolidado
          </h2>
          <p className="text-xs text-slate-500">
            Receitas de alunos pagos ({formatCurrency(paidStudentsTotal)}) somadas a receitas extras ({formatCurrency(manualIncome)}) menos despesas ({formatCurrency(totalExpense)})
            {totalSchoolShare > 0
              ? ` e repasse às escolas (${formatCurrency(totalSchoolShare)})`
              : ''}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() =>
              exportFinanceExcel({
                studioName,
                schools,
                students,
                transactions,
                periodLabel: 'Todo o histórico',
                selectedSchoolId: '',
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Excel Financeiro</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportFinancePdf({
                studioName,
                schools,
                students,
                transactions,
                periodLabel: 'Todo o histórico',
                selectedSchoolId: '',
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-red-700" />
            <span>PDF Financeiro</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('finance')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Abrir Finanças</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
