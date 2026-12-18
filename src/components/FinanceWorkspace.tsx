import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Edit2,
  FileSpreadsheet,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampAmount,
  clampText,
  formatCurrency,
  formatDateBR,
  formatMonthBR,
  todayISO,
} from '../lib/format';
import { exportFinanceExcel, exportFinancePdf } from '../lib/exports';
import type {
  PaymentMethod,
  School,
  Student,
  StudioProfile,
  Transaction,
  TransactionType,
} from '../types';
import { Modal } from './Modal';
import {
  DEFAULT_FINANCIAL_ACCOUNTS,
  FinanceAnnualAnalytics,
} from './FinanceAnnualAnalytics';

interface FinanceWorkspaceProps {
  uid: string;
  profile: StudioProfile | null;
  schools: School[];
  students: Student[];
  transactions: Transaction[];
  externalNewTransactionSignal: number;
}

const INCOME_CATEGORIES = [
  'Fotografia Escolar',
  'Venda Avulsa',
  'Ensaio Extra',
  'Álbum Adicional',
  'Outros Ganhos',
];

const EXPENSE_CATEGORIES = [
  'Laboratório / Impressão',
  'Álbuns e Kits',
  'Transporte e Combustível',
  'Assistente / Equipe',
  'Comissão da Escola',
  'Equipamento e Manutenção',
  'Alimentação',
  'Outros Gastos',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'Pix',
  'Dinheiro',
  'Cartão',
  'Transferência',
  'Boleto',
];

