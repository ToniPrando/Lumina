import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Download,
  Edit2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderUp,
  ListPlus,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampAmount,
  clampText,
  formatCurrency,
  formatDateBR,
  sanitizeReferenceCode,
} from '../lib/format';
import {
  exportSchoolsAndStudentsExcel,
  exportSchoolsAndStudentsPdf,
} from '../lib/exports';
import {
  downloadClassroomsTemplateExcel,
  extractRosterFromDocuments,
  mergeClassroomGroups,
  parseClassroomImportText,
  type ImportedClassroomGroup,
  type ImportedStudentEntry,
} from '../lib/classroomImport';
import type {
  Classroom,
  ClassroomPeriod,
  PackageType,
  PaymentStatus,
  School,
  Student,
  StudioProfile,
} from '../types';
import { Modal } from './Modal';

interface SchoolsWorkspaceProps {
  uid: string;
  profile: StudioProfile | null;
  schools: School[];
  classrooms: Classroom[];
  students: Student[];
  selectedSchoolId: string;
  onSelectSchool: (id: string) => void;
  externalCreateSchoolSignal: number;
}

const PERIOD_OPTIONS: ClassroomPeriod[] = ['Manhã', 'Tarde', 'Integral', 'Noite'];

export function SchoolsWorkspace({
  uid,
  profile,
  schools,
  classrooms,
  students,
  selectedSchoolId,
  onSelectSchool,
  externalCreateSchoolSignal,
}: SchoolsWorkspaceProps) {
  const studioName =
    profile?.studioName &&
    profile.studioName !== 'FotoEscolar' &&
    profile.studioName !== 'LUMINA'
      ? profile.studioName
      : 'MOMENTAI';
  const defaultIndividual = profile?.defaultIndividualPrice ?? 45;
  const defaultKit = profile?.defaultKitPrice ?? 120;

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0] ?? null,
    [schools, selectedSchoolId]
  );

  useEffect(() => {
    if (!selectedSchoolId && schools.length > 0) {
      onSelectSchool(schools[0].id);
    } else if (selectedSchoolId && schools.length > 0 && !schools.some((s) => s.id === selectedSchoolId)) {
      onSelectSchool(schools[0].id);
    }
  }, [schools, selectedSchoolId, onSelectSchool]);

  const schoolClassrooms = useMemo(
    () =>
      activeSchool
        ? classrooms
            .filter((c) => c.schoolId === activeSchool.id)
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        : [],
    [classrooms, activeSchool]
  );

  const [selectedClassroomId, setSelectedClassroomId] = useState<string>('all');
  useEffect(() => {
    if (
      selectedClassroomId !== 'all' &&
      !schoolClassrooms.some((c) => c.id === selectedClassroomId)
    ) {
      setSelectedClassroomId('all');
    }
  }, [schoolClassrooms, selectedClassroomId]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [photoFilter, setPhotoFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [packageFilter, setPackageFilter] = useState<'all' | PackageType>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');

  // Modals state
  const [schoolModalOpen, setSchoolModalOpen] = useState(false);
  const [editingSchool, setEditingSchool] = useState<School | null>(null);
  const [classroomModalOpen, setClassroomModalOpen] = useState(false);
  const [editingClassroom, setEditingClassroom] = useState<Classroom | null>(null);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [importClassroomsModalOpen, setImportClassroomsModalOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'school' | 'classroom' | 'student';
    id: string;
    label: string;
  } | null>(null);

  // Trigger from Top Bar or Overview
  useEffect(() => {
    if (externalCreateSchoolSignal > 0) {
      openSchoolModal(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateSchoolSignal]);

  // School Form
  const [schoolForm, setSchoolForm] = useState({
    name: '',
    city: '',
    contactName: '',
    contactPhone: '',
    individualPrice: String(defaultIndividual),
    kitPrice: String(defaultKit),
    sessionDate: '',
    schoolSharePercent: '0',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  function openSchoolModal(school: School | null) {
    setEditingSchool(school);
    setFormError('');
    if (school) {
      setSchoolForm({
        name: school.name,
        city: school.city,
        contactName: school.contactName,
        contactPhone: school.contactPhone,
        individualPrice: String(school.individualPrice),
        kitPrice: String(school.kitPrice),
        sessionDate: school.sessionDate,
        schoolSharePercent: String(school.schoolSharePercent ?? 0),
        notes: school.notes,
      });
    } else {
      setSchoolForm({
        name: '',
        city: '',
        contactName: '',
        contactPhone: '',
        individualPrice: String(defaultIndividual),
        kitPrice: String(defaultKit),
        sessionDate: '',
        schoolSharePercent: '0',
        notes: '',
      });
    }
    setSchoolModalOpen(true);
  }

  async function handleSaveSchool(e: React.FormEvent) {
    e.preventDefault();
    const name = clampText(schoolForm.name, 140);
    if (!name) {
      setFormError('Informe o nome da escola.');
      return;
    }
    setSaving(true);
    setFormError('');
    const payload = {
      name,
      city: clampText(schoolForm.city, 100),
      contactName: clampText(schoolForm.contactName, 100),
      contactPhone: clampText(schoolForm.contactPhone, 40),
      individualPrice: clampAmount(parseFloat(schoolForm.individualPrice) || 0),
      kitPrice: clampAmount(parseFloat(schoolForm.kitPrice) || 0),
      sessionDate: /^\d{4}-\d{2}-\d{2}$/.test(schoolForm.sessionDate)
        ? schoolForm.sessionDate
        : '',
      schoolSharePercent: clampAmount(
        parseFloat(schoolForm.schoolSharePercent.replace(',', '.')) || 0,
        0,
        100
      ),
      notes: clampText(schoolForm.notes, 500),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingSchool) {
        await updateDoc(doc(db, 'schools', editingSchool.id), payload);
      } else {
        const ref = await addDoc(collection(db, 'schools'), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        onSelectSchool(ref.id);
        setSelectedClassroomId('all');
      }
      setSchoolModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingSchool ? OperationType.UPDATE : OperationType.CREATE,
        'schools'
      );
    } finally {
      setSaving(false);
    }
  }

  // Classroom Form
  const [classroomForm, setClassroomForm] = useState({
    name: '',
    period: 'Manhã' as ClassroomPeriod,
    teacherName: '',
  });

  function openClassroomModal(classroom: Classroom | null) {
    setEditingClassroom(classroom);
    setFormError('');
    if (classroom) {
      setClassroomForm({
        name: classroom.name,
        period: classroom.period,
        teacherName: classroom.teacherName,
      });
    } else {
      setClassroomForm({
        name: '',
        period: 'Manhã',
        teacherName: '',
      });
    }
    setClassroomModalOpen(true);
  }

  async function handleSaveClassroom(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSchool) return;
    const name = clampText(classroomForm.name, 80);
    if (!name) {
      setFormError('Informe o nome da sala/turma.');
      return;
    }
    setSaving(true);
    setFormError('');
    const payload = {
      name,
      period: classroomForm.period,
      teacherName: clampText(classroomForm.teacherName, 100),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingClassroom) {
        await updateDoc(doc(db, 'classrooms', editingClassroom.id), payload);
      } else {
        const ref = await addDoc(collection(db, 'classrooms'), {
          ...payload,
          ownerId: uid,
          schoolId: activeSchool.id,
          createdAt: serverTimestamp(),
        });
        setSelectedClassroomId(ref.id);
      }
      setClassroomModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingClassroom ? OperationType.UPDATE : OperationType.CREATE,
        'classrooms'
      );
    } finally {
      setSaving(false);
    }
  }

  // Student Form
  const [studentForm, setStudentForm] = useState({
    classroomId: '',
    name: '',
    guardianName: '',
    guardianPhone: '',
    photoTaken: false,
    packageType: 'none' as PackageType,
    paymentStatus: 'pending' as PaymentStatus,
    amount: '0',
    referenceCode: '',
    notes: '',
  });

  function openStudentModal(student: Student | null) {
    if (!activeSchool || schoolClassrooms.length === 0) return;
    setEditingStudent(student);
    setFormError('');
    if (student) {
      setStudentForm({
        classroomId: student.classroomId,
        name: student.name,
        guardianName: student.guardianName,
        guardianPhone: student.guardianPhone,
        photoTaken: student.photoTaken,
        packageType: student.packageType,
        paymentStatus: student.paymentStatus,
        amount: String(student.amount),
        referenceCode: student.referenceCode ?? '',
        notes: student.notes,
      });
    } else {
      const defaultCls =
        selectedClassroomId !== 'all' ? selectedClassroomId : schoolClassrooms[0].id;
      setStudentForm({
        classroomId: defaultCls,
        name: '',
        guardianName: '',
        guardianPhone: '',
        photoTaken: true,
        packageType: 'none',
        paymentStatus: 'pending',
        amount: '0',
        referenceCode: '',
        notes: '',
      });
    }
    setStudentModalOpen(true);
  }

  function handleStudentPackageChangeInModal(nextPkg: PackageType) {
    if (!activeSchool) return;
    let nextAmount = '0';
    if (nextPkg === 'individual') nextAmount = String(activeSchool.individualPrice);
    if (nextPkg === 'kit') nextAmount = String(activeSchool.kitPrice);
    setStudentForm((prev) => ({
      ...prev,
      packageType: nextPkg,
      amount: nextAmount,
      paymentStatus: nextPkg === 'none' ? 'pending' : prev.paymentStatus,
    }));
  }

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSchool) return;
    const name = clampText(studentForm.name, 140);
    if (!name) {
      setFormError('Informe o nome do aluno.');
      return;
    }
    if (!studentForm.classroomId) {
      setFormError('Selecione uma sala de aula.');
      return;
    }
    setSaving(true);
    setFormError('');
    const payload = {
      classroomId: studentForm.classroomId,
      name,
      guardianName: clampText(studentForm.guardianName, 120),
      guardianPhone: clampText(studentForm.guardianPhone, 40),
      photoTaken: studentForm.photoTaken,
      packageType: studentForm.packageType,
      paymentStatus: studentForm.paymentStatus,
      amount: clampAmount(parseFloat(studentForm.amount) || 0),
      referenceCode: sanitizeReferenceCode(studentForm.referenceCode),
      notes: clampText(studentForm.notes, 300),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingStudent) {
        await updateDoc(doc(db, 'students', editingStudent.id), payload);
      } else {
        await addDoc(collection(db, 'students'), {
          ...payload,
          ownerId: uid,
          schoolId: activeSchool.id,
          createdAt: serverTimestamp(),
        });
      }
      setStudentModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingStudent ? OperationType.UPDATE : OperationType.CREATE,
        'students'
      );
    } finally {
      setSaving(false);
    }
  }

  // Batch Import Students
  const [batchText, setBatchText] = useState('');
  const [batchClassroomId, setBatchClassroomId] = useState('');
  const [batchPhotoTaken, setBatchPhotoTaken] = useState(false);

  function openBatchModal() {
    if (!activeSchool || schoolClassrooms.length === 0) return;
    setBatchClassroomId(
      selectedClassroomId !== 'all' ? selectedClassroomId : schoolClassrooms[0].id
    );
    setBatchText('');
    setBatchPhotoTaken(false);
    setFormError('');
    setBatchModalOpen(true);
  }

  async function handleBatchImport(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSchool || !batchClassroomId) return;
    const names = batchText
      .split('\n')
      .map((line) => clampText(line, 140))
      .filter(Boolean);
    if (names.length === 0) {
      setFormError('Cole ao menos um nome de aluno (um por linha).');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      // Firestore batch limit is 500 writes
      for (let i = 0; i < names.length; i += 400) {
        const chunk = names.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const studentName of chunk) {
          const ref = doc(collection(db, 'students'));
          batch.set(ref, {
            ownerId: uid,
            schoolId: activeSchool.id,
            classroomId: batchClassroomId,
            name: studentName,
            guardianName: '',
            guardianPhone: '',
            photoTaken: batchPhotoTaken,
            packageType: 'none',
            paymentStatus: 'pending',
            amount: 0,
            referenceCode: '',
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setBatchModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'students');
    } finally {
      setSaving(false);
    }
  }

  // Import Multiple Classrooms + Students (Any Document, Spreadsheet, Photo/PDF or Text)
  const [importSchoolId, setImportSchoolId] = useState('');
  const [importMode, setImportMode] = useState<'documents' | 'text'>('documents');
  const [importText, setImportText] = useState('');
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importNotes, setImportNotes] = useState('');
  const [extractingDocs, setExtractingDocs] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [importGroups, setImportGroups] = useState<ImportedClassroomGroup[]>([]);
  const [importPhotoTaken, setImportPhotoTaken] = useState(false);
  const [recentImportSummary, setRecentImportSummary] = useState<{
    schoolId: string;
    studentCount: number;
    classrooms: { id: string; name: string }[];
  } | null>(null);

  function openImportClassroomsModal() {
    if (schools.length === 0) return;
    setImportSchoolId(activeSchool?.id ?? schools[0].id);
    setImportMode('documents');
    setImportText('');
    setImportFiles([]);
    setImportNotes('');
    setExtractingDocs(false);
    setIsDraggingFiles(false);
    setImportGroups([]);
    setImportPhotoTaken(false);
    setFormError('');
    setImportClassroomsModalOpen(true);
  }

  function appendFilesToQueue(incomingFiles: FileList | File[]) {
    const arr = Array.from(incomingFiles);
    if (arr.length === 0) return;
    setFormError('');
    setImportFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}-${f.size}-${f.lastModified}`));
      const next = [...prev];
      for (const file of arr) {
        const key = `${file.name}-${file.size}-${file.lastModified}`;
        if (!seen.has(key)) {
          seen.add(key);
          next.push(file);
        }
      }
      return next;
    });
  }

  function handleImportFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files) {
      appendFilesToQueue(e.target.files);
      e.target.value = '';
    }
  }

  function handleRemoveQueuedFile(idx: number) {
    setImportFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleProcessDocuments(mergeWithExisting: boolean) {
    if (importFiles.length === 0 && !importNotes.trim()) {
      setFormError('Carregue pelo menos um documento ou preencha o campo com as informações dos alunos.');
      return;
    }
    setExtractingDocs(true);
    setFormError('');
    try {
      const extracted = await extractRosterFromDocuments(importFiles, importNotes);
      if (extracted.length === 0) {
        setFormError(
          'Não foi possível identificar turmas ou alunos nesses documentos. Tente adicionar instruções no campo abaixo ou enviar outro arquivo.'
        );
        return;
      }
      setImportGroups((prev) =>
        mergeWithExisting && prev.length > 0
          ? mergeClassroomGroups(prev, extracted)
          : extracted
      );
      if (importPhotoTaken) {
        setImportGroups((prev) =>
          prev.map((g) => ({
            ...g,
            students: g.students.map((st) => ({ ...st, photoTaken: st.photoTaken || true })),
          }))
        );
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Erro ao ler os documentos enviados. Tente novamente.'
      );
    } finally {
      setExtractingDocs(false);
    }
  }

  function handleImportTextChange(nextText: string) {
    setImportText(nextText);
    setFormError('');
    setImportGroups(parseClassroomImportText(nextText));
  }

  async function handleSmartParseText() {
    if (!importText.trim()) {
      setFormError('Cole ou digite o texto com os nomes das turmas e alunos.');
      return;
    }
    setExtractingDocs(true);
    setFormError('');
    try {
      const extracted = await extractRosterFromDocuments([], importText);
      if (extracted.length === 0) {
        setFormError('Não foi possível identificar turmas ou alunos nesse texto.');
        return;
      }
      setImportGroups(extracted);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Erro ao interpretar o texto informado.'
      );
    } finally {
      setExtractingDocs(false);
    }
  }

  function toggleImportGlobalPhoto() {
    const nextValue = !importPhotoTaken;
    setImportPhotoTaken(nextValue);
    setImportGroups((prev) =>
      prev.map((group) => ({
        ...group,
        students: group.students.map((st) => ({ ...st, photoTaken: nextValue })),
      }))
    );
  }

  function updateImportedGroup(
    groupIdx: number,
    patch: Partial<Pick<ImportedClassroomGroup, 'classroomName' | 'period' | 'teacherName'>>
  ) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) => (gIdx !== groupIdx ? group : { ...group, ...patch }))
    );
  }

  function addEmptyImportedGroup() {
    setImportGroups((prev) => [
      ...prev,
      {
        classroomName: `Turma ${prev.length + 1}`,
        period: 'Manhã',
        teacherName: '',
        students: [
          {
            name: '',
            guardianName: '',
            guardianPhone: '',
            photoTaken: importPhotoTaken,
            paymentStatus: 'pending',
            packageType: 'none',
            referenceCode: '',
          },
        ],
      },
    ]);
  }

  function removeImportedGroup(groupIdx: number) {
    setImportGroups((prev) => prev.filter((_, gIdx) => gIdx !== groupIdx));
  }

  function addImportedStudentRow(groupIdx: number) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) =>
        gIdx !== groupIdx
          ? group
          : {
              ...group,
              students: [
                ...group.students,
                {
                  name: '',
                  guardianName: '',
                  guardianPhone: '',
                  photoTaken: importPhotoTaken,
                  paymentStatus: 'pending',
                  packageType: 'none',
                  referenceCode: '',
                },
              ],
            }
      )
    );
  }

  function removeImportedStudentRow(groupIdx: number, studentIdx: number) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) =>
        gIdx !== groupIdx
          ? group
          : {
              ...group,
              students: group.students.filter((_, sIdx) => sIdx !== studentIdx),
            }
      )
    );
  }

  function updateImportedStudentField(
    groupIdx: number,
    studentIdx: number,
    patch: Partial<
      Pick<
        ImportedStudentEntry,
        'name' | 'guardianName' | 'guardianPhone' | 'referenceCode'
      >
    >
  ) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) =>
        gIdx !== groupIdx
          ? group
          : {
              ...group,
              students: group.students.map((st, sIdx) =>
                sIdx !== studentIdx ? st : { ...st, ...patch }
              ),
            }
      )
    );
  }

  function setImportedStudentPhoto(
    groupIdx: number,
    studentIdx: number,
    photoTaken: boolean
  ) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) =>
        gIdx !== groupIdx
          ? group
          : {
              ...group,
              students: group.students.map((st, sIdx) =>
                sIdx !== studentIdx ? st : { ...st, photoTaken }
              ),
            }
      )
    );
  }

  function setImportedStudentPayment(
    groupIdx: number,
    studentIdx: number,
    nextStatus: PaymentStatus
  ) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) =>
        gIdx !== groupIdx
          ? group
          : {
              ...group,
              students: group.students.map((st, sIdx) => {
                if (sIdx !== studentIdx) return st;
                const nextPkg: PackageType =
                  nextStatus === 'paid' && st.packageType === 'none'
                    ? 'individual'
                    : st.packageType;
                return { ...st, paymentStatus: nextStatus, packageType: nextPkg };
              }),
            }
      )
    );
  }

  function updateImportedStudentPackage(
    groupIdx: number,
    studentIdx: number,
    pkg: PackageType
  ) {
    setImportGroups((prev) =>
      prev.map((group, gIdx) =>
        gIdx !== groupIdx
          ? group
          : {
              ...group,
              students: group.students.map((st, sIdx) =>
                sIdx !== studentIdx
                  ? st
                  : {
                      ...st,
                      packageType: pkg,
                      paymentStatus: pkg === 'none' ? 'pending' : st.paymentStatus,
                    }
              ),
            }
      )
    );
  }

  const targetImportSchool = useMemo(
    () => schools.find((s) => s.id === importSchoolId) ?? activeSchool ?? null,
    [schools, importSchoolId, activeSchool]
  );

  const targetSchoolClassrooms = useMemo(
    () =>
      importSchoolId
        ? classrooms.filter((c) => c.schoolId === importSchoolId)
        : [],
    [classrooms, importSchoolId]
  );

  async function handleConfirmClassroomsImport(e: React.FormEvent) {
    e.preventDefault();
    if (!importSchoolId) {
      setFormError('Selecione a escola de destino.');
      return;
    }

    const cleanedGroups = importGroups
      .map((group) => ({
        classroomName: clampText(group.classroomName, 80),
        period: group.period,
        teacherName: clampText(group.teacherName, 100),
        students: group.students
          .map((st) => ({
            ...st,
            name: clampText(st.name, 140),
            guardianName: clampText(st.guardianName, 120),
            guardianPhone: clampText(st.guardianPhone, 40),
            referenceCode: sanitizeReferenceCode(st.referenceCode ?? ''),
          }))
          .filter((st) => st.name.length > 0),
      }))
      .filter((group) => group.classroomName.length > 0);

    if (cleanedGroups.length === 0) {
      setFormError('Adicione ao menos uma turma com nome válido para importar.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const existingByName = new Map(
        targetSchoolClassrooms.map((c) => [c.name.trim().toLowerCase(), c.id])
      );
      const classroomIdByGroupIndex = new Map<number, string>();
      const importedClassroomRefs: { id: string; name: string }[] = [];

      // Step 1: Create new classrooms first and commit so Firestore rules `exists(classroomId)` pass for students
      const newClassroomItems: { index: number; ref: ReturnType<typeof doc>; group: ImportedClassroomGroup }[] = [];
      cleanedGroups.forEach((group, index) => {
        const existingId = existingByName.get(group.classroomName.trim().toLowerCase());
        if (existingId) {
          classroomIdByGroupIndex.set(index, existingId);
          importedClassroomRefs.push({ id: existingId, name: group.classroomName });
        } else {
          const ref = doc(collection(db, 'classrooms'));
          classroomIdByGroupIndex.set(index, ref.id);
          existingByName.set(group.classroomName.trim().toLowerCase(), ref.id);
          newClassroomItems.push({ index, ref, group });
          importedClassroomRefs.push({ id: ref.id, name: group.classroomName });
        }
      });

      for (let i = 0; i < newClassroomItems.length; i += 400) {
        const chunk = newClassroomItems.slice(i, i + 400);
        const clsBatch = writeBatch(db);
        for (const item of chunk) {
          clsBatch.set(item.ref, {
            ownerId: uid,
            schoolId: importSchoolId,
            name: item.group.classroomName,
            period: item.group.period,
            teacherName: item.group.teacherName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await clsBatch.commit();
      }

      // Step 2: Create all students for each classroom preserving individual photo/payment/package/reference choices
      const indPrice = targetImportSchool?.individualPrice ?? defaultIndividual;
      const kitPrice = targetImportSchool?.kitPrice ?? defaultKit;

      const studentPayloads: {
        classroomId: string;
        name: string;
        guardianName: string;
        guardianPhone: string;
        photoTaken: boolean;
        paymentStatus: PaymentStatus;
        packageType: PackageType;
        amount: number;
        referenceCode: string;
      }[] = [];

      cleanedGroups.forEach((group, index) => {
        const classroomId = classroomIdByGroupIndex.get(index);
        if (!classroomId) return;
        for (const st of group.students) {
          const amount =
            st.packageType === 'individual'
              ? indPrice
              : st.packageType === 'kit'
              ? kitPrice
              : 0;
          studentPayloads.push({
            classroomId,
            name: st.name,
            guardianName: st.guardianName,
            guardianPhone: st.guardianPhone,
            photoTaken: st.photoTaken,
            paymentStatus: st.paymentStatus,
            packageType: st.packageType,
            amount,
            referenceCode: st.referenceCode,
          });
        }
      });

      for (let i = 0; i < studentPayloads.length; i += 400) {
        const chunk = studentPayloads.slice(i, i + 400);
        const stBatch = writeBatch(db);
        for (const st of chunk) {
          const ref = doc(collection(db, 'students'));
          stBatch.set(ref, {
            ownerId: uid,
            schoolId: importSchoolId,
            classroomId: st.classroomId,
            name: st.name,
            guardianName: st.guardianName,
            guardianPhone: st.guardianPhone,
            photoTaken: st.photoTaken,
            packageType: st.packageType,
            paymentStatus: st.paymentStatus,
            amount: st.amount,
            referenceCode: st.referenceCode,
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await stBatch.commit();
      }

      onSelectSchool(importSchoolId);
      setSearchQuery('');
      setPhotoFilter('all');
      setPackageFilter('all');
      setPaymentFilter('all');
      setSelectedClassroomId(
        importedClassroomRefs.length === 1 ? importedClassroomRefs[0].id : 'all'
      );
      setRecentImportSummary({
        schoolId: importSchoolId,
        studentCount: studentPayloads.length,
        classrooms: importedClassroomRefs,
      });
      setImportClassroomsModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'classrooms');
    } finally {
      setSaving(false);
    }
  }

  // Inline quick updates on student rows
  const [refDrafts, setRefDrafts] = useState<Record<string, string>>({});
  const refTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const timers = refTimersRef.current;
    return () => {
      Object.values(timers).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  const commitStudentReference = useCallback(
    async (student: Student, rawOverride?: string) => {
      const existingTimer = refTimersRef.current[student.id];
      if (existingTimer) {
        clearTimeout(existingTimer);
        delete refTimersRef.current[student.id];
      }

      const raw =
        rawOverride ?? refDrafts[student.id] ?? student.referenceCode ?? '';
      const cleaned = sanitizeReferenceCode(raw);

      setRefDrafts((prev) => {
        if (!(student.id in prev)) return prev;
        const next = { ...prev };
        delete next[student.id];
        return next;
      });

      if (cleaned === (student.referenceCode ?? '')) {
        return;
      }

      try {
        await updateDoc(doc(db, 'students', student.id), {
          referenceCode: cleaned,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `students/${student.id}`);
      }
    },
    [refDrafts]
  );

  function handleReferenceDraftChange(student: Student, nextRaw: string) {
    const cleaned = sanitizeReferenceCode(nextRaw);
    setRefDrafts((prev) => ({ ...prev, [student.id]: cleaned }));
    const existingTimer = refTimersRef.current[student.id];
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    refTimersRef.current[student.id] = setTimeout(() => {
      void commitStudentReference(student, cleaned);
    }, 600);
  }

  async function setStudentPhotoTaken(student: Student, nextValue: boolean) {
    if (student.photoTaken === nextValue) return;
    try {
      await updateDoc(doc(db, 'students', student.id), {
        photoTaken: nextValue,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `students/${student.id}`);
    }
  }

  async function updateStudentPackage(student: Student, nextPkg: PackageType) {
    if (!activeSchool) return;
    const nextAmount =
      nextPkg === 'individual'
        ? activeSchool.individualPrice
        : nextPkg === 'kit'
        ? activeSchool.kitPrice
        : 0;
    const nextPayment: PaymentStatus =
      nextPkg === 'none' ? 'pending' : student.paymentStatus;
    try {
      await updateDoc(doc(db, 'students', student.id), {
        packageType: nextPkg,
        amount: nextAmount,
        paymentStatus: nextPayment,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `students/${student.id}`);
    }
  }

  async function setStudentPaymentStatus(student: Student, nextStatus: PaymentStatus) {
    if (!activeSchool || student.paymentStatus === nextStatus) return;
    const nextPkg: PackageType =
      nextStatus === 'paid' && student.packageType === 'none'
        ? 'individual'
        : student.packageType;
    const nextAmount =
      student.amount > 0
        ? student.amount
        : nextPkg === 'individual'
        ? activeSchool.individualPrice
        : nextPkg === 'kit'
        ? activeSchool.kitPrice
        : 0;

    try {
      await updateDoc(doc(db, 'students', student.id), {
        paymentStatus: nextStatus,
        packageType: nextPkg,
        amount: nextAmount,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `students/${student.id}`);
    }
  }

  // Delete confirmation handler
  async function executeDelete() {
    if (!confirmDelete) return;
    setSaving(true);
    try {
      if (confirmDelete.type === 'student') {
        await deleteDoc(doc(db, 'students', confirmDelete.id));
      } else if (confirmDelete.type === 'classroom') {
        const clsStudents = students.filter((s) => s.classroomId === confirmDelete.id);
        for (let i = 0; i < clsStudents.length; i += 400) {
          const batch = writeBatch(db);
          clsStudents.slice(i, i + 400).forEach((st) => {
            batch.delete(doc(db, 'students', st.id));
          });
          await batch.commit();
        }
        await deleteDoc(doc(db, 'classrooms', confirmDelete.id));
        setSelectedClassroomId('all');
      } else if (confirmDelete.type === 'school') {
        const schStudents = students.filter((s) => s.schoolId === confirmDelete.id);
        const schClassrooms = classrooms.filter((c) => c.schoolId === confirmDelete.id);
        const allRefs = [
          ...schStudents.map((s) => doc(db, 'students', s.id)),
          ...schClassrooms.map((c) => doc(db, 'classrooms', c.id)),
          doc(db, 'schools', confirmDelete.id),
        ];
        for (let i = 0; i < allRefs.length; i += 400) {
          const batch = writeBatch(db);
          allRefs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
          await batch.commit();
        }
      }
      setConfirmDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, confirmDelete.type);
    } finally {
      setSaving(false);
    }
  }

  // Filtered students list
  const schoolStudents = useMemo(
    () => (activeSchool ? students.filter((s) => s.schoolId === activeSchool.id) : []),
    [students, activeSchool]
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schoolStudents
      .filter((st) => {
        if (selectedClassroomId !== 'all' && st.classroomId !== selectedClassroomId) {
          return false;
        }
        if (photoFilter === 'yes' && !st.photoTaken) return false;
        if (photoFilter === 'no' && st.photoTaken) return false;
        if (packageFilter !== 'all' && st.packageType !== packageFilter) return false;
        if (paymentFilter !== 'all' && st.paymentStatus !== paymentFilter) return false;
        if (
          q &&
          !st.name.toLowerCase().includes(q) &&
          !st.guardianName.toLowerCase().includes(q) &&
          !(st.referenceCode ?? '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [
    schoolStudents,
    selectedClassroomId,
    photoFilter,
    packageFilter,
    paymentFilter,
    searchQuery,
  ]);

  const classroomMap = useMemo(
    () => new Map(schoolClassrooms.map((c) => [c.id, c])),
    [schoolClassrooms]
  );

  const activeClassroom =
    selectedClassroomId !== 'all' ? classroomMap.get(selectedClassroomId) ?? null : null;

  const schoolMetrics = useMemo(() => {
    const base =
      selectedClassroomId === 'all'
        ? schoolStudents
        : schoolStudents.filter((s) => s.classroomId === selectedClassroomId);
    const total = base.length;
    const photographed = base.filter((s) => s.photoTaken).length;
    const individuals = base.filter((s) => s.packageType === 'individual').length;
    const kits = base.filter((s) => s.packageType === 'kit').length;
    const paid = base.filter((s) => s.paymentStatus === 'paid').length;
    const paidValue = base
      .filter((s) => s.paymentStatus === 'paid')
      .reduce((sum, s) => sum + s.amount, 0);
    const pendingValue = base
      .filter((s) => s.paymentStatus === 'pending' && s.packageType !== 'none')
      .reduce((sum, s) => sum + s.amount, 0);
    return { total, photographed, individuals, kits, paid, paidValue, pendingValue };
  }, [schoolStudents, selectedClassroomId]);

  const exportFilterLabel = activeSchool
    ? activeClassroom
      ? `${activeSchool.name} · ${activeClassroom.name}`
      : activeSchool.name
    : 'Todas as escolas';

  return (
    <div className="space-y-6">
      {/* School Selector Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <label htmlFor="school-select" className="text-xs font-medium text-slate-500">
              Escola selecionada
            </label>
            {schools.length > 0 ? (
              <select
                id="school-select"
                value={activeSchool?.id ?? ''}
                onChange={(e) => {
                  onSelectSchool(e.target.value);
                  setSelectedClassroomId('all');
                }}
                className="px-3 py-2 text-sm font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800 min-w-[240px] max-w-full"
              >
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm text-slate-500">Nenhuma escola cadastrada</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeSchool && (
              <>
                <button
                  type="button"
                  onClick={() => openSchoolModal(activeSchool)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Editar Escola</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDelete({
                      type: 'school',
                      id: activeSchool.id,
                      label: activeSchool.name,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-slate-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => openSchoolModal(null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Escola</span>
            </button>
          </div>
        </div>

        {activeSchool && (
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{activeSchool.city || 'Cidade não informada'}</span>
              <span aria-hidden="true">·</span>
              <span>Sessão: {formatDateBR(activeSchool.sessionDate)}</span>
              {activeSchool.contactName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Contato: {activeSchool.contactName}
                    {activeSchool.contactPhone ? ` (${activeSchool.contactPhone})` : ''}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-800">
                Individual: {formatCurrency(activeSchool.individualPrice)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-800">
                Kit: {formatCurrency(activeSchool.kitPrice)}
              </span>
            </div>

            <div className="flex items-center gap-4 font-mono tabular-nums text-slate-700">
              <span>
                Fotos: <strong className="text-slate-900">{schoolMetrics.photographed}/{schoolMetrics.total}</strong>
              </span>
              <span>
                Recebido: <strong className="text-emerald-700">{formatCurrency(schoolMetrics.paidValue)}</strong>
              </span>
              <span>
                A receber: <strong className="text-amber-700">{formatCurrency(schoolMetrics.pendingValue)}</strong>
              </span>
            </div>
          </div>
        )}
      </section>

      {!activeSchool ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Cadastre sua primeira escola
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Defina o nome da escola e os valores padrão para foto individual e kit.
            Em seguida, adicione as salas de aula e os alunos.
          </p>
          <button
            type="button"
            onClick={() => openSchoolModal(null)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Cadastrar escola</span>
          </button>
        </div>
      ) : (
        <>
          {/* Classrooms Bar */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedClassroomId('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedClassroomId === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Todas as turmas ({schoolStudents.length})
                </button>
                {schoolClassrooms.map((cls) => {
                  const count = schoolStudents.filter((s) => s.classroomId === cls.id).length;
                  const isActive = selectedClassroomId === cls.id;
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => setSelectedClassroomId(cls.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cls.name} · {cls.period} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {activeClassroom && (
                  <>
                    <button
                      type="button"
                      onClick={() => openClassroomModal(activeClassroom)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Editar Turma</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDelete({
                          type: 'classroom',
                          id: activeClassroom.id,
                          label: activeClassroom.name,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir Turma</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={openImportClassroomsModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderUp className="w-3.5 h-3.5" />
                  <span>Importar Turmas</span>
                </button>
                <button
                  type="button"
                  onClick={() => openClassroomModal(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nova Sala / Turma</span>
                </button>
              </div>
            </div>

            {activeClassroom && activeClassroom.teacherName && (
              <p className="text-xs text-slate-500">
                Turma {activeClassroom.name} · Período {activeClassroom.period} · Professor(a):{' '}
                {activeClassroom.teacherName}
              </p>
            )}
          </section>

          {/* Students Section */}
          {schoolClassrooms.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Nenhuma sala de aula cadastrada em {activeSchool.name}
              </h3>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Adicione as salas manualmente ou importe de uma só vez todas as turmas com os alunos
                a partir de uma planilha Excel/CSV ou texto copiado.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={openImportClassroomsModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                >
                  <FolderUp className="w-4 h-4" />
                  <span>Importar Turmas e Alunos</span>
                </button>
                <button
                  type="button"
                  onClick={() => openClassroomModal(null)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Cadastrar primeira sala</span>
                </button>
              </div>
            </div>
          ) : (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {recentImportSummary && recentImportSummary.schoolId === activeSchool.id && (
                <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-800">
                    <strong className="font-semibold text-blue-950">
                      Lista gerada com {recentImportSummary.studentCount}{' '}
                      {recentImportSummary.studentCount === 1 ? 'aluno' : 'alunos'}
                    </strong>{' '}
                    em {recentImportSummary.classrooms.length}{' '}
                    {recentImportSummary.classrooms.length === 1 ? 'turma' : 'turmas'}. Aponte na
                    tabela abaixo quem fez o ensaio, quem já pagou e se optou por individual ou kit.
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recentImportSummary.classrooms.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedClassroomId('all')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                            selectedClassroomId === 'all'
                              ? 'bg-blue-800 text-white border-blue-800'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Todas importadas
                        </button>
                        {recentImportSummary.classrooms.map((cls) => (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={() => setSelectedClassroomId(cls.id)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                              selectedClassroomId === cls.id
                                ? 'bg-blue-800 text-white border-blue-800'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {cls.name}
                          </button>
                        ))}
                      </>
                    )}
                    <button
                      type="button"
                      aria-label="Fechar aviso de importação"
                      onClick={() => setRecentImportSummary(null)}
                      className="p-1 text-slate-500 hover:text-slate-800 rounded-md cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Toolbar */}
              <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar aluno, responsável ou ref..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800 w-56"
                    />
                  </div>

                  <select
                    aria-label="Filtrar por foto tirada"
                    value={photoFilter}
                    onChange={(e) => setPhotoFilter(e.target.value as 'all' | 'yes' | 'no')}
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                  >
                    <option value="all">Ensaio: Todos</option>
                    <option value="yes">Fez ensaio</option>
                    <option value="no">Não fez ensaio</option>
                  </select>

                  <select
                    aria-label="Filtrar por pagamento"
                    value={paymentFilter}
                    onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentStatus)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                  >
                    <option value="all">Pagamentos: Todos</option>
                    <option value="paid">Pago</option>
                    <option value="pending">Não pago</option>
                  </select>

                  <select
                    aria-label="Filtrar por pacote"
                    value={packageFilter}
                    onChange={(e) => setPackageFilter(e.target.value as 'all' | PackageType)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                  >
                    <option value="all">Opção: Todas</option>
                    <option value="individual">Foto Individual</option>
                    <option value="kit">Kit de Fotos</option>
                    <option value="none">Sem opção</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      exportSchoolsAndStudentsExcel({
                        studioName,
                        schools: [activeSchool],
                        classrooms: schoolClassrooms,
                        students: filteredStudents,
                        filterLabel: exportFilterLabel,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportSchoolsAndStudentsPdf({
                        studioName,
                        schools: [activeSchool],
                        classrooms: schoolClassrooms,
                        students: filteredStudents,
                        filterLabel: exportFilterLabel,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-red-700" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={openBatchModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>Importar Lista</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openStudentModal(null)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Novo Aluno</span>
                  </button>
                </div>
              </div>

              {/* Table */}
              {filteredStudents.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">
                    {schoolStudents.length === 0
                      ? 'Nenhum aluno cadastrado nesta escola'
                      : 'Nenhum aluno encontrado com os filtros aplicados'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {schoolStudents.length === 0
                      ? 'Adicione alunos individualmente ou use "Importar Turmas" para gerar a lista completa.'
                      : 'Ajuste a busca ou os filtros acima para visualizar os alunos.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4">Aluno / Responsável</th>
                        <th className="py-2.5 px-3">Turma</th>
                        <th className="py-2.5 px-3">Fez ensaio?</th>
                        <th className="py-2.5 px-3">Pagamentos</th>
                        <th className="py-2.5 px-3">Individual / Kit</th>
                        <th className="py-2.5 px-3">Referência</th>
                        <th className="py-2.5 px-3 text-right">Valor</th>
                        <th className="py-2.5 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredStudents.map((st) => {
                        const cls = classroomMap.get(st.classroomId);
                        return (
                          <tr key={st.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-slate-900">{st.name}</div>
                              {(st.guardianName || st.guardianPhone) && (
                                <div className="text-xs text-slate-500">
                                  {st.guardianName || 'Responsável'}
                                  {st.guardianPhone ? ` · ${st.guardianPhone}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                              {cls ? `${cls.name} (${cls.period})` : '—'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div
                                className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md"
                                role="group"
                                aria-label={`Fez ensaio - ${st.name}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => void setStudentPhotoTaken(st, true)}
                                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    st.photoTaken
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Sim
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void setStudentPhotoTaken(st, false)}
                                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    !st.photoTaken
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Não
                                </button>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div
                                className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md"
                                role="group"
                                aria-label={`Pagamentos - ${st.name}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => void setStudentPaymentStatus(st, 'paid')}
                                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    st.paymentStatus === 'paid'
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Pago
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void setStudentPaymentStatus(st, 'pending')}
                                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    st.paymentStatus === 'pending'
                                      ? 'bg-amber-600 text-white shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Não pago
                                </button>
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md">
                                <button
                                  type="button"
                                  onClick={() => updateStudentPackage(st, 'none')}
                                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    st.packageType === 'none'
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Nenhum
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateStudentPackage(st, 'individual')}
                                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    st.packageType === 'individual'
                                      ? 'bg-white text-blue-800 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Individual
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateStudentPackage(st, 'kit')}
                                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    st.packageType === 'kit'
                                      ? 'bg-white text-blue-800 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Kit
                                </button>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <input
                                type="text"
                                maxLength={5}
                                aria-label={`Referência de ${st.name}`}
                                value={refDrafts[st.id] ?? st.referenceCode ?? ''}
                                onChange={(e) =>
                                  handleReferenceDraftChange(st, e.target.value)
                                }
                                onBlur={(e) =>
                                  void commitStudentReference(st, e.target.value)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void commitStudentReference(
                                      st,
                                      (e.target as HTMLInputElement).value
                                    );
                                    (e.target as HTMLInputElement).blur();
                                  }
                                }}
                                placeholder="5 díg."
                                className="w-20 px-2 py-1 text-center font-mono text-xs uppercase tracking-wider tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs font-medium tabular-nums text-slate-900 whitespace-nowrap">
                              {formatCurrency(st.amount)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Editar ${st.name}`}
                                  onClick={() => openStudentModal(st)}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Excluir ${st.name}`}
                                  onClick={() =>
                                    setConfirmDelete({
                                      type: 'student',
                                      id: st.id,
                                      label: st.name,
                                    })
                                  }
                                  className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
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
          )}
        </>
      )}

      {/* School Modal */}
      <Modal
        open={schoolModalOpen}
        title={editingSchool ? 'Editar Escola' : 'Nova Escola'}
        subtitle="Defina os dados da escola e os preços padrão para esta unidade."
        onClose={() => setSchoolModalOpen(false)}
      >
        <form onSubmit={handleSaveSchool} className="space-y-4">
          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nome da Escola *
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={schoolForm.name}
              onChange={(e) => setSchoolForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex.: Colégio Estadual Machado de Assis"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cidade / Bairro
              </label>
              <input
                type="text"
                maxLength={100}
                value={schoolForm.city}
                onChange={(e) => setSchoolForm((p) => ({ ...p, city: e.target.value }))}
                placeholder="Ex.: Campinas · Centro"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Data da Sessão Fotográfica
              </label>
              <input
                type="date"
                value={schoolForm.sessionDate}
                onChange={(e) => setSchoolForm((p) => ({ ...p, sessionDate: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Preço Foto Individual (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100000"
                value={schoolForm.individualPrice}
                onChange={(e) =>
                  setSchoolForm((p) => ({ ...p, individualPrice: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Preço Kit de Fotos (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100000"
                value={schoolForm.kitPrice}
                onChange={(e) => setSchoolForm((p) => ({ ...p, kitPrice: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Repasse da Escola (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={schoolForm.schoolSharePercent}
                onChange={(e) =>
                  setSchoolForm((p) => ({ ...p, schoolSharePercent: e.target.value }))
                }
                placeholder="0"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Responsável / Direção
              </label>
              <input
                type="text"
                maxLength={100}
                value={schoolForm.contactName}
                onChange={(e) => setSchoolForm((p) => ({ ...p, contactName: e.target.value }))}
                placeholder="Nome da coordenadora"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Telefone da Escola
              </label>
              <input
                type="text"
                maxLength={40}
                value={schoolForm.contactPhone}
                onChange={(e) => setSchoolForm((p) => ({ ...p, contactPhone: e.target.value }))}
                placeholder="(11) 99999-9999"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Observações
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={schoolForm.notes}
              onChange={(e) => setSchoolForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Detalhes do acordo, comissão ou entrega..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSchoolModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : editingSchool ? 'Salvar Alterações' : 'Cadastrar Escola'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Classroom Modal */}
      <Modal
        open={classroomModalOpen}
        title={editingClassroom ? 'Editar Sala / Turma' : 'Nova Sala / Turma'}
        subtitle={activeSchool ? `Escola: ${activeSchool.name}` : undefined}
        onClose={() => setClassroomModalOpen(false)}
      >
        <form onSubmit={handleSaveClassroom} className="space-y-4">
          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nome da Sala / Turma *
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={classroomForm.name}
              onChange={(e) => setClassroomForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex.: 1º Ano A, Maternal II"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Período
              </label>
              <select
                value={classroomForm.period}
                onChange={(e) =>
                  setClassroomForm((p) => ({
                    ...p,
                    period: e.target.value as ClassroomPeriod,
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Professor(a)
              </label>
              <input
                type="text"
                maxLength={100}
                value={classroomForm.teacherName}
                onChange={(e) =>
                  setClassroomForm((p) => ({ ...p, teacherName: e.target.value }))
                }
                placeholder="Nome do professor(a)"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setClassroomModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : editingClassroom ? 'Salvar Turma' : 'Cadastrar Turma'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Student Modal */}
      <Modal
        open={studentModalOpen}
        title={editingStudent ? 'Editar Aluno' : 'Novo Aluno'}
        subtitle={activeSchool ? `Escola: ${activeSchool.name}` : undefined}
        onClose={() => setStudentModalOpen(false)}
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nome do Aluno *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={studentForm.name}
                onChange={(e) => setStudentForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Nome completo"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Sala / Turma *
              </label>
              <select
                value={studentForm.classroomId}
                onChange={(e) =>
                  setStudentForm((p) => ({ ...p, classroomId: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {schoolClassrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.period})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nome do Responsável
              </label>
              <input
                type="text"
                maxLength={120}
                value={studentForm.guardianName}
                onChange={(e) =>
                  setStudentForm((p) => ({ ...p, guardianName: e.target.value }))
                }
                placeholder="Pai, mãe ou responsável"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Telefone / WhatsApp
              </label>
              <input
                type="text"
                maxLength={40}
                value={studentForm.guardianPhone}
                onChange={(e) =>
                  setStudentForm((p) => ({ ...p, guardianPhone: e.target.value }))
                }
                placeholder="(11) 99999-9999"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fez ensaio?
              </label>
              <div className="grid grid-cols-2 p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setStudentForm((p) => ({ ...p, photoTaken: true }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    studentForm.photoTaken
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => setStudentForm((p) => ({ ...p, photoTaken: false }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    !studentForm.photoTaken
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Não
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Pagamentos
              </label>
              <div className="grid grid-cols-2 p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() =>
                    setStudentForm((p) => ({ ...p, paymentStatus: 'paid' }))
                  }
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    studentForm.paymentStatus === 'paid'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pago
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStudentForm((p) => ({ ...p, paymentStatus: 'pending' }))
                  }
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    studentForm.paymentStatus === 'pending'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Não pago
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Individual / Kit
              </label>
              <select
                value={studentForm.packageType}
                onChange={(e) =>
                  handleStudentPackageChangeInModal(e.target.value as PackageType)
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="none">Nenhum</option>
                <option value="individual">Individual</option>
                <option value="kit">Kit</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Referência (5 dígitos)
              </label>
              <input
                type="text"
                maxLength={5}
                value={studentForm.referenceCode}
                onChange={(e) =>
                  setStudentForm((p) => ({
                    ...p,
                    referenceCode: sanitizeReferenceCode(e.target.value),
                  }))
                }
                placeholder="Ex.: A1234"
                className="w-full px-3 py-2 text-sm font-mono uppercase tracking-wider tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Valor (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100000"
                value={studentForm.amount}
                onChange={(e) => setStudentForm((p) => ({ ...p, amount: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Observações
              </label>
              <input
                type="text"
                maxLength={300}
                value={studentForm.notes}
                onChange={(e) => setStudentForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Ex.: Pagou via Pix"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStudentModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : editingStudent ? 'Salvar Aluno' : 'Cadastrar Aluno'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Batch Import Modal */}
      <Modal
        open={batchModalOpen}
        title="Importar Lista de Alunos"
        subtitle="Cole os nomes dos alunos (um por linha) para cadastrar toda a turma rapidamente."
        onClose={() => setBatchModalOpen(false)}
      >
        <form onSubmit={handleBatchImport} className="space-y-4">
          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Turma de destino
              </label>
              <select
                value={batchClassroomId}
                onChange={(e) => setBatchClassroomId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {schoolClassrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.period})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status inicial de foto
              </label>
              <button
                type="button"
                onClick={() => setBatchPhotoTaken((p) => !p)}
                className={`w-full px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  batchPhotoTaken
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {batchPhotoTaken ? 'Já fotografados' : 'Ainda não fotografados'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Lista de nomes (1 por linha)
            </label>
            <textarea
              rows={8}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={'Ana Clara Souza\nBernardo Oliveira\nCamila Santos\nDavi Ferreira'}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBatchModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Importando...' : 'Adicionar Lista'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Import Multiple Classrooms + Students Modal */}
      <Modal
        open={importClassroomsModalOpen}
        title="Importar Turmas e Gerar Lista de Alunos"
        subtitle="Carregue quantos documentos quiser (PDF, Word, Excel, TXT ou fotos de listas), gere a lista de alunos e complete ou edite as informações."
        onClose={() => setImportClassroomsModalOpen(false)}
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleConfirmClassroomsImport} className="space-y-4">
          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Escola de destino
              </label>
              <select
                value={importSchoolId}
                onChange={(e) => setImportSchoolId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Marcar todos os alunos carregados
              </label>
              <button
                type="button"
                onClick={toggleImportGlobalPhoto}
                className={`w-full px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  importPhotoTaken
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {importPhotoTaken ? 'Todos: Fez ensaio fotográfico' : 'Todos: Ainda não fez ensaio'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setImportMode('documents');
                  setFormError('');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  importMode === 'documents'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Carregar Documentos
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportMode('text');
                  setFormError('');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  importMode === 'text'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Colar Texto por Turma
              </button>
            </div>

            <button
              type="button"
              onClick={downloadClassroomsTemplateExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50/60 border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar modelo Excel</span>
            </button>
          </div>

          {importMode === 'documents' ? (
            <div className="space-y-3">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={() => setIsDraggingFiles(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(false);
                  if (e.dataTransfer.files?.length) {
                    appendFilesToQueue(e.dataTransfer.files);
                  }
                }}
                className={`flex flex-col items-center justify-center gap-2 p-5 border border-dashed rounded-xl transition-colors cursor-pointer text-center ${
                  isDraggingFiles
                    ? 'border-blue-700 bg-blue-50/60'
                    : 'border-slate-300 bg-slate-50/70 hover:bg-slate-50'
                }`}
              >
                <FilePlus2 className="w-5 h-5 text-blue-800" />
                <div className="text-xs font-medium text-slate-800">
                  Clique ou arraste quantos documentos quiser adicionar
                </div>
                <div className="text-xs text-slate-500">
                  Aceita PDF, Word (.docx), Excel/CSV (.xlsx, .xls, .csv), texto (.txt) e fotos ou prints de listas (.png, .jpg, .webp).
                </div>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.png,.jpg,.jpeg,.webp,image/*,application/pdf"
                  onChange={handleImportFileSelect}
                  className="sr-only"
                />
              </label>

              {importFiles.length > 0 && (
                <div className="border border-slate-200 rounded-xl bg-white divide-y divide-slate-100">
                  <div className="px-3.5 py-2 bg-slate-50/80 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      Documentos carregados ({importFiles.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setImportFiles([])}
                      className="text-slate-500 hover:text-red-700 cursor-pointer"
                    >
                      Limpar documentos
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100">
                    {importFiles.map((file, idx) => (
                      <div
                        key={`${file.name}-${file.size}-${idx}`}
                        className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-medium text-slate-800 truncate">{file.name}</span>
                          <span className="text-slate-400 font-mono tabular-nums shrink-0">
                            {file.size >= 1024 * 1024
                              ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
                              : `${Math.max(1, Math.round(file.size / 1024))} KB`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveQueuedFile(idx)}
                          aria-label={`Remover ${file.name}`}
                          className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Informações extras ou complementos para os documentos (opcional)
                </label>
                <textarea
                  rows={2}
                  value={importNotes}
                  onChange={(e) => setImportNotes(e.target.value)}
                  placeholder="Ex.: Turma 2º Ano B - Tarde, Prof. Ana; alunos extras ou observações de pagamento/pacote para completar a lista..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Você pode carregar mais documentos depois e mesclar com a lista abaixo antes de salvar.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {importGroups.length > 0 && (
                    <button
                      type="button"
                      disabled={extractingDocs || (importFiles.length === 0 && !importNotes.trim())}
                      onClick={() => handleProcessDocuments(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50/70 border border-blue-200 hover:bg-blue-50 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {extractingDocs ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>Somar à lista atual</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={extractingDocs || (importFiles.length === 0 && !importNotes.trim())}
                    onClick={() => handleProcessDocuments(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    {extractingDocs ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Lendo documentos e gerando lista...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {importGroups.length > 0
                            ? 'Regerar Lista dos Documentos'
                            : 'Ler Documentos e Gerar Lista'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Cole as turmas e os nomes das crianças
              </label>
              <textarea
                rows={5}
                value={importText}
                onChange={(e) => handleImportTextChange(e.target.value)}
                placeholder={
                  '1º Ano A - Manhã\nAna Clara Souza\nBernardo Oliveira\n\nJardim II - Tarde\nCamila Santos\nDavi Ferreira\n\n(Ou cole duas colunas do Excel: Turma [TAB] Aluno)'
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  Separe cada turma por uma linha em branco ou use a leitura inteligente para textos soltos.
                </p>
                <button
                  type="button"
                  disabled={extractingDocs || !importText.trim()}
                  onClick={handleSmartParseText}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50/70 border border-blue-200 hover:bg-blue-50 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {extractingDocs && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{extractingDocs ? 'Interpretando...' : 'Interpretar texto livre'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Interactive Student Checklist Preview & Completion */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-slate-900">
                  Lista gerada ({importGroups.length}{' '}
                  {importGroups.length === 1 ? 'turma' : 'turmas'} ·{' '}
                  {importGroups.reduce((sum, g) => sum + g.students.length, 0)} alunos)
                </span>
                <span className="text-slate-500 ml-2">
                  Edite ou complete os dados diretamente abaixo antes de salvar
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addEmptyImportedGroup}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar turma</span>
                </button>
                {importGroups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setImportGroups([])}
                    className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    Limpar lista
                  </button>
                )}
              </div>
            </div>

            {importGroups.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 bg-white">
                Carregue documentos acima e clique em &ldquo;Ler Documentos e Gerar Lista&rdquo;, ou clique em &ldquo;Adicionar turma&rdquo; para montar manualmente.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 bg-white">
                {importGroups.map((group, gIdx) => {
                  const alreadyExists = targetSchoolClassrooms.some(
                    (c) =>
                      c.name.trim().toLowerCase() ===
                      group.classroomName.trim().toLowerCase()
                  );
                  return (
                    <div key={`import-group-${gIdx}`} className="bg-white">
                      <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                          <input
                            type="text"
                            value={group.classroomName}
                            onChange={(e) =>
                              updateImportedGroup(gIdx, { classroomName: e.target.value })
                            }
                            placeholder="Nome da turma"
                            className="w-36 sm:w-44 px-2 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-800"
                          />
                          <select
                            value={group.period}
                            onChange={(e) =>
                              updateImportedGroup(gIdx, {
                                period: e.target.value as ClassroomPeriod,
                              })
                            }
                            className="px-2 py-1 text-xs text-slate-700 bg-white border border-slate-200 rounded-md"
                          >
                            {PERIOD_OPTIONS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={group.teacherName}
                            onChange={(e) =>
                              updateImportedGroup(gIdx, { teacherName: e.target.value })
                            }
                            placeholder="Professor(a) (opcional)"
                            className="w-36 sm:w-44 px-2 py-1 text-xs text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-800"
                          />
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`font-mono tabular-nums ${
                              alreadyExists ? 'text-blue-800' : 'text-emerald-700'
                            }`}
                          >
                            {alreadyExists ? 'Turma existente' : 'Nova turma'} ·{' '}
                            {group.students.length}{' '}
                            {group.students.length === 1 ? 'aluno' : 'alunos'}
                          </span>
                          <button
                            type="button"
                            onClick={() => addImportedStudentRow(gIdx)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-800 bg-white border border-blue-200 hover:bg-blue-50 rounded-md cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Aluno</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeImportedGroup(gIdx)}
                            aria-label={`Remover turma ${group.classroomName}`}
                            className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {group.students.length === 0 ? (
                        <div className="px-4 py-2.5 text-xs text-slate-500 flex items-center justify-between">
                          <span>Nenhum aluno nesta turma (somente a sala será criada).</span>
                          <button
                            type="button"
                            onClick={() => addImportedStudentRow(gIdx)}
                            className="text-blue-800 font-medium hover:underline cursor-pointer"
                          >
                            + Adicionar aluno
                          </button>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {group.students.map((st, sIdx) => (
                            <div
                              key={`import-st-${gIdx}-${sIdx}`}
                              className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[260px]">
                                <input
                                  type="text"
                                  value={st.name}
                                  onChange={(e) =>
                                    updateImportedStudentField(gIdx, sIdx, {
                                      name: e.target.value,
                                    })
                                  }
                                  placeholder="Nome do aluno *"
                                  className="flex-1 min-w-[140px] px-2 py-1 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-800"
                                />
                                <input
                                  type="text"
                                  value={st.guardianName}
                                  onChange={(e) =>
                                    updateImportedStudentField(gIdx, sIdx, {
                                      guardianName: e.target.value,
                                    })
                                  }
                                  placeholder="Responsável"
                                  className="w-32 sm:w-36 px-2 py-1 text-xs text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-800"
                                />
                                <input
                                  type="text"
                                  value={st.guardianPhone}
                                  onChange={(e) =>
                                    updateImportedStudentField(gIdx, sIdx, {
                                      guardianPhone: e.target.value,
                                    })
                                  }
                                  placeholder="Telefone"
                                  className="w-28 sm:w-32 px-2 py-1 text-xs text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-800"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <div
                                  className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md"
                                  role="group"
                                  aria-label="Fez ensaio?"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setImportedStudentPhoto(gIdx, sIdx, true)
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      st.photoTaken
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Sim
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setImportedStudentPhoto(gIdx, sIdx, false)
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      !st.photoTaken
                                        ? 'bg-white text-slate-900 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Não
                                  </button>
                                </div>

                                <div
                                  className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md"
                                  role="group"
                                  aria-label="Pagamentos"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setImportedStudentPayment(gIdx, sIdx, 'paid')
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      st.paymentStatus === 'paid'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Pago
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setImportedStudentPayment(gIdx, sIdx, 'pending')
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      st.paymentStatus === 'pending'
                                        ? 'bg-amber-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Não pago
                                  </button>
                                </div>

                                <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateImportedStudentPackage(gIdx, sIdx, 'none')
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      st.packageType === 'none'
                                        ? 'bg-white text-slate-900 shadow-xs'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    Nenhum
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateImportedStudentPackage(gIdx, sIdx, 'individual')
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      st.packageType === 'individual'
                                        ? 'bg-white text-blue-800 shadow-xs'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    Individual
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateImportedStudentPackage(gIdx, sIdx, 'kit')
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                      st.packageType === 'kit'
                                        ? 'bg-white text-blue-800 shadow-xs'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    Kit
                                  </button>
                                </div>

                                <input
                                  type="text"
                                  maxLength={5}
                                  value={st.referenceCode ?? ''}
                                  onChange={(e) =>
                                    updateImportedStudentField(gIdx, sIdx, {
                                      referenceCode: sanitizeReferenceCode(
                                        e.target.value
                                      ),
                                    })
                                  }
                                  placeholder="Ref."
                                  aria-label="Referência (5 dígitos)"
                                  className="w-16 px-2 py-1 text-[11px] font-mono uppercase text-center tracking-wider tabular-nums text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-800"
                                />

                                <button
                                  type="button"
                                  onClick={() => removeImportedStudentRow(gIdx, sIdx)}
                                  aria-label="Remover aluno"
                                  className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportClassroomsModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || extractingDocs || importGroups.length === 0}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando lista...' : 'Gerar Lista e Salvar Turmas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(confirmDelete)}
        title="Confirmar Exclusão"
        onClose={() => setConfirmDelete(null)}
        maxWidthClass="max-w-md"
      >
        {confirmDelete && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Tem certeza que deseja excluir{' '}
              <strong className="font-semibold text-slate-900">{confirmDelete.label}</strong>?
              {confirmDelete.type === 'school' &&
                ' Todas as turmas e alunos vinculados a esta escola também serão removidos.'}
              {confirmDelete.type === 'classroom' &&
                ' Todos os alunos desta turma também serão removidos.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={executeDelete}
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
