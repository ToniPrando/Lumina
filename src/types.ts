import type { Timestamp } from 'firebase/firestore';

export type ClassroomPeriod = 'Manhã' | 'Tarde' | 'Integral' | 'Noite';
export type PackageType = 'none' | 'individual' | 'kit';
export type PaymentStatus = 'pending' | 'paid';
export type TransactionType = 'income' | 'expense';
export type PaymentMethod = 'Pix' | 'Dinheiro' | 'Cartão' | 'Transferência' | 'Boleto';
export type ActiveView = 'overview' | 'schools' | 'finance' | 'settings';

export interface StudioProfile {
  id: string;
  ownerId: string;
  studioName: string;
  defaultIndividualPrice: number;
  defaultKitPrice: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface School {
  id: string;
  ownerId: string;
  name: string;
  city: string;
  contactName: string;
  contactPhone: string;
  individualPrice: number;
  kitPrice: number;
  sessionDate: string;
  schoolSharePercent?: number;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Classroom {
  id: string;
  ownerId: string;
  schoolId: string;
  name: string;
  period: ClassroomPeriod;
  teacherName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Student {
  id: string;
  ownerId: string;
  schoolId: string;
  classroomId: string;
  name: string;
  guardianName: string;
  guardianPhone: string;
  photoTaken: boolean;
  packageType: PackageType;
  paymentStatus: PaymentStatus;
  amount: number;
  referenceCode?: string;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Transaction {
  id: string;
  ownerId: string;
  type: TransactionType;
  description: string;
  category: string;
  amount: number;
  date: string;
  schoolId: string;
  paymentMethod: PaymentMethod;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
