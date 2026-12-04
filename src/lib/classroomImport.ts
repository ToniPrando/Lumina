import * as XLSX from 'xlsx';
import type { ClassroomPeriod, PackageType, PaymentStatus } from '../types';
import { clampText, sanitizeReferenceCode } from './format';

export interface ImportedStudentEntry {
  name: string;
  guardianName: string;
  guardianPhone: string;
  photoTaken: boolean;
  paymentStatus: PaymentStatus;
  packageType: PackageType;
  referenceCode: string;
}

export interface ImportedClassroomGroup {
  classroomName: string;
  period: ClassroomPeriod;
  teacherName: string;
  students: ImportedStudentEntry[];
}

function normalizeHeader(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizePeriod(raw: string): ClassroomPeriod {
  const n = normalizeHeader(raw);
  if (n.includes('tarde') || n.includes('vespertino')) return 'Tarde';
  if (n.includes('integral')) return 'Integral';
  if (n.includes('noite') || n.includes('noturno')) return 'Noite';
  return 'Manhã';
}

function parseBoolPhoto(raw: string): boolean {
  const n = normalizeHeader(raw);
  return (
    n === 'sim' ||
    n === 's' ||
    n === 'ok' ||
    n === 'x' ||
    n === 'true' ||
    n === '1' ||
    n.includes('fotografad') ||
    n.includes('fez')
  );
}

function parsePayment(raw: string): PaymentStatus {
  const n = normalizeHeader(raw);
  if (n === 'pago' || n === 'sim' || n === 's' || n === 'ok' || n === 'paid' || n === '1') {
    return 'paid';
  }
  return 'pending';
}

function parsePackage(raw: string): PackageType {
  const n = normalizeHeader(raw);
  if (n.includes('kit')) return 'kit';
  if (n.includes('indiv')) return 'individual';
  return 'none';
}

function extractPeriodAndTeacherFromHeader(rawHeader: string): {
  classroomName: string;
  period: ClassroomPeriod;
  teacherName: string;
} {
  let text = rawHeader
    .replace(/^#+\s*/, '')
    .replace(/^(turma|sala|classe)\s*:\s*/i, '')
    .trim();

  let period: ClassroomPeriod = 'Manhã';
  let teacherName = '';

  const teacherMatch = text.match(/(?:[-–|]\s*)?(?:prof(?:essora?)?\.?\s*:?\s*)([^(\-–|]+)$/i);
  if (teacherMatch) {
    teacherName = clampText(teacherMatch[1], 100);
    text = text.slice(0, teacherMatch.index).trim();
  }

  const periodRegex = /(?:\((manh[aã]|tarde|integral|noite|vespertino|matutino|noturno)\)|[-–|]\s*(manh[aã]|tarde|integral|noite|vespertino|matutino|noturno))\s*$/i;
  const periodMatch = text.match(periodRegex);
  if (periodMatch) {
    period = normalizePeriod(periodMatch[1] || periodMatch[2] || '');
    text = text.slice(0, periodMatch.index).trim();
  }

  return {
    classroomName: clampText(text.replace(/[:\-–|]+$/, '').trim(), 80),
    period,
    teacherName,
  };
}

function findColumnKey(keys: string[], candidates: string[]): string | undefined {
  const normalized = keys.map((k) => ({ original: k, norm: normalizeHeader(k) }));
  for (const candidate of candidates) {
    const exact = normalized.find((k) => k.norm === candidate);
    if (exact) return exact.original;
  }
  for (const candidate of candidates) {
    const partial = normalized.find((k) => k.norm.includes(candidate));
    if (partial) return partial.original;
  }
  return undefined;
}

export function parseClassroomImportFile(buffer: ArrayBuffer): ImportedClassroomGroup[] {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const groupsMap = new Map<string, ImportedClassroomGroup>();

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
    });
    if (rows.length === 0) continue;

    const firstRowKeys = Object.keys(rows[0]);
    const colClassroom = findColumnKey(firstRowKeys, [
      'turma',
      'sala de aula',
      'sala',
      'classe',
      'serie',
      'ano',
    ]);
    const colPeriod = findColumnKey(firstRowKeys, ['periodo', 'turno', 'horario']);
    const colTeacher = findColumnKey(firstRowKeys, ['professor', 'professora', 'docente']);
    const colStudent = findColumnKey(firstRowKeys, [
      'nome do aluno',
      'aluno',
      'aluna',
      'crianca',
      'estudante',
      'nome',
    ]);
    const colGuardian = findColumnKey(firstRowKeys, [
      'responsavel',
      'pai',
      'mae',
      'filiacao',
    ]);
    const colPhone = findColumnKey(firstRowKeys, [
      'telefone',
      'whatsapp',
      'celular',
      'fone',
      'contato',
    ]);
    const colPhoto = findColumnKey(firstRowKeys, ['ensaio', 'tirou foto', 'foto', 'fotografado']);
    const colPayment = findColumnKey(firstRowKeys, ['pagamento', 'pago', 'status pagamento']);
    const colPackage = findColumnKey(firstRowKeys, ['pacote', 'opcao', 'escolha', 'kit']);
    const colReference = findColumnKey(firstRowKeys, ['referencia', 'ref', 'codigo', 'cod']);

    const genericSheet = /^(planilha\d*|sheet\d*|dados|alunos|turmas)$/i.test(
      sheetName.trim()
    );
    const fallbackClassroom = !genericSheet ? clampText(sheetName, 80) : '';

    for (const row of rows) {
      const rawClassroom = colClassroom
        ? String(row[colClassroom] ?? '').trim()
        : fallbackClassroom;
      const rawStudent = colStudent ? String(row[colStudent] ?? '').trim() : '';
      const rawPeriod = colPeriod ? String(row[colPeriod] ?? '').trim() : '';
      const rawTeacher = colTeacher ? String(row[colTeacher] ?? '').trim() : '';
      const rawGuardian = colGuardian ? String(row[colGuardian] ?? '').trim() : '';
      const rawPhone = colPhone ? String(row[colPhone] ?? '').trim() : '';
      const rawPhoto = colPhoto ? String(row[colPhoto] ?? '').trim() : '';
      const rawPayment = colPayment ? String(row[colPayment] ?? '').trim() : '';
      const rawPackage = colPackage ? String(row[colPackage] ?? '').trim() : '';
      const rawReference = colReference ? String(row[colReference] ?? '').trim() : '';

      const classroomName = clampText(rawClassroom, 80);
      if (!classroomName) continue;

      const key = classroomName.toLowerCase();
      let group = groupsMap.get(key);
      if (!group) {
        group = {
          classroomName,
          period: rawPeriod ? normalizePeriod(rawPeriod) : 'Manhã',
          teacherName: clampText(rawTeacher, 100),
          students: [],
        };
        groupsMap.set(key, group);
      } else {
        if (rawPeriod && group.period === 'Manhã') {
          group.period = normalizePeriod(rawPeriod);
        }
        if (rawTeacher && !group.teacherName) {
          group.teacherName = clampText(rawTeacher, 100);
        }
      }

      const studentName = clampText(rawStudent, 140);
      if (studentName) {
        group.students.push({
          name: studentName,
          guardianName: clampText(rawGuardian, 120),
          guardianPhone: clampText(rawPhone, 40),
          photoTaken: rawPhoto ? parseBoolPhoto(rawPhoto) : false,
          paymentStatus: rawPayment ? parsePayment(rawPayment) : 'pending',
          packageType: rawPackage ? parsePackage(rawPackage) : 'none',
          referenceCode: rawReference ? sanitizeReferenceCode(rawReference) : '',
        });
      }
    }
  }

  return Array.from(groupsMap.values());
}

