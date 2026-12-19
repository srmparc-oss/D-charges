import { Timestamp } from 'firebase/firestore';

export type PageKey =
  | 'dashboard'
  | 'operations'
  | 'transactions'
  | 'history'
  | 'archives'
  | 'settings';

export type FieldType = 'text' | 'number' | 'date' | 'select';

export interface OperationField {
  id: string;
  name: string;
  type: FieldType;
  required: boolean;
  order: number;
  options?: string[];
  role?: 'designation' | 'reference' | 'quantity' | 'observation' | 'custom';
}

export interface BeneficiaryCustomField {
  id: string;
  name: string;
  type: 'text' | 'number' | 'date' | 'select';
  required: boolean;
  options?: string[];
}

export interface AppSettings {
  ownerUid: string;
  companyName: string;
  logoUrl: string;
  logoStoragePath: string;
  direction: string;
  address: string;
  city: string;
  receiptFooterInfo: string;
  defaultDelivererName: string;
  receiptTemplate: 'standard' | 'administratif' | 'compact';
  receiptNumberFormat: string;
  beneficiaryCustomFields: BeneficiaryCustomField[];
  nextOperationSeq: number;
  nextTransactionSeq: number;
  nextReceiptSeq: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserProfile {
  ownerUid: string;
  email: string;
  displayName: string;
  lastLoginAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Operation {
  id: string;
  ownerUid: string;
  code: string;
  title: string;
  description: string;
  startDate: string; // YYYY-MM-DD
  expectedEndDate: string;
  observations: string;
  status: 'active' | 'closed';
  customFields: OperationField[];
  itemCount: number;
  totalInitialQty: number;
  totalDistributedQty: number;
  totalRemainingQty: number;
  transactionCount: number;
  closedAt?: Timestamp | null;
  reopenedAt?: Timestamp | null;
  reopenJustification: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface OperationItem {
  id: string;
  ownerUid: string;
  operationId: string;
  rowIndex: number;
  designation: string;
  reference: string;
  observation: string;
  values: Record<string, string | number>;
  initialQty: number;
  distributedQty: number;
  remainingQty: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Beneficiary {
  id: string;
  ownerUid: string;
  fullName: string;
  matricule: string;
  role: string;
  direction: string;
  department: string;
  service: string;
  phone: string;
  customValues: Record<string, string | number>;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Transaction {
  id: string;
  ownerUid: string;
  transactionNumber: string;
  receiptNumber: string;
  transactionType?: 'operation' | 'general';
  operationId: string;
  operationCode: string;
  operationTitle: string;
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryMatricule: string;
  beneficiaryRole: string;
  beneficiaryDirection: string;
  beneficiaryDepartment: string;
  delivererName: string;
  location: string;
  handoverDate: string; // YYYY-MM-DD
  status: 'validated' | 'modified' | 'cancelled';
  totalItemsCount: number;
  totalQuantity: number;
  customFieldsSnapshot: OperationField[];
  cancellationReason: string;
  cancelledAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TransactionItem {
  id: string;
  ownerUid: string;
  transactionId: string;
  operationId: string;
  operationItemId: string;
  designation: string;
  reference: string;
  observation: string;
  values: Record<string, string | number>;
  quantity: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AuditLog {
  id: string;
  ownerUid: string;
  entityType: 'operation' | 'transaction' | 'beneficiary' | 'settings' | 'auth';
  entityId: string;
  action: string;
  summary: string;
  justification: string;
  actorEmail: string;
  details: Record<string, string | number | boolean>;
  createdAt?: Timestamp | null;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  message?: string;
}

export interface ImportedArticleRow {
  tempId: string;
  rowNumber: number;
  designation: string;
  reference: string;
  observation: string;
  initialQty: number;
  values: Record<string, string | number>;
  errors: string[];
  isDuplicate: boolean;
}
