import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '30mb' }));

interface UploadedDocPayload {
  name: string;
  mimeType: string;
  dataBase64: string;
}

interface ExtractRosterRequestBody {
  files?: UploadedDocPayload[];
  textNotes?: string;
}

interface ExtractedStudent {
  name: string;
  guardianName: string;
  guardianPhone: string;
  photoTaken: boolean;
  paymentStatus: 'pending' | 'paid';
  packageType: 'none' | 'individual' | 'kit';
  referenceCode: string;
}

interface ExtractedClassroom {
  classroomName: string;
  period: 'Manhã' | 'Tarde' | 'Integral' | 'Noite';
  teacherName: string;
  students: ExtractedStudent[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizePeriodValue(raw: string): 'Manhã' | 'Tarde' | 'Integral' | 'Noite' {
  const n = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (n.includes('tarde') || n.includes('vespertino')) return 'Tarde';
  if (n.includes('integral')) return 'Integral';
  if (n.includes('noite') || n.includes('noturno')) return 'Noite';
  return 'Manhã';
}

function clampString(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

app.post('/api/extract-roster', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'Chave da API Gemini não configurada no servidor (Settings > Secrets > GEMINI_API_KEY).',
      });
      return;
    }

    const body = (req.body || {}) as ExtractRosterRequestBody;
    const files = Array.isArray(body.files) ? body.files : [];
    const textNotes = typeof body.textNotes === 'string' ? body.textNotes.trim() : '';

    if (files.length === 0 && !textNotes) {
      res.status(400).json({
        error: 'Envie ao menos um documento ou texto para gerar a lista de turmas e alunos.',
      });
      return;
    }

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    for (const file of files.slice(0, 12)) {
      const fileName = clampString(file.name, 140) || 'documento';
      const lowerName = fileName.toLowerCase();
      const mime = (file.mimeType || '').toLowerCase();
      const base64Data = typeof file.dataBase64 === 'string' ? file.dataBase64 : '';
      if (!base64Data) continue;

      const buffer = Buffer.from(base64Data, 'base64');

      if (
        mime === 'application/pdf' ||
        lowerName.endsWith('.pdf') ||
        mime.startsWith('image/')
      ) {
        const resolvedMime =
          mime || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
        parts.push({ text: `Documento anexado: ${fileName}` });
        parts.push({
          inlineData: {
            mimeType: resolvedMime,
            data: base64Data,
          },
        });
      } else if (
        lowerName.endsWith('.docx') ||
        mime ===
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) {
        const result = await mammoth.extractRawText({ buffer });
        parts.push({
          text: `Conteúdo do documento Word (${fileName}):\n${result.value}`,
        });
      } else if (
        lowerName.endsWith('.xlsx') ||
        lowerName.endsWith('.xls') ||
        lowerName.endsWith('.csv') ||
        mime.includes('spreadsheet') ||
        mime.includes('excel') ||
        mime === 'text/csv'
      ) {
        const wb = XLSX.read(buffer, { type: 'buffer' });
        const sheetTexts: string[] = [];
        for (const sheetName of wb.SheetNames) {
          const sheet = wb.Sheets[sheetName];
          if (!sheet) continue;
          const csv = XLSX.utils.sheet_to_csv(sheet);
          if (csv.trim()) {
            sheetTexts.push(`Aba "${sheetName}":\n${csv}`);
          }
        }
        parts.push({
          text: `Conteúdo da planilha (${fileName}):\n${sheetTexts.join('\n\n')}`,
        });
      } else {
        const textContent = buffer.toString('utf-8');
        parts.push({
          text: `Conteúdo do arquivo de texto (${fileName}):\n${textContent}`,
        });
      }
    }

    if (textNotes) {
      parts.push({
        text: `Observações / texto adicional informado pelo usuário:\n${textNotes}`,
      });
    }