export function parseClassroomImportText(rawText: string): ImportedClassroomGroup[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd());

  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  const delimitedCount = nonEmpty.filter((l) => /[\t;|]/.test(l)).length;
  if (delimitedCount >= Math.ceil(nonEmpty.length * 0.6)) {
    const groupsMap = new Map<string, ImportedClassroomGroup>();
    for (let idx = 0; idx < nonEmpty.length; idx += 1) {
      const line = nonEmpty[idx];
      const delimiter = line.includes('\t')
        ? '\t'
        : line.includes(';')
        ? ';'
        : '|';
      const parts = line.split(delimiter).map((p) => p.trim());
      if (parts.length < 2) continue;

      if (
        idx === 0 &&
        normalizeHeader(parts[0]).includes('turma') &&
        (normalizeHeader(parts[1]).includes('aluno') ||
          normalizeHeader(parts[1]).includes('nome') ||
          normalizeHeader(parts[1]).includes('crianca') ||
          normalizeHeader(parts[1]).includes('periodo'))
      ) {
        continue;
      }

      const classroomName = clampText(parts[0], 80);
      if (!classroomName) continue;

      let period: ClassroomPeriod = 'Manhã';
      let studentName = '';
      let guardianName = '';
      let guardianPhone = '';

      const maybePeriod = parts[1];
      if (
        parts.length >= 3 &&
        /^(manh[aã]|tarde|integral|noite|vespertino|matutino|noturno)$/i.test(
          normalizeHeader(maybePeriod)
        )
      ) {
        period = normalizePeriod(maybePeriod);
        studentName = clampText(parts[2] ?? '', 140);
        guardianName = clampText(parts[3] ?? '', 120);
        guardianPhone = clampText(parts[4] ?? '', 40);
      } else {
        studentName = clampText(parts[1] ?? '', 140);
        guardianName = clampText(parts[2] ?? '', 120);
        guardianPhone = clampText(parts[3] ?? '', 40);
      }

      const key = classroomName.toLowerCase();
      let group = groupsMap.get(key);
      if (!group) {
        group = {
          classroomName,
          period,
          teacherName: '',
          students: [],
        };
        groupsMap.set(key, group);
      }
      if (studentName) {
        group.students.push({
          name: studentName,
          guardianName,
          guardianPhone,
          photoTaken: false,
          paymentStatus: 'pending',
          packageType: 'none',
          referenceCode: '',
        });
      }
    }
    return Array.from(groupsMap.values());
  }

  const groupsMap = new Map<string, ImportedClassroomGroup>();
  let currentGroup: ImportedClassroomGroup | null = null;
  let expectHeader = true;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      expectHeader = true;
      continue;
    }

    const explicitHeader = /^(#|turma\s*:|sala\s*:)/i.test(trimmed);
    if (expectHeader || explicitHeader || !currentGroup) {
      const parsed = extractPeriodAndTeacherFromHeader(trimmed);
      if (!parsed.classroomName) continue;
      const key = parsed.classroomName.toLowerCase();
      let existing = groupsMap.get(key);
      if (!existing) {
        existing = {
          classroomName: parsed.classroomName,
          period: parsed.period,
          teacherName: parsed.teacherName,
          students: [],
        };
        groupsMap.set(key, existing);
      }
      currentGroup = existing;
      expectHeader = false;
      continue;
    }

    const cleanStudent = trimmed.replace(/^(?:\d+[.)]\s*|[-*•]\s*)/, '').trim();
    const studentName = clampText(cleanStudent, 140);
    if (studentName) {
      currentGroup.students.push({
        name: studentName,
        guardianName: '',
        guardianPhone: '',
        photoTaken: false,
        paymentStatus: 'pending',
        packageType: 'none',
        referenceCode: '',
      });
    }
  }

  return Array.from(groupsMap.values());
}

