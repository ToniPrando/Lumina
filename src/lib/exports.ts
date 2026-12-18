import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Classroom, School, Student, Transaction } from '../types';
import { formatCurrency, formatDateBR, packageLabel, paymentLabel, todayISO } from './format';

interface SchoolExportParams {
  studioName: string;
  schools: School[];
  classrooms: Classroom[];
  students: Student[];
  filterLabel: string;
}

export function exportSchoolsAndStudentsExcel({
  studioName,
  schools,
  classrooms,
  students,
  filterLabel,
}: SchoolExportParams): void {
  const schoolMap = new Map(schools.map((s) => [s.id, s]));
  const classroomMap = new Map(classrooms.map((c) => [c.id, c]));

  const summaryRows = schools.map((school) => {
    const schoolClassrooms = classrooms.filter((c) => c.schoolId === school.id);
    const schoolStudents = students.filter((st) => st.schoolId === school.id);
    const photographed = schoolStudents.filter((st) => st.photoTaken).length;
    const individualCount = schoolStudents.filter((st) => st.packageType === 'individual').length;
    const kitCount = schoolStudents.filter((st) => st.packageType === 'kit').length;
    const paidCount = schoolStudents.filter((st) => st.paymentStatus === 'paid').length;
    const pendingCount = schoolStudents.filter(
      (st) => st.paymentStatus === 'pending' && st.packageType !== 'none'
    ).length;
    const paidRevenue = schoolStudents
      .filter((st) => st.paymentStatus === 'paid')
      .reduce((acc, st) => acc + st.amount, 0);
    const pendingRevenue = schoolStudents
      .filter((st) => st.paymentStatus === 'pending' && st.packageType !== 'none')
      .reduce((acc, st) => acc + st.amount, 0);

    return {
      Escola: school.name,
      Cidade: school.city || '—',
      'Data da Sessão': formatDateBR(school.sessionDate),
      Turmas: schoolClassrooms.length,
      'Total de Alunos': schoolStudents.length,
      Fotografados: photographed,
      'Não Fotografados': schoolStudents.length - photographed,
      'Fotos Individuais': individualCount,
      'Kits de Fotos': kitCount,
      Pagos: paidCount,
      Pendentes: pendingCount,
      'Receita Recebida (R$)': paidRevenue,
      'A Receber (R$)': pendingRevenue,
    };
  });

  const studentRows = students.map((st) => {
    const school = schoolMap.get(st.schoolId);
    const classroom = classroomMap.get(st.classroomId);
    return {
      Escola: school?.name ?? '—',
      Turma: classroom?.name ?? '—',
      Período: classroom?.period ?? '—',
      Aluno: st.name,
      Responsável: st.guardianName || '—',
      Telefone: st.guardianPhone || '—',
      'Tirou Foto': st.photoTaken ? 'Sim' : 'Não',
      'Pacote Escolhido': packageLabel(st.packageType),
      Referência: st.referenceCode || '—',
      Pagamento: paymentLabel(st.paymentStatus),
      'Valor (R$)': st.amount,
      Observações: st.notes || '',
    };
  });

  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet(
    summaryRows.length > 0
      ? summaryRows
      : [{ Info: `Nenhum dado encontrado (${filterLabel})` }]
  );
  summarySheet['!cols'] = [
    { wch: 28 },
    { wch: 18 },
    { wch: 15 },
    { wch: 10 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 20 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Resumo Escolas');

  const studentsSheet = XLSX.utils.json_to_sheet(
    studentRows.length > 0
      ? studentRows
      : [{ Info: `Nenhum aluno encontrado (${filterLabel})` }]
  );
  studentsSheet['!cols'] = [
    { wch: 26 },
    { wch: 16 },
    { wch: 12 },
    { wch: 26 },
    { wch: 24 },
    { wch: 16 },
    { wch: 12 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, studentsSheet, 'Alunos e Fotos');

  const safeStudio = studioName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MOMENTAI';
  XLSX.writeFile(wb, `${safeStudio}_Escolas_Alunos_${todayISO()}.xlsx`);
}

export function exportSchoolsAndStudentsPdf({
  studioName,
  schools,
  classrooms,
  students,
  filterLabel,
}: SchoolExportParams): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const schoolMap = new Map(schools.map((s) => [s.id, s]));
  const classroomMap = new Map(classrooms.map((c) => [c.id, c]));

  const totalStudents = students.length;
  const photographed = students.filter((s) => s.photoTaken).length;
  const kits = students.filter((s) => s.packageType === 'kit').length;
  const individuals = students.filter((s) => s.packageType === 'individual').length;
  const paidTotal = students
    .filter((s) => s.paymentStatus === 'paid')
    .reduce((sum, s) => sum + s.amount, 0);
  const pendingTotal = students
    .filter((s) => s.paymentStatus === 'pending' && s.packageType !== 'none')
    .reduce((sum, s) => sum + s.amount, 0);

  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(`${studioName} — Relatório de Escolas, Turmas e Alunos`, 14, 15);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Filtro: ${filterLabel}   |   Emitido em: ${formatDateBR(todayISO())}`,
    14,
    22
  );

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Alunos: ${totalStudents}   |   Fotografados: ${photographed}   |   Individuais: ${individuals}   |   Kits: ${kits}   |   Recebido: ${formatCurrency(paidTotal)}   |   A Receber: ${formatCurrency(pendingTotal)}`,
    14,
    29
  );

  const bodyRows = students.map((st) => {
    const school = schoolMap.get(st.schoolId);
    const classroom = classroomMap.get(st.classroomId);
    return [
      school?.name ?? '—',
      classroom ? `${classroom.name} (${classroom.period})` : '—',
      st.name,
      st.guardianName || '—',
      st.photoTaken ? 'Sim' : 'Não',
      packageLabel(st.packageType),
      st.referenceCode || '—',
      paymentLabel(st.paymentStatus),
      formatCurrency(st.amount),
    ];
  });

  autoTable(doc, {
    startY: 34,
    head: [
      ['Escola', 'Turma', 'Aluno', 'Responsável', 'Fez Ensaio', 'Pacote', 'Referência', 'Pagamento', 'Valor'],
    ],
    body:
      bodyRows.length > 0
        ? bodyRows
        : [['—', '—', 'Nenhum aluno registrado para o filtro atual', '—', '—', '—', '—', '—', 'R$ 0,00']],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      8: { halign: 'right' },
    },
  });

  const safeStudio = studioName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MOMENTAI';
  doc.save(`${safeStudio}_Escolas_Alunos_${todayISO()}.pdf`);
}

