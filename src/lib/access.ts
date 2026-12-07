import type { User } from 'firebase/auth';
import {
  doc,
  runTransaction,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import { clampText } from './format';

export const ADMIN_EMAIL = 'antonioestefanoprando@gmail.com';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function isAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === ADMIN_EMAIL;
}

export function isAdminUser(user: User | null | undefined): boolean {
  return Boolean(user && user.emailVerified && isAdminEmail(user.email));
}

export function normalizeAccessCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidAccessCodeFormat(code: string): boolean {
  return /^[A-Z0-9-]{6,24}$/.test(code);
}

export function generateRandomAccessCode(): string {
  const bytes = new Uint32Array(8);
  window.crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (val) => CODE_ALPHABET[val % CODE_ALPHABET.length]);
  return `MNT-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}`;
}

export function formatTimestampPtBr(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDatePtBr(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Sem validade';
  return ts.toDate().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export async function redeemAccessCode(user: User, rawCode: string): Promise<string> {
  const code = normalizeAccessCode(rawCode);
  if (!isValidAccessCodeFormat(code)) {
    throw new Error('Informe um código válido (ex.: MNT-XXXX-XXXX).');
  }
  if (!user.email || !user.emailVerified) {
    throw new Error('Sua conta Google precisa estar com o e-mail verificado.');
  }

  const codeRef = doc(db, 'accessCodes', code);
  const userRef = doc(db, 'users', user.uid);
  const safeEmail = clampText(user.email, 160);
  const safeDisplayName = clampText(user.displayName || '', 120);
  const safePhoto = clampText(user.photoURL || '', 500);

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(codeRef);
      const userSnap = await tx.get(userRef);

      if (!codeSnap.exists()) {
        throw new Error('Código de acesso não encontrado.');
      }

      const codeData = codeSnap.data() as {
        status?: string;
        usedByUid?: string;
        expiresAt?: Timestamp;
      };

      if (codeData.status !== 'active' || (codeData.usedByUid && codeData.usedByUid !== '')) {
        throw new Error('Este código de acesso já foi utilizado por outro usuário ou revogado.');
      }

      if (codeData.expiresAt && typeof codeData.expiresAt.toDate === 'function') {
        if (codeData.expiresAt.toDate().getTime() <= Date.now()) {
          throw new Error('Este código de acesso expirou. Solicite um novo código ao administrador.');
        }
      }

      if (userSnap.exists()) {
        const uData = userSnap.data() as { accessStatus?: string };
        if (uData.accessStatus === 'blocked') {
          throw new Error('Sua conta está bloqueada pelo administrador.');
        }
      }

      tx.update(codeRef, {
        status: 'used',
        usedByUid: user.uid,
        usedByEmail: safeEmail,
        usedByName: safeDisplayName,
        usedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (userSnap.exists()) {
        tx.update(userRef, {
          accessGranted: true,
          accessStatus: 'active',
          accessCodeUsed: code,
          email: safeEmail,
          displayName: safeDisplayName,
          photoURL: safePhoto,
          lastLoginAt: serverTimestamp(),
          activatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(userRef, {
          ownerId: user.uid,
          studioName: clampText(safeDisplayName || 'MOMENTAI', 120) || 'MOMENTAI',
          defaultIndividualPrice: 45,
          defaultKitPrice: 120,
          email: safeEmail,
          displayName: safeDisplayName,
          photoURL: safePhoto,
          accessGranted: true,
          accessStatus: 'active',
          accessCodeUsed: code,
          lastLoginAt: serverTimestamp(),
          activatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    const errCode =
      err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';

    if (
      errCode === 'permission-denied' ||
      message.includes('permission-denied') ||
      message.includes('Missing or insufficient permissions')
    ) {
      throw new Error('Código inválido, já utilizado por outro usuário ou revogado.');
    }
    if (message && !message.includes('FirebaseError')) {
      throw new Error(message);
    }
    throw new Error('Não foi possível validar o código agora. Tente novamente.');
  }

  return code;
}
