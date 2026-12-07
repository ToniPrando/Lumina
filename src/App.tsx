import { useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Plus,
  School as SchoolIcon,
  Settings,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { ADMIN_EMAIL, isAdminUser } from './lib/access';
import { clampText } from './lib/format';
import type {
  ActiveView,
  Classroom,
  School,
  Student,
  StudioProfile,
  Transaction,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { OverviewView } from './components/OverviewView';
import { SchoolsWorkspace } from './components/SchoolsWorkspace';
import { FinanceWorkspace } from './components/FinanceWorkspace';
import { SettingsView } from './components/SettingsView';
import { AdminWorkspace } from './components/AdminWorkspace';
import { AccessCodeGateView } from './components/AccessCodeGateView';

function getAuthErrorCode(err: unknown): string {
  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
  ) {
    return (err as { code: string }).code;
  }
  return '';
}

function MainApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [redirectAuthError, setRedirectAuthError] = useState('');

  const [adminPortalRequested, setAdminPortalRequested] = useState(false);
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState('');

  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Data state
  const [profile, setProfile] = useState<StudioProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolsLoaded, setSchoolsLoaded] = useState(false);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [createSchoolSignal, setCreateSchoolSignal] = useState(0);
  const [newTxSignal, setNewTxSignal] = useState(0);

  const syncedSessionUidRef = useRef<string | null>(null);

  useEffect(() => {
    void getRedirectResult(auth).catch((err: unknown) => {
      const code = getAuthErrorCode(err);
      console.error('Erro no retorno do redirecionamento Google:', code || err);
      setRedirectAuthError(
        code
          ? `Não foi possível concluir o login (${code}).`
          : 'Não foi possível concluir o login por redirecionamento.'
      );
    });

    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setRedirectAuthError('');
        setAdminLoginError('');
      } else {
        syncedSessionUidRef.current = null;
        setProfile(null);
        setProfileLoaded(false);
        setSchools([]);
        setSchoolsLoaded(false);
        setClassrooms([]);
        setStudents([]);
        setTransactions([]);
        setDataLoading(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    setDataLoading(true);
    setProfileLoaded(false);
    setSchoolsLoaded(false);
    let pendingLoads = 4;
    const markLoaded = () => {
      pendingLoads -= 1;
      if (pendingLoads <= 0) setDataLoading(false);
    };

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile({ id: snap.id, ...(snap.data() as Omit<StudioProfile, 'id'>) });
        } else {
          setProfile(null);
        }
        setProfileLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`)
    );

    const unsubSchools = onSnapshot(
      query(collection(db, 'schools'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<School, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        setSchools(list);
        setSchoolsLoaded(true);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'schools')
    );

    const unsubClassrooms = onSnapshot(
      query(collection(db, 'classrooms'), where('ownerId', '==', user.uid)),
      (snap) => {
        setClassrooms(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Classroom, 'id'>) }))
        );
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'classrooms')
    );

    const unsubStudents = onSnapshot(
      query(collection(db, 'students'), where('ownerId', '==', user.uid)),
      (snap) => {
        setStudents(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
        );
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'students')
    );

    const unsubTransactions = onSnapshot(
      query(collection(db, 'transactions'), where('ownerId', '==', user.uid)),
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))
        );
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    return () => {
      unsubProfile();
      unsubSchools();
      unsubClassrooms();
      unsubStudents();
      unsubTransactions();
    };
  }, [authReady, user]);

  // Record user login telemetry once per authenticated session
  useEffect(() => {
    if (!authReady || !user || !profileLoaded || !schoolsLoaded) return;
    if (syncedSessionUidRef.current === user.uid) return;
    syncedSessionUidRef.current = user.uid;

    const admin = isAdminUser(user);
    const safeEmail = clampText(user.email || '', 160);
    const safeDisplayName = clampText(user.displayName || '', 120);
    const safePhotoURL = clampText(user.photoURL || '', 500);
    const userRef = doc(db, 'users', user.uid);

    if (profile) {
      const payload: Record<string, unknown> = {
        email: safeEmail,
        displayName: safeDisplayName,
        photoURL: safePhotoURL,
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (admin && (profile.accessGranted !== true || profile.accessStatus !== 'active')) {
        payload.accessGranted = true;
        payload.accessStatus = 'active';
        payload.accessCodeUsed = profile.accessCodeUsed || 'ADMIN';
        if (!profile.activatedAt) {
          payload.activatedAt = serverTimestamp();
        }
      }
      void updateDoc(userRef, payload).catch((err) => {
        console.error('Erro ao sincronizar perfil de login:', err);
      });
    } else if (admin) {
      void setDoc(userRef, {
        ownerId: user.uid,
        studioName: 'MOMENTAI',
        defaultIndividualPrice: 45,
        defaultKitPrice: 120,
        email: safeEmail,
        displayName: safeDisplayName,
        photoURL: safePhotoURL,
        accessGranted: true,
        accessStatus: 'active',
        accessCodeUsed: 'ADMIN',
        lastLoginAt: serverTimestamp(),
        activatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        console.error('Erro ao registrar administrador:', err);
      });
    } else {
      void setDoc(userRef, {
        ownerId: user.uid,
        studioName: clampText(safeDisplayName || 'MOMENTAI', 120) || 'MOMENTAI',
        defaultIndividualPrice: 45,
        defaultKitPrice: 120,
        email: safeEmail,
        displayName: safeDisplayName,
        photoURL: safePhotoURL,
        accessGranted: false,
        accessStatus: 'pending',
        accessCodeUsed: '',
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        console.error('Erro ao registrar usuário pendente:', err);
      });
    }
  }, [authReady, user, profileLoaded, schoolsLoaded, profile]);

  async function handleAdminGoogleSignIn() {
    setAdminLoginLoading(true);
    setAdminLoginError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = getAuthErrorCode(err);
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setAdminLoginError('Não foi possível iniciar o login por redirecionamento.');
        }
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAdminLoginError('A janela de login foi fechada antes da conclusão.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setAdminLoginError(
          `O domínio "${host}" ainda não está autorizado no Firebase Authentication.`
        );
      } else {
        setAdminLoginError('Não foi possível autenticar. Tente novamente.');
      }
    } finally {
      setAdminLoginLoading(false);
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Carregando estúdio...</div>
      </div>
    );
  }

  if (adminPortalRequested) {
    if (!user) {
      return (
        <div className="min-h-screen bg-slate-50 flex flex-col">
          <header className="flex items-center justify-between gap-4 px-6 lg:px-10 py-3.5 bg-white border-b border-slate-200">
            <img
              src="/assets/aistudio/Logotipo_Colorido_da_Momentai_66a6059b.png"
              alt="MOMENTAI"
              referrerPolicy="no-referrer"
              className="h-9 sm:h-10 w-auto object-contain shrink-0"
            />
            <button
              type="button"
              onClick={() => {
                setAdminPortalRequested(false);
                setAdminLoginError('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao login</span>
            </button>
          </header>

          <main className="flex-1 flex items-center justify-center px-6 py-12">
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-800 rounded-lg shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="font-display text-lg font-bold text-slate-900">
                    Área Administrativa
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Acesso restrito ao administrador{' '}
                    <strong className="font-medium text-slate-900">{ADMIN_EMAIL}</strong> para
                    monitorar usuários e gerar códigos de acesso.
                  </p>
                </div>
              </div>

              {adminLoginError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {adminLoginError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleAdminGoogleSignIn()}
                disabled={adminLoginLoading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>
                  {adminLoginLoading ? 'Autenticando...' : 'Entrar como Administrador (Google)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdminPortalRequested(false);
                  setAdminLoginError('');
                }}
                className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Voltar para a tela inicial
              </button>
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

    if (isAdminUser(user)) {
      return (
        <AdminWorkspace
          currentUser={user}
          standalone
          onEnterStudio={() => {
            setAdminPortalRequested(false);
            setActiveView('overview');
          }}
        />
      );
    }

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="flex items-center justify-between gap-4 px-6 lg:px-10 py-3.5 bg-white border-b border-slate-200">
          <img
            src="/assets/aistudio/Logotipo_Colorido_da_Momentai_66a6059b.png"
            alt="MOMENTAI"
            referrerPolicy="no-referrer"
            className="h-9 sm:h-10 w-auto object-contain shrink-0"
          />
          <button
            type="button"
            onClick={() => setAdminPortalRequested(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar</span>
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-red-50 text-red-700 rounded-lg shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-slate-900">
                  Acesso restrito ao administrador
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  A conta atual (<strong>{user.email}</strong>) não tem permissão administrativa.
                  Entre com <strong>{ADMIN_EMAIL}</strong>.
                </p>
              </div>
            </div>

            {adminLoginError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {adminLoginError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => void handleAdminGoogleSignIn()}
                disabled={adminLoginLoading}
                className="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {adminLoginLoading ? 'Conectando...' : 'Trocar conta Google'}
              </button>
              <button
                type="button"
                onClick={() => setAdminPortalRequested(false)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Voltar
              </button>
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

  if (!user) {
    return (
      <LoginView
        initialError={redirectAuthError}
        onOpenAdmin={() => setAdminPortalRequested(true)}
      />
    );
  }

  if (!profileLoaded || !schoolsLoaded) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Verificando acesso...</div>
      </div>
    );
  }

  const adminUser = isAdminUser(user);
  const isBlocked = !adminUser && profile?.accessStatus === 'blocked';
  const hasAccess =
    adminUser ||
    (!isBlocked &&
      (profile?.accessGranted === true ||
        (profile !== null && profile.accessGranted === undefined) ||
        schools.length > 0));

  if (!hasAccess) {
    return (
      <AccessCodeGateView
        user={user}
        blocked={isBlocked}
        onOpenAdminPortal={() => setAdminPortalRequested(true)}
      />
    );
  }

  const studioName =
    profile?.studioName &&
    profile.studioName !== 'FotoEscolar' &&
    profile.studioName !== 'LUMINA'
      ? profile.studioName
      : 'MOMENTAI';
  const activeSchool = schools.find((s) => s.id === selectedSchoolId) ?? schools[0];
  const effectiveView: ActiveView =
    activeView === 'admin' && !adminUser ? 'overview' : activeView;

  const breadcrumb =
    effectiveView === 'overview'
      ? 'Visão Geral'
      : effectiveView === 'schools'
      ? activeSchool
        ? `Escolas e Alunos / ${activeSchool.name}`
        : 'Escolas e Alunos'
      : effectiveView === 'finance'
      ? 'Finanças / Receitas e Despesas'
      : effectiveView === 'admin'
      ? 'Área Administrativa / Usuários e Códigos'
      : 'Configurações do Estúdio';

  const navItems: { id: ActiveView; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'schools', label: 'Escolas e Alunos', icon: SchoolIcon },
    { id: 'finance', label: 'Finanças', icon: Wallet },
    { id: 'settings', label: 'Configurações', icon: Settings },
    ...(adminUser
      ? [{ id: 'admin' as ActiveView, label: 'Área Administrativa', icon: Lock }]
      : []),
  ];

  function handlePrimaryTopAction() {
    if (effectiveView === 'finance') {
      setNewTxSignal((n) => n + 1);
    } else {
      setActiveView('schools');
      setCreateSchoolSignal((n) => n + 1);
    }
  }

  const primaryButtonLabel =
    effectiveView === 'finance' ? 'Novo Lançamento' : 'Nova Escola';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
          <img
            src="/assets/aistudio/Emblema_Colorido_de_Abertura_Fotogr_fica_a372dcbd.png"
            alt="Ícone MOMENTAI"
            referrerPolicy="no-referrer"
            className="w-10 h-10 object-contain shrink-0"
          />
          <div className="min-w-0">
            <span className="font-display text-base font-bold tracking-tight text-slate-900 block truncate">
              {studioName}
            </span>
            <span className="text-[11px] font-medium text-slate-500 block truncate">
              Painel Administrativo
            </span>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Navegação principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = effectiveView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-blue-50 text-blue-900'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-800' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-900 truncate">
              {user.displayName || 'Fotógrafo'}
            </p>
            <p className="text-xs text-slate-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair da conta</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/50"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 h-full bg-white border-r border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/assets/aistudio/Emblema_Colorido_de_Abertura_Fotogr_fica_a372dcbd.png"
                  alt="Ícone MOMENTAI"
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 object-contain shrink-0"
                />
                <div className="min-w-0">
                  <span className="font-display text-sm font-bold tracking-tight text-slate-900 block truncate">
                    {studioName}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 block truncate">
                    Painel Administrativo
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = effectiveView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      isActive ? 'bg-blue-50 text-blue-900' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <p className="text-xs text-slate-600 truncate">{user.email}</p>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate">
              {breadcrumb}
            </h1>
          </div>

          {effectiveView !== 'settings' && effectiveView !== 'admin' && (
            <button
              type="button"
              onClick={handlePrimaryTopAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{primaryButtonLabel}</span>
            </button>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {effectiveView === 'overview' && (
            <OverviewView
              studioName={studioName}
              schools={schools}
              classrooms={classrooms}
              students={students}
              transactions={transactions}
              loading={dataLoading}
              onNavigate={setActiveView}
              onSelectSchool={setSelectedSchoolId}
              onOpenNewSchool={() => {
                setActiveView('schools');
                setCreateSchoolSignal((n) => n + 1);
              }}
            />
          )}

          {effectiveView === 'schools' && (
            <SchoolsWorkspace
              uid={user.uid}
              profile={profile}
              schools={schools}
              classrooms={classrooms}
              students={students}
              selectedSchoolId={selectedSchoolId}
              onSelectSchool={setSelectedSchoolId}
              externalCreateSchoolSignal={createSchoolSignal}
            />
          )}

          {effectiveView === 'finance' && (
            <FinanceWorkspace
              uid={user.uid}
              profile={profile}
              schools={schools}
              students={students}
              transactions={transactions}
              externalNewTransactionSignal={newTxSignal}
            />
          )}

          {effectiveView === 'settings' && (
            <SettingsView uid={user.uid} profile={profile} />
          )}

          {effectiveView === 'admin' && adminUser && (
            <AdminWorkspace currentUser={user} />
          )}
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
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
