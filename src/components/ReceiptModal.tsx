import React, { useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { AppSettings, OperationField, Transaction, TransactionItem } from '../types/models';
import { generateReceiptPDF } from '../services/pdfService';
import { DEFAULT_COMPANY_LOGO, DEFAULT_COMPANY_NAME, formatDateFR } from '../utils/format';

interface ReceiptModalProps {
  transaction: Transaction;
  items: TransactionItem[];
  settings: AppSettings;
  onClose: () => void;
  onError: (msg: string) => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  transaction,
  items,
  settings,
  onClose,
  onError,
}) => {
  const [downloading, setDownloading] = useState(false);

  const fields: OperationField[] =
    transaction.customFieldsSnapshot && transaction.customFieldsSnapshot.length > 0
      ? [...transaction.customFieldsSnapshot].sort((a, b) => a.order - b.order)
      : [
          { id: 'designation', name: 'Désignation', type: 'text', required: true, order: 0, role: 'designation' },
          { id: 'reference', name: 'Référence', type: 'text', required: false, order: 1, role: 'reference' },
          { id: 'quantity', name: 'Quantité', type: 'number', required: true, order: 2, role: 'quantity' },
          { id: 'observation', name: 'Observation', type: 'text', required: false, order: 3, role: 'observation' },
        ];

  const activeItems = items.filter((i) => i.quantity > 0);

  const handleDownloadPDF = async () => {
    setDownloading(true);
    try {
      await generateReceiptPDF({
        transaction,
        items,
        settings,
        mode: 'download',
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la génération du PDF.');
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Actions Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Décharge N° {transaction.receiptNumber}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Transaction {transaction.transactionNumber} · Remise le {formatDateFR(transaction.handoverDate)}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={downloading}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F1E36] text-white text-xs font-medium rounded-lg hover:bg-[#193054] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Génération...' : 'Télécharger la décharge en PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimer la décharge</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-200/70 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Fermer</span>
            </button>
          </div>
        </div>

        {/* Printable A4 Preview Document */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100">
          <div
            id="printable-receipt-area"
            className="bg-white border border-slate-200 mx-auto max-w-[210mm] p-8 sm:p-10 text-slate-900"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-6 pb-5 border-b border-slate-200">
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={settings.logoUrl || DEFAULT_COMPANY_LOGO}
                  alt={
                    settings.companyName && settings.companyName !== 'Ma Société'
                      ? settings.companyName
                      : DEFAULT_COMPANY_NAME
                  }
                  referrerPolicy="no-referrer"
                  className="h-24 w-auto max-w-[140px] object-contain shrink-0"
                />
                <div className="text-center">
                  <h3 className="text-sm sm:text-base font-bold text-[#0F1E36] leading-snug text-center">
                    {(() => {
                      const rawName =
                        settings.companyName && settings.companyName !== 'Ma Société'
                          ? settings.companyName
                          : DEFAULT_COMPANY_NAME;
                      const match = /^(.*?)\s+(Fès\s*-\s*Meknès\s+SA)$/i.exec(rawName);
                      if (match) {
                        return (
                          <>
                            <span className="block">{match[1]}</span>
                            <span className="block whitespace-nowrap">{match[2]}</span>
                          </>
                        );
                      }
                      return rawName;
                    })()}
                  </h3>
                  {(transaction.beneficiaryDirection || settings.direction) && (
                    <p className="text-sm font-bold text-[#0F1E36] mt-1">
                      {transaction.beneficiaryDirection || settings.direction}
                    </p>
                  )}
                  {settings.address && (
                    <p className="text-xs text-slate-500 mt-0.5">{settings.address}</p>
                  )}
                </div>
              </div>
              <div className="text-right text-xs shrink-0">
                <p className="font-bold text-[#0F1E36] font-mono">
                  N° Décharge : {transaction.receiptNumber}
                </p>
                <p className="text-slate-600 mt-1 font-mono">
                  {transaction.transactionType === 'general'
                    ? 'Type : Transaction générale'
                    : `Réf. Opération : ${transaction.operationCode}`}
                </p>
                <p className="text-slate-600 mt-1">
                  Date : {formatDateFR(transaction.handoverDate)}
                </p>
              </div>
            </div>

            {/* Title */}
            <div className="my-5 py-3 px-4 bg-slate-100 border border-slate-300 text-center">
              <h4 className="text-sm font-bold tracking-wide text-[#0F1E36]">
                {transaction.transactionType === 'general'
                  ? 'DÉCHARGE DE REMISE – TRANSACTION GÉNÉRALE'
                  : `DÉCHARGE DE REMISE – OPÉRATION DE ${transaction.operationTitle.toUpperCase()}`}
              </h4>
            </div>

            {transaction.status === 'cancelled' && (
              <div className="mb-5 p-3 bg-red-50 border border-red-300 text-red-800 text-xs font-semibold text-center">
                TRANSACTION ANNULÉE — Motif : {transaction.cancellationReason}
              </div>
            )}

            {/* Info Boxes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
              <div className="border border-slate-300">
                <div className="bg-[#0F1E36] text-white text-xs font-bold px-3 py-1.5">
                  INFORMATIONS DU BÉNÉFICIAIRE
                </div>
                <div className="p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Nom et prénom :</span>
                    <span className="font-medium text-right">{transaction.beneficiaryName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Matricule :</span>
                    <span className="font-mono text-right">{transaction.beneficiaryMatricule}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Fonction :</span>
                    <span className="text-right">{transaction.beneficiaryRole || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Direction :</span>
                    <span className="text-right">{transaction.beneficiaryDirection || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Département :</span>
                    <span className="text-right">{transaction.beneficiaryDepartment || '—'}</span>
                  </div>
                </div>
              </div>

              <div className="border border-slate-300">
                <div className="bg-[#0F1E36] text-white text-xs font-bold px-3 py-1.5">
                  INFORMATIONS DE LA TRANSACTION
                </div>
                <div className="p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">N° Décharge :</span>
                    <span className="font-mono font-semibold text-right">{transaction.receiptNumber}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">N° Transaction :</span>
                    <span className="font-mono text-right">{transaction.transactionNumber}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Date de remise :</span>
                    <span className="font-mono text-right">{formatDateFR(transaction.handoverDate)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">
                      {transaction.transactionType === 'general' ? 'Type :' : 'Réf. Opération :'}
                    </span>
                    <span className="font-mono text-right">
                      {transaction.transactionType === 'general'
                        ? 'Transaction générale'
                        : transaction.operationCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-600">Remettant :</span>
                    <span className="text-right">{transaction.delivererName}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Articles Table */}
            <div className="mb-6 overflow-x-auto">
              <table className="w-full border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-[#0F1E36] text-white">
                    <th className="border border-slate-300 px-2.5 py-2 text-center w-10">N°</th>
                    {fields.map((f) => (
                      <th key={f.id} className="border border-slate-300 px-2.5 py-2 text-left">
                        {f.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeItems.map((item, idx) => (
                    <tr key={item.id} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                      <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">
                        {idx + 1}
                      </td>
                      {fields.map((f) => {
                        let cellVal: string = '—';
                        if (f.role === 'quantity') cellVal = String(item.quantity);
                        else if (f.role === 'designation') cellVal = item.designation;
                        else if (f.role === 'reference') cellVal = item.reference || '—';
                        else if (f.role === 'observation') cellVal = item.observation || '—';
                        else {
                          const raw = item.values?.[f.id];
                          if (raw !== undefined && raw !== null && raw !== '') {
                            cellVal = f.type === 'date' ? formatDateFR(String(raw)) : String(raw);
                          }
                        }
                        return (
                          <td
                            key={f.id}
                            className={`border border-slate-300 px-2.5 py-2 ${
                              f.role === 'quantity' || f.type === 'number'
                                ? 'font-mono tabular-nums font-semibold'
                                : ''
                            }`}
                          >
                            {cellVal}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Recognition text */}
            <div className="bg-slate-50 border border-slate-200 p-4 text-xs text-slate-800 leading-relaxed mb-5">
              <p>
                Je soussigné(e), désigné(e) ci-dessus, reconnais avoir reçu les articles mentionnés dans le présent document, en quantités et en état conformes aux indications figurant dans le tableau ci-dessus.
              </p>
              <p className="mt-2 font-medium">
                La présente décharge est établie pour servir et valoir ce que de droit.
              </p>
            </div>

            {/* Place and Date */}
            <p className="text-right text-xs italic text-slate-700 mb-4">
              Fait à {transaction.location || settings.city || '—'}, le {formatDateFR(transaction.handoverDate)}
            </p>

            {/* Signatures */}
            <div className="grid grid-cols-2 gap-6">
              <div className="border border-slate-400 h-28 flex flex-col">
                <div className="bg-slate-100 border-b border-slate-300 py-1.5 text-center text-xs font-bold text-[#0F1E36]">
                  Le bénéficiaire
                </div>
                <div className="p-2.5 text-xs flex-1 flex flex-col justify-between">
                  <p>
                    <span className="text-slate-500">Nom et prénom :</span>{' '}
                    <span className="font-medium">{transaction.beneficiaryName}</span>
                  </p>
                  <p className="text-slate-400 text-[11px]">Signature :</p>
                </div>
              </div>
              <div className="border border-slate-400 h-28 flex flex-col">
                <div className="bg-slate-100 border-b border-slate-300 py-1.5 text-center text-xs font-bold text-[#0F1E36]">
                  Le remettant
                </div>
                <div className="p-2.5 text-xs flex-1 flex flex-col justify-between">
                  <p>
                    <span className="text-slate-500">Nom et prénom :</span>{' '}
                    <span className="font-medium">{transaction.delivererName}</span>
                  </p>
                  <p className="text-slate-400 text-[11px]">Signature :</p>
                </div>
              </div>
            </div>

            {settings.receiptFooterInfo && (
              <div className="mt-6 pt-3 border-t border-slate-200 text-[11px] text-slate-500 text-center">
                {settings.receiptFooterInfo}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
