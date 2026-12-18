import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  Eye,
  FileSpreadsheet,
  Lock,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ReceiptModal } from '../components/ReceiptModal';
import { exportTransactionsToExcel } from '../services/excelService';
import {
  deleteOperationCascade,
  deleteTransactionAtomic,
  getOperationItems,
  getTransactionItems,
  reopenOperationAtomic,
} from '../services/firestoreService';
import { generateReceiptPDF } from '../services/pdfService';
import {
  AppSettings,
  Operation,
  OperationItem,
  Transaction,
  TransactionItem,
} from '../types/models';
import { formatDateFR, formatNumberFR, paginate } from '../utils/format';

interface ArchivesPageProps {
  uid: string;
  actorEmail: string;
  operations: Operation[];
  transactions: Transaction[];
  settings: AppSettings | null;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
}

export const ArchivesPage: React.FC<ArchivesPageProps> = ({
  uid,
  actorEmail,
  operations,
  transactions,
  settings,
  onNotify,
}) => {
  const closedOps = useMemo(
    () => operations.filter((op) => op.status === 'closed'),
    [operations]
  );

  const [search, setSearch] = useState('');
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const selectedOp = useMemo(
    () => closedOps.find((o) => o.id === selectedOpId) || null,
    [closedOps, selectedOpId]
  );

  const [opItems, setOpItems] = useState<OperationItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [itemPage, setItemPage] = useState(1);
  const [txPage, setTxPage] = useState(1);

  const [receiptTarget, setReceiptTarget] = useState<{
    tx: Transaction;
    items: TransactionItem[];
  } | null>(null);

  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenJustification, setReopenJustification] = useState('');
  const [reopening, setReopening] = useState(false);

  const [deleteTxTarget, setDeleteTxTarget] = useState<Transaction | null>(null);
  const [deletingTx, setDeletingTx] = useState(false);
  const [deleteOpTarget, setDeleteOpTarget] = useState<Operation | null>(null);
  const [deletingOp, setDeletingOp] = useState(false);

  useEffect(() => {
    if (!selectedOp) {
      setOpItems([]);
      return;
    }
    setLoadingItems(true);
    setItemPage(1);
    setTxPage(1);
    getOperationItems(uid, selectedOp.id)
      .then(setOpItems)
      .catch((err) =>
        onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Chargement impossible.')
      )
      .finally(() => setLoadingItems(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOp?.id]);

  const filteredOps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return closedOps;
    return closedOps.filter(
      (o) => o.title.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)
    );
  }, [closedOps, search]);

  const opTransactions = useMemo(() => {
    if (!selectedOp) return [];
    return transactions.filter((t) => t.operationId === selectedOp.id);
  }, [selectedOp, transactions]);

  const pagedItems = paginate(opItems, itemPage, 10);
  const pagedTx = paginate(opTransactions, txPage, 10);

  const handleViewReceipt = async (tx: Transaction, autoDownload = false) => {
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

  const handleExportExcel = async () => {
    if (!selectedOp) return;
    try {
      const itemsByTx: Record<string, TransactionItem[]> = {};
      await Promise.all(
        opTransactions.map(async (t) => {
          itemsByTx[t.id] = await getTransactionItems(uid, t.id);
        })
      );
      exportTransactionsToExcel(selectedOp.title, opTransactions, itemsByTx);
      onNotify('success', 'Export Excel généré');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec de l’exportation.');
    }
  };

  const handleConfirmReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOp) return;
    if (reopenJustification.trim().length < 5) {
      onNotify('error', 'Justification obligatoire', 'Saisissez au moins 5 caractères.');
      return;
    }
    setReopening(true);
    try {
      await reopenOperationAtomic({
        uid,
        actorEmail,
        operation: selectedOp,
        justification: reopenJustification.trim(),
      });
      setShowReopenModal(false);
      setReopenJustification('');
      setSelectedOpId(null);
      onNotify(
        'success',
        'Opération réouverte',
        'L’opération a été transférée dans la rubrique Historique.'
      );
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Réouverture impossible.');
    } finally {
      setReopening(false);
    }
  };

  const handleConfirmDeleteTransaction = async () => {
    if (!deleteTxTarget || !selectedOp || deletingTx) return;
    setDeletingTx(true);
    try {
      const wasActiveTx = deleteTxTarget.status !== 'cancelled' && deleteTxTarget.totalQuantity > 0;
      await deleteTransactionAtomic({
        uid,
        actorEmail,
        transaction: deleteTxTarget,
      });
      setDeleteTxTarget(null);
      if (wasActiveTx) {
        setSelectedOpId(null);
        onNotify(
          'success',
          'Transaction supprimée',
          'Les quantités ont été rétablies en stock et l’opération a été replacée dans Historique.'
        );
      } else {
        onNotify('success', 'Transaction annulée supprimée');
      }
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
      onNotify('success', 'Archive supprimée', 'L’opération clôturée et toutes ses données associées ont été supprimées.');
    } catch (err) {
      onNotify('error', 'Suppression impossible', err instanceof Error ? err.message : 'Erreur Firestore.');
    } finally {
      setDeletingOp(false);
    }
  };

  if (selectedOp) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedOpId(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-[#0F1E36] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour aux archives</span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exporter en Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setShowReopenModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F1E36] text-white text-xs font-medium rounded-lg hover:bg-[#193054] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Réouvrir l’opération</span>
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

        {/* Read-only notice + General Info */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2.5 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-700">{selectedOp.code}</span>
                <span aria-hidden="true">·</span>
                <span>Créée le {formatDateFR(selectedOp.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span>Clôturée le {formatDateFR(selectedOp.closedAt)}</span>
              </div>
              <h1 className="text-xl font-bold text-slate-900 mt-1">{selectedOp.title}</h1>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-100 px-3 py-1.5 rounded-lg">
              <Lock className="w-3.5 h-3.5" />
              <span>Clôturée (lecture seule)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="md:col-span-2">
              <p>
                <span className="font-semibold text-slate-600">Description :</span>{' '}
                {selectedOp.description || '—'}
              </p>
            </div>
            <div className="space-y-1">
              <p>
                <span className="font-semibold text-slate-600">Quantité initiale :</span>{' '}
                <span className="font-mono font-semibold">
                  {formatNumberFR(selectedOp.totalInitialQty)}
                </span>
              </p>
              <p>
                <span className="font-semibold text-slate-600">Quantité distribuée :</span>{' '}
                <span className="font-mono font-semibold text-emerald-700">
                  {formatNumberFR(selectedOp.totalDistributedQty)}
                </span>
              </p>
              <p>
                <span className="font-semibold text-slate-600">Nombre de transactions :</span>{' '}
                <span className="font-mono font-semibold">{selectedOp.transactionCount}</span>
              </p>
            </div>
          </div>
        </section>

        {/* Articles List */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Liste complète des articles distribués
          </h2>
          {loadingItems ? (
            <p className="text-xs text-slate-500">Chargement...</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <th className="py-2.5 px-3 font-semibold">Désignation</th>
                    <th className="py-2.5 px-3 font-semibold">Référence</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Quantité initiale</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Quantité distribuée</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Restant</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.rows.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100">
                      <td className="py-2.5 px-3 font-medium text-slate-900">{item.designation}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{item.reference || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{formatNumberFR(item.initialQty)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-semibold">
                        {formatNumberFR(item.distributedQty)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{formatNumberFR(item.remainingQty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pagedItems.totalPages > 1 && (
            <div className="flex justify-between text-xs text-slate-600">
              <span>
                Page {pagedItems.currentPage} / {pagedItems.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setItemPage((p) => Math.max(1, p - 1))}
                  disabled={pagedItems.currentPage === 1}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Précédent
                </button>
                <button
                  type="button"
                  onClick={() => setItemPage((p) => Math.min(pagedItems.totalPages, p + 1))}
                  disabled={pagedItems.currentPage === pagedItems.totalPages}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Suivant
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Transactions & Décharges */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Transactions et décharges associées ({opTransactions.length})
          </h2>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-3 font-semibold">N° Transaction</th>
                  <th className="py-2.5 px-3 font-semibold">N° Décharge</th>
                  <th className="py-2.5 px-3 font-semibold">Date</th>
                  <th className="py-2.5 px-3 font-semibold">Bénéficiaire</th>
                  <th className="py-2.5 px-3 font-semibold">Matricule</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Qté remise</th>
                  <th className="py-2.5 px-3 font-semibold">Statut</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Décharge</th>
                </tr>
              </thead>
              <tbody>
                {pagedTx.rows.map((tx) => (
                  <tr key={tx.id} className="border-b border-slate-100">
                    <td className="py-2.5 px-3 font-mono font-semibold">{tx.transactionNumber}</td>
                    <td className="py-2.5 px-3 font-mono">{tx.receiptNumber}</td>
                    <td className="py-2.5 px-3 font-mono">{formatDateFR(tx.handoverDate)}</td>
                    <td className="py-2.5 px-3 font-medium">{tx.beneficiaryName}</td>
                    <td className="py-2.5 px-3 font-mono">{tx.beneficiaryMatricule}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold">
                      {formatNumberFR(tx.totalQuantity)}
                    </td>
                    <td className="py-2.5 px-3">
                      {tx.status === 'cancelled' ? (
                        <span className="text-red-700 font-medium">Annulée</span>
                      ) : tx.status === 'modified' ? (
                        <span className="text-amber-700 font-medium">Modifiée</span>
                      ) : (
                        <span className="text-emerald-700 font-medium">Validée</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleViewReceipt(tx, false)}
                          className="p-1.5 text-slate-600 hover:text-[#0F1E36] cursor-pointer"
                          title="Consulter"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleViewReceipt(tx, true)}
                          className="p-1.5 text-slate-600 hover:text-[#1D4ED8] cursor-pointer"
                          title="Télécharger PDF"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleViewReceipt(tx, false)}
                          className="p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                          title="Imprimer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTxTarget(tx)}
                          className="p-1.5 text-slate-600 hover:text-red-700 cursor-pointer"
                          title="Supprimer définitivement la transaction"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pagedTx.totalPages > 1 && (
            <div className="flex justify-between text-xs text-slate-600">
              <span>
                Page {pagedTx.currentPage} / {pagedTx.totalPages}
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

        {receiptTarget && settings && (
          <ReceiptModal
            transaction={receiptTarget.tx}
            items={receiptTarget.items}
            settings={settings}
            onClose={() => setReceiptTarget(null)}
            onError={(msg) => onNotify('error', 'Erreur PDF', msg)}
          />
        )}

        {showReopenModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">
                  Réouvrir l’opération {selectedOp.code}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowReopenModal(false)}
                  className="text-slate-400 hover:text-slate-700 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cette action replacera l’opération dans la liste des opérations en cours afin de permettre la modification ou l’annulation de transactions existantes. Elle est enregistrée dans le journal de traçabilité.
              </p>
              <form onSubmit={handleConfirmReopen} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Justification obligatoire <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={reopenJustification}
                    onChange={(e) => setReopenJustification(e.target.value)}
                    placeholder="Indiquez le motif de la réouverture..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReopenModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={reopening}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg hover:bg-[#193054] disabled:opacity-60 cursor-pointer"
                  >
                    {reopening ? 'Réouverture...' : 'Confirmer la réouverture'}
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
                  <> Les quantités remises ({formatNumberFR(deleteTxTarget.totalQuantity)}) seront rétablies en stock et l’opération repassera en cours dans l’Historique.</>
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
                  type="button"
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
                  Supprimer l’archive {deleteOpTarget.code}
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
                Cette action est irréversible. L’opération clôturée <strong>{deleteOpTarget.title}</strong>, tous ses articles ainsi que toutes ses transactions et décharges associées seront supprimés définitivement.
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
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Archives</h1>
          <p className="text-sm text-slate-600 mt-1">
            Opérations clôturées automatiquement lorsque la totalité des articles a été distribuée.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher dans les archives..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      {filteredOps.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Archive className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">Aucune opération clôturée</p>
          <p className="text-xs text-slate-500 mt-1">
            Une opération est archivée automatiquement dès que tous ses stocks restants atteignent zéro.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-3 px-4 font-semibold">Référence</th>
                  <th className="py-3 px-4 font-semibold">Titre de l’opération</th>
                  <th className="py-3 px-4 font-semibold">Date création</th>
                  <th className="py-3 px-4 font-semibold">Date clôture</th>
                  <th className="py-3 px-4 font-semibold text-right">Qté initiale</th>
                  <th className="py-3 px-4 font-semibold text-right">Qté distribuée</th>
                  <th className="py-3 px-4 font-semibold text-right">Transactions</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOps.map((op) => (
                  <tr
                    key={op.id}
                    onClick={() => setSelectedOpId(op.id)}
                    className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36]">{op.code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{op.title}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      {formatDateFR(op.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      {formatDateFR(op.closedAt)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      {formatNumberFR(op.totalInitialQty)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">
                      {formatNumberFR(op.totalDistributedQty)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono">{op.transactionCount}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteOpTarget(op);
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                        title="Supprimer l’opération archivée"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Delete Operation Modal (List view) */}
      {deleteOpTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-red-800">
                Supprimer l’archive {deleteOpTarget.code}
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
              Cette action est irréversible. L’opération clôturée <strong>{deleteOpTarget.title}</strong>, tous ses articles ainsi que toutes ses transactions et décharges associées seront supprimés définitivement.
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