export function mergeClassroomGroups(
  existing: ImportedClassroomGroup[],
  incoming: ImportedClassroomGroup[]
): ImportedClassroomGroup[] {
  const map = new Map<string, ImportedClassroomGroup>();
  for (const g of existing) {
    map.set(g.classroomName.trim().toLowerCase(), {
      ...g,
      students: [...g.students],
    });
  }
  for (const g of incoming) {
    const key = g.classroomName.trim().toLowerCase();
    const current = map.get(key);
    if (!current) {
      map.set(key, {
        ...g,
        students: [...g.students],
      });
    } else {
      const existingNames = new Set(
        current.students.map((s) => s.name.trim().toLowerCase())
      );
      for (const st of g.students) {
        if (!existingNames.has(st.name.trim().toLowerCase())) {
          current.students.push(st);
          existingNames.add(st.name.trim().toLowerCase());
        }
      }
      if (!current.teacherName && g.teacherName) {
        current.teacherName = g.teacherName;
      }
    }
  }
  return Array.from(map.values());
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function isSpreadsheetFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.csv')
  );
}

export async function extractRosterFromDocuments(
  files: File[],
  textNotes: string
): Promise<ImportedClassroomGroup[]> {
  const trimmedNotes = textNotes.trim();
  const allSpreadsheets =
    files.length > 0 && files.every(isSpreadsheetFile) && !trimmedNotes;

  if (allSpreadsheets) {
    let combined: ImportedClassroomGroup[] = [];
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      const parsed = parseClassroomImportFile(buffer);
      combined = mergeClassroomGroups(combined, parsed);
    }
    if (combined.length > 0 && combined.some((g) => g.students.length > 0)) {
      return combined;
    }
  }

  const encodedFiles = await Promise.all(
    files.map(async (file) => {
      const buffer = await file.arrayBuffer();
      return {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64: arrayBufferToBase64(buffer),
      };
    })
  );

  const response = await fetch('/api/extract-roster', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: encodedFiles,
      textNotes: trimmedNotes,
    }),
  });

  const data = (await response.json()) as {
    groups?: ImportedClassroomGroup[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.error || 'Erro ao processar os documentos enviados.');
  }

  return Array.isArray(data.groups)
    ? data.groups.map((g) => ({
        ...g,
        students: (Array.isArray(g.students) ? g.students : []).map((s) => ({
          ...s,
          referenceCode: sanitizeReferenceCode(String(s.referenceCode ?? '')),
        })),
      }))
    : [];
}

export function downloadClassroomsTemplateExcel(): void {
  const sampleRows = [
    {
      Turma: '1º Ano A',
      Período: 'Manhã',
      Professor: 'Prof. Mariana',
      Aluno: 'Ana Clara Souza',
      Responsável: 'Carlos Souza',
      Telefone: '(11) 99999-0001',
    },
    {
      Turma: '1º Ano A',
      Período: 'Manhã',
      Professor: 'Prof. Mariana',
      Aluno: 'Bernardo Oliveira',
      Responsável: 'Patrícia Oliveira',
      Telefone: '(11) 99999-0002',
    },
    {
      Turma: 'Jardim II',
      Período: 'Tarde',
      Professor: 'Prof. Beatriz',
      Aluno: 'Camila Santos',
      Responsável: 'Roberto Santos',
      Telefone: '(11) 99999-0003',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 12 },
    { wch: 20 },
    { wch: 26 },
    { wch: 22 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Turmas e Alunos');
  XLSX.writeFile(wb, 'Modelo_Importacao_Turmas_Alunos.xlsx');
}