    if (parts.length === 0) {
      res.status(400).json({ error: 'Nenhum conteúdo legível encontrado nos arquivos enviados.' });
      return;
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          ...parts,
          {
            text: 'Extraia todas as turmas/salas de aula e todos os alunos presentes nos documentos acima. Se o documento não especificar a turma de alguns alunos, use o nome do arquivo ou "Turma Geral" como nome da turma. Extraia responsável, telefone, se já fez ensaio/foto (photoTaken), se já pagou (paymentStatus: "paid" ou "pending") e opção de pacote (packageType: "none", "individual" ou "kit") caso esteja explícito no documento; caso contrário use false, "pending" e "none".',
          },
        ],
      },
      config: {
        systemInstruction:
          'Você é um assistente especialista em organizar listas escolares para fotógrafos. Analise fielmente todos os documentos anexados (PDFs, imagens/fotos de listas, documentos Word, planilhas e textos). Nunca invente nomes de alunos. Preserve acentos em português e nomes completos.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              classroomName: {
                type: Type.STRING,
                description: 'Nome da turma ou sala de aula (ex.: 1º Ano A, Jardim II).',
              },
              period: {
                type: Type.STRING,
                description: 'Período da turma: Manhã, Tarde, Integral ou Noite.',
              },
              teacherName: {
                type: Type.STRING,
                description: 'Nome do professor(a), se informado.',
              },
              students: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING, description: 'Nome completo do aluno.' },
                    guardianName: {
                      type: Type.STRING,
                      description: 'Nome do responsável, se disponível.',
                    },
                    guardianPhone: {
                      type: Type.STRING,
                      description: 'Telefone ou WhatsApp do responsável, se disponível.',
                    },
                    photoTaken: {
                      type: Type.BOOLEAN,
                      description: 'Verdadeiro apenas se o documento indicar que já tirou foto.',
                    },
                    paymentStatus: {
                      type: Type.STRING,
                      description: '"paid" se o documento indicar pago, caso contrário "pending".',
                    },
                    packageType: {
                      type: Type.STRING,
                      description: '"individual", "kit", ou "none" se não especificado.',
                    },
                    referenceCode: {
                      type: Type.STRING,
                      description:
                        'Código de referência curto (até 5 letras ou números), se informado.',
                    },
                  },
                  required: ['name'],
                },
              },
            },
            required: ['classroomName', 'students'],
          },
        },
      },
    });

    const rawJson = (response.text ?? '[]').trim();
    const parsed = JSON.parse(rawJson) as Array<Record<string, unknown>>;

    const groups: ExtractedClassroom[] = (Array.isArray(parsed) ? parsed : [])
      .map((item) => {
        const classroomName = clampString(item.classroomName, 80);
        if (!classroomName) return null;
        const period = normalizePeriodValue(clampString(item.period, 30) || 'Manhã');
        const teacherName = clampString(item.teacherName, 100);
        const rawStudents = Array.isArray(item.students) ? item.students : [];
        const students: ExtractedStudent[] = rawStudents
          .map((st) => {
            if (!st || typeof st !== 'object') return null;
            const s = st as Record<string, unknown>;
            const name = clampString(s.name, 140);
            if (!name) return null;
            const paymentRaw = clampString(s.paymentStatus, 20).toLowerCase();
            const pkgRaw = clampString(s.packageType, 20).toLowerCase();
            const paymentStatus: 'paid' | 'pending' =
              paymentRaw === 'paid' ? 'paid' : 'pending';
            const packageType: 'none' | 'individual' | 'kit' =
              pkgRaw === 'kit'
                ? 'kit'
                : pkgRaw === 'individual'
                ? 'individual'
                : 'none';

            return {
              name,
              guardianName: clampString(s.guardianName, 120),
              guardianPhone: clampString(s.guardianPhone, 40),
              photoTaken: Boolean(s.photoTaken),
              paymentStatus,
              packageType,
              referenceCode: clampString(s.referenceCode, 40)
                .replace(/[^A-Za-z0-9]/g, '')
                .toUpperCase()
                .slice(0, 5),
            };
          })
          .filter((s): s is ExtractedStudent => s !== null);

        return {
          classroomName,
          period,
          teacherName,
          students,
        };
      })
      .filter((g): g is ExtractedClassroom => g !== null);

    res.json({ groups });
  } catch (error: unknown) {
    console.error('Error extracting roster:', error);
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      res.status(403).json({
        error:
          'Chave da API Gemini inválida ou sem permissão. Verifique em Settings > Secrets.',
      });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error:
          'Limite de uso da API Gemini atingido no momento. Tente novamente em instantes.',
      });
      return;
    }
    res.status(500).json({
      error: `Falha ao ler os documentos: ${message}`,
    });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MOMENTAI server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
