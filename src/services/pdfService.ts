import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AppSettings, OperationField, Transaction, TransactionItem } from '../types/models';
import { DEFAULT_COMPANY_LOGO, DEFAULT_COMPANY_NAME, formatDateFR } from '../utils/format';

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateReceiptPDF(params: {
  transaction: Transaction;
  items: TransactionItem[];
  settings: AppSettings;
  mode: 'download' | 'blobUrl';
}): Promise<string | void> {
  const { transaction, items, settings, mode } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const isCompact = settings.receiptTemplate === 'compact';

  let headerY = 14;
  const logoData = await loadImageAsDataUrl(settings.logoUrl || DEFAULT_COMPANY_LOGO);
  const effectiveCompanyName =
    settings.companyName && settings.companyName !== 'Ma Société'
      ? settings.companyName
      : DEFAULT_COMPANY_NAME;
  let textStartX = margin;
  let logoBottomY = headerY + 20;

  if (logoData) {
    try {
      const props = doc.getImageProperties(logoData);
      const maxW = 34;
      const maxH = 24;
      const ratio = Math.min(maxW / (props.width || maxW), maxH / (props.height || maxH));
      const drawW = (props.width || maxW) * ratio;
      const drawH = (props.height || maxH) * ratio;
      doc.addImage(logoData, 'PNG', margin, headerY, drawW, drawH, undefined, 'FAST');
      textStartX = margin + drawW + 4;
      logoBottomY = headerY + drawH;
    } catch {
      textStartX = margin;
    }
  }

  const rightMetaX = pageWidth - margin;
  const centerBlockWidth = Math.max(55, rightMetaX - 52 - textStartX);
  const textCenterX = textStartX + centerBlockWidth / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 30, 54);
  const nameMatch = /^(.*?)\s+(Fès\s*-\s*Meknès\s+SA)$/i.exec(effectiveCompanyName);
  const nameLines = nameMatch
    ? [nameMatch[1], nameMatch[2]]
    : doc.splitTextToSize(effectiveCompanyName, centerBlockWidth);
  doc.text(nameLines, textCenterX, headerY + 7, { align: 'center' });

  const directionLine = transaction.beneficiaryDirection || settings.direction || '';
  let nextLineY = headerY + 7 + nameLines.length * 4.5 + 1;
  if (directionLine) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 30, 54);
    doc.text(directionLine, textCenterX, nextLineY, { align: 'center' });
    nextLineY += 5;
  }
  if (settings.address) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(settings.address, textCenterX, nextLineY, { align: 'center' });
  }

  // Right side receipt meta
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 30, 54);
  doc.text(`N° Décharge : ${transaction.receiptNumber}`, rightMetaX, headerY + 6, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const isGeneral = transaction.transactionType === 'general';
  doc.text(
    isGeneral ? 'Type : Transaction générale' : `Réf. Opération : ${transaction.operationCode}`,
    rightMetaX,
    headerY + 11,
    {
      align: 'right',
    }
  );
  doc.text(`Date de remise : ${formatDateFR(transaction.handoverDate)}`, rightMetaX, headerY + 15.5, {
    align: 'right',
  });

  headerY = Math.max(logoBottomY + 4, nextLineY + 6);

  // Title box
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, headerY, contentWidth, 12, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  const fullTitle = isGeneral
    ? 'DÉCHARGE DE REMISE – TRANSACTION GÉNÉRALE'
    : `DÉCHARGE DE REMISE – OPÉRATION DE ${transaction.operationTitle.toUpperCase()}`;
  const splitTitle = doc.splitTextToSize(fullTitle, contentWidth - 8);
  doc.text(splitTitle, pageWidth / 2, headerY + (splitTitle.length > 1 ? 5 : 7.5), {
    align: 'center',
  });

  let curY = headerY + (splitTitle.length > 1 ? 16 : 17);

  if (transaction.status === 'cancelled') {
    doc.setFillColor(254, 226, 226);
    doc.setDrawColor(220, 38, 38);
    doc.rect(margin, curY, contentWidth, 8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(185, 28, 28);
    doc.text(
      `TRANSACTION ANNULÉE — Motif : ${transaction.cancellationReason || 'Non précisé'}`,
      pageWidth / 2,
      curY + 5.3,
      { align: 'center' }
    );
    curY += 12;
  }

  // Two-column info cards: Bénéficiaire & Transaction
  const colW = (contentWidth - 6) / 2;
  const boxH = isCompact ? 31 : 36;

  // Left Box: Bénéficiaire
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.rect(margin, curY, colW, boxH, 'D');
  doc.setFillColor(15, 30, 54);
  doc.rect(margin, curY, colW, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('INFORMATIONS DU BÉNÉFICIAIRE', margin + 3, curY + 4.5);

  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  const benLines = [
    ['Nom et prénom :', transaction.beneficiaryName],
    ['Matricule :', transaction.beneficiaryMatricule],
    ['Fonction :', transaction.beneficiaryRole || '—'],
    ['Direction :', transaction.beneficiaryDirection || '—'],
    ['Département :', transaction.beneficiaryDepartment || '—'],
  ];
  let lineY = curY + 11.5;
  benLines.forEach(([lbl, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(lbl, margin + 3, lineY);
    doc.setFont('helvetica', 'normal');
    doc.text(String(val).slice(0, 34), margin + 31, lineY);
    lineY += isCompact ? 4.4 : 5.1;
  });

  // Right Box: Transaction
  const rightX = margin + colW + 6;
  doc.setDrawColor(203, 213, 225);
  doc.rect(rightX, curY, colW, boxH, 'D');
  doc.setFillColor(15, 30, 54);
  doc.rect(rightX, curY, colW, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('INFORMATIONS DE LA TRANSACTION', rightX + 3, curY + 4.5);

  doc.setTextColor(15, 23, 42);
  const txLines = [
    ['N° Décharge :', transaction.receiptNumber],
    ['N° Transaction :', transaction.transactionNumber],
    ['Date de remise :', formatDateFR(transaction.handoverDate)],
    [
      isGeneral ? 'Type :' : 'Réf. Opération :',
      isGeneral ? 'Transaction générale' : transaction.operationCode,
    ],
    ['Remettant :', transaction.delivererName],
  ];
  lineY = curY + 11.5;
  txLines.forEach(([lbl, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(lbl, rightX + 3, lineY);
    doc.setFont('helvetica', 'normal');
    doc.text(String(val).slice(0, 34), rightX + 31, lineY);
    lineY += isCompact ? 4.4 : 5.1;
  });

  curY += boxH + 7;

  // Dynamic articles table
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
  const tableHead = [['N°', ...fields.map((f) => f.name)]];
  const tableBody = activeItems.map((item, idx) => {
    const rowCells = fields.map((f) => {
      if (f.role === 'quantity') return String(item.quantity);
      if (f.role === 'designation') return item.designation;
      if (f.role === 'reference') return item.reference || '—';
      if (f.role === 'observation') return item.observation || '—';
      const val = item.values?.[f.id];
      if (val === undefined || val === null || val === '') return '—';
      if (f.type === 'date') return formatDateFR(String(val));
      return String(val);
    });
    return [String(idx + 1), ...rowCells];
  });

  autoTable(doc, {
    startY: curY,
    head: tableHead,
    body: tableBody,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: [15, 30, 54],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'left',
    },
    bodyStyles: {
      fontSize: isCompact ? 8 : 8.5,
      textColor: [15, 23, 42],
      cellPadding: isCompact ? 2.2 : 3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 11 },
    },
  });

  const finalTableY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || curY + 25;
  let afterTableY = finalTableY + 8;

  // Ensure enough space for acknowledgment + signatures (~70mm)
  if (afterTableY + 68 > pageHeight - 15) {
    doc.addPage();
    afterTableY = 20;
  }

  // Recognition text
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  const ackText1 =
    'Je soussigné(e), désigné(e) ci-dessus, reconnais avoir reçu les articles mentionnés dans le présent document, en quantités et en état conformes aux indications figurant dans le tableau ci-dessus.';
  const ackText2 = 'La présente décharge est établie pour servir et valoir ce que de droit.';
  const wrappedAck = doc.splitTextToSize(ackText1, contentWidth - 8);
  const ackHeight = wrappedAck.length * 4.5 + 12;

  doc.rect(margin, afterTableY, contentWidth, ackHeight, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(wrappedAck, margin + 4, afterTableY + 6);
  doc.text(ackText2, margin + 4, afterTableY + 6 + wrappedAck.length * 4.5 + 2);

  let sigY = afterTableY + ackHeight + 7;

  // Place and date
  const city = transaction.location || settings.city || 'Fait';
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(`Fait à ${city}, le ${formatDateFR(transaction.handoverDate)}`, pageWidth - margin, sigY, {
    align: 'right',
  });

  sigY += 6;

  // Signature table
  const sigW = (contentWidth - 8) / 2;
  const sigH = 34;

  // Left signature: Le bénéficiaire
  doc.setDrawColor(148, 163, 184);
  doc.rect(margin, sigY, sigW, sigH);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, sigY, sigW, 7, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 30, 54);
  doc.text('Le bénéficiaire', margin + sigW / 2, sigY + 4.8, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Nom et prénom : ${transaction.beneficiaryName}`, margin + 3, sigY + 13);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Signature (précédée de la mention "Lu et approuvé") :', margin + 3, sigY + 19);

  // Right signature: Le remettant
  const sigRightX = margin + sigW + 8;
  doc.setDrawColor(148, 163, 184);
  doc.rect(sigRightX, sigY, sigW, sigH);
  doc.setFillColor(241, 245, 249);
  doc.rect(sigRightX, sigY, sigW, 7, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 30, 54);
  doc.text('Le remettant', sigRightX + sigW / 2, sigY + 4.8, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Nom et prénom : ${transaction.delivererName}`, sigRightX + 3, sigY + 13);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Signature et cachet :', sigRightX + 3, sigY + 19);

  // Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    if (settings.receiptFooterInfo) {
      doc.text(settings.receiptFooterInfo.slice(0, 110), margin, pageHeight - 8);
    }
    doc.text(`Page ${p} / ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  if (mode === 'blobUrl') {
    const blob = doc.output('blob');
    return URL.createObjectURL(blob);
  }

  const safeReceipt = transaction.receiptNumber.replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`Decharge_${safeReceipt}.pdf`);
}
