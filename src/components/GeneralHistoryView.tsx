import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ReceiptModal } from './ReceiptModal';
import { exportTransactionsToExcel } from '../services/excelService';
import {
  cancelGeneralTransactionAtomic,
  deleteTransactionAtomic,
  getTransactionItems,
  updateGeneralTransactionAtomic,
} from '../services/firestoreService';
import { generateReceiptPDF } from '../services/pdfService';
import {
  AppSettings,
  AuditLog,
  Transaction,
  TransactionItem,
} from '../types/models';
import { formatDateFR, formatDateTimeFR, formatNumberFR, generateId, paginate } from '../utils/format';

interface GeneralHistoryViewProps {
  uid: string;
  actorEmail: string;
  transactions: Transaction[];
  auditLogs: AuditLog[];
  settings: AppSettings | null;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
}

interface EditableGeneralLine {
  rowKey: string;
  id?: string;
  designation: string;
  reference: string;
  quantity: number;
  observation: string;
}

export const GeneralHistoryView: React.FC<GeneralHistoryViewProps> = ({
  uid,
  actorEmail,
  transactions,
  auditLogs,
  settings,
  onBack,
  onNotify,
}) => {
  const generalTransactions = useMemo(
    () => transactions.filter((t) => t.transactionType === 'general'),
    [transactions]
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'validated' | 'modified' | 'cancelled'>('all');
  const [page, setPage] = useState(1);

  // Detail modal
  const [detailTarget, setDetailTarget] = useState<{
    tx: Transaction;
    items: TransactionItem[];
  } | null>(null);

  // Receipt modal
  const [receiptTarget, setReceiptTarget] = useState<{
    tx: Transaction;
    items: TransactionItem[];
  } | null>(null);

  // Edit modal
  const [editTarget, setEditTarget] = useState<{
    tx: Transaction;
    existingItems: TransactionItem[];
  } | null>(null);
  const [editDeliverer, setEditDeliverer] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editJustification, setEditJustification] = useState('');
  const [editLines, setEditLines] = useState<EditableGeneralLine[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState<Transaction | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return generalTransactions.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.transactionNumber.toLowerCase().includes(q) ||
        t.receiptNumber.toLowerCase().includes(q) ||
        t.beneficiaryName.toLowerCase().includes(q) ||
        t.beneficiaryMatricule.toLowerCase().includes(q) ||
        t.delivererName.toLowerCase().includes(q) ||
        t.location.toLowerCase().includes(q)
      );
    });
  }, [generalTransactions, search, statusFilter]);

  const pagedTx = paginate(filteredTx, page, 10);

  const generalLogs = useMemo(() => {
    const txIds = new Set(generalTransactions.map((t) => t.id));
    return auditLogs.filter(
      (log) => txIds.has(log.entityId) || log.details?.transactionType === 'general'
    );
  }, [generalTransactions, auditLogs]);

  const handleOpenDetail = async (tx: Transaction) => {
    try {
      const items = await getTransactionItems(uid, tx.id);
      setDetailTarget({ tx, items });
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Impossible de charger les détails.');
    }
  };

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
      setEditDeliverer(tx.delivererName);
      setEditLocation(tx.location);
      setEditDate(tx.handoverDate);
      setEditJustification('');
      setEditLines(
        items.map((i) => ({
          rowKey: i.id,
          id: i.id,
          designation: i.designation,
          reference: i.reference,
          quantity: i.quantity,
          observation: i.observation,
        }))
      );
      setEditTarget({ tx, existingItems: items });
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Impossible de charger la transaction.');
    }
  };

  const handleAddEditLine = () => {
    setEditLines((prev) => [
      ...prev,
      {
        rowKey: generateId('row'),
        designation: '',
        reference: '',
        quantity: 1,
        observation: '',
      },
    ]);
  };

  const handleUpdateEditLine = (
    rowKey: string,
    field: 'designation' | 'reference' | 'quantity' | 'observation',
    value: string | number
  ) => {
    setEditLines((prev) =>
      prev.map((l) => (l.rowKey === rowKey ? { ...l, [field]: value } : l))
    );
  };

  const handleRemoveEditLine = (rowKey: string) => {
    setEditLines((prev) => prev.filter((l) => l.rowKey !== rowKey));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (!editDeliverer.trim()) {
      onNotify('error', 'Le nom du remettant est obligatoire.');
      return;
    }
    if (editLines.length === 0) {
      onNotify('error', 'Articles requis', 'Conservez au moins un article dans la transaction.');
      return;
    }
    const invalid = editLines.find((l) => !l.designation.trim() || Number.isNaN(l.quantity) || l.quantity <= 0);
    if (invalid) {
      onNotify('error', 'Ligne invalide', 'Chaque article doit avoir une désignation et une quantité > 0.');
      return;
    }

    setSavingEdit(true);
    try {
      await updateGeneralTransactionAtomic({
        uid,
        actorEmail,
        transaction: editTarget.tx,
        delivererName: editDeliverer.trim(),
        location: editLocation.trim(),
        handoverDate: editDate,
        justification: editJustification.trim() || 'Modification depuis l’historique général',
        nextLines: editLines.map((l) => ({
          id: l.id,
          designation: l.designation.trim(),
          reference: l.reference.trim(),
          quantity: Number(l.quantity),
          observation: l.observation.trim(),
        })),
        existingItems: editTarget.existingItems,
      });
      setEditTarget(null);
      onNotify('success', 'Transaction générale modifiée', 'Les informations et articles ont été mis à jour.');
    } catch (err) {
      onNotify('error', 'Modification refusée', err instanceof Error ? err.message : 'Erreur Firestore.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 3) {
      onNotify('error', 'Motif requis', 'Indiquez le motif d’annulation (min. 3 caractères).');
      return;
    }
    setCancelling(true);
    try {
      await cancelGeneralTransactionAtomic({
        uid,
        actorEmail,
        transaction: cancelTarget,
        reason: cancelReason.trim(),
      });
      setCancelTarget(null);
      setCancelReason('');
      onNotify('success', 'Transaction générale annulée', 'La trace officielle a été conservée.');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Annulation impossible.');
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteTransactionAtomic({
        uid,
        actorEmail,
        transaction: deleteTarget,
      });
      setDeleteTarget(null);
      if (detailTarget?.tx.id === deleteTarget.id) {
        setDetailTarget(null);
      }
      onNotify('success', 'Transaction supprimée', 'La transaction générale a été supprimée définitivement.');
    } catch (err) {
      onNotify('error', 'Suppression impossible', err instanceof Error ? err.message : 'Erreur Firestore.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const itemsByTx: Record<string, TransactionItem[]> = {};
      await Promise.all(
        filteredTx.map(async (t) => {
          itemsByTx[t.id] = await getTransactionItems(uid, t.id);
        })
      );
      exportTransactionsToExcel('Transactions_generales', filteredTx, itemsByTx);
      onNotify('success', 'Export Excel généré');
    } catch (err) {
      onNotify('error', 'Erreur export', err instanceof Error ? err.message : 'Échec de l’exportation.');
    }
  };

  const detailLogs = useMemo(() => {
    if (!detailTarget) return [];
    return auditLogs.filter((l) => l.entityId === detailTarget.tx.id);
  }, [detailTarget, auditLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-[#0F1E36] cursor-pointer mb-1"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour au choix d’historique</span>
          </button>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Historique — Transaction générale
          </h1>
          <p className="text-sm text-slate-600">
            Consultez, modifiez, annulez, exportez ou imprimez l’ensemble des transactions générales enregistrées.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportExcel}
          disabled={filteredTx.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Exporter en Excel</span>
        </button>
      </div>

      {/* Filters & Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">
            Liste des transactions générales ({filteredTx.length})
          </h2>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | 'validated' | 'modified' | 'cancelled');
                setPage(1);
              }}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="all">Tous les statuts</option>
              <option value="validated">Validée</option>
              <option value="modified">Modifiée</option>
              <option value="cancelled">Annulée</option>
            </select>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Rechercher par N°, bénéficiaire, matricule..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        {filteredTx.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
            Aucune transaction générale trouvée.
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
                  <th className="py-2.5 px-3 font-semibold">Lieu</th>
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
                      <td className="py-2.5 px-3 text-slate-600">
                        {tx.location || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatNumberFR(tx.totalQuantity)}
                        <span className="block text-[11px] font-normal text-slate-500">
                          {tx.totalItemsCount} ligne{tx.totalItemsCount > 1 ? 's' : ''}
                        </span>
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
                            onClick={() => handleOpenDetail(tx)}
                            className="p-1.5 text-slate-600 hover:text-[#0F1E36] rounded cursor-pointer"
                            title="Consulter les détails"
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
                            title="Aperçu / Imprimer la décharge"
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
                            onClick={() => setDeleteTarget(tx)}
                            className="p-1.5 text-slate-600 hover:text-red-700 rounded cursor-pointer"
                            title="Supprimer définitivement"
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
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={pagedTx.currentPage === 1}
                className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
              >
                Précédent
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pagedTx.totalPages, p + 1))}
                disabled={pagedTx.currentPage === pagedTx.totalPages}
                className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Audit Logs */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="text-base font-bold text-slate-900">
          Journal de traçabilité (Transactions générales)
        </h2>
        {generalLogs.length === 0 ? (
          <p className="text-xs text-slate-500">Aucune trace enregistrée.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {generalLogs.slice(0, 20).map((log) => (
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

      {/* Detail Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Détails — {detailTarget.tx.transactionNumber} ({detailTarget.tx.receiptNumber})
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Transaction générale · Remise le {formatDateFR(detailTarget.tx.handoverDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
              {detailTarget.tx.status === 'cancelled' && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg font-medium">
                  Transaction annulée — Motif : {detailTarget.tx.cancellationReason}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                  <h4 className="font-bold text-slate-900 mb-2">Bénéficiaire</h4>
                  <p><span className="text-slate-500">Nom :</span> <strong>{detailTarget.tx.beneficiaryName}</strong></p>
                  <p><span className="text-slate-500">Matricule :</span> <span className="font-mono">{detailTarget.tx.beneficiaryMatricule}</span></p>
                  <p><span className="text-slate-500">Fonction :</span> {detailTarget.tx.beneficiaryRole || '—'}</p>
                  <p><span className="text-slate-500">Direction :</span> {detailTarget.tx.beneficiaryDirection || '—'}</p>
                  <p><span className="text-slate-500">Département :</span> {detailTarget.tx.beneficiaryDepartment || '—'}</p>
                </div>
                <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                  <h4 className="font-bold text-slate-900 mb-2">Remise & Suivi</h4>
                  <p><span className="text-slate-500">Remettant :</span> <strong>{detailTarget.tx.delivererName}</strong></p>
                  <p><span className="text-slate-500">Lieu :</span> {detailTarget.tx.location || '—'}</p>
                  <p><span className="text-slate-500">Date :</span> <span className="font-mono">{formatDateFR(detailTarget.tx.handoverDate)}</span></p>
                  <p>
                    <span className="text-slate-500">Statut :</span>{' '}
                    <span className={
                      detailTarget.tx.status === 'cancelled'
                        ? 'font-semibold text-red-700'
                        : detailTarget.tx.status === 'modified'
                        ? 'font-semibold text-amber-700'
                        : 'font-semibold text-emerald-700'
                    }>
                      {detailTarget.tx.status === 'cancelled'
                        ? 'Annulée'
                        : detailTarget.tx.status === 'modified'
                        ? 'Modifiée'
                        : 'Validée'}
                    </span>
                  </p>
                  <p><span className="text-slate-500">Total :</span> <strong className="font-mono">{detailTarget.items.length} ligne(s) · {formatNumberFR(detailTarget.tx.totalQuantity)} unité(s)</strong></p>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-900 mb-2">Articles remis</h4>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2 px-3 text-center w-10">N°</th>
                        <th className="py-2 px-3">Désignation</th>
                        <th className="py-2 px-3">Référence</th>
                        <th className="py-2 px-3 text-right">Quantité</th>
                        <th className="py-2 px-3">Observation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailTarget.items.map((item, idx) => (
                        <tr key={item.id} className="border-b border-slate-100">
                          <td className="py-2 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900">{item.designation}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{item.reference || '—'}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold">{formatNumberFR(item.quantity)}</td>
                          <td className="py-2 px-3 text-slate-600">{item.observation || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {detailLogs.length > 0 && (
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Historique des actions</h4>
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {detailLogs.map((log) => (
                      <div key={log.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-slate-800">{log.summary}</p>
                          {log.justification && (
                            <p className="text-slate-500">Motif : {log.justification}</p>
                          )}
                        </div>
                        <span className="font-mono text-slate-500">{formatDateTimeFR(log.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Fermer
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReceiptTarget(detailTarget);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F1E36] text-white text-xs font-semibold rounded-lg hover:bg-[#193054] cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Voir / Imprimer la décharge</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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

      {/* Edit Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Modifier la transaction générale {editTarget.tx.transactionNumber}
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Remettant <span className="text-red-600">*</span>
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
                    Date de remise <span className="text-red-600">*</span>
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

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Articles ({editLines.length})
                  </label>
                  <button
                    type="button"
                    onClick={handleAddEditLine}
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Ajouter une ligne</span>
                  </button>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2 px-2">Désignation *</th>
                        <th className="py-2 px-2 w-32">Référence</th>
                        <th className="py-2 px-2 w-24">Quantité *</th>
                        <th className="py-2 px-2">Observation</th>
                        <th className="py-2 px-2 w-12"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {editLines.map((line) => (
                        <tr key={line.rowKey} className="border-b border-slate-100">
                          <td className="p-2">
                            <input
                              type="text"
                              required
                              value={line.designation}
                              onChange={(e) => handleUpdateEditLine(line.rowKey, 'designation', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={line.reference}
                              onChange={(e) => handleUpdateEditLine(line.rowKey, 'reference', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={1}
                              step="any"
                              required
                              value={line.quantity || ''}
                              onChange={(e) =>
                                handleUpdateEditLine(line.rowKey, 'quantity', Number(e.target.value) || 0)
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded text-xs font-mono"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={line.observation}
                              onChange={(e) => handleUpdateEditLine(line.rowKey, 'observation', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveEditLine(line.rowKey)}
                              disabled={editLines.length <= 1}
                              className="p-1 text-red-600 hover:bg-red-50 rounded disabled:opacity-30 cursor-pointer"
                              title="Supprimer la ligne"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Motif / justification de la modification
                </label>
                <input
                  type="text"
                  value={editJustification}
                  onChange={(e) => setEditJustification(e.target.value)}
                  placeholder="Ex. : Correction de désignation ou de quantité"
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
                  {savingEdit ? 'Enregistrement...' : 'Enregistrer les modifications'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Modal */}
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
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              L’annulation conservera une trace officielle dans l’historique des transactions générales.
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

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-red-800">
                Supprimer la transaction {deleteTarget.transactionNumber}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Voulez-vous vraiment supprimer définitivement cette transaction générale ({deleteTarget.receiptNumber}) ? Cette action est irréversible.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                {deleting ? 'Suppression...' : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
