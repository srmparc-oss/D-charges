import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import {
  AppSettings,
  AuditLog,
  Beneficiary,
  ImportedArticleRow,
  Operation,
  OperationField,
  OperationItem,
  Transaction,
  TransactionItem,
} from '../types/models';
import {
  clampStr,
  DEFAULT_COMPANY_NAME,
  formatReceiptNumber,
  generateId,
  roundQty,
  toMillis,
  todayISO,
} from '../utils/format';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    });
    return out as T;
  }
  return value;
}

export const DEFAULT_SETTINGS = (uid: string, displayName: string): Omit<AppSettings, 'createdAt' | 'updatedAt'> => ({
  ownerUid: uid,
  companyName: DEFAULT_COMPANY_NAME,
  logoUrl: '',
  logoStoragePath: '',
  direction: 'Direction des Moyens Généraux',
  address: '',
  city: 'Taounate',
  receiptFooterInfo: 'Document officiel de remise d’articles — À conserver par les deux parties.',
  defaultDelivererName: clampStr(displayName || 'Gestionnaire', 150),
  receiptTemplate: 'administratif',
  receiptNumberFormat: 'DEC-{ANNEE}-{NUM}',
  beneficiaryCustomFields: [],
  nextOperationSeq: 1,
  nextTransactionSeq: 1,
  nextReceiptSeq: 1,
});

export async function ensureOwnerSetup(user: User): Promise<void> {
  const uid = user.uid;
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Propriétaire', 120);
  const email = clampStr(user.email || '', 150);

  const userRef = doc(db, 'users', uid);
  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        ownerUid: uid,
        email,
        displayName,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  const settingsRef = doc(db, 'settings', 'general');
  try {
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      await setDoc(settingsRef, {
        ...DEFAULT_SETTINGS(uid, displayName),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/general');
  }
}

export function subscribeSettings(
  uid: string,
  onData: (settings: AppSettings | null) => void
): Unsubscribe {
  const settingsRef = doc(db, 'settings', 'general');
  return onSnapshot(
    settingsRef,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as AppSettings);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, 'settings/general');
    }
  );
}

export function subscribeOperations(
  uid: string,
  onData: (ops: Operation[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'operations'),
    where('ownerUid', '==', uid),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Operation, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'operations');
    }
  );
}

export function subscribeBeneficiaries(
  uid: string,
  onData: (list: Beneficiary[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'beneficiaries'),
    where('ownerUid', '==', uid),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Beneficiary, 'id'>) }));
      list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr'));
      onData(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'beneficiaries');
    }
  );
}

export function subscribeTransactions(
  uid: string,
  onData: (list: Transaction[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'transactions'),
    where('ownerUid', '==', uid),
    limit(400)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'transactions');
    }
  );
}

export function subscribeAuditLogs(
  uid: string,
  onData: (list: AuditLog[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'auditLogs'),
    where('ownerUid', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'auditLogs');
    }
  );
}

