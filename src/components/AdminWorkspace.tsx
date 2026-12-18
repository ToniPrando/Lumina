import React, { useEffect, useMemo, useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_EMAIL,
  formatShortDatePtBr,
  formatTimestampPtBr,
  generateRandomAccessCode,
  isAdminEmail,
  isAdminUser,
} from '../lib/access';
import { clampText, toTimestampMillis } from '../lib/format';
import type { AccessCode, StudioProfile, UserAccessStatus } from '../types';
import { Modal } from './Modal';

interface AdminWorkspaceProps {
  currentUser: User;
  standalone?: boolean;
  onEnterStudio?: () => void;
}

type UserFilterStatus = 'all' | UserAccessStatus;
type CodeFilterStatus = 'all' | 'active' | 'used' | 'revoked';
type ExpiryOption = 'never' | '7' | '30' | '90';

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AdminWorkspace({
  currentUser,
  standalone = false,
  onEnterStudio,
}: AdminWorkspaceProps) {
  const isAdmin = isAdminUser(currentUser);

  const [usersList, setUsersList] = useState<StudioProfile[]>([]);
  const [codesList, setCodesList] = useState<AccessCode[]>([]);
  const [loading, setLoading] = useState(true);

  // Code generation form
  const [labelInput, setLabelInput] = useState('');
  const [expiryOption, setExpiryOption] = useState<ExpiryOption>('30');
  const [generating, setGenerating] = useState(false);
  const [generatedCode, setGeneratedCode] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [actionError, setActionError] = useState('');

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<UserFilterStatus>('all');
  const [codeStatusFilter, setCodeStatusFilter] = useState<CodeFilterStatus>('all');

  // Row action states
  const [busyUserId, setBusyUserId] = useState('');
  const [busyCodeId, setBusyCodeId] = useState('');
  const [codeToDelete, setCodeToDelete] = useState<AccessCode | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    let remaining = 2;
    const markReady = () => {
      remaining -= 1;
      if (remaining <= 0) setLoading(false);
    };

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StudioProfile, 'id'>) }))
          .sort((a, b) => {
            const aTime =
              toTimestampMillis(a.lastLoginAt) || toTimestampMillis(a.createdAt);
            const bTime =
              toTimestampMillis(b.lastLoginAt) || toTimestampMillis(b.createdAt);
            return bTime - aTime;
          });
        setUsersList(items);
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubCodes = onSnapshot(
      collection(db, 'accessCodes'),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AccessCode, 'id'>) }))
          .sort((a, b) => {
            const aTime = toTimestampMillis(a.createdAt);
            const bTime = toTimestampMillis(b.createdAt);
            return bTime - aTime;
          });
        setCodesList(items);
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'accessCodes')
    );

    return () => {
      unsubUsers();
      unsubCodes();
    };
  }, [isAdmin]);

  const userCounts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let blocked = 0;
    for (const u of usersList) {
      const effectiveStatus = resolveUserStatus(u);
      if (effectiveStatus === 'active') active += 1;
      else if (effectiveStatus === 'pending') pending += 1;
      else if (effectiveStatus === 'blocked') blocked += 1;
    }
    const availableCodes = codesList.filter((c) => {
      const exp = toTimestampMillis(c.expiresAt);
      return c.status === 'active' && (exp === 0 || exp > Date.now());
    }).length;
    return {
      total: usersList.length,
      active,
      pending,
      blocked,
      availableCodes,
    };
  }, [usersList, codesList]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return usersList.filter((u) => {
      const status = resolveUserStatus(u);
      if (userStatusFilter !== 'all' && status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.studioName || '').toLowerCase().includes(q) ||
        (u.accessCodeUsed || '').toLowerCase().includes(q)
      );
    });
  }, [usersList, userSearch, userStatusFilter]);

  const filteredCodes = useMemo(() => {
    return codesList.filter((c) => {
      if (codeStatusFilter === 'all') return true;
      return c.status === codeStatusFilter;
    });
  }, [codesList, codeStatusFilter]);

  function resolveUserStatus(u: StudioProfile): UserAccessStatus {
    if (isAdminEmail(u.email)) return 'active';
    if (u.accessStatus === 'blocked') return 'blocked';
    if (u.accessStatus === 'pending' && u.accessGranted !== true) return 'pending';
    if (u.accessGranted === false) return 'pending';
    return 'active';
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 2500);
    } catch {
      // Clipboard unavailable in restricted iframe contexts
    }
  }

  async function handleGenerateCode(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !currentUser.email) return;
    setGenerating(true);
    setActionError('');

    const code = generateRandomAccessCode();
    const safeLabel = clampText(labelInput, 100);
    const payload: Record<string, unknown> = {
      code,
      label: safeLabel,
      status: 'active',
      createdByUid: currentUser.uid,
      createdByEmail: currentUser.email,
      usedByUid: '',
      usedByEmail: '',
      usedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (expiryOption !== 'never') {
      const days = Number(expiryOption);
      const expiresDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      payload.expiresAt = Timestamp.fromDate(expiresDate);
    }

    try {
      await setDoc(doc(db, 'accessCodes', code), payload);
      setGeneratedCode(code);
      setLabelInput('');
    } catch (err) {
      setActionError('Não foi possível gerar o código de acesso.');
      handleFirestoreError(err, OperationType.CREATE, `accessCodes/${code}`);
    } finally {
      setGenerating(false);
    }
  }

  async function handleToggleUserAccess(target: StudioProfile, nextStatus: 'active' | 'blocked') {
    if (!isAdmin || isAdminEmail(target.email)) return;
    setBusyUserId(target.id);
    setActionError('');
    try {
      const updates: Record<string, unknown> = {
        accessStatus: nextStatus,
        accessGranted: nextStatus === 'active',
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'active') {
        updates.activatedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'users', target.id), updates);
    } catch (err) {
      setActionError('Não foi possível atualizar o status do usuário.');
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.id}`);
    } finally {
      setBusyUserId('');
    }
  }

  async function handleRevokeCode(codeItem: AccessCode) {
    if (!isAdmin || codeItem.status !== 'active') return;
    setBusyCodeId(codeItem.id);
    setActionError('');
    try {
      await updateDoc(doc(db, 'accessCodes', codeItem.id), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionError('Não foi possível revogar o código.');
      handleFirestoreError(err, OperationType.UPDATE, `accessCodes/${codeItem.id}`);
    } finally {
      setBusyCodeId('');
    }
  }

  async function handleConfirmDeleteCode() {
    if (!isAdmin || !codeToDelete) return;
    const targetId = codeToDelete.id;
    setBusyCodeId(targetId);
    setActionError('');
    try {
      await deleteDoc(doc(db, 'accessCodes', targetId));
      setCodeToDelete(null);
    } catch (err) {
      setActionError('Não foi possível excluir o código.');
      handleFirestoreError(err, OperationType.DELETE, `accessCodes/${targetId}`);
    } finally {
      setBusyCodeId('');
    }
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <p className="font-display text-base font-semibold text-slate-900">
          Acesso restrito ao administrador
        </p>
        <p className="text-sm text-slate-600">
          Somente a conta <strong>{ADMIN_EMAIL}</strong> possui permissão para gerenciar usuários e
          códigos de acesso.
        </p>
      </div>
    );
  }

  const content = (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total de Usuários</span>
            <Users className="w-4 h-4 text-blue-800" />
          </div>
          <p className="font-display text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {loading ? '—' : userCounts.total}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Usuários Ativos</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="font-display text-2xl font-bold text-emerald-800 mt-1.5 tabular-nums">
            {loading ? '—' : userCounts.active}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Aguardando Código</span>
            <KeyRound className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-display text-2xl font-bold text-amber-700 mt-1.5 tabular-nums">
            {loading ? '—' : userCounts.pending}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Códigos Disponíveis</span>
            <ShieldCheck className="w-4 h-4 text-blue-800" />
          </div>
          <p className="font-display text-2xl font-bold text-blue-900 mt-1.5 tabular-nums">
            {loading ? '—' : userCounts.availableCodes}
          </p>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          {actionError}
        </div>
      )}

      {/* Generator Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Gerador de Códigos de Acesso
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cada código libera o cadastro de um novo usuário no sistema (uso único).
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerateCode} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-6">
            <label
              htmlFor="admin-code-label"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Identificação / Destinatário (opcional)
            </label>
            <input
              id="admin-code-label"
              type="text"
              maxLength={100}
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="Ex.: Estúdio Luz — Maria"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="admin-code-expiry"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Validade
            </label>
            <select
              id="admin-code-expiry"
              value={expiryOption}
              onChange={(e) => setExpiryOption(e.target.value as ExpiryOption)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            >
              <option value="7">7 dias</option>
              <option value="30">30 dias</option>
              <option value="90">90 dias</option>
              <option value="never">Sem expiração</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={generating}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{generating ? 'Gerando...' : 'Gerar Código'}</span>
            </button>
          </div>
        </form>

        {generatedCode && (
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-blue-900">
                Novo código gerado com sucesso:
              </p>
              <p className="font-mono text-lg font-bold text-slate-900 tracking-wider select-all">
                {generatedCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCode(generatedCode)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-900 bg-white border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedCode === generatedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Código copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar código</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {/* User Monitoring Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Monitoramento de Usuários
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Contas autenticadas no MOMENTAI, código utilizado, último acesso e situação.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Buscar nome, e-mail ou código..."
                className="w-full sm:w-64 pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
              />
            </div>
            <select
              value={userStatusFilter}
              onChange={(e) => setUserStatusFilter(e.target.value as UserFilterStatus)}
              aria-label="Filtrar usuários por status"
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">Todos os status</option>
              <option value="active">Ativos</option>
              <option value="pending">Aguardando código</option>
              <option value="blocked">Bloqueados</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Usuário</th>
                <th className="py-3 px-4">Estúdio</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Último Acesso</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Carregando usuários...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Nenhum usuário encontrado com os filtros atuais.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const status = resolveUserStatus(u);
                  const isRowAdmin = isAdminEmail(u.email);
                  const isBusy = busyUserId === u.id;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {u.photoURL ? (
                            <img
                              src={u.photoURL}
                              alt={u.displayName || u.email || 'Usuário'}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-[11px] flex items-center justify-center shrink-0">
                              {getInitials(u.displayName, u.email)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {u.displayName || 'Usuário sem nome'}
                            </p>
                            <p className="text-slate-500 truncate">{u.email || u.id}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {u.studioName || 'MOMENTAI'}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {isRowAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-900 border border-blue-200 rounded-md">
                            Administrador
                          </span>
                        ) : status === 'active' ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md">
                            Ativo
                          </span>
                        ) : status === 'pending' ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                            Aguardando Código
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-red-50 text-red-800 border border-red-200 rounded-md">
                            Bloqueado
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {isRowAdmin ? 'ADMIN' : u.accessCodeUsed || '—'}
                      </td>

                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                        {formatTimestampPtBr(u.lastLoginAt ?? u.createdAt)}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isRowAdmin ? (
                          <span className="text-[11px] text-slate-400">Conta principal</span>
                        ) : status === 'active' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleUserAccess(u, 'blocked')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Bloquear</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleUserAccess(u, 'active')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Liberar Acesso</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Access Codes Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Códigos de Acesso Gerados
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Histórico completo de códigos emitidos, status de uso e validade.
            </p>
          </div>

          <select
            value={codeStatusFilter}
            onChange={(e) => setCodeStatusFilter(e.target.value as CodeFilterStatus)}
            aria-label="Filtrar códigos por status"
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">Todos os códigos</option>
            <option value="active">Disponíveis</option>
            <option value="used">Utilizados</option>
            <option value="revoked">Revogados</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Identificação</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Utilizado por</th>
                <th className="py-3 px-4">Criado / Validade</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Carregando códigos...
                  </td>
                </tr>
              ) : filteredCodes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Nenhum código encontrado.
                  </td>
                </tr>
              ) : (
                filteredCodes.map((c) => {
                  const expMs = toTimestampMillis(c.expiresAt);
                  const isExpired =
                    c.status === 'active' && expMs > 0 && expMs <= Date.now();
                  const isBusy = busyCodeId === c.id;

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <code className="font-mono font-semibold text-slate-900">
                            {c.code}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(c.code)}
                            title="Copiar código"
                            aria-label={`Copiar código ${c.code}`}
                            className="p-1 text-slate-400 hover:text-blue-800 rounded cursor-pointer"
                          >
                            {copiedCode === c.code ? (
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-slate-700">
                        {c.label || '—'}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {isExpired ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 rounded-md">
                            Expirado
                          </span>
                        ) : c.status === 'active' ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md">
                            Disponível (1 uso)
                          </span>
                        ) : c.status === 'used' ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-900 border border-blue-200 rounded-md">
                            Utilizado (bloqueado)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-red-50 text-red-800 border border-red-200 rounded-md">
                            Revogado
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {c.status === 'used' ? (
                          <div>
                            <p className="font-medium text-slate-900">
                              {c.usedByName || 'Usuário'}
                            </p>
                            <p className="text-slate-500">{c.usedByEmail}</p>
                            {c.usedAt && (
                              <p className="text-[11px] text-slate-400 tabular-nums">
                                Em {formatTimestampPtBr(c.usedAt)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                        <div>{formatTimestampPtBr(c.createdAt)}</div>
                        <div className="text-[11px] text-slate-400">
                          Validade: {formatShortDatePtBr(c.expiresAt)}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {c.status === 'active' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevokeCode(c)}
                              className="px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-white hover:bg-amber-50 border border-amber-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Revogar
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setCodeToDelete(c)}
                            aria-label={`Excluir código ${c.code}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={Boolean(codeToDelete)}
        title="Excluir Código de Acesso"
        subtitle="Esta ação remove o registro do código permanentemente."
        onClose={() => setCodeToDelete(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Deseja excluir o código{' '}
            <code className="font-mono font-semibold text-slate-900">
              {codeToDelete?.code}
            </code>
            ?
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCodeToDelete(null)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busyCodeId === codeToDelete?.id}
              onClick={() => void handleConfirmDeleteCode()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {busyCodeId === codeToDelete?.id ? 'Excluindo...' : 'Excluir Código'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );

  if (!standalone) {
    return content;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/assets/aistudio/Emblema_Colorido_de_Abertura_Fotogr_fica_a372dcbd.png"
            alt="MOMENTAI"
            referrerPolicy="no-referrer"
            className="w-9 h-9 object-contain shrink-0"
          />
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
              Área Administrativa — MOMENTAI
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Administrador: {currentUser.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onEnterStudio && (
            <button
              type="button"
              onClick={onEnterStudio}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Ir para o Estúdio</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto p-4 sm:p-6 lg:p-8">
        {content}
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