interface FinanceExportParams {
  studioName: string;
  schools: School[];
  students: Student[];
  transactions: Transaction[];
  periodLabel: string;
  selectedSchoolId: string;
}

interface UnifiedFinanceRow {
  date: string;
  type: 'Receita' | 'Despesa';
  origin: string;
  description: string;
  category: string;
  schoolName: string;
  account: string;
  method: string;
  amount: number;
}

function buildFinanceData({
  schools,
  students,
  transactions,
  selectedSchoolId,
}: Omit<FinanceExportParams, 'studioName' | 'periodLabel'>) {
  const schoolMap = new Map(schools.map((s) => [s.id, s]));

  // Paid students grouped by school so the ledger stays crisp and reconciled
  const paidStudents = students.filter(
    (st) =>
      st.paymentStatus === 'paid' &&
      st.amount > 0 &&
      (!selectedSchoolId || st.schoolId === selectedSchoolId)
  );

  const studentRevenueBySchool = schools
    .filter((s) => !selectedSchoolId || s.id === selectedSchoolId)
    .map((school) => {
      const schoolPaid = paidStudents.filter((st) => st.schoolId === school.id);
      const total = schoolPaid.reduce((sum, st) => sum + st.amount, 0);
      const kits = schoolPaid.filter((st) => st.packageType === 'kit').length;
      const individuals = schoolPaid.filter((st) => st.packageType === 'individual').length;
      const sharePercent = Math.min(100, Math.max(0, Number(school.schoolSharePercent ?? 0) || 0));
      const schoolShareAmount = Math.round(total * (sharePercent / 100) * 100) / 100;
      return {
        school,
        paidCount: schoolPaid.length,
        kits,
        individuals,
        total,
        sharePercent,
        schoolShareAmount,
      };
    })
    .filter((item) => item.paidCount > 0 || item.total > 0);

  const rows: UnifiedFinanceRow[] = [];

  for (const group of studentRevenueBySchool) {
    const schoolAccount = group.school.paymentAccount?.trim() || 'Caixa Principal';
    rows.push({
      date: group.school.sessionDate || todayISO(),
      type: 'Receita',
      origin: 'Alunos Pagos',
      description: `Pagamentos de alunos (${group.paidCount} pagos · ${group.kits} kits · ${group.individuals} individuais)`,
      category: 'Fotografia Escolar',
      schoolName: group.school.name,
      account: schoolAccount,
      method: 'Consolidado',
      amount: group.total,
    });
    if (group.schoolShareAmount > 0) {
      rows.push({
        date: group.school.sessionDate || todayISO(),
        type: 'Despesa',
        origin: 'Repasse Escola',
        description: `Porcentagem destinada à escola (${group.sharePercent}%)`,
        category: 'Repasse da Escola',
        schoolName: group.school.name,
        account: schoolAccount,
        method: 'Automático',
        amount: group.schoolShareAmount,
      });
    }
  }

  for (const tx of transactions) {
    if (selectedSchoolId && tx.schoolId !== selectedSchoolId) continue;
    const school = tx.schoolId ? schoolMap.get(tx.schoolId) : undefined;
    rows.push({
      date: tx.date,
      type: tx.type === 'income' ? 'Receita' : 'Despesa',
      origin: 'Lançamento Manual',
      description: tx.description,
      category: tx.category,
      schoolName: school?.name ?? 'Geral do Estúdio',
      account: tx.account?.trim() || 'Caixa Principal',
      method: tx.paymentMethod,
      amount: tx.amount,
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));

  const studentIncomeTotal = paidStudents.reduce((sum, st) => sum + st.amount, 0);
  const totalSchoolShare = studentRevenueBySchool.reduce(
    (sum, item) => sum + item.schoolShareAmount,
    0
  );
  const manualIncomeTotal = transactions
    .filter((t) => t.type === 'income' && (!selectedSchoolId || t.schoolId === selectedSchoolId))
    .reduce((sum, t) => sum + t.amount, 0);
  const totalIncome = studentIncomeTotal + manualIncomeTotal;

  const totalExpense = transactions
    .filter((t) => t.type === 'expense' && (!selectedSchoolId || t.schoolId === selectedSchoolId))
    .reduce((sum, t) => sum + t.amount, 0);

  const netBalance = totalIncome - totalExpense - totalSchoolShare;
  const pendingReceivable = students
    .filter(
      (st) =>
        st.paymentStatus === 'pending' &&
        st.packageType !== 'none' &&
        (!selectedSchoolId || st.schoolId === selectedSchoolId)
    )
    .reduce((sum, st) => sum + st.amount, 0);

  return {
    rows,
    studentRevenueBySchool,
    studentIncomeTotal,
    totalSchoolShare,
    manualIncomeTotal,
    totalIncome,
    totalExpense,
    netBalance,
    pendingReceivable,
  };
}

export function exportFinanceExcel(params: FinanceExportParams): void {
  const {
    rows,
    studentRevenueBySchool,
    studentIncomeTotal,
    totalSchoolShare,
    manualIncomeTotal,
    totalIncome,
    totalExpense,
    netBalance,
    pendingReceivable,
  } = buildFinanceData(params);

  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet([
    { Indicador: 'Período / Filtro', Valor: params.periodLabel },
    { Indicador: 'Receita de Alunos Pagos (R$)', Valor: studentIncomeTotal },
    { Indicador: 'Outras Receitas Manuais (R$)', Valor: manualIncomeTotal },
    { Indicador: 'Total de Receitas (R$)', Valor: totalIncome },
    { Indicador: 'Repasse às Escolas (%) (R$)', Valor: totalSchoolShare },
    { Indicador: 'Despesas Registradas (R$)', Valor: totalExpense },
    { Indicador: 'Saldo Líquido (R$)', Valor: netBalance },
    { Indicador: 'A Receber de Alunos Pendentes (R$)', Valor: pendingReceivable },
  ]);
  summarySheet['!cols'] = [{ wch: 36 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Resumo Financeiro');

  const ledgerRows = rows.map((r) => ({
    Data: formatDateBR(r.date),
    Tipo: r.type,
    Origem: r.origin,
    Descrição: r.description,
    Categoria: r.category,
    Escola: r.schoolName,
    Conta: r.account,
    'Forma de Pagamento': r.method,
    'Valor (R$)': r.type === 'Despesa' ? -r.amount : r.amount,
  }));
  const ledgerSheet = XLSX.utils.json_to_sheet(
    ledgerRows.length > 0 ? ledgerRows : [{ Info: 'Nenhum lançamento financeiro no período.' }]
  );
  ledgerSheet['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 18 },
    { wch: 42 },
    { wch: 20 },
    { wch: 26 },
    { wch: 22 },
    { wch: 18 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, ledgerSheet, 'Receitas e Despesas');

  const schoolRows = studentRevenueBySchool.map((item) => {
    const schoolExpenses = params.transactions
      .filter((t) => t.type === 'expense' && t.schoolId === item.school.id)
      .reduce((sum, t) => sum + t.amount, 0);
    const schoolExtraIncome = params.transactions
      .filter((t) => t.type === 'income' && t.schoolId === item.school.id)
      .reduce((sum, t) => sum + t.amount, 0);
    return {
      Escola: item.school.name,
      'Alunos Pagos': item.paidCount,
      'Individuais Pagos': item.individuals,
      'Kits Pagos': item.kits,
      'Receita Alunos (R$)': item.total,
      '% Escola': item.sharePercent,
      'Repasse Escola (R$)': item.schoolShareAmount,
      'Outras Receitas (R$)': schoolExtraIncome,
      'Despesas da Escola (R$)': schoolExpenses,
      'Resultado Líquido (R$)':
        item.total + schoolExtraIncome - item.schoolShareAmount - schoolExpenses,
    };
  });
  const schoolSheet = XLSX.utils.json_to_sheet(
    schoolRows.length > 0 ? schoolRows : [{ Info: 'Nenhuma receita por escola registrada.' }]
  );
  schoolSheet['!cols'] = [
    { wch: 28 },
    { wch: 14 },
    { wch: 18 },
    { wch: 14 },
    { wch: 20 },
    { wch: 12 },
    { wch: 20 },
    { wch: 20 },
    { wch: 22 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, schoolSheet, 'Por Escola');

  const safeStudio = params.studioName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MOMENTAI';
  XLSX.writeFile(wb, `${safeStudio}_Financeiro_${todayISO()}.xlsx`);
}

export function exportFinancePdf(params: FinanceExportParams): void {
  const {
    rows,
    totalSchoolShare,
    totalIncome,
    totalExpense,
    netBalance,
    pendingReceivable,
  } = buildFinanceData(params);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(`${params.studioName} — Relatório Financeiro`, 14, 16);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Filtro: ${params.periodLabel}   |   Emitido em: ${formatDateBR(todayISO())}`,
    14,
    23
  );

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Receitas: ${formatCurrency(totalIncome)}   |   Despesas: ${formatCurrency(totalExpense)}   |   Repasse Escolas: ${formatCurrency(totalSchoolShare)}   |   Saldo: ${formatCurrency(netBalance)}`,
    14,
    31
  );
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`A receber de alunos pendentes: ${formatCurrency(pendingReceivable)}`, 14, 37);

  const bodyRows = rows.map((r) => [
    formatDateBR(r.date),
    r.type,
    r.description,
    r.category,
    r.schoolName,
    r.account,
    r.type === 'Despesa' ? `- ${formatCurrency(r.amount)}` : formatCurrency(r.amount),
  ]);

  autoTable(doc, {
    startY: 43,
    head: [['Data', 'Tipo', 'Descrição', 'Categoria', 'Escola', 'Conta', 'Valor']],
    body:
      bodyRows.length > 0
        ? bodyRows
        : [['—', '—', 'Nenhum lançamento financeiro encontrado', '—', '—', '—', 'R$ 0,00']],
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      6: { halign: 'right' },
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 60;
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Saldo Líquido Final: ${formatCurrency(netBalance)}`, 14, finalY + 10);

  const safeStudio = params.studioName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MOMENTAI';
  doc.save(`${safeStudio}_Financeiro_${todayISO()}.pdf`);
}
