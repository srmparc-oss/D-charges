import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  ClipboardList,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  Pencil,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { GeneralHistoryView } from '../components/GeneralHistoryView';
import { ReceiptModal } from '../components/ReceiptModal';
import { exportTransactionsToExcel } from '../services/excelService';
import {
  cancelTransactionAtomic,
  deleteOperationCascade,
  deleteTransactionAtomic,
  getOperationItems,
  getTransactionItems,
  updateTransactionAtomic,
} from '../services/firestoreService';
import { generateReceiptPDF } from '../services/pdfService';
import {
  AppSettings,
  AuditLog,
  Operation,
  OperationItem,
  Transaction,
  TransactionItem,
} from '../types/models';
import { formatDateFR, formatDateTimeFR, formatNumberFR, paginate } from '../utils/format';

interface HistoryPageProps {
  uid: string;
  actorEmail: string;
  operations: Operation[];
  transactions: Transaction[];
  auditLogs: AuditLog[];
  settings: AppSettings | null;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  uid,
  actorEmail,
  operations,
  transactions,
  auditLogs,
  settings,
  onNotify,
}) => {
  const [historyMode, setHistoryMode] = useState<'select' | 'operation' | 'general'>('select');

  const activeOps = useMemo(
    () => operations.filter((op) => op.status === 'active'),
    [operations]
  );

  const generalTxCount = useMemo(
    () => transactions.filter((t) => t.transactionType === 'general').length,
    [transactions]
  );

  const [opSearch, setOpSearch] = useState('');
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const selectedOp = useMemo(
    () => activeOps.find((o) => o.id === selectedOpId) || null,
    [activeOps, selectedOpId]
  );

  // Detail state
  const [opItems, setOpItems] = useState<OperationItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [stockSearch, setStockSearch] = useState('');
  const [stockPage, setStockPage] = useState(1);

  const [txSearch, setTxSearch] = useState('');
  const [txPage, setTxPage] = useState(1);

  // Receipt modal
  const [receiptTarget, setReceiptTarget] = useState<{
    tx: Transaction;
    items: TransactionItem[];
  } | null>(null);

  // Edit transaction modal
  const [editTarget, setEditTarget] = useState<{
    tx: Transaction;
    items: TransactionItem[];
  } | null>(null);
  const [editQuantities, setEditQuantities] = useState<Record<string, number>>({});
  const [editDeliverer, setEditDeliverer] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editJustification, setEditJustification] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Cancel transaction modal
  const [cancelTarget, setCancelTarget] = useState<Transaction | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Delete transaction & operation modals
  const [deleteTxTarget, setDeleteTxTarget] = useState<Transaction | null>(null);
  const [deletingTx, setDeletingTx] = useState(false);
  const [deleteOpTarget, setDeleteOpTarget] = useState<Operation | null>(null);
  const [deletingOp, setDeletingOp] = useState(false);

  const refreshItems = async (opId: string) => {
    setLoadingItems(true);
    try {
      const items = await getOperationItems(uid, opId);
      setOpItems(items);
    } catch (err) {
      onNotify(
        'error',
        'Erreur de chargement',
        err instanceof Error ? err.message : 'Impossible de charger les articles.'
      );
    } finally {
      setLoadingItems(false);
    }
  };

  useEffect(() => {
    if (selectedOp) {
      refreshItems(selectedOp.id);
      setStockSearch('');
      setStockPage(1);
      setTxSearch('');
      setTxPage(1);
    } else {
      setOpItems([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOp?.id, selectedOp?.totalDistributedQty]);

  const opTransactions = useMemo(() => {
    if (!selectedOp) return [];
    const q = txSearch.trim().toLowerCase();
    return transactions.filter((t) => {
      if (t.transactionType === 'general') return false;
      if (t.operationId !== selectedOp.id) return false;
      if (!q) return true;
      return (
        t.transactionNumber.toLowerCase().includes(q) ||
        t.receiptNumber.toLowerCase().includes(q) ||
        t.beneficiaryName.toLowerCase().includes(q) ||
        t.beneficiaryMatricule.toLowerCase().includes(q)
      );
    });
  }, [selectedOp, transactions, txSearch]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return opItems;
    return opItems.filter(
      (i) =>
        i.designation.toLowerCase().includes(q) ||
        i.reference.toLowerCase().includes(q)
    );
  }, [opItems, stockSearch]);

  const pagedStock = paginate(filteredStock, stockPage, 10);
  const pagedTx = paginate(opTransactions, txPage, 10);

  const opLogs = useMemo(() => {
    if (!selectedOp) return [];
    const txIds = new Set(
      transactions
        .filter((t) => t.transactionType !== 'general' && t.operationId === selectedOp.id)
        .map((t) => t.id)
    );
    return auditLogs.filter(
      (log) =>
        log.entityId === selectedOp.id ||
        txIds.has(log.entityId) ||
        log.details?.operationCode === selectedOp.code
    );
  }, [selectedOp, transactions, auditLogs]);

  const filteredOps = useMemo(() => {
    const q = opSearch.trim().toLowerCase();
    if (!q) return activeOps;
    return activeOps.filter(
      (op) =>
        op.title.toLowerCase().includes(q) ||
        op.code.toLowerCase().includes(q) ||
        op.description.toLowerCase().includes(q)
    );
  }, [activeOps, opSearch]);

  const handleViewOrPrintReceipt = async (tx: Transaction, autoDownload = false) => {
    try {
      const items = await getTransactionItems(uid, tx.id);
      if (autoDownload && settings) {
        await generateReceiptPDF({ transaction: tx, items, settings, mode: 'download' });
      } else {
        setReceiptTarget({ tx, items });
      }
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Impossible de charger la décharge.');
    }
  };

  const handleOpenEdit = async (tx: Transaction) => {
    try {
      const items = await getTransactionItems(uid, tx.id);
      const qMap: Record<string, number> = {};
      items.forEach((i) => {
        qMap[i.id] = i.quantity;
      });
      setEditQuantities(qMap);
      setEditDeliverer(tx.delivererName);
      setEditLocation(tx.location);
      setEditDate(tx.handoverDate);
      setEditJustification('');
      setEditTarget({ tx, items });
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Impossible de charger la transaction.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !selectedOp) return;
    if (!editDeliverer.trim()) {
      onNotify('error', 'Le nom du remettant est obligatoire.');
      return;
    }

    setSavingEdit(true);
    try {
      await updateTransactionAtomic({
        uid,
        actorEmail,
        transaction: editTarget.tx,
        delivererName: editDeliverer.trim(),
        location: editLocation.trim(),
        handoverDate: editDate,
        justification: editJustification.trim() || 'Modification depuis l’historique',
        updatedLines: editTarget.items.map((item) => ({
          txItem: item,
          newQuantity: editQuantities[item.id] ?? item.quantity,
        })),
      });
      setEditTarget(null);
      await refreshItems(selectedOp.id);
      onNotify('success', 'Transaction modifiée', 'Les stocks ont été recalculés automatiquement.');
    } catch (err) {
      onNotify('error', 'Modification refusée', err instanceof Error ? err.message : 'Erreur Firestore.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !selectedOp) return;
    if (cancelReason.trim().length < 3) {
      onNotify('error', 'Motif requis', 'Indiquez le motif d’annulation (min. 3 caractères).');
      return;
    }
    setCancelling(true);
    try {
      const txItems = await getTransactionItems(uid, cancelTarget.id);
      await cancelTransactionAtomic({
        uid,
        actorEmail,
        transaction: cancelTarget,
        txItems,
        reason: cancelReason.trim(),
      });
      setCancelTarget(null);
      setCancelReason('');
      await refreshItems(selectedOp.id);
      onNotify('success', 'Transaction annulée', 'Les quantités ont été rétablies en stock.');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Annulation impossible.');
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmDeleteTransaction = async () => {
    if (!deleteTxTarget || !selectedOp || deletingTx) return;
    setDeletingTx(true);
    try {
      await deleteTransactionAtomic({
        uid,
        actorEmail,
        transaction: deleteTxTarget,
      });
      setDeleteTxTarget(null);
      await refreshItems(selectedOp.id);
      onNotify(
        'success',
        'Transaction supprimée',
        deleteTxTarget.status === 'cancelled'
          ? 'La transaction annulée a été supprimée.'
          : 'La transaction a été supprimée et le stock a été rétabli.'
      );
    } catch (err) {
      onNotify('error', 'Suppression impossible', err instanceof Error ? err.message : 'Erreur Firestore.');
    } finally {
      setDeletingTx(false);
    }
  };

  const handleConfirmDeleteOperation = async () => {
    if (!deleteOpTarget || deletingOp) return;
    setDeletingOp(true);
    try {
      await deleteOperationCascade({
        uid,
        actorEmail,
        operation: deleteOpTarget,
      });
      if (selectedOpId === deleteOpTarget.id) {
        setSelectedOpId(null);
      }
      setDeleteOpTarget(null);
      onNotify('success', 'Opération supprimée', 'L’opération et toutes ses données associées ont été supprimées.');
    } catch (err) {
      onNotify('error', 'Suppression impossible', err instanceof Error ? err.message : 'Erreur Firestore.');
    } finally {
      setDeletingOp(false);
    }
  };

  const handleExportExcel = async () => {
    if (!selectedOp) return;
    try {
      const allTx = transactions.filter(
        (t) => t.transactionType !== 'general' && t.operationId === selectedOp.id
      );
      const itemsByTx: Record<string, TransactionItem[]> = {};
      await Promise.all(
        allTx.map(async (t) => {
          itemsByTx[t.id] = await getTransactionItems(uid, t.id);
        })
      );
      exportTransactionsToExcel(selectedOp.title, allTx, itemsByTx);
      onNotify('success', 'Export Excel généré');
    } catch (err) {
      onNotify('error', 'Erreur export', err instanceof Error ? err.message : 'Échec de l’exportation.');
    }
  };

  if (historyMode === 'select') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Historique
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Choisissez la catégorie d’historique que vous souhaitez consulter.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <button
            type="button"
            onClick={() => {
              setSelectedOpId(null);
              setHistoryMode('operation');
            }}
            className="text-left bg-white border border-slate-200 rounded-xl p-6 hover:border-[#1D4ED8] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-5"
          >
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-lg bg-[#0F1E36] text-white flex items-center justify-center">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  1. Choisir une opération
                </h2>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Consultez l’avancement des opérations en cours, leurs stocks et l’historique complet des transactions associées ({activeOps.length} opération{activeOps.length > 1 ? 's' : ''}).
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8]">
              <span>Ouvrir l’historique des opérations</span>
              <ArrowRight className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setHistoryMode('general')}
            className="text-left bg-white border border-slate-200 rounded-xl p-6 hover:border-[#1D4ED8] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-5"
          >
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  2. Transaction générale
                </h2>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Accédez à l’historique indépendant des transactions générales enregistrées manuellement sans opération ({generalTxCount} transaction{generalTxCount > 1 ? 's' : ''}).
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8]">
              <span>Ouvrir l’historique général</span>
              <ArrowRight className="w-4 h-4" />
            </div>
          </button>
        </div>
      </div>
    );
  }

  if (historyMode === 'general') {
    return (
      <GeneralHistoryView
        uid={uid}
        actorEmail={actorEmail}
        transactions={transactions}
        auditLogs={auditLogs}
        settings={settings}
        onBack={() => setHistoryMode('select')}
        onNotify={onNotify}
      />
    );
  }

  if (selectedOp) {
    const pct =
      selectedOp.totalInitialQty > 0
        ? Math.round((selectedOp.totalDistributedQty / selectedOp.totalInitialQty) * 100)
        : 0;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedOpId(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-[#0F1E36] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour aux opérations en cours</span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exporter les transactions en Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setDeleteOpTarget(selectedOp)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-lg hover:bg-red-100 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Supprimer l’opération</span>
            </button>
          </div>
        </div>

        {/* A. INFORMATIONS GÉNÉRALES */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2.5 text-xs text-slate-500">
                <span className="font-mono font-semibold text-[#1D4ED8]">{selectedOp.code}</span>
                <span aria-hidden="true">·</span>
                <span>Créée le {formatDateFR(selectedOp.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-700">En cours</span>
              </div>
              <h1 className="text-xl font-bold text-slate-900 mt-1">{selectedOp.title}</h1>
            </div>
            <div className="text-right text-xs">
              <p className="text-slate-500">Avancement global</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900">{pct}%</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-4 text-xs">
            <div className="md:col-span-2 space-y-2">
              <p>
                <span className="font-semibold text-slate-600">Description :</span>{' '}
                <span className="text-slate-800">{selectedOp.description || '—'}</span>
              </p>
              {selectedOp.observations && (
                <p>
                  <span className="font-semibold text-slate-600">Observations :</span>{' '}
                  <span className="text-slate-800">{selectedOp.observations}</span>
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <p>
                <span className="font-semibold text-slate-600">Date de début :</span>{' '}
                <span className="font-mono">{formatDateFR(selectedOp.startDate)}</span>
              </p>
              <p>
                <span className="font-semibold text-slate-600">Date de fin prévisionnelle :</span>{' '}
                <span className="font-mono">{formatDateFR(selectedOp.expectedEndDate)}</span>
              </p>
              <p>
                <span className="font-semibold text-slate-600">Quantités (Distribuée / Initiale) :</span>{' '}
                <span className="font-mono font-semibold">
                  {formatNumberFR(selectedOp.totalDistributedQty)} / {formatNumberFR(selectedOp.totalInitialQty)}
                </span>
              </p>
            </div>
          </div>
        </section>

        {/* B. TABLEAU DES STOCKS */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-base font-bold text-slate-900">Tableau des stocks</h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => {
                  setStockSearch(e.target.value);
                  setStockPage(1);
                }}
                placeholder="Filtrer les articles..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {loadingItems ? (
            <div className="py-8 text-center text-xs text-slate-500">Chargement des stocks...</div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <th className="py-2.5 px-3 font-semibold">Désignation</th>
                    <th className="py-2.5 px-3 font-semibold">Référence</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Quantité initiale</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Quantité distribuée</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Quantité restante</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedStock.rows.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-900">{item.designation}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{item.reference || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatNumberFR(item.initialQty)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1D4ED8] font-medium">
                        {formatNumberFR(item.distributedQty)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                        <span className={item.remainingQty === 0 ? 'text-emerald-700' : 'text-slate-900'}>
                          {formatNumberFR(item.remainingQty)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagedStock.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {pagedStock.currentPage} sur {pagedStock.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStockPage((p) => Math.max(1, p - 1))}
                  disabled={pagedStock.currentPage === 1}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Précédent
                </button>
                <button
                  type="button"
                  onClick={() => setStockPage((p) => Math.min(pagedStock.totalPages, p + 1))}
                  disabled={pagedStock.currentPage === pagedStock.totalPages}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Suivant
                </button>
              </div>
            </div>
          )}
        </section>

        {/* C. LISTE DES TRANSACTIONS */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-base font-bold text-slate-900">
              Liste des transactions ({opTransactions.length})
            </h2>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={txSearch}
                onChange={(e) => {
                  setTxSearch(e.target.value);
                  setTxPage(1);
                }}
                placeholder="Rechercher par N°, bénéficiaire, matricule..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {opTransactions.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Aucune transaction enregistrée pour cette opération.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <th className="py-2.5 px-3 font-semibold">N° Transaction</th>
                    <th className="py-2.5 px-3 font-semibold">Date</th>
                    <th className="py-2.5 px-3 font-semibold">Bénéficiaire</th>
                    <th className="py-2.5 px-3 font-semibold">Matricule</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Articles remis</th>
                    <th className="py-2.5 px-3 font-semibold">Statut</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedTx.rows.map((tx) => {
                    const isCancelled = tx.status === 'cancelled';
                    return (
                      <tr key={tx.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                          {tx.transactionNumber}
                          <span className="block text-[11px] font-normal text-slate-500">
                            {tx.receiptNumber}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">
                          {formatDateFR(tx.handoverDate)}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          {tx.beneficiaryName}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">
                          {tx.beneficiaryMatricule}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {formatNumberFR(tx.totalQuantity)}
                        </td>
                        <td className="py-2.5 px-3 font-medium">
                          {tx.status === 'cancelled' ? (
                            <span className="text-red-700">Annulée</span>
                          ) : tx.status === 'modified' ? (
                            <span className="text-amber-700">Modifiée</span>
                          ) : (
                            <span className="text-emerald-700">Validée</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleViewOrPrintReceipt(tx, false)}
                              className="p-1.5 text-slate-600 hover:text-[#0F1E36] rounded cursor-pointer"
                              title="Consulter / Imprimer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleViewOrPrintReceipt(tx, true)}
                              className="p-1.5 text-slate-600 hover:text-[#1D4ED8] rounded cursor-pointer"
                              title="Télécharger la décharge PDF"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleViewOrPrintReceipt(tx, false)}
                              className="p-1.5 text-slate-600 hover:text-slate-900 rounded cursor-pointer"
                              title="Imprimer la décharge"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {!isCancelled && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(tx)}
                                  className="p-1.5 text-slate-600 hover:text-amber-700 rounded cursor-pointer"
                                  title="Modifier"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCancelTarget(tx);
                                    setCancelReason('');
                                  }}
                                  className="p-1.5 text-slate-600 hover:text-red-700 rounded cursor-pointer"
                                  title="Annuler la transaction"
                                >
                                  <Ban className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteTxTarget(tx)}
                              className="p-1.5 text-slate-600 hover:text-red-700 rounded cursor-pointer"
                              title="Supprimer définitivement la transaction"
                            >
                              <Trash2 className="w-4 h-4" />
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

          {pagedTx.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {pagedTx.currentPage} sur {pagedTx.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                  disabled={pagedTx.currentPage === 1}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Précédent
                </button>
                <button
                  type="button"
                  onClick={() => setTxPage((p) => Math.min(pagedTx.totalPages, p + 1))}
                  disabled={pagedTx.currentPage === pagedTx.totalPages}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Suivant
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Journal de traçabilité de l'opération */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            Journal de traçabilité
          </h2>
          {opLogs.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune trace enregistrée.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {opLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{log.summary}</p>
                    {log.justification && (
                      <p className="text-slate-500 mt-0.5">Justification : {log.justification}</p>
                    )}
                  </div>
                  <span className="font-mono text-slate-500 shrink-0">
                    {formatDateTimeFR(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Receipt Modal */}
        {receiptTarget && settings && (
          <ReceiptModal
            transaction={receiptTarget.tx}
            items={receiptTarget.items}
            settings={settings}
            onClose={() => setReceiptTarget(null)}
            onError={(msg) => onNotify('error', 'Erreur PDF', msg)}
          />
        )}

        {/* Edit Transaction Modal */}
        {editTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">
                  Modifier la transaction {editTarget.tx.transactionNumber}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="text-slate-400 hover:text-slate-700 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveEdit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Remettant
                    </label>
                    <input
                      type="text"
                      required
                      value={editDeliverer}
                      onChange={(e) => setEditDeliverer(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Lieu
                    </label>
                    <input
                      type="text"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Date de remise
                    </label>
                    <input
                      type="date"
                      required
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2 px-3">Article</th>
                        <th className="py-2 px-3 text-right">Qté actuelle</th>
                        <th className="py-2 px-3 w-32">Nouvelle qté</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editTarget.items.map((item) => (
                        <tr key={item.id} className="border-b border-slate-100">
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {item.designation}
                            {item.reference && (
                              <span className="block text-[11px] font-mono text-slate-500">
                                {item.reference}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">{item.quantity}</td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={editQuantities[item.id] ?? item.quantity}
                              onChange={(e) =>
                                setEditQuantities((prev) => ({
                                  ...prev,
                                  [item.id]: Number(e.target.value) || 0,
                                }))
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Motif / justification de la modification
                  </label>
                  <input
                    type="text"
                    value={editJustification}
                    onChange={(e) => setEditJustification(e.target.value)}
                    placeholder="Ex. : Correction suite à retour d’un article"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditTarget(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-5 py-2 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg hover:bg-[#193054] disabled:opacity-60 cursor-pointer"
                  >
                    {savingEdit ? 'Recalcul des stocks...' : 'Enregistrer les modifications'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Cancel Transaction Modal */}
        {cancelTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-red-800">
                  Annuler la transaction {cancelTarget.transactionNumber}
                </h3>
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="text-slate-400 hover:text-slate-700 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                L’annulation conservera une trace officielle dans l’historique et rétablira automatiquement les quantités remises ({cancelTarget.totalQuantity}) dans le stock de l’opération.
              </p>
              <form onSubmit={handleConfirmCancel} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Motif d’annulation <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Précisez la raison de l’annulation..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCancelTarget(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Fermer
                  </button>
                  <button
                    type="submit"
                    disabled={cancelling}
                    className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                  >
                    {cancelling ? 'Annulation...' : 'Confirmer l’annulation'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Transaction Modal */}
        {deleteTxTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-red-800">
                  Supprimer la transaction {deleteTxTarget.transactionNumber}
                </h3>
                <button
                  type="button"
                  onClick={() => setDeleteTxTarget(null)}
                  className="text-slate-400 hover:text-slate-700 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Voulez-vous vraiment supprimer définitivement cette transaction ({deleteTxTarget.receiptNumber}) ?
                {deleteTxTarget.status !== 'cancelled' && (
                  <> Les quantités remises ({formatNumberFR(deleteTxTarget.totalQuantity)}) seront automatiquement rétablies en stock.</>
                )}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTxTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  onClick={handleConfirmDeleteTransaction}
                  disabled={deletingTx}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                >
                  {deletingTx ? 'Suppression...' : 'Supprimer définitivement'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Operation Modal */}
        {deleteOpTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-red-800">
                  Supprimer l’opération {deleteOpTarget.code}
                </h3>
                <button
                  type="button"
                  onClick={() => setDeleteOpTarget(null)}
                  className="text-slate-400 hover:text-slate-700 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cette action est irréversible. L’opération <strong>{deleteOpTarget.title}</strong>, tous ses articles ainsi que toutes ses transactions et décharges associées seront supprimés définitivement.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteOpTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteOperation}
                  disabled={deletingOp}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                >
                  {deletingOp ? 'Suppression...' : 'Supprimer définitivement'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setHistoryMode('select')}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-[#0F1E36] cursor-pointer mb-1"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour au choix d’historique</span>
          </button>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Historique — Opérations
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Suivez l’avancement des opérations en cours, leurs stocks et l’ensemble des transactions associées.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={opSearch}
            onChange={(e) => setOpSearch(e.target.value)}
            placeholder="Rechercher une opération..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      {filteredOps.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-slate-700">Aucune opération en cours</p>
          <p className="text-xs text-slate-500 mt-1">
            Les opérations créées apparaîtront ici jusqu’à distribution complète de leurs articles.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredOps.map((op) => {
            const pct =
              op.totalInitialQty > 0
                ? Math.round((op.totalDistributedQty / op.totalInitialQty) * 100)
                : 0;
            return (
              <div
                key={op.id}
                onClick={() => setSelectedOpId(op.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedOpId(op.id);
                  }
                }}
                className="text-left bg-white border border-slate-200 rounded-xl p-6 hover:border-[#1D4ED8] transition-colors cursor-pointer flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#1D4ED8]">{op.code}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-emerald-700">En cours</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteOpTarget(op);
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                        title="Supprimer l’opération"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-2">{op.title}</h3>
                  {op.description && (
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                      {op.description}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-2">
                    Créée le {formatDateFR(op.createdAt)} · Début : {formatDateFR(op.startDate)}
                  </p>
                </div>

                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <p className="text-slate-500">Articles</p>
                      <p className="font-mono font-bold text-slate-900">{formatNumberFR(op.itemCount)}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Initiale</p>
                      <p className="font-mono font-bold text-slate-900">
                        {formatNumberFR(op.totalInitialQty)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Distribuée</p>
                      <p className="font-mono font-bold text-[#1D4ED8]">
                        {formatNumberFR(op.totalDistributedQty)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Restante</p>
                      <p className="font-mono font-bold text-slate-900">
                        {formatNumberFR(op.totalRemainingQty)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-500">Progression</span>
                      <span className="font-mono font-semibold text-slate-900">{pct}%</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#1D4ED8] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Operation Modal (List view) */}
      {deleteOpTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-red-800">
                Supprimer l’opération {deleteOpTarget.code}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteOpTarget(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Cette action est irréversible. L’opération <strong>{deleteOpTarget.title}</strong>, tous ses articles ainsi que toutes ses transactions et décharges associées seront supprimés définitivement.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteOpTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteOperation}
                disabled={deletingOp}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                {deletingOp ? 'Suppression...' : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