export function FinanceWorkspace({
  uid,
  profile,
  schools,
  students,
  transactions,
  externalNewTransactionSignal,
}: FinanceWorkspaceProps) {
  const studioName =
    profile?.studioName &&
    profile.studioName !== 'FotoEscolar' &&
    profile.studioName !== 'LUMINA'
      ? profile.studioName
      : 'MOMENTAI';
  const schoolMap = useMemo(() => new Map(schools.map((s) => [s.id, s])), [schools]);

  // Filters
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string>('');

  // Financial accounts (defaults + studio custom + any used on existing docs)
  const customAccounts = useMemo(
    () =>
      (profile?.financialAccounts ?? [])
        .map((a) => a.trim())
        .filter((a) => a.length > 0 && !DEFAULT_FINANCIAL_ACCOUNTS.includes(a)),
    [profile]
  );

  const accountsList = useMemo(() => {
    const set = new Set<string>(DEFAULT_FINANCIAL_ACCOUNTS);
    customAccounts.forEach((a) => set.add(a));
    transactions.forEach((t) => {
      if (t.account?.trim()) set.add(t.account.trim());
    });
    schools.forEach((s) => {
      if (s.paymentAccount?.trim()) set.add(s.paymentAccount.trim());
    });
    return Array.from(set);
  }, [customAccounts, transactions, schools]);

  // Available months from transactions and schools
  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    transactions.forEach((t) => {
      if (t.date && t.date.length >= 7) months.add(t.date.slice(0, 7));
    });
    schools.forEach((s) => {
      if (s.sessionDate && s.sessionDate.length >= 7) months.add(s.sessionDate.slice(0, 7));
    });
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [transactions, schools]);

  // Transactions filtered by period & school (before type/account filter)
  const filteredPeriodTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (selectedSchoolId && t.schoolId !== selectedSchoolId) return false;
      if (selectedMonth !== 'all' && !t.date.startsWith(selectedMonth)) return false;
      return true;
    });
  }, [transactions, selectedSchoolId, selectedMonth]);

  // Filter transactions for ledger table (period, school, type, account)
  const filteredTransactions = useMemo(() => {
    return filteredPeriodTransactions
      .filter((t) => {
        if (typeFilter !== 'all' && t.type !== typeFilter) return false;
        if (selectedAccountFilter) {
          const txAcc = t.account?.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0];
          if (txAcc !== selectedAccountFilter) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredPeriodTransactions, typeFilter, selectedAccountFilter]);

  // Students matched to period/school filter (based on school's sessionDate when month filter is active)
  const filteredStudents = useMemo(() => {
    return students.filter((st) => {
      if (selectedSchoolId && st.schoolId !== selectedSchoolId) return false;
      if (selectedMonth !== 'all') {
        const sch = schoolMap.get(st.schoolId);
        if (!sch?.sessionDate || !sch.sessionDate.startsWith(selectedMonth)) return false;
      }
      return true;
    });
  }, [students, selectedSchoolId, selectedMonth, schoolMap]);

  // Inline editable % share per school (persisted to Firestore School.schoolSharePercent)
  const [shareDrafts, setShareDrafts] = useState<Record<string, string>>({});
  const shareTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const timers = shareTimersRef.current;
    return () => {
      Object.values(timers).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  const getEffectiveSharePercent = useCallback(
    (school: School): number => {
      const draft = shareDrafts[school.id];
      if (draft !== undefined) {
        const parsed = parseFloat(draft.replace(',', '.'));
        return clampAmount(Number.isFinite(parsed) ? parsed : 0, 0, 100);
      }
      return clampAmount(school.schoolSharePercent ?? 0, 0, 100);
    },
    [shareDrafts]
  );

  const commitSchoolShare = useCallback(
    async (school: School, rawOverride?: string) => {
      const existingTimer = shareTimersRef.current[school.id];
      if (existingTimer) {
        clearTimeout(existingTimer);
        delete shareTimersRef.current[school.id];
      }

      const raw =
        rawOverride ??
        shareDrafts[school.id] ??
        String(school.schoolSharePercent ?? 0);
      const parsed = parseFloat(raw.replace(',', '.'));
      const clamped = clampAmount(Number.isFinite(parsed) ? parsed : 0, 0, 100);

      setShareDrafts((prev) => {
        if (!(school.id in prev)) return prev;
        const next = { ...prev };
        delete next[school.id];
        return next;
      });

      if (
        school.schoolSharePercent !== undefined &&
        clamped === school.schoolSharePercent
      ) {
        return;
      }

      try {
        await updateDoc(doc(db, 'schools', school.id), {
          schoolSharePercent: clamped,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `schools/${school.id}`
        );
      }
    },
    [shareDrafts]
  );

  function handleSharePercentChange(school: School, nextRaw: string) {
    setShareDrafts((prev) => ({ ...prev, [school.id]: nextRaw }));
    const existingTimer = shareTimersRef.current[school.id];
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    shareTimersRef.current[school.id] = setTimeout(() => {
      void commitSchoolShare(school, nextRaw);
    }, 600);
  }

  async function handleSchoolAccountChange(school: School, nextAccount: string) {
    const clean = clampText(nextAccount, 60) || DEFAULT_FINANCIAL_ACCOUNTS[0];
    try {
      await updateDoc(doc(db, 'schools', school.id), {
        paymentAccount: clean,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `schools/${school.id}`);
    }
  }

  async function handleAddAccount(name: string) {
    const clean = clampText(name, 60);
    if (!clean) return;
    const nextList = Array.from(new Set([...customAccounts, clean])).slice(0, 20);
    const ref = doc(db, 'users', uid);
    try {
      if (profile) {
        await updateDoc(ref, {
          financialAccounts: nextList,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: uid,
          studioName,
          defaultIndividualPrice: 45,
          defaultKitPrice: 120,
          financialAccounts: nextList,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  }

  async function handleRemoveCustomAccount(name: string) {
    const nextList = customAccounts.filter((a) => a !== name);
    try {
      await updateDoc(doc(db, 'users', uid), {
        financialAccounts: nextList,
        updatedAt: serverTimestamp(),
      });
      if (selectedAccountFilter === name) {
        setSelectedAccountFilter('');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  }

  // Consolidated metrics
  const studentIncome = useMemo(
    () =>
      filteredStudents
        .filter((s) => s.paymentStatus === 'paid')
        .reduce((sum, s) => sum + s.amount, 0),
    [filteredStudents]
  );

  const pendingStudentReceivable = useMemo(
    () =>
      filteredStudents
        .filter((s) => s.paymentStatus === 'pending' && s.packageType !== 'none')
        .reduce((sum, s) => sum + s.amount, 0),
    [filteredStudents]
  );

  const manualIncome = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === 'income' &&
            (!selectedSchoolId || t.schoolId === selectedSchoolId) &&
            (selectedMonth === 'all' || t.date.startsWith(selectedMonth))
        )
        .reduce((sum, t) => sum + t.amount, 0),
    [transactions, selectedSchoolId, selectedMonth]
  );

  const totalExpense = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === 'expense' &&
            (!selectedSchoolId || t.schoolId === selectedSchoolId) &&
            (selectedMonth === 'all' || t.date.startsWith(selectedMonth))
        )
        .reduce((sum, t) => sum + t.amount, 0),
    [transactions, selectedSchoolId, selectedMonth]
  );

  const totalSchoolShare = useMemo(
    () =>
      schools
        .filter((s) => !selectedSchoolId || s.id === selectedSchoolId)
        .reduce((sum, school) => {
          const pct = getEffectiveSharePercent(school);
          if (pct <= 0) return sum;
          const paidTotal = filteredStudents
            .filter((st) => st.schoolId === school.id && st.paymentStatus === 'paid')
            .reduce((acc, st) => acc + st.amount, 0);
          return sum + Math.round(paidTotal * (pct / 100) * 100) / 100;
        }, 0),
    [schools, selectedSchoolId, filteredStudents, getEffectiveSharePercent]
  );

  const totalIncome = studentIncome + manualIncome;
  const netBalance = totalIncome - totalExpense - totalSchoolShare;

  // Expense category breakdown
  const expenseByCategory = useMemo(() => {
    const map = new Map<string, number>();
    transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          (!selectedSchoolId || t.schoolId === selectedSchoolId) &&
          (selectedMonth === 'all' || t.date.startsWith(selectedMonth))
      )
      .forEach((t) => {
        map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
      });
    return Array.from(map.entries())
      .map(([category, total]) => ({ category, total }))
      .sort((a, b) => b.total - a.total);
  }, [transactions, selectedSchoolId, selectedMonth]);

  // School revenue breakdown
  const schoolBreakdown = useMemo(() => {
    return schools
      .filter((s) => !selectedSchoolId || s.id === selectedSchoolId)
      .map((school) => {
        const sPaid = filteredStudents.filter(
          (st) => st.schoolId === school.id && st.paymentStatus === 'paid'
        );
        const sPending = filteredStudents.filter(
          (st) =>
            st.schoolId === school.id &&
            st.paymentStatus === 'pending' &&
            st.packageType !== 'none'
        );
        const paidTotal = sPaid.reduce((acc, st) => acc + st.amount, 0);
        const pendingTotal = sPending.reduce((acc, st) => acc + st.amount, 0);
        const sharePercent = getEffectiveSharePercent(school);
        const schoolShareAmount =
          Math.round(paidTotal * (sharePercent / 100) * 100) / 100;
        const schoolExpenses = transactions
          .filter(
            (t) =>
              t.type === 'expense' &&
              t.schoolId === school.id &&
              (selectedMonth === 'all' || t.date.startsWith(selectedMonth))
          )
          .reduce((acc, t) => acc + t.amount, 0);
        return {
          school,
          paidCount: sPaid.length,
          kitsCount: sPaid.filter((st) => st.packageType === 'kit').length,
          individualCount: sPaid.filter((st) => st.packageType === 'individual').length,
          paidTotal,
          pendingTotal,
          sharePercent,
          schoolShareAmount,
          schoolExpenses,
          net: paidTotal - schoolShareAmount - schoolExpenses,
        };
      })
      .filter((item) => {
        if (selectedMonth === 'all') return true;
        return (
          item.paidTotal > 0 ||
          item.pendingTotal > 0 ||
          item.schoolExpenses > 0 ||
          Boolean(item.school.sessionDate?.startsWith(selectedMonth))
        );
      });
  }, [
    schools,
    selectedSchoolId,
    filteredStudents,
    transactions,
    selectedMonth,
    getEffectiveSharePercent,
  ]);

  // Modal state
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [confirmDeleteTx, setConfirmDeleteTx] = useState<Transaction | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [txForm, setTxForm] = useState({
    type: 'expense' as TransactionType,
    description: '',
    category: EXPENSE_CATEGORIES[0],
    amount: '',
    date: todayISO(),
    schoolId: '',
    paymentMethod: 'Pix' as PaymentMethod,
    account: DEFAULT_FINANCIAL_ACCOUNTS[0],
    notes: '',
  });

  useEffect(() => {
    if (externalNewTransactionSignal > 0) {
      openTxModal(null, 'expense');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalNewTransactionSignal]);

  function openTxModal(tx: Transaction | null, defaultType: TransactionType = 'expense') {
    setEditingTx(tx);
    setFormError('');
    if (tx) {
      setTxForm({
        type: tx.type,
        description: tx.description,
        category: tx.category,
        amount: String(tx.amount),
        date: tx.date,
        schoolId: tx.schoolId,
        paymentMethod: tx.paymentMethod,
        account: tx.account?.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0],
        notes: tx.notes,
      });
    } else {
      setTxForm({
        type: defaultType,
        description: '',
        category:
          defaultType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0],
        amount: '',
        date: todayISO(),
        schoolId: selectedSchoolId,
        paymentMethod: 'Pix',
        account: selectedAccountFilter || DEFAULT_FINANCIAL_ACCOUNTS[0],
        notes: '',
      });
    }
    setTxModalOpen(true);
  }

  function handleTypeSwitch(nextType: TransactionType) {
    setTxForm((p) => ({
      ...p,
      type: nextType,
      category:
        nextType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0],
    }));
  }

  async function handleSaveTransaction(e: React.FormEvent) {
    e.preventDefault();
    const description = clampText(txForm.description, 160);
    const amount = clampAmount(parseFloat(txForm.amount) || 0, 0, 1000000);
    if (!description) {
      setFormError('Informe a descrição do lançamento.');
      return;
    }
    if (amount <= 0) {
      setFormError('O valor deve ser maior que zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txForm.date)) {
      setFormError('Informe uma data válida.');
      return;
    }

    setSaving(true);
    setFormError('');
    const payload = {
      type: txForm.type,
      description,
      category: clampText(txForm.category, 60) || 'Outros',
      amount,
      date: txForm.date,
      schoolId: txForm.schoolId || '',
      paymentMethod: txForm.paymentMethod,
      account: clampText(txForm.account, 60) || DEFAULT_FINANCIAL_ACCOUNTS[0],
      notes: clampText(txForm.notes, 300),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingTx) {
        await updateDoc(doc(db, 'transactions', editingTx.id), payload);
      } else {
        await addDoc(collection(db, 'transactions'), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }
      setTxModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingTx ? OperationType.UPDATE : OperationType.CREATE,
        'transactions'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTransaction() {
    if (!confirmDeleteTx) return;
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'transactions', confirmDeleteTx.id));
      setConfirmDeleteTx(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `transactions/${confirmDeleteTx.id}`
      );
    } finally {
      setSaving(false);
    }
  }

  const periodLabel = [
    selectedMonth === 'all' ? 'Todos os meses' : formatMonthBR(selectedMonth),
    selectedSchoolId
      ? schoolMap.get(selectedSchoolId)?.name ?? 'Escola'
      : 'Todas as escolas',
  ].join(' · ');

  const exportTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (selectedSchoolId && t.schoolId !== selectedSchoolId) return false;
      if (selectedMonth !== 'all' && !t.date.startsWith(selectedMonth)) return false;
      return true;
    });
  }, [transactions, selectedSchoolId, selectedMonth]);

  const schoolsForExport = useMemo(
    () =>
      schools.map((s) => ({
        ...s,
        schoolSharePercent: getEffectiveSharePercent(s),
      })),
    [schools, getEffectiveSharePercent]
  );

  const maxBar = Math.max(totalIncome, totalExpense, totalSchoolShare, 1);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Receitas Totais</span>
            <ArrowUpCircle className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatCurrency(totalIncome)}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            Alunos: {formatCurrency(studentIncome)} · Extras: {formatCurrency(manualIncome)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Despesas Totais</span>
            <ArrowDownCircle className="w-4 h-4 text-red-700" />
          </div>
          <div className="font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {formatCurrency(totalExpense)}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {transactions.filter((t) => t.type === 'expense').length} lançamentos de gastos
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Saldo Líquido</div>
          <div
            className={`font-mono text-2xl font-semibold tabular-nums ${
              netBalance >= 0 ? 'text-slate-900' : 'text-red-700'
            }`}
          >
            {formatCurrency(netBalance)}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {totalSchoolShare > 0
              ? `Repasse escolas: -${formatCurrency(totalSchoolShare)}${
                  totalIncome > 0
                    ? ` · Margem ${Math.round((netBalance / totalIncome) * 100)}%`
                    : ''
                }`
              : totalIncome > 0
              ? `Margem de ${Math.round((netBalance / totalIncome) * 100)}% sobre receitas`
              : 'Sem receitas registradas no filtro'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">A Receber (Pendentes)</div>
          <div className="font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {formatCurrency(pendingStudentReceivable)}
          </div>
          <p className="text-xs text-slate-500">
            Alunos com pacote escolhido aguardando pagamento
          </p>
        </div>
      </section>

      {/* Filters & Export Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filtrar por mês"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="all">Período: Todos os meses</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthBR(m)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por escola"
            value={selectedSchoolId}
            onChange={(e) => setSelectedSchoolId(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="">Todas as escolas</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por conta"
            value={selectedAccountFilter}
            onChange={(e) => setSelectedAccountFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="">Todas as contas</option>
            {accountsList.map((acc) => (
              <option key={acc} value={acc}>
                {acc}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                typeFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('income')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                typeFilter === 'income'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Receitas
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('expense')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                typeFilter === 'expense'
                  ? 'bg-white text-red-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Despesas
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportFinanceExcel({
                studioName,
                schools: schoolsForExport,
                students: filteredStudents,
                transactions: exportTransactions,
                periodLabel,
                selectedSchoolId,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Exportar Excel</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportFinancePdf({
                studioName,
                schools: schoolsForExport,
                students: filteredStudents,
                transactions: exportTransactions,
                periodLabel,
                selectedSchoolId,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-red-700" />
            <span>Exportar PDF</span>
          </button>
          <button
            type="button"
            onClick={() => openTxModal(null, 'income')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Receita</span>
          </button>
          <button
            type="button"
            onClick={() => openTxModal(null, 'expense')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Despesa</span>
          </button>
        </div>
      </section>

      {/* Annual Monthly Progress Charts, Statistics & Accounts */}
      <FinanceAnnualAnalytics
        schools={schools}
        students={students}
        transactions={transactions}
        accounts={accountsList}
        customAccounts={customAccounts}
        selectedSchoolId={selectedSchoolId}
        selectedAccountFilter={selectedAccountFilter}
        onSelectAccountFilter={setSelectedAccountFilter}
        onAddAccount={handleAddAccount}
        onRemoveCustomAccount={handleRemoveCustomAccount}
        getEffectiveSharePercent={getEffectiveSharePercent}
        periodLabel={periodLabel}
        filteredStudents={filteredStudents}
        filteredPeriodTransactions={filteredPeriodTransactions}
      />

      {/* Visual Balance & Categories */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Comparativo de Ganhos e Gastos
          </h2>
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">Receitas (Alunos + Extras)</span>
                <span className="font-mono font-medium text-emerald-700 tabular-nums">
                  {formatCurrency(totalIncome)}
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${Math.round((totalIncome / maxBar) * 100)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">Despesas Registradas</span>
                <span className="font-mono font-medium text-red-700 tabular-nums">
                  {formatCurrency(totalExpense)}
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-red-600 rounded-full transition-all"
                  style={{ width: `${Math.round((totalExpense / maxBar) * 100)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">Repasse às Escolas (%)</span>
                <span className="font-mono font-medium text-amber-700 tabular-nums">
                  {formatCurrency(totalSchoolShare)}
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full transition-all"
                  style={{ width: `${Math.round((totalSchoolShare / maxBar) * 100)}%` }}
                />
              </div>
            </div>
          </div>

          {expenseByCategory.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <h3 className="text-xs font-medium text-slate-500">
                Despesas por Categoria
              </h3>
              <div className="space-y-2">
                {expenseByCategory.slice(0, 5).map((item) => (
                  <div
                    key={item.category}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="text-slate-700 truncate pr-3">{item.category}</span>
                    <span className="font-mono text-slate-900 tabular-nums shrink-0">
                      {formatCurrency(item.total)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* School Revenue Breakdown */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Receitas Automáticas de Alunos por Escola
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Valores somados dos alunos pagos. Informe a porcentagem da escola para descontar automaticamente do saldo líquido.
            </p>
          </div>
          {schoolBreakdown.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 flex-1 flex items-center justify-center">
              Nenhuma escola ou lançamento encontrado para o filtro selecionado.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Escola</th>
                    <th className="py-2.5 px-2.5">Conta</th>
                    <th className="py-2.5 px-2.5 text-right">Pagos</th>
                    <th className="py-2.5 px-2.5 text-right">Recebido</th>
                    <th className="py-2.5 px-2.5 text-right">% Escola</th>
                    <th className="py-2.5 px-2.5 text-right">Despesas</th>
                    <th className="py-2.5 px-4 text-right">Saldo Líquido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {schoolBreakdown.map((item) => {
                    const inputVal =
                      shareDrafts[item.school.id] ??
                      String(item.school.schoolSharePercent ?? 0);
                    const schoolAccountVal =
                      item.school.paymentAccount?.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0];
                    return (
                      <tr key={item.school.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{item.school.name}</div>
                          <div className="text-slate-500">
                            {item.kitsCount} kits · {item.individualCount} individuais
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <select
                            aria-label={`Conta de recebimento da escola ${item.school.name}`}
                            value={schoolAccountVal}
                            onChange={(e) =>
                              void handleSchoolAccountChange(item.school, e.target.value)
                            }
                            className="max-w-[155px] px-2 py-1 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
                          >
                            {accountsList.map((acc) => (
                              <option key={acc} value={acc}>
                                {acc}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                          {item.paidCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatCurrency(item.paidTotal)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              aria-label={`Porcentagem da escola ${item.school.name}`}
                              value={inputVal}
                              onChange={(e) =>
                                handleSharePercentChange(item.school, e.target.value)
                              }
                              onBlur={(e) =>
                                void commitSchoolShare(item.school, e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void commitSchoolShare(
                                    item.school,
                                    (e.target as HTMLInputElement).value
                                  );
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              className="w-16 px-2 py-1 text-right font-mono text-xs tabular-nums border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
                            />
                            <span className="text-slate-500">%</span>
                          </div>
                          {item.schoolShareAmount > 0 && (
                            <div className="text-[11px] font-mono tabular-nums text-amber-700 mt-0.5">
                              - {formatCurrency(item.schoolShareAmount)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                          {formatCurrency(item.schoolExpenses)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            item.net >= 0 ? 'text-slate-900' : 'text-red-700'
                          }`}
                        >
                          {formatCurrency(item.net)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {schoolBreakdown.length > 1 && (
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50/70 text-xs font-semibold">
                      <td className="py-2.5 px-4 text-slate-700">Total das Escolas</td>
                      <td className="py-2.5 px-2.5" />
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800">
                        {schoolBreakdown.reduce((sum, i) => sum + i.paidCount, 0)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatCurrency(
                          schoolBreakdown.reduce((sum, i) => sum + i.paidTotal, 0)
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                        - {formatCurrency(
                          schoolBreakdown.reduce((sum, i) => sum + i.schoolShareAmount, 0)
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                        {formatCurrency(
                          schoolBreakdown.reduce((sum, i) => sum + i.schoolExpenses, 0)
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCurrency(
                          schoolBreakdown.reduce((sum, i) => sum + i.net, 0)
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Manual Transactions Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Lançamentos de Receitas Extras e Despesas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Registre impressões, álbuns, transporte, assistentes, comissões e receitas avulsas.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {filteredTransactions.length}{' '}
            {filteredTransactions.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              Nenhum lançamento manual encontrado
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Adicione seus gastos com laboratório, materiais e deslocamento ou receitas extras
              para calcular o lucro real do seu estúdio.
            </p>
            <button
              type="button"
              onClick={() => openTxModal(null, 'expense')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar primeiro lançamento</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Data</th>
                  <th className="py-2.5 px-3">Tipo</th>
                  <th className="py-2.5 px-3">Descrição</th>
                  <th className="py-2.5 px-3">Categoria</th>
                  <th className="py-2.5 px-3">Escola</th>
                  <th className="py-2.5 px-3">Conta</th>
                  <th className="py-2.5 px-3">Pagamento</th>
                  <th className="py-2.5 px-3 text-right">Valor</th>
                  <th className="py-2.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredTransactions.map((tx) => {
                  const sch = tx.schoolId ? schoolMap.get(tx.schoolId) : undefined;
                  const isIncome = tx.type === 'income';
                  const txAccount = tx.account?.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0];
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateBR(tx.date)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            isIncome ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {isIncome ? (
                            <ArrowUpCircle className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowDownCircle className="w-3.5 h-3.5" />
                          )}
                          <span>{isIncome ? 'Receita' : 'Despesa'}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{tx.description}</div>
                        {tx.notes && (
                          <div className="text-xs text-slate-500">{tx.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">{tx.category}</td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {sch?.name ?? 'Geral do Estúdio'}
                      </td>
                      <td className="py-3 px-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                        {txAccount}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                        {tx.paymentMethod}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                          isIncome ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {isIncome ? '+' : '-'} {formatCurrency(tx.amount)}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Editar ${tx.description}`}
                            onClick={() => openTxModal(tx)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Excluir ${tx.description}`}
                            onClick={() => setConfirmDeleteTx(tx)}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Transaction Modal */}
      <Modal
        open={txModalOpen}
        title={editingTx ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
        onClose={() => setTxModalOpen(false)}
      >
        <form onSubmit={handleSaveTransaction} className="space-y-4">
          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tipo de Lançamento
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleTypeSwitch('income')}
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  txForm.type === 'income'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Receita (Ganho)
              </button>
              <button
                type="button"
                onClick={() => handleTypeSwitch('expense')}
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  txForm.type === 'expense'
                    ? 'bg-red-50 text-red-800 border-red-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Despesa (Gasto)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Descrição *
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={txForm.description}
              onChange={(e) => setTxForm((p) => ({ ...p, description: e.target.value }))}
              placeholder={
                txForm.type === 'income'
                  ? 'Ex.: Venda de álbum avulso'
                  : 'Ex.: Impressão de 120 fotos no laboratório'
              }
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Categoria
              </label>
              <select
                value={txForm.category}
                onChange={(e) => setTxForm((p) => ({ ...p, category: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {(txForm.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map(
                  (cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Valor (R$) *
              </label>
              <input
                type="number"
                required
                step="0.01"
                min="0.01"
                max="1000000"
                value={txForm.amount}
                onChange={(e) => setTxForm((p) => ({ ...p, amount: e.target.value }))}
                placeholder="0,00"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data *</label>
              <input
                type="date"
                required
                value={txForm.date}
                onChange={(e) => setTxForm((p) => ({ ...p, date: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Conta Contabilizada
              </label>
              <select
                value={txForm.account}
                onChange={(e) => setTxForm((p) => ({ ...p, account: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {accountsList.map((acc) => (
                  <option key={acc} value={acc}>
                    {acc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Forma de Pagamento
              </label>
              <select
                value={txForm.paymentMethod}
                onChange={(e) =>
                  setTxForm((p) => ({
                    ...p,
                    paymentMethod: e.target.value as PaymentMethod,
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Escola (Opcional)
              </label>
              <select
                value={txForm.schoolId}
                onChange={(e) => setTxForm((p) => ({ ...p, schoolId: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Geral do Estúdio</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Observações
            </label>
            <input
              type="text"
              maxLength={300}
              value={txForm.notes}
              onChange={(e) => setTxForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Detalhes adicionais, nota fiscal..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTxModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : editingTx ? 'Salvar Alterações' : 'Salvar Lançamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Modal */}
      <Modal
        open={Boolean(confirmDeleteTx)}
        title="Excluir Lançamento"
        onClose={() => setConfirmDeleteTx(null)}
        maxWidthClass="max-w-md"
      >
        {confirmDeleteTx && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Deseja excluir o lançamento{' '}
              <strong className="font-semibold text-slate-900">
                {confirmDeleteTx.description}
              </strong>{' '}
              no valor de{' '}
              <strong className="font-mono">{formatCurrency(confirmDeleteTx.amount)}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTx(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDeleteTransaction}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {saving ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