export async function getOperationItems(uid: string, operationId: string): Promise<OperationItem[]> {
  const path = `operations/${operationId}/items`;
  try {
    const q = query(
      collection(db, 'operations', operationId, 'items'),
      where('ownerUid', '==', uid),
      limit(1000)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OperationItem, 'id'>) }));
    list.sort((a, b) => a.rowIndex - b.rowIndex);
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getTransactionItems(uid: string, transactionId: string): Promise<TransactionItem[]> {
  const path = `transactions/${transactionId}/items`;
  try {
    const q = query(
      collection(db, 'transactions', transactionId, 'items'),
      where('ownerUid', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOperationWithItems(params: {
  uid: string;
  actorEmail: string;
  title: string;
  description: string;
  startDate: string;
  expectedEndDate: string;
  observations: string;
  customFields: OperationField[];
  articles: ImportedArticleRow[];
}): Promise<{ operationId: string; code: string }> {
  const { uid, actorEmail, title, description, startDate, expectedEndDate, observations, customFields, articles } = params;
  const opId = generateId('op');
  const year = new Date().getFullYear();

  const totalInitialQty = roundQty(articles.reduce((acc, item) => acc + item.initialQty, 0));

  try {
    // 1. Reserve sequence number atomically from settings/general
    const code = await runTransaction(db, async (tx) => {
      const settingsRef = doc(db, 'settings', 'general');
      const settingsSnap = await tx.get(settingsRef);
      let seq = 1;
      if (settingsSnap.exists()) {
        const data = settingsSnap.data() as AppSettings;
        seq = data.nextOperationSeq || 1;
        tx.update(settingsRef, {
          nextOperationSeq: seq + 1,
          updatedAt: serverTimestamp(),
        });
      }
      return `OP-${year}-${String(seq).padStart(4, '0')}`;
    });

    // 2. Write operation + items in Firestore writeBatch chunks (<= 400 writes per batch)
    const opRef = doc(db, 'operations', opId);
    const firstBatch = writeBatch(db);
    firstBatch.set(opRef, {
      ownerUid: uid,
      code,
      title: clampStr(title, 200),
      description: clampStr(description, 2000),
      startDate: clampStr(startDate || todayISO(), 10),
      expectedEndDate: clampStr(expectedEndDate || '', 10),
      observations: clampStr(observations, 2000),
      status: 'active',
      customFields: stripUndefinedDeep(customFields.slice(0, 25)),
      itemCount: articles.length,
      totalInitialQty,
      totalDistributedQty: 0,
      totalRemainingQty: totalInitialQty,
      transactionCount: 0,
      closedAt: null,
      reopenedAt: null,
      reopenJustification: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const firstChunk = articles.slice(0, 350);
    firstChunk.forEach((art, idx) => {
      const itemRef = doc(db, 'operations', opId, 'items', generateId('itm'));
      firstBatch.set(itemRef, {
        ownerUid: uid,
        operationId: opId,
        rowIndex: idx,
        designation: clampStr(art.designation || `Article ${idx + 1}`, 300),
        reference: clampStr(art.reference || '', 150),
        observation: clampStr(art.observation || '', 1000),
        values: stripUndefinedDeep(art.values || {}),
        initialQty: roundQty(art.initialQty),
        distributedQty: 0,
        remainingQty: roundQty(art.initialQty),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const logRef = doc(db, 'auditLogs', generateId('log'));
    firstBatch.set(logRef, {
      ownerUid: uid,
      entityType: 'operation',
      entityId: opId,
      action: 'CREATE_OPERATION',
      summary: `Création de l'opération ${code} — ${clampStr(title, 120)} (${articles.length} articles, qté totale ${totalInitialQty})`,
      justification: '',
      actorEmail: clampStr(actorEmail, 150),
      details: {
        code,
        itemCount: articles.length,
        totalInitialQty,
      },
      createdAt: serverTimestamp(),
    });

    await firstBatch.commit();

    // Remaining batches if more than 350 items
    for (let i = 350; i < articles.length; i += 400) {
      const chunk = articles.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((art, offset) => {
        const idx = i + offset;
        const itemRef = doc(db, 'operations', opId, 'items', generateId('itm'));
        batch.set(itemRef, {
          ownerUid: uid,
          operationId: opId,
          rowIndex: idx,
          designation: clampStr(art.designation || `Article ${idx + 1}`, 300),
          reference: clampStr(art.reference || '', 150),
          observation: clampStr(art.observation || '', 1000),
          values: stripUndefinedDeep(art.values || {}),
          initialQty: roundQty(art.initialQty),
          distributedQty: 0,
          remainingQty: roundQty(art.initialQty),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    return { operationId: opId, code };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `operations/${opId}`);
  }
}

export async function createTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  operation: Operation;
  beneficiary: Beneficiary;
  delivererName: string;
  location: string;
  handoverDate: string;
  lines: Array<{
    operationItem: OperationItem;
    quantity: number;
  }>;
}): Promise<{ transaction: Transaction; items: TransactionItem[] }> {
  const { uid, actorEmail, operation, beneficiary, delivererName, location, handoverDate, lines } = params;
  const txId = generateId('tx');
  const year = new Date().getFullYear();

  try {
    const result = await runTransaction(db, async (tx) => {
      // ALL READS FIRST
      const settingsRef = doc(db, 'settings', 'general');
      const opRef = doc(db, 'operations', operation.id);
      const settingsSnap = await tx.get(settingsRef);
      const opSnap = await tx.get(opRef);

      if (!opSnap.exists()) {
        throw new Error('Opération introuvable.');
      }
      const liveOp = opSnap.data() as Omit<Operation, 'id'>;
      if (liveOp.status !== 'active') {
        throw new Error('Cette opération est déjà clôturée.');
      }

      const itemSnaps = await Promise.all(
        lines.map((l) => tx.get(doc(db, 'operations', operation.id, 'items', l.operationItem.id)))
      );

      // Verify stocks
      let batchQty = 0;
      const updates: Array<{
        ref: ReturnType<typeof doc>;
        newDistributed: number;
        newRemaining: number;
        itemData: OperationItem;
        qty: number;
      }> = [];

      itemSnaps.forEach((snap, idx) => {
        if (!snap.exists()) {
          throw new Error(`Article introuvable : ${lines[idx].operationItem.designation}`);
        }
        const itemData = snap.data() as Omit<OperationItem, 'id'>;
        const requestedQty = roundQty(lines[idx].quantity);
        if (requestedQty <= 0) {
          throw new Error(`Quantité invalide pour "${itemData.designation}".`);
        }
        if (requestedQty > itemData.remainingQty) {
          throw new Error(
            `Stock insuffisant pour "${itemData.designation}" : demandé ${requestedQty}, restant ${itemData.remainingQty}.`
          );
        }
        const newDistributed = roundQty(itemData.distributedQty + requestedQty);
        const newRemaining = roundQty(itemData.initialQty - newDistributed);
        batchQty = roundQty(batchQty + requestedQty);
        updates.push({
          ref: snap.ref,
          newDistributed,
          newRemaining,
          itemData: { id: snap.id, ...itemData },
          qty: requestedQty,
        });
      });

      const settingsData = settingsSnap.exists() ? (settingsSnap.data() as AppSettings) : null;
      const txSeq = settingsData?.nextTransactionSeq || 1;
      const receiptSeq = settingsData?.nextReceiptSeq || 1;
      const receiptPattern = settingsData?.receiptNumberFormat || 'DEC-{ANNEE}-{NUM}';

      const transactionNumber = `TR-${year}-${String(txSeq).padStart(4, '0')}`;
      const receiptNumber = formatReceiptNumber(receiptPattern, receiptSeq, liveOp.code);

      const newTotalDistributed = roundQty(liveOp.totalDistributedQty + batchQty);
      const newTotalRemaining = roundQty(liveOp.totalInitialQty - newTotalDistributed);
      const isNowClosed = newTotalRemaining <= 0;

      // ALL WRITES AFTER READS
      if (settingsSnap.exists()) {
        tx.update(settingsRef, {
          nextTransactionSeq: txSeq + 1,
          nextReceiptSeq: receiptSeq + 1,
          updatedAt: serverTimestamp(),
        });
      }

      updates.forEach((u) => {
        tx.update(u.ref, {
          distributedQty: u.newDistributed,
          remainingQty: u.newRemaining,
          updatedAt: serverTimestamp(),
        });
      });

      const opUpdatePayload: Record<string, unknown> = {
        totalDistributedQty: newTotalDistributed,
        totalRemainingQty: newTotalRemaining,
        transactionCount: (liveOp.transactionCount || 0) + 1,
        status: isNowClosed ? 'closed' : 'active',
        updatedAt: serverTimestamp(),
      };
      if (isNowClosed) {
        opUpdatePayload.closedAt = serverTimestamp();
      }
      tx.update(opRef, opUpdatePayload);

      const txDocPayload = {
        ownerUid: uid,
        transactionNumber,
        receiptNumber,
        operationId: operation.id,
        operationCode: clampStr(liveOp.code, 60),
        operationTitle: clampStr(liveOp.title, 200),
        beneficiaryId: beneficiary.id,
        beneficiaryName: clampStr(beneficiary.fullName, 150),
        beneficiaryMatricule: clampStr(beneficiary.matricule, 60),
        beneficiaryRole: clampStr(beneficiary.role, 120),
        beneficiaryDirection: clampStr(beneficiary.direction, 120),
        beneficiaryDepartment: clampStr(beneficiary.department, 120),
        delivererName: clampStr(delivererName || 'Gestionnaire', 150),
        location: clampStr(location || '', 150),
        handoverDate: clampStr(handoverDate || todayISO(), 10),
        status: 'validated' as const,
        totalItemsCount: updates.length,
        totalQuantity: batchQty,
        customFieldsSnapshot: stripUndefinedDeep(liveOp.customFields || []),
        cancellationReason: '',
        cancelledAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      tx.set(doc(db, 'transactions', txId), txDocPayload);

      const createdItems: TransactionItem[] = [];
      updates.forEach((u) => {
        const txItemId = generateId('txi');
        const txItemPayload = {
          ownerUid: uid,
          transactionId: txId,
          operationId: operation.id,
          operationItemId: u.itemData.id,
          designation: clampStr(u.itemData.designation, 300),
          reference: clampStr(u.itemData.reference, 150),
          observation: clampStr(u.itemData.observation, 1000),
          values: stripUndefinedDeep(u.itemData.values || {}),
          quantity: u.qty,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(doc(db, 'transactions', txId, 'items', txItemId), txItemPayload);
        createdItems.push({
          id: txItemId,
          ...txItemPayload,
          createdAt: null,
          updatedAt: null,
        });
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: txId,
        action: 'CREATE_TRANSACTION',
        summary: `Remise ${transactionNumber} (${receiptNumber}) à ${beneficiary.fullName} — ${batchQty} article(s)`,
        justification: '',
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber,
          receiptNumber,
          operationCode: liveOp.code,
          beneficiaryMatricule: beneficiary.matricule,
          totalQuantity: batchQty,
          operationClosed: isNowClosed,
        },
        createdAt: serverTimestamp(),
      });

      if (isNowClosed) {
        tx.set(doc(db, 'auditLogs', generateId('log')), {
          ownerUid: uid,
          entityType: 'operation',
          entityId: operation.id,
          action: 'AUTO_CLOSE_OPERATION',
          summary: `Clôture automatique de l'opération ${liveOp.code} (stock restant à zéro)`,
          justification: 'Distribution complète de tous les articles.',
          actorEmail: clampStr(actorEmail, 150),
          details: { code: liveOp.code },
          createdAt: serverTimestamp(),
        });
      }

      return {
        transaction: {
          id: txId,
          ...txDocPayload,
          createdAt: null,
          updatedAt: null,
        } as Transaction,
        items: createdItems,
      };
    });

    return result;
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
  }
}

export const STANDARD_GENERAL_FIELDS: OperationField[] = [
  { id: 'designation', name: 'Désignation', type: 'text', required: true, order: 0, role: 'designation' },
  { id: 'reference', name: 'Référence', type: 'text', required: false, order: 1, role: 'reference' },
  { id: 'quantity', name: 'Quantité', type: 'number', required: true, order: 2, role: 'quantity' },
  { id: 'observation', name: 'Observation', type: 'text', required: false, order: 3, role: 'observation' },
];

export interface GeneralTransactionLineInput {
  id?: string;
  operationItemId?: string;
  designation: string;
  reference: string;
  quantity: number;
  observation: string;
}

export async function createGeneralTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  beneficiary: Beneficiary;
  delivererName: string;
  location: string;
  handoverDate: string;
  lines: GeneralTransactionLineInput[];
}): Promise<{ transaction: Transaction; items: TransactionItem[] }> {
  const { uid, actorEmail, beneficiary, delivererName, location, handoverDate, lines } = params;

  if (!lines.length) {
    throw new Error('Veuillez ajouter au moins un article à remettre.');
  }

  const normalizedLines = lines.map((l) => {
    const designation = clampStr(l.designation, 300);
    if (!designation) {
      throw new Error('La désignation de chaque article est obligatoire.');
    }
    const qty = roundQty(Number(l.quantity));
    if (Number.isNaN(qty) || qty <= 0) {
      throw new Error(`Quantité invalide pour « ${designation} ».`);
    }
    return {
      designation,
      reference: clampStr(l.reference || '', 150),
      observation: clampStr(l.observation || '', 1000),
      quantity: qty,
    };
  });

  const txId = generateId('tx');
  const year = new Date().getFullYear();

  try {
    const result = await runTransaction(db, async (tx) => {
      const settingsRef = doc(db, 'settings', 'general');
      const settingsSnap = await tx.get(settingsRef);

      const settingsData = settingsSnap.exists() ? (settingsSnap.data() as AppSettings) : null;
      const txSeq = settingsData?.nextTransactionSeq || 1;
      const receiptSeq = settingsData?.nextReceiptSeq || 1;
      const receiptPattern = settingsData?.receiptNumberFormat || 'DEC-{ANNEE}-{NUM}';

      const transactionNumber = `TR-${year}-${String(txSeq).padStart(4, '0')}`;
      const receiptNumber = formatReceiptNumber(receiptPattern, receiptSeq, 'GEN');
      const batchQty = roundQty(normalizedLines.reduce((sum, l) => sum + l.quantity, 0));

      if (settingsSnap.exists()) {
        tx.update(settingsRef, {
          nextTransactionSeq: txSeq + 1,
          nextReceiptSeq: receiptSeq + 1,
          updatedAt: serverTimestamp(),
        });
      }

      const txDocPayload = {
        ownerUid: uid,
        transactionNumber,
        receiptNumber,
        transactionType: 'general' as const,
        operationId: 'GENERAL',
        operationCode: 'GEN',
        operationTitle: 'Transaction générale',
        beneficiaryId: beneficiary.id,
        beneficiaryName: clampStr(beneficiary.fullName, 150),
        beneficiaryMatricule: clampStr(beneficiary.matricule, 60),
        beneficiaryRole: clampStr(beneficiary.role, 120),
        beneficiaryDirection: clampStr(beneficiary.direction, 120),
        beneficiaryDepartment: clampStr(beneficiary.department, 120),
        delivererName: clampStr(delivererName || 'Gestionnaire', 150),
        location: clampStr(location || '', 150),
        handoverDate: clampStr(handoverDate || todayISO(), 10),
        status: 'validated' as const,
        totalItemsCount: normalizedLines.length,
        totalQuantity: batchQty,
        customFieldsSnapshot: stripUndefinedDeep(STANDARD_GENERAL_FIELDS),
        cancellationReason: '',
        cancelledAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      tx.set(doc(db, 'transactions', txId), txDocPayload);

      const createdItems: TransactionItem[] = [];
      normalizedLines.forEach((line) => {
        const txItemId = generateId('txi');
        const txItemPayload = {
          ownerUid: uid,
          transactionId: txId,
          operationId: 'GENERAL',
          operationItemId: generateId('genitem'),
          designation: line.designation,
          reference: line.reference,
          observation: line.observation,
          values: {},
          quantity: line.quantity,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(doc(db, 'transactions', txId, 'items', txItemId), txItemPayload);
        createdItems.push({
          id: txItemId,
          ...txItemPayload,
          createdAt: null,
          updatedAt: null,
        });
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: txId,
        action: 'CREATE_GENERAL_TRANSACTION',
        summary: `Transaction générale ${transactionNumber} (${receiptNumber}) à ${beneficiary.fullName} — ${batchQty} article(s)`,
        justification: '',
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber,
          receiptNumber,
          transactionType: 'general',
          beneficiaryMatricule: beneficiary.matricule,
          totalQuantity: batchQty,
        },
        createdAt: serverTimestamp(),
      });

      return {
        transaction: {
          id: txId,
          ...txDocPayload,
          createdAt: null,
          updatedAt: null,
        } as Transaction,
        items: createdItems,
      };
    });

    return result;
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
  }
}

export async function updateGeneralTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  transaction: Transaction;
  delivererName: string;
  location: string;
  handoverDate: string;
  justification: string;
  nextLines: GeneralTransactionLineInput[];
  existingItems: TransactionItem[];
}): Promise<void> {
  const {
    uid,
    actorEmail,
    transaction,
    delivererName,
    location,
    handoverDate,
    justification,
    nextLines,
    existingItems,
  } = params;

  const cleanLines = nextLines.map((l) => {
    const designation = clampStr(l.designation, 300);
    if (!designation) {
      throw new Error('La désignation de chaque article est obligatoire.');
    }
    const qty = roundQty(Number(l.quantity));
    if (Number.isNaN(qty) || qty <= 0) {
      throw new Error(`Quantité invalide pour « ${designation} ».`);
    }
    return {
      id: l.id,
      designation,
      reference: clampStr(l.reference || '', 150),
      observation: clampStr(l.observation || '', 1000),
      quantity: qty,
    };
  });

  if (cleanLines.length === 0) {
    throw new Error('Une transaction générale doit contenir au moins un article.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', transaction.id);
      const txSnap = await tx.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Transaction introuvable.');
      }
      const liveTx = txSnap.data() as Omit<Transaction, 'id'>;
      if (liveTx.status === 'cancelled') {
        throw new Error('Impossible de modifier une transaction annulée.');
      }
      if (liveTx.transactionType !== 'general') {
        throw new Error('Cette action est réservée aux transactions générales.');
      }

      const existingById = new Map<string, TransactionItem>();
      existingItems.forEach((item) => existingById.set(item.id, item));

      const keptIds = new Set<string>();
      cleanLines.forEach((line) => {
        if (line.id && existingById.has(line.id)) {
          keptIds.add(line.id);
          tx.update(doc(db, 'transactions', transaction.id, 'items', line.id), {
            designation: line.designation,
            reference: line.reference,
            observation: line.observation,
            quantity: line.quantity,
            updatedAt: serverTimestamp(),
          });
        } else {
          const newId = generateId('txi');
          tx.set(doc(db, 'transactions', transaction.id, 'items', newId), {
            ownerUid: uid,
            transactionId: transaction.id,
            operationId: 'GENERAL',
            operationItemId: generateId('genitem'),
            designation: line.designation,
            reference: line.reference,
            observation: line.observation,
            values: {},
            quantity: line.quantity,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });

      existingItems.forEach((oldItem) => {
        if (!keptIds.has(oldItem.id)) {
          tx.delete(doc(db, 'transactions', transaction.id, 'items', oldItem.id));
        }
      });

      const nextTotalQty = roundQty(cleanLines.reduce((sum, l) => sum + l.quantity, 0));

      tx.update(txRef, {
        status: 'modified',
        totalItemsCount: cleanLines.length,
        totalQuantity: nextTotalQty,
        delivererName: clampStr(delivererName || 'Gestionnaire', 150),
        location: clampStr(location || '', 150),
        handoverDate: clampStr(handoverDate || transaction.handoverDate, 10),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: transaction.id,
        action: 'UPDATE_GENERAL_TRANSACTION',
        summary: `Modification de la transaction générale ${transaction.transactionNumber} (${cleanLines.length} ligne(s), ${nextTotalQty} unité(s))`,
        justification: clampStr(justification, 1000),
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber: transaction.transactionNumber,
          transactionType: 'general',
          totalQuantity: nextTotalQty,
          totalItemsCount: cleanLines.length,
        },
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
  }
}

export async function cancelGeneralTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  transaction: Transaction;
  reason: string;
}): Promise<void> {
  const { uid, actorEmail, transaction, reason } = params;
  const cleanReason = clampStr(reason, 500);
  if (cleanReason.length < 3) {
    throw new Error('Veuillez indiquer un motif d’annulation (au moins 3 caractères).');
  }

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', transaction.id);
      const txSnap = await tx.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Transaction introuvable.');
      }
      const liveTx = txSnap.data() as Omit<Transaction, 'id'>;
      if (liveTx.status === 'cancelled') {
        throw new Error('Cette transaction est déjà annulée.');
      }
      if (liveTx.transactionType !== 'general') {
        throw new Error('Cette action est réservée aux transactions générales.');
      }

      tx.update(txRef, {
        status: 'cancelled',
        cancellationReason: cleanReason,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: transaction.id,
        action: 'CANCEL_GENERAL_TRANSACTION',
        summary: `Annulation de la transaction générale ${transaction.transactionNumber}`,
        justification: cleanReason,
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber: transaction.transactionNumber,
          transactionType: 'general',
        },
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
  }
}

export async function updateTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  transaction: Transaction;
  delivererName: string;
  location: string;
  handoverDate: string;
  justification: string;
  updatedLines: Array<{
    txItem: TransactionItem;
    newQuantity: number;
  }>;
}): Promise<void> {
  const { uid, actorEmail, transaction, delivererName, location, handoverDate, justification, updatedLines } = params;

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', transaction.id);
      const opRef = doc(db, 'operations', transaction.operationId);

      const txSnap = await tx.get(txRef);
      const opSnap = await tx.get(opRef);
      if (!txSnap.exists() || !opSnap.exists()) {
        throw new Error('Transaction ou opération introuvable.');
      }
      const liveTx = txSnap.data() as Omit<Transaction, 'id'>;
      if (liveTx.status === 'cancelled') {
        throw new Error('Une transaction annulée ne peut plus être modifiée.');
      }
      const liveOp = opSnap.data() as Omit<Operation, 'id'>;

      const opItemSnaps = await Promise.all(
        updatedLines.map((l) =>
          tx.get(doc(db, 'operations', transaction.operationId, 'items', l.txItem.operationItemId))
        )
      );

      let deltaTotal = 0;
      let newTotalQuantity = 0;
      let newTotalItemsCount = 0;

      const opItemUpdates: Array<{
        ref: ReturnType<typeof doc>;
        distributedQty: number;
        remainingQty: number;
      }> = [];

      const txItemUpdates: Array<{
        ref: ReturnType<typeof doc>;
        quantity: number;
      }> = [];

      opItemSnaps.forEach((snap, idx) => {
        if (!snap.exists()) {
          throw new Error('Article associé introuvable.');
        }
        const opItem = snap.data() as Omit<OperationItem, 'id'>;
        const oldQty = roundQty(updatedLines[idx].txItem.quantity);
        const newQty = roundQty(updatedLines[idx].newQuantity);
        if (newQty < 0) {
          throw new Error(`La quantité ne peut pas être négative (${opItem.designation}).`);
        }
        const diff = roundQty(newQty - oldQty);
        if (diff > opItem.remainingQty) {
          throw new Error(
            `Stock insuffisant pour "${opItem.designation}" : ajout demandé ${diff}, disponible ${opItem.remainingQty}.`
          );
        }
        const nextDistributed = roundQty(opItem.distributedQty + diff);
        const nextRemaining = roundQty(opItem.initialQty - nextDistributed);
        deltaTotal = roundQty(deltaTotal + diff);
        newTotalQuantity = roundQty(newTotalQuantity + newQty);
        if (newQty > 0) newTotalItemsCount += 1;

        opItemUpdates.push({
          ref: snap.ref,
          distributedQty: nextDistributed,
          remainingQty: nextRemaining,
        });
        txItemUpdates.push({
          ref: doc(db, 'transactions', transaction.id, 'items', updatedLines[idx].txItem.id),
          quantity: newQty,
        });
      });

      if (newTotalItemsCount === 0 || newTotalQuantity <= 0) {
        throw new Error('Une transaction doit contenir au moins un article avec une quantité positive. Utilisez l’annulation pour tout retirer.');
      }

      const nextOpDistributed = roundQty(liveOp.totalDistributedQty + deltaTotal);
      const nextOpRemaining = roundQty(liveOp.totalInitialQty - nextOpDistributed);
      const nextOpStatus = nextOpRemaining <= 0 ? 'closed' : 'active';

      // Writes
      opItemUpdates.forEach((u) => {
        tx.update(u.ref, {
          distributedQty: u.distributedQty,
          remainingQty: u.remainingQty,
          updatedAt: serverTimestamp(),
        });
      });

      txItemUpdates.forEach((u) => {
        tx.update(u.ref, {
          quantity: u.quantity,
          updatedAt: serverTimestamp(),
        });
      });

      const opPatch: Record<string, unknown> = {
        totalDistributedQty: nextOpDistributed,
        totalRemainingQty: nextOpRemaining,
        status: nextOpStatus,
        updatedAt: serverTimestamp(),
      };
      if (liveOp.status === 'active' && nextOpStatus === 'closed') {
        opPatch.closedAt = serverTimestamp();
      } else if (liveOp.status === 'closed' && nextOpStatus === 'active') {
        opPatch.closedAt = null;
        opPatch.reopenedAt = serverTimestamp();
        opPatch.reopenJustification = clampStr(justification || 'Réouverture suite à modification de transaction', 1000);
      }
      tx.update(opRef, opPatch);

      tx.update(txRef, {
        status: 'modified',
        totalItemsCount: newTotalItemsCount,
        totalQuantity: newTotalQuantity,
        delivererName: clampStr(delivererName, 150),
        location: clampStr(location, 150),
        handoverDate: clampStr(handoverDate, 10),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: transaction.id,
        action: 'UPDATE_TRANSACTION',
        summary: `Modification de la transaction ${transaction.transactionNumber} (nouvelle qté totale : ${newTotalQuantity})`,
        justification: clampStr(justification || 'Ajustement des quantités ou informations', 1000),
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber: transaction.transactionNumber,
          deltaQuantity: deltaTotal,
          newTotalQuantity,
        },
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
  }
}

export async function cancelTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  transaction: Transaction;
  txItems: TransactionItem[];
  reason: string;
}): Promise<void> {
  const { uid, actorEmail, transaction, txItems, reason } = params;
  const cleanReason = clampStr(reason, 500);
  if (cleanReason.length < 3) {
    throw new Error('Veuillez saisir un motif d’annulation d’au moins 3 caractères.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', transaction.id);
      const opRef = doc(db, 'operations', transaction.operationId);

      const txSnap = await tx.get(txRef);
      const opSnap = await tx.get(opRef);
      if (!txSnap.exists() || !opSnap.exists()) {
        throw new Error('Transaction ou opération introuvable.');
      }
      const liveTx = txSnap.data() as Omit<Transaction, 'id'>;
      if (liveTx.status === 'cancelled') {
        throw new Error('Cette transaction est déjà annulée.');
      }
      const liveOp = opSnap.data() as Omit<Operation, 'id'>;

      const opItemSnaps = await Promise.all(
        txItems.map((item) =>
          tx.get(doc(db, 'operations', transaction.operationId, 'items', item.operationItemId))
        )
      );

      let restoredQty = 0;
      const itemUpdates: Array<{
        ref: ReturnType<typeof doc>;
        distributedQty: number;
        remainingQty: number;
      }> = [];

      opItemSnaps.forEach((snap, idx) => {
        if (!snap.exists()) return;
        const opItem = snap.data() as Omit<OperationItem, 'id'>;
        const qtyToRestore = roundQty(txItems[idx].quantity);
        if (qtyToRestore <= 0) return;
        const nextDistributed = Math.max(0, roundQty(opItem.distributedQty - qtyToRestore));
        const nextRemaining = roundQty(opItem.initialQty - nextDistributed);
        restoredQty = roundQty(restoredQty + qtyToRestore);
        itemUpdates.push({
          ref: snap.ref,
          distributedQty: nextDistributed,
          remainingQty: nextRemaining,
        });
      });

      const nextOpDistributed = Math.max(0, roundQty(liveOp.totalDistributedQty - restoredQty));
      const nextOpRemaining = roundQty(liveOp.totalInitialQty - nextOpDistributed);

      // Writes
      itemUpdates.forEach((u) => {
        tx.update(u.ref, {
          distributedQty: u.distributedQty,
          remainingQty: u.remainingQty,
          updatedAt: serverTimestamp(),
        });
      });

      const opPatch: Record<string, unknown> = {
        totalDistributedQty: nextOpDistributed,
        totalRemainingQty: nextOpRemaining,
        status: 'active',
        updatedAt: serverTimestamp(),
      };
      if (liveOp.status === 'closed') {
        opPatch.closedAt = null;
        opPatch.reopenedAt = serverTimestamp();
        opPatch.reopenJustification = clampStr(`Annulation transaction ${transaction.transactionNumber} : ${cleanReason}`, 1000);
      }
      tx.update(opRef, opPatch);

      tx.update(txRef, {
        status: 'cancelled',
        cancellationReason: cleanReason,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: transaction.id,
        action: 'CANCEL_TRANSACTION',
        summary: `Annulation de la transaction ${transaction.transactionNumber} — Stock rétabli (+${restoredQty})`,
        justification: cleanReason,
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber: transaction.transactionNumber,
          restoredQty,
          operationCode: liveOp.code,
        },
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
  }
}

export async function reopenOperationAtomic(params: {
  uid: string;
  actorEmail: string;
  operation: Operation;
  justification: string;
}): Promise<void> {
  const { uid, actorEmail, operation, justification } = params;
  const cleanJustif = clampStr(justification, 1000);
  if (cleanJustif.length < 5) {
    throw new Error('Veuillez saisir une justification détaillée (au moins 5 caractères).');
  }

  try {
    await runTransaction(db, async (tx) => {
      const opRef = doc(db, 'operations', operation.id);
      const snap = await tx.get(opRef);
      if (!snap.exists()) throw new Error('Opération introuvable.');
      const liveOp = snap.data() as Omit<Operation, 'id'>;
      if (liveOp.status !== 'closed') {
        throw new Error('Seule une opération clôturée peut être réouverte.');
      }
      tx.update(opRef, {
        status: 'active',
        closedAt: null,
        reopenedAt: serverTimestamp(),
        reopenJustification: cleanJustif,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'operation',
        entityId: operation.id,
        action: 'REOPEN_OPERATION',
        summary: `Réouverture manuelle de l'opération ${operation.code}`,
        justification: cleanJustif,
        actorEmail: clampStr(actorEmail, 150),
        details: { code: operation.code },
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `operations/${operation.id}`);
  }
}

export async function deleteTransactionAtomic(params: {
  uid: string;
  actorEmail: string;
  transaction: Transaction;
}): Promise<void> {
  const { uid, actorEmail, transaction } = params;
  try {
    const txItems = await getTransactionItems(uid, transaction.id);

    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', transaction.id);
      const isGeneral =
        transaction.transactionType === 'general' || transaction.operationId === 'GENERAL';
      const opRef = isGeneral ? null : doc(db, 'operations', transaction.operationId);

      const txSnap = await tx.get(txRef);
      const opSnap = opRef ? await tx.get(opRef) : null;
      if (!txSnap.exists()) {
        throw new Error('Transaction introuvable.');
      }
      const liveTx = txSnap.data() as Omit<Transaction, 'id'>;
      const liveOp = opSnap && opSnap.exists() ? (opSnap.data() as Omit<Operation, 'id'>) : null;

      let restoredQty = 0;
      const itemUpdates: Array<{
        ref: ReturnType<typeof doc>;
        distributedQty: number;
        remainingQty: number;
      }> = [];

      if (liveOp && liveTx.transactionType !== 'general' && liveTx.status !== 'cancelled') {
        const opItemSnaps = await Promise.all(
          txItems.map((item) =>
            tx.get(doc(db, 'operations', transaction.operationId, 'items', item.operationItemId))
          )
        );
        opItemSnaps.forEach((snap, idx) => {
          if (!snap.exists()) return;
          const opItem = snap.data() as Omit<OperationItem, 'id'>;
          const qtyToRestore = roundQty(txItems[idx].quantity);
          if (qtyToRestore <= 0) return;
          const nextDistributed = Math.max(0, roundQty(opItem.distributedQty - qtyToRestore));
          const nextRemaining = roundQty(opItem.initialQty - nextDistributed);
          restoredQty = roundQty(restoredQty + qtyToRestore);
          itemUpdates.push({
            ref: snap.ref,
            distributedQty: nextDistributed,
            remainingQty: nextRemaining,
          });
        });
      }

      itemUpdates.forEach((u) => {
        tx.update(u.ref, {
          distributedQty: u.distributedQty,
          remainingQty: u.remainingQty,
          updatedAt: serverTimestamp(),
        });
      });

      if (liveOp && opRef) {
        const nextTxCount = Math.max(0, liveOp.transactionCount - 1);
        if (liveTx.status !== 'cancelled' && restoredQty > 0) {
          const nextOpDistributed = Math.max(0, roundQty(liveOp.totalDistributedQty - restoredQty));
          const nextOpRemaining = roundQty(liveOp.totalInitialQty - nextOpDistributed);
          const opPatch: Record<string, unknown> = {
            totalDistributedQty: nextOpDistributed,
            totalRemainingQty: nextOpRemaining,
            transactionCount: nextTxCount,
            status: nextOpRemaining <= 0 ? 'closed' : 'active',
            updatedAt: serverTimestamp(),
          };
          if (liveOp.status === 'closed' && nextOpRemaining > 0) {
            opPatch.closedAt = null;
            opPatch.reopenedAt = serverTimestamp();
            opPatch.reopenJustification = clampStr(
              `Suppression de la transaction ${transaction.transactionNumber}`,
              1000
            );
          }
          tx.update(opRef, opPatch);
        } else {
          tx.update(opRef, {
            transactionCount: nextTxCount,
            updatedAt: serverTimestamp(),
          });
        }
      }

      txItems.forEach((ti) => {
        tx.delete(doc(db, 'transactions', transaction.id, 'items', ti.id));
      });
      tx.delete(txRef);

      tx.set(doc(db, 'auditLogs', generateId('log')), {
        ownerUid: uid,
        entityType: 'transaction',
        entityId: transaction.id,
        action: 'DELETE_TRANSACTION',
        summary: `Suppression définitive de la transaction ${transaction.transactionNumber} (${transaction.receiptNumber})${restoredQty > 0 ? ` — Stock rétabli (+${restoredQty})` : ''}`,
        justification: '',
        actorEmail: clampStr(actorEmail, 150),
        details: {
          transactionNumber: transaction.transactionNumber,
          receiptNumber: transaction.receiptNumber,
          operationCode: transaction.operationCode,
          restoredQty,
        },
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.DELETE, `transactions/${transaction.id}`);
  }
}

export async function deleteOperationCascade(params: {
  uid: string;
  actorEmail: string;
  operation: Operation;
}): Promise<void> {
  const { uid, actorEmail, operation } = params;
  try {
    const opItems = await getOperationItems(uid, operation.id);

    const txSnap = await getDocs(
      query(
        collection(db, 'transactions'),
        where('ownerUid', '==', uid),
        limit(1000)
      )
    );
    const linkedTxDocs = txSnap.docs.filter(
      (d) => (d.data() as { operationId?: string }).operationId === operation.id
    );

    const txItemsList: Array<{ txId: string; itemId: string }> = [];
    await Promise.all(
      linkedTxDocs.map(async (d) => {
        const items = await getTransactionItems(uid, d.id);
        items.forEach((ti) => txItemsList.push({ txId: d.id, itemId: ti.id }));
      })
    );

    const childRefs = [
      ...txItemsList.map((entry) => doc(db, 'transactions', entry.txId, 'items', entry.itemId)),
      ...opItems.map((item) => doc(db, 'operations', operation.id, 'items', item.id)),
    ];

    for (let i = 0; i < childRefs.length; i += 450) {
      const batch = writeBatch(db);
      childRefs.slice(i, i + 450).forEach((r) => batch.delete(r));
      await batch.commit();
    }

    const parentRefs = [
      ...linkedTxDocs.map((d) => d.ref),
      doc(db, 'operations', operation.id),
    ];

    for (let i = 0; i < parentRefs.length; i += 450) {
      const batch = writeBatch(db);
      parentRefs.slice(i, i + 450).forEach((r) => batch.delete(r));
      if (i + 450 >= parentRefs.length) {
        batch.set(doc(db, 'auditLogs', generateId('log')), {
          ownerUid: uid,
          entityType: 'operation',
          entityId: operation.id,
          action: 'DELETE_OPERATION',
          summary: `Suppression définitive de l'opération ${operation.code} (${operation.title})`,
          justification: '',
          actorEmail: clampStr(actorEmail, 150),
          details: {
            code: operation.code,
            deletedItems: opItems.length,
            deletedTransactions: linkedTxDocs.length,
          },
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.DELETE, `operations/${operation.id}`);
  }
}

export async function upsertBeneficiary(params: {
  uid: string;
  actorEmail: string;
  existingId?: string;
  data: {
    fullName: string;
    matricule: string;
    role: string;
    direction: string;
    department: string;
    service: string;
    phone: string;
    customValues: Record<string, string | number>;
  };
}): Promise<string> {
  const { uid, actorEmail, existingId, data } = params;
  const benId = existingId || generateId('ben');
  const benRef = doc(db, 'beneficiaries', benId);

  const payload = {
    ownerUid: uid,
    fullName: clampStr(data.fullName, 150),
    matricule: clampStr(data.matricule, 60),
    role: clampStr(data.role, 120),
    direction: clampStr(data.direction, 120),
    department: clampStr(data.department, 120),
    service: clampStr(data.service, 120),
    phone: clampStr(data.phone, 40),
    customValues: data.customValues || {},
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingId) {
      await updateDoc(benRef, payload);
    } else {
      await setDoc(benRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'auditLogs', generateId('log')), {
      ownerUid: uid,
      entityType: 'beneficiary',
      entityId: benId,
      action: existingId ? 'UPDATE_BENEFICIARY' : 'CREATE_BENEFICIARY',
      summary: `${existingId ? 'Mise à jour' : 'Ajout'} du bénéficiaire ${payload.fullName} (${payload.matricule})`,
      justification: '',
      actorEmail: clampStr(actorEmail, 150),
      details: { matricule: payload.matricule },
      createdAt: serverTimestamp(),
    });

    return benId;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `beneficiaries/${benId}`);
  }
}

export async function removeBeneficiary(params: {
  uid: string;
  actorEmail: string;
  beneficiary: Beneficiary;
}): Promise<void> {
  const { uid, actorEmail, beneficiary } = params;
  const benRef = doc(db, 'beneficiaries', beneficiary.id);
  try {
    await deleteDoc(benRef);
    await setDoc(doc(db, 'auditLogs', generateId('log')), {
      ownerUid: uid,
      entityType: 'beneficiary',
      entityId: beneficiary.id,
      action: 'DELETE_BENEFICIARY',
      summary: `Suppression du bénéficiaire ${beneficiary.fullName} (${beneficiary.matricule})`,
      justification: '',
      actorEmail: clampStr(actorEmail, 150),
      details: { matricule: beneficiary.matricule },
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `beneficiaries/${beneficiary.id}`);
  }
}

export async function importBeneficiariesBatch(params: {
  uid: string;
  actorEmail: string;
  toCreate: Array<Omit<Beneficiary, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>;
  toUpdate: Array<{ id: string; data: Omit<Beneficiary, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'> }>;
}): Promise<{ createdCount: number; updatedCount: number }> {
  const { uid, actorEmail, toCreate, toUpdate } = params;

  try {
    const ops: Array<() => void> = [];
    const batchSize = 380;
    const allItems = [
      ...toCreate.map((item) => ({ type: 'create' as const, id: generateId('ben'), data: item })),
      ...toUpdate.map((item) => ({ type: 'update' as const, id: item.id, data: item.data })),
    ];

    for (let i = 0; i < allItems.length; i += batchSize) {
      const chunk = allItems.slice(i, i + batchSize);
      const batch = writeBatch(db);
      chunk.forEach((entry) => {
        const refDoc = doc(db, 'beneficiaries', entry.id);
        const cleanData = {
          ownerUid: uid,
          fullName: clampStr(entry.data.fullName, 150),
          matricule: clampStr(entry.data.matricule, 60),
          role: clampStr(entry.data.role, 120),
          direction: clampStr(entry.data.direction, 120),
          department: clampStr(entry.data.department, 120),
          service: clampStr(entry.data.service, 120),
          phone: clampStr(entry.data.phone, 40),
          customValues: entry.data.customValues || {},
          updatedAt: serverTimestamp(),
        };
        if (entry.type === 'create') {
          batch.set(refDoc, { ...cleanData, createdAt: serverTimestamp() });
        } else {
          batch.update(refDoc, cleanData);
        }
      });
      if (i === 0) {
        batch.set(doc(db, 'auditLogs', generateId('log')), {
          ownerUid: uid,
          entityType: 'beneficiary',
          entityId: 'batch_import',
          action: 'IMPORT_BENEFICIARIES',
          summary: `Import Excel bénéficiaires : ${toCreate.length} créé(s), ${toUpdate.length} mis à jour`,
          justification: '',
          actorEmail: clampStr(actorEmail, 150),
          details: { createdCount: toCreate.length, updatedCount: toUpdate.length },
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    void ops;
    return { createdCount: toCreate.length, updatedCount: toUpdate.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'beneficiaries');
  }
}

export async function updateAppSettings(params: {
  uid: string;
  actorEmail: string;
  patch: Partial<
    Pick<
      AppSettings,
      | 'companyName'
      | 'logoUrl'
      | 'logoStoragePath'
      | 'direction'
      | 'address'
      | 'city'
      | 'receiptFooterInfo'
      | 'defaultDelivererName'
      | 'receiptTemplate'
      | 'receiptNumberFormat'
      | 'beneficiaryCustomFields'
    >
  >;
}): Promise<void> {
  const { uid, actorEmail, patch } = params;
  const settingsRef = doc(db, 'settings', 'general');
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.companyName !== undefined) cleanPatch.companyName = clampStr(patch.companyName || 'Ma Société', 150);
  if (patch.logoUrl !== undefined) cleanPatch.logoUrl = clampStr(patch.logoUrl, 2048);
  if (patch.logoStoragePath !== undefined) cleanPatch.logoStoragePath = clampStr(patch.logoStoragePath, 300);
  if (patch.direction !== undefined) cleanPatch.direction = clampStr(patch.direction, 150);
  if (patch.address !== undefined) cleanPatch.address = clampStr(patch.address, 300);
  if (patch.city !== undefined) cleanPatch.city = clampStr(patch.city, 100);
  if (patch.receiptFooterInfo !== undefined) cleanPatch.receiptFooterInfo = clampStr(patch.receiptFooterInfo, 500);
  if (patch.defaultDelivererName !== undefined) cleanPatch.defaultDelivererName = clampStr(patch.defaultDelivererName, 150);
  if (patch.receiptTemplate !== undefined) cleanPatch.receiptTemplate = patch.receiptTemplate;
  if (patch.receiptNumberFormat !== undefined) cleanPatch.receiptNumberFormat = clampStr(patch.receiptNumberFormat || 'DEC-{ANNEE}-{NUM}', 60);
  if (patch.beneficiaryCustomFields !== undefined) cleanPatch.beneficiaryCustomFields = stripUndefinedDeep(patch.beneficiaryCustomFields.slice(0, 20));

  try {
    await updateDoc(settingsRef, cleanPatch);
    await setDoc(doc(db, 'auditLogs', generateId('log')), {
      ownerUid: uid,
      entityType: 'settings',
      entityId: 'general',
      action: 'UPDATE_SETTINGS',
      summary: 'Mise à jour des paramètres généraux de l’application',
      justification: '',
      actorEmail: clampStr(actorEmail, 150),
      details: { updatedKeys: Object.keys(cleanPatch).join(',') },
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'settings/general');
  }
}

export async function uploadCompanyLogo(uid: string, file: File): Promise<{ url: string; path: string }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `logos/${uid}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, file, { contentType: file.type });
  const url = await getDownloadURL(storageRef);
  return { url, path: storagePath };
}
