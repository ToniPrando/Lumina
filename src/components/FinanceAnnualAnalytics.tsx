import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  ChevronDown,
  ChevronUp,
  Landmark,
  Plus,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  clampText,
  formatCurrency,
  toTimestampDate,
} from '../lib/format';
import type { School, Student, Transaction } from '../types';

export const DEFAULT_FINANCIAL_ACCOUNTS = [
  'Caixa Principal',
  'Conta Bancária',
  'Pix / Conta Digital',
  'Cartão / Maquininha',
];

const SHORT_MONTHS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const FULL_MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

interface MonthlyPoint {
  monthIndex: number; // 0..11
  shortLabel: string;
  fullLabel: string;
  studentIncome: number;
  manualIncome: number;
  totalIncome: number;
  manualExpense: number;
  schoolShareExpense: number;
  totalExpense: number;
  net: number;
  cumulativeNet: number;
}

export interface AccountSummaryItem {
  account: string;
  isDefault: boolean;
  inflows: number;
  outflows: number;
  balance: number;
  inflowCount: number;
  outflowCount: number;
  studentInflows: number;
  manualInflows: number;
}

interface FinanceAnnualAnalyticsProps {
  schools: School[];
  students: Student[];
  transactions: Transaction[];
  accounts: string[];
  customAccounts: string[];
  selectedSchoolId: string;
  selectedAccountFilter: string;
  onSelectAccountFilter: (account: string) => void;
  onAddAccount: (name: string) => Promise<void>;
  onRemoveCustomAccount: (name: string) => Promise<void>;
  getEffectiveSharePercent: (school: School) => number;
  periodLabel: string;
  filteredStudents: Student[];
  filteredPeriodTransactions: Transaction[];
}

function getSchoolYearMonth(school: School): string | null {
  if (school.sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(school.sessionDate)) {
    return school.sessionDate.slice(0, 7);
  }
  const dt = toTimestampDate(school.createdAt);
  if (dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  return null;
}

function formatCompactAxis(value: number): string {
  if (value === 0) return 'R$ 0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1000000) {
    return `${sign}R$ ${(abs / 1000000).toFixed(1).replace('.', ',')}M`;
  }
  if (abs >= 1000) {
    const k = abs / 1000;
    return `${sign}R$ ${k >= 10 ? Math.round(k) : k.toFixed(1).replace('.', ',')}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

export function FinanceAnnualAnalytics({
  schools,
  students,
  transactions,
  accounts,
  customAccounts,
  selectedSchoolId,
  selectedAccountFilter,
  onSelectAccountFilter,
  onAddAccount,
  onRemoveCustomAccount,
  getEffectiveSharePercent,
  periodLabel,
  filteredStudents,
  filteredPeriodTransactions,
}: FinanceAnnualAnalyticsProps) {
  const currentYear = new Date().getFullYear();

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    transactions.forEach((t) => {
      if (t.date && /^\d{4}/.test(t.date)) {
        years.add(Number(t.date.slice(0, 4)));
      }
    });
    schools.forEach((s) => {
      const ym = getSchoolYearMonth(s);
      if (ym) years.add(Number(ym.slice(0, 4)));
    });
    return Array.from(years)
      .filter((y) => Number.isFinite(y) && y > 2000 && y < 2100)
      .sort((a, b) => b - a);
  }, [transactions, schools, currentYear]);

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [chartMode, setChartMode] = useState<'monthly' | 'cumulative'>('monthly');
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [showMonthlyTable, setShowMonthlyTable] = useState(false);

  // Add account state
  const [newAccountName, setNewAccountName] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [accountError, setAccountError] = useState('');

  const schoolMap = useMemo(() => new Map(schools.map((s) => [s.id, s])), [schools]);

  // Build 12-month progression for selectedYear
  const monthlyData = useMemo<MonthlyPoint[]>(() => {
    const yearStr = String(selectedYear);
    const buckets = Array.from({ length: 12 }, (_, idx) => ({
      monthIndex: idx,
      shortLabel: SHORT_MONTHS[idx],
      fullLabel: `${FULL_MONTHS[idx]}/${yearStr}`,
      studentIncome: 0,
      manualIncome: 0,
      totalIncome: 0,
      manualExpense: 0,
      schoolShareExpense: 0,
      totalExpense: 0,
      net: 0,
      cumulativeNet: 0,
    }));

    // Paid students attributed to their school's session month (or createdAt month fallback)
    const schoolPaidById = new Map<string, number>();
    for (const st of students) {
      if (st.paymentStatus !== 'paid' || st.amount <= 0) continue;
      if (selectedSchoolId && st.schoolId !== selectedSchoolId) continue;
      schoolPaidById.set(st.schoolId, (schoolPaidById.get(st.schoolId) ?? 0) + st.amount);
    }

    for (const [schoolId, paidAmount] of schoolPaidById.entries()) {
      const school = schoolMap.get(schoolId);
      if (!school) continue;
      const ym = getSchoolYearMonth(school);
      if (!ym || !ym.startsWith(`${yearStr}-`)) continue;
      const mIdx = parseInt(ym.slice(5, 7), 10) - 1;
      if (mIdx < 0 || mIdx > 11) continue;
      buckets[mIdx].studentIncome += paidAmount;
      const sharePct = getEffectiveSharePercent(school);
      if (sharePct > 0) {
        buckets[mIdx].schoolShareExpense +=
          Math.round(paidAmount * (sharePct / 100) * 100) / 100;
      }
    }

    // Manual transactions in selectedYear
    for (const tx of transactions) {
      if (selectedSchoolId && tx.schoolId !== selectedSchoolId) continue;
      if (!tx.date || !tx.date.startsWith(`${yearStr}-`)) continue;
      const mIdx = parseInt(tx.date.slice(5, 7), 10) - 1;
      if (mIdx < 0 || mIdx > 11) continue;
      if (tx.type === 'income') {
        buckets[mIdx].manualIncome += tx.amount;
      } else {
        buckets[mIdx].manualExpense += tx.amount;
      }
    }

    let runningNet = 0;
    for (const item of buckets) {
      item.totalIncome = item.studentIncome + item.manualIncome;
      item.totalExpense = item.manualExpense + item.schoolShareExpense;
      item.net = item.totalIncome - item.totalExpense;
      runningNet += item.net;
      item.cumulativeNet = runningNet;
    }

    return buckets;
  }, [selectedYear, students, transactions, selectedSchoolId, schoolMap, getEffectiveSharePercent]);

  const annualStats = useMemo(() => {
    const totalIncome = monthlyData.reduce((s, m) => s + m.totalIncome, 0);
    const totalExpense = monthlyData.reduce((s, m) => s + m.totalExpense, 0);
    const totalNet = totalIncome - totalExpense;
    const activeMonths = monthlyData.filter((m) => m.totalIncome > 0 || m.totalExpense > 0);
    const avgMonthlyNet = activeMonths.length > 0 ? totalNet / activeMonths.length : 0;
    const bestMonth = monthlyData.reduce<MonthlyPoint | null>((best, curr) => {
      if (curr.totalIncome === 0 && curr.totalExpense === 0) return best;
      if (!best || curr.net > best.net) return curr;
      return best;
    }, null);
    const marginPct = totalIncome > 0 ? Math.round((totalNet / totalIncome) * 100) : 0;

    return {
      totalIncome,
      totalExpense,
      totalNet,
      activeMonthCount: activeMonths.length,
      avgMonthlyNet,
      bestMonth,
      marginPct,
    };
  }, [monthlyData]);

  // Accounts breakdown (aligned with current period/school filters!)
  const accountSummary = useMemo<AccountSummaryItem[]>(() => {
    const map = new Map<string, AccountSummaryItem>();

    const ensureAccount = (name: string) => {
      const clean = name.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0];
      let item = map.get(clean);
      if (!item) {
        item = {
          account: clean,
          isDefault: DEFAULT_FINANCIAL_ACCOUNTS.includes(clean),
          inflows: 0,
          outflows: 0,
          balance: 0,
          inflowCount: 0,
          outflowCount: 0,
          studentInflows: 0,
          manualInflows: 0,
        };
        map.set(clean, item);
      }
      return item;
    };

    accounts.forEach((acc) => ensureAccount(acc));

    // Student revenues & school shares grouped by school.paymentAccount (or Caixa Principal)
    const paidBySchool = new Map<string, { total: number; count: number }>();
    for (const st of filteredStudents) {
      if (st.paymentStatus !== 'paid' || st.amount <= 0) continue;
      const cur = paidBySchool.get(st.schoolId) ?? { total: 0, count: 0 };
      cur.total += st.amount;
      cur.count += 1;
      paidBySchool.set(st.schoolId, cur);
    }

    for (const [schoolId, info] of paidBySchool.entries()) {
      const school = schoolMap.get(schoolId);
      if (!school) continue;
      const targetAccount = school.paymentAccount?.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0];
      const entry = ensureAccount(targetAccount);
      entry.inflows += info.total;
      entry.studentInflows += info.total;
      entry.inflowCount += info.count;

      const sharePct = getEffectiveSharePercent(school);
      if (sharePct > 0) {
        const shareAmt = Math.round(info.total * (sharePct / 100) * 100) / 100;
        if (shareAmt > 0) {
          entry.outflows += shareAmt;
          entry.outflowCount += 1;
        }
      }
    }

    // Manual transactions grouped by tx.account (or Caixa Principal)
    for (const tx of filteredPeriodTransactions) {
      const targetAccount = tx.account?.trim() || DEFAULT_FINANCIAL_ACCOUNTS[0];
      const entry = ensureAccount(targetAccount);
      if (tx.type === 'income') {
        entry.inflows += tx.amount;
        entry.manualInflows += tx.amount;
        entry.inflowCount += 1;
      } else {
        entry.outflows += tx.amount;
        entry.outflowCount += 1;
      }
    }

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        balance: item.inflows - item.outflows,
      }))
      .sort((a, b) => {
        const aActivity = a.inflows + a.outflows;
        const bActivity = b.inflows + b.outflows;
        if (bActivity !== aActivity) return bActivity - aActivity;
        return a.account.localeCompare(b.account, 'pt-BR');
      });
  }, [
    accounts,
    filteredStudents,
    filteredPeriodTransactions,
    schoolMap,
    getEffectiveSharePercent,
  ]);

  const maxAccountFlow = useMemo(
    () => Math.max(...accountSummary.map((a) => Math.max(a.inflows, a.outflows)), 1),
    [accountSummary]
  );

  // SVG Chart Geometry
  const svgW = 840;
  const svgH = 270;
  const padL = 68;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const chartScale = useMemo(() => {
    if (chartMode === 'monthly') {
      const maxVal = Math.max(
        ...monthlyData.map((m) => Math.max(m.totalIncome, m.totalExpense, m.net)),
        100
      );
      const minVal = Math.min(...monthlyData.map((m) => m.net), 0);
      const span = Math.max(maxVal - minVal, 100);
      return { minVal, maxVal, span };
    }
    const maxVal = Math.max(...monthlyData.map((m) => Math.max(m.cumulativeNet, m.net)), 100);
    const minVal = Math.min(...monthlyData.map((m) => Math.min(m.cumulativeNet, m.net)), 0);
    const span = Math.max(maxVal - minVal, 100);
    return { minVal, maxVal, span };
  }, [monthlyData, chartMode]);

  const valueToY = (val: number) => {
    const ratio = (val - chartScale.minVal) / chartScale.span;
    return padT + plotH - ratio * plotH;
  };
  const zeroY = valueToY(0);

  const yTicks = useMemo(() => {
    const steps = 4;
    const arr: number[] = [];
    for (let i = 0; i <= steps; i++) {
      arr.push(chartScale.minVal + (chartScale.span * i) / steps);
    }
    return arr;
  }, [chartScale]);

  const trendPolylinePoints = useMemo(() => {
    const colW = plotW / 12;
    return monthlyData
      .map((m, idx) => {
        const x = padL + colW * idx + colW / 2;
        const val = chartMode === 'monthly' ? m.net : m.cumulativeNet;
        const y = valueToY(val);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthlyData, chartMode, chartScale]);

  const cumulativeAreaPath = useMemo(() => {
    if (chartMode !== 'cumulative') return '';
    const colW = plotW / 12;
    const pts = monthlyData.map((m, idx) => {
      const x = padL + colW * idx + colW / 2;
      const y = valueToY(m.cumulativeNet);
      return { x, y };
    });
    if (pts.length === 0) return '';
    const firstX = pts[0].x;
    const lastX = pts[pts.length - 1].x;
    const linePart = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    return `${linePart} L ${lastX.toFixed(1)} ${zeroY.toFixed(1)} L ${firstX.toFixed(1)} ${zeroY.toFixed(1)} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthlyData, chartMode, chartScale]);

  const activePoint =
    hoveredMonthIdx !== null
      ? monthlyData[hoveredMonthIdx]
      : [...monthlyData]
          .reverse()
          .find((m) => m.totalIncome > 0 || m.totalExpense > 0) ??
        monthlyData[new Date().getMonth()];

  async function handleCreateAccountSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = clampText(newAccountName, 60);
    if (!cleaned) {
      setAccountError('Digite o nome da conta.');
      return;
    }
    if (accounts.some((a) => a.toLowerCase() === cleaned.toLowerCase())) {
      setAccountError('Esta conta já existe.');
      return;
    }
    setAddingAccount(true);
    setAccountError('');
    try {
      await onAddAccount(cleaned);
      setNewAccountName('');
    } catch {
      setAccountError('Não foi possível salvar a conta.');
    } finally {
      setAddingAccount(false);
    }
  }

  return (
    <section className="space-y-6">
      {/* 1. Annual Progress & Statistics Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-blue-50 text-blue-800 rounded-lg shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Progresso Mensal e Estatísticas ({selectedYear})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Evolução de entradas, saídas e saldo líquido de janeiro a dezembro
                {selectedSchoolId ? ' · Filtrado pela escola selecionada' : ''}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Selecionar ano do progresso mensal"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Ano: {yr}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setChartMode('monthly')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Entradas vs Saídas
              </button>
              <button
                type="button"
                onClick={() => setChartMode('cumulative')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === 'cumulative'
                    ? 'bg-white text-blue-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Saldo Acumulado
              </button>
            </div>
          </div>
        </div>

        {/* 4 Annual Statistics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-1">
            <p className="text-xs text-slate-500">Entradas em {selectedYear}</p>
            <p className="font-mono text-lg sm:text-xl font-semibold text-emerald-700 tabular-nums">
              {formatCurrency(annualStats.totalIncome)}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {annualStats.activeMonthCount} {annualStats.activeMonthCount === 1 ? 'mês' : 'meses'} com movimento
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-slate-500">Saídas em {selectedYear}</p>
            <p className="font-mono text-lg sm:text-xl font-semibold text-red-700 tabular-nums">
              {formatCurrency(annualStats.totalExpense)}
            </p>
            <p className="text-[11px] text-slate-500">
              Despesas + repasses de escolas
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-slate-500">Saldo Acumulado no Ano</p>
            <p
              className={`font-mono text-lg sm:text-xl font-semibold tabular-nums ${
                annualStats.totalNet >= 0 ? 'text-slate-900' : 'text-red-700'
              }`}
            >
              {formatCurrency(annualStats.totalNet)}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {annualStats.totalIncome > 0
                ? `Margem anual de ${annualStats.marginPct}%`
                : 'Sem receitas no ano'}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-slate-500">Melhor Mês / Média Mensal</p>
            <p className="font-mono text-lg sm:text-xl font-semibold text-blue-900 tabular-nums">
              {annualStats.bestMonth
                ? `${annualStats.bestMonth.shortLabel} · ${formatCurrency(annualStats.bestMonth.net)}`
                : '—'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Média líquida: {formatCurrency(annualStats.avgMonthlyNet)}/mês
            </p>
          </div>
        </div>

        {/* Active Month Readout & Legend */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-900">
              {activePoint.fullLabel}
            </span>
            <span className="text-emerald-700 font-mono tabular-nums">
              Entradas: {formatCurrency(activePoint.totalIncome)}
            </span>
            <span className="text-red-700 font-mono tabular-nums">
              Saídas: {formatCurrency(activePoint.totalExpense)}
            </span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                activePoint.net >= 0 ? 'text-blue-900' : 'text-red-700'
              }`}
            >
              Saldo do mês: {formatCurrency(activePoint.net)}
            </span>
            <span className="text-slate-600 font-mono tabular-nums">
              Acumulado: {formatCurrency(activePoint.cumulativeNet)}
            </span>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-600 shrink-0">
            {chartMode === 'monthly' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                  Entradas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                  Saídas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-blue-800 inline-block" />
                  Saldo
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-blue-800 inline-block" />
                Progresso Acumulado no Ano
              </span>
            )}
          </div>
        </div>

        {/* SVG Chart */}
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full min-w-[640px] h-64 select-none"
            role="img"
            aria-label={`Gráfico de progresso financeiro mensal de ${selectedYear}`}
          >
            {/* Horizontal grid lines */}
            {yTicks.map((tick, idx) => {
              const y = valueToY(tick);
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={Math.abs(tick) < 0.01 ? undefined : '3 3'}
                    strokeWidth={Math.abs(tick) < 0.01 ? 1.2 : 1}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    fill="#64748b"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                  >
                    {formatCompactAxis(tick)}
                  </text>
                </g>
              );
            })}

            {/* Zero axis highlight if chart has negatives */}
            {chartScale.minVal < 0 && (
              <line
                x1={padL}
                y1={zeroY}
                x2={svgW - padR}
                y2={zeroY}
                stroke="#94a3b8"
                strokeWidth="1.2"
              />
            )}

            {/* Cumulative Area */}
            {chartMode === 'cumulative' && cumulativeAreaPath && (
              <path d={cumulativeAreaPath} fill="rgba(30, 64, 175, 0.10)" />
            )}

            {/* Monthly Column Groups & Bars */}
            {monthlyData.map((m, idx) => {
              const colW = plotW / 12;
              const colX = padL + colW * idx;
              const centerX = colX + colW / 2;
              const isHovered = hoveredMonthIdx === idx;
              const barW = Math.min(16, (colW - 14) / 2);

              const incomeTopY = valueToY(m.totalIncome);
              const incomeH = Math.max(0, zeroY - incomeTopY);
              const expenseTopY = valueToY(m.totalExpense);
              const expenseH = Math.max(0, zeroY - expenseTopY);

              const netTopY = m.net >= 0 ? valueToY(m.net) : zeroY;
              const netH = Math.abs(valueToY(m.net) - zeroY);

              return (
                <g
                  key={m.shortLabel}
                  onMouseEnter={() => setHoveredMonthIdx(idx)}
                  onMouseLeave={() => setHoveredMonthIdx(null)}
                  onClick={() =>
                    setHoveredMonthIdx((prev) => (prev === idx ? null : idx))
                  }
                  className="cursor-pointer"
                >
                  <rect
                    x={colX + 2}
                    y={padT}
                    width={colW - 4}
                    height={plotH}
                    rx={6}
                    fill={isHovered ? 'rgba(241, 245, 249, 0.9)' : 'transparent'}
                  />

                  {chartMode === 'monthly' ? (
                    <>
                      <rect
                        x={centerX - barW - 1.5}
                        y={incomeTopY}
                        width={barW}
                        height={incomeH}
                        rx={3}
                        fill={isHovered ? '#047857' : '#059669'}
                      />
                      <rect
                        x={centerX + 1.5}
                        y={expenseTopY}
                        width={barW}
                        height={expenseH}
                        rx={3}
                        fill={isHovered ? '#b91c1c' : '#dc2626'}
                      />
                    </>
                  ) : (
                    <rect
                      x={centerX - 7}
                      y={netTopY}
                      width={14}
                      height={netH}
                      rx={3}
                      fill={
                        m.net >= 0
                          ? isHovered
                            ? '#047857'
                            : 'rgba(5, 150, 105, 0.45)'
                          : isHovered
                          ? '#b91c1c'
                          : 'rgba(220, 38, 38, 0.45)'
                      }
                    />
                  )}

                  <text
                    x={centerX}
                    y={svgH - 12}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isHovered ? '700' : '500'}
                    fill={isHovered ? '#0f172a' : '#64748b'}
                  >
                    {m.shortLabel}
                  </text>
                </g>
              );
            })}

            {/* Trend Line & Dots */}
            <polyline
              fill="none"
              stroke="#1e40af"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={trendPolylinePoints}
              pointerEvents="none"
            />

            {monthlyData.map((m, idx) => {
              const colW = plotW / 12;
              const cx = padL + colW * idx + colW / 2;
              const val = chartMode === 'monthly' ? m.net : m.cumulativeNet;
              const cy = valueToY(val);
              const isHovered = hoveredMonthIdx === idx;
              return (
                <circle
                  key={`dot-${m.shortLabel}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : 3.2}
                  fill="#ffffff"
                  stroke="#1e40af"
                  strokeWidth={isHovered ? 2.5 : 2}
                  pointerEvents="none"
                />
              );
            })}
          </svg>
        </div>

        {/* Toggleable Month-by-Month Table */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowMonthlyTable((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-800 hover:text-blue-900 cursor-pointer"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>
              {showMonthlyTable
                ? `Ocultar detalhamento mensal de ${selectedYear}`
                : `Ver tabela mensal completa de ${selectedYear}`}
            </span>
            {showMonthlyTable ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showMonthlyTable && (
            <div className="mt-3 overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="py-2 px-3.5">Mês</th>
                    <th className="py-2 px-3 text-right">Entradas</th>
                    <th className="py-2 px-3 text-right">Saídas</th>
                    <th className="py-2 px-3 text-right">Saldo do Mês</th>
                    <th className="py-2 px-3.5 text-right">Acumulado no Ano</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {monthlyData.map((m) => (
                    <tr key={m.shortLabel} className="hover:bg-slate-50">
                      <td className="py-2 px-3.5 font-medium text-slate-800">
                        {FULL_MONTHS[m.monthIndex]}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(m.totalIncome)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700">
                        {formatCurrency(m.totalExpense)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-mono font-semibold tabular-nums ${
                          m.net >= 0 ? 'text-slate-900' : 'text-red-700'
                        }`}
                      >
                        {formatCurrency(m.net)}
                      </td>
                      <td
                        className={`py-2 px-3.5 text-right font-mono font-semibold tabular-nums ${
                          m.cumulativeNet >= 0 ? 'text-blue-900' : 'text-red-700'
                        }`}
                      >
                        {formatCurrency(m.cumulativeNet)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 2. Accounts Accounting Section (Entradas e Saídas por Conta) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-slate-100 text-slate-800 rounded-lg shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Contas Contabilizadas (Entradas e Saídas)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Veja em quais contas bancárias ou caixas estão entrando e saindo os valores · Filtro atual: {periodLabel}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleCreateAccountSubmit}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              maxLength={60}
              value={newAccountName}
              onChange={(e) => {
                setNewAccountName(e.target.value);
                if (accountError) setAccountError('');
              }}
              placeholder="Ex.: Banco Nubank, Itaú..."
              aria-label="Nome da nova conta financeira"
              className="w-48 sm:w-56 px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
            <button
              type="submit"
              disabled={addingAccount}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingAccount ? 'Adicionando...' : 'Nova Conta'}</span>
            </button>
          </form>
        </div>

        {accountError && (
          <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            {accountError}
          </div>
        )}

        {selectedAccountFilter && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
            <span>
              Mostrando lançamentos contabilizados na conta{' '}
              <strong>{selectedAccountFilter}</strong>.
            </span>
            <button
              type="button"
              onClick={() => onSelectAccountFilter('')}
              className="font-semibold underline underline-offset-4 hover:text-blue-950 cursor-pointer"
            >
              Limpar filtro
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                <th className="py-2.5 px-4">Conta</th>
                <th className="py-2.5 px-3 text-right">Entradas</th>
                <th className="py-2.5 px-3 text-right">Saídas</th>
                <th className="py-2.5 px-3 hidden md:table-cell w-44">Fluxo Visual</th>
                <th className="py-2.5 px-3 text-right">Saldo da Conta</th>
                <th className="py-2.5 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {accountSummary.map((item) => {
                const isSelected = selectedAccountFilter === item.account;
                const isCustomRemovable =
                  customAccounts.includes(item.account) &&
                  item.inflowCount === 0 &&
                  item.outflowCount === 0;
                const inPct = Math.round((item.inflows / maxAccountFlow) * 100);
                const outPct = Math.round((item.outflows / maxAccountFlow) * 100);

                return (
                  <tr
                    key={item.account}
                    className={`transition-colors ${
                      isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          onSelectAccountFilter(isSelected ? '' : item.account)
                        }
                        className="text-left group cursor-pointer"
                      >
                        <div className="flex items-center gap-2 font-semibold text-slate-900 group-hover:text-blue-800">
                          {item.account.toLowerCase().includes('banco') ||
                          item.account.toLowerCase().includes('conta') ? (
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <Wallet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span>{item.account}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {item.inflowCount}{' '}
                          {item.inflowCount === 1 ? 'entrada' : 'entradas'} ·{' '}
                          {item.outflowCount}{' '}
                          {item.outflowCount === 1 ? 'saída' : 'saídas'}
                          {item.studentInflows > 0
                            ? ` · Alunos: ${formatCurrency(item.studentInflows)}`
                            : ''}
                        </div>
                      </button>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                      + {formatCurrency(item.inflows)}
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                      - {formatCurrency(item.outflows)}
                    </td>

                    <td className="py-3 px-3 hidden md:table-cell">
                      <div className="space-y-1.5">
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${inPct}%` }}
                          />
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-red-600 rounded-full"
                            style={{ width: `${outPct}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        item.balance >= 0 ? 'text-slate-900' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(item.balance)}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectAccountFilter(isSelected ? '' : item.account)
                          }
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-blue-800 text-white border-blue-800'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {isSelected ? 'Filtrando' : 'Filtrar'}
                        </button>
                        {isCustomRemovable && (
                          <button
                            type="button"
                            onClick={() => void onRemoveCustomAccount(item.account)}
                            title={`Remover conta ${item.account}`}
                            aria-label={`Remover conta ${item.account}`}
                            className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/70 font-semibold">
                <td className="py-2.5 px-4 text-slate-700">Total Geral das Contas</td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                  + {formatCurrency(accountSummary.reduce((s, i) => s + i.inflows, 0))}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                  - {formatCurrency(accountSummary.reduce((s, i) => s + i.outflows, 0))}
                </td>
                <td className="py-2.5 px-3 hidden md:table-cell" />
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                  {formatCurrency(accountSummary.reduce((s, i) => s + i.balance, 0))}
                </td>
                <td className="py-2.5 px-4" />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  );
}
