import * as XLSX from 'xlsx';
import {
  Beneficiary,
  BeneficiaryCustomField,
  ImportedArticleRow,
  OperationField,
  Transaction,
  TransactionItem,
} from '../types/models';
import { clampStr, formatDateFR, generateId, parseDateToISO } from '../utils/format';

function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function downloadOperationTemplate(fields: OperationField[], operationTitle?: string): void {
  const sorted = [...fields].sort((a, b) => a.order - b.order);
  const headers = sorted.map((f) => f.name);
  const exampleRow = sorted.map((f) => {
    if (f.role === 'quantity' || f.type === 'number') return 10;
    if (f.type === 'date') return formatDateFR(new Date());
    if (f.type === 'select' && f.options && f.options.length > 0) return f.options[0];
    if (f.role === 'designation') return 'Attestation d’assurance MCMA';
    if (f.role === 'reference') return 'MCMA-2027-001';
    if (f.role === 'observation') return 'Lot initial';
    return 'Exemple';
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, exampleRow]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(20, h.length + 6) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Articles');
  const safeTitle = (operationTitle || 'modele_articles')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 35);
  XLSX.writeFile(wb, `Modele_${safeTitle}.xlsx`);
}

export async function parseOperationExcel(
  file: File,
  fields: OperationField[]
): Promise<{
  rows: ImportedArticleRow[];
  missingColumns: string[];
  emptyRowsSkipped: number;
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Le fichier Excel ne contient aucune feuille de calcul.');
  }
  const sheet = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (rawRows.length === 0) {
    throw new Error('Le fichier Excel est vide.');
  }

  const headerRow = (rawRows[0] as unknown[]).map((c) => String(c ?? '').trim());
  const normalizedExcelHeaders = headerRow.map(normalizeHeader);

  const sortedFields = [...fields].sort((a, b) => a.order - b.order);
  const fieldColIndex: Record<string, number> = {};
  const missingColumns: string[] = [];

  sortedFields.forEach((f) => {
    const idx = normalizedExcelHeaders.findIndex((h) => h === normalizeHeader(f.name));
    if (idx === -1) {
      missingColumns.push(f.name);
    } else {
      fieldColIndex[f.id] = idx;
    }
  });

  if (missingColumns.length > 0) {
    return { rows: [], missingColumns, emptyRowsSkipped: 0 };
  }

  const designationField =
    sortedFields.find((f) => f.role === 'designation') ||
    sortedFields.find((f) => f.type === 'text') ||
    sortedFields[0];
  const referenceField = sortedFields.find((f) => f.role === 'reference');
  const quantityField =
    sortedFields.find((f) => f.role === 'quantity') ||
    sortedFields.find((f) => f.type === 'number');
  const observationField = sortedFields.find((f) => f.role === 'observation');

  let emptyRowsSkipped = 0;
  const parsed: ImportedArticleRow[] = [];
  const seenKeys = new Map<string, number>();

  for (let r = 1; r < rawRows.length; r++) {
    const rowArr = rawRows[r] as unknown[];
    const hasAnyValue = rowArr.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) {
      emptyRowsSkipped += 1;
      continue;
    }

    const errors: string[] = [];
    const values: Record<string, string | number> = {};

    sortedFields.forEach((f) => {
      const colIdx = fieldColIndex[f.id];
      const rawCell = colIdx !== undefined ? rowArr[colIdx] : '';

      if (f.type === 'number') {
        const strVal = String(rawCell ?? '').replace(',', '.').trim();
        if (strVal === '') {
          if (f.required) errors.push(`"${f.name}" est obligatoire`);
          values[f.id] = 0;
        } else {
          const num = Number(strVal);
          if (Number.isNaN(num)) {
            errors.push(`"${f.name}" doit être un nombre valide`);
            values[f.id] = 0;
          } else {
            values[f.id] = num;
          }
        }
      } else if (f.type === 'date') {
        const iso = parseDateToISO(rawCell);
        if (f.required && !iso) {
          errors.push(`"${f.name}" est obligatoire`);
        }
        values[f.id] = iso;
      } else if (f.type === 'select') {
        const txt = String(rawCell ?? '').trim();
        if (f.required && !txt) {
          errors.push(`"${f.name}" est obligatoire`);
        } else if (txt && f.options && f.options.length > 0 && !f.options.includes(txt)) {
          errors.push(`"${f.name}" : valeur "${txt}" non autorisée`);
        }
        values[f.id] = clampStr(txt, 300);
      } else {
        const txt = String(rawCell ?? '').trim();
        if (f.required && !txt) {
          errors.push(`"${f.name}" est obligatoire`);
        }
        values[f.id] = clampStr(txt, 500);
      }
    });

    const designation = clampStr(
      designationField ? values[designationField.id] : `Article ${r}`,
      300
    );
    if (!designation) {
      errors.push('La désignation de l’article ne peut pas être vide');
    }

    const reference = clampStr(referenceField ? values[referenceField.id] : '', 150);
    const observation = clampStr(observationField ? values[observationField.id] : '', 1000);
    const initialQty = quantityField ? Number(values[quantityField.id]) : 1;

    if (Number.isNaN(initialQty) || initialQty <= 0) {
      errors.push('La quantité doit être strictement supérieure à 0');
    }

    const dupKey = `${designation.toLowerCase()}||${reference.toLowerCase()}`;
    const prevCount = seenKeys.get(dupKey) || 0;
    seenKeys.set(dupKey, prevCount + 1);

    parsed.push({
      tempId: generateId('row'),
      rowNumber: r + 1,
      designation,
      reference,
      observation,
      initialQty: Number.isNaN(initialQty) ? 0 : initialQty,
      values,
      errors,
      isDuplicate: prevCount > 0,
    });
  }

  // Also mark first occurrence as duplicate if count > 1
  parsed.forEach((row) => {
    const dupKey = `${row.designation.toLowerCase()}||${row.reference.toLowerCase()}`;
    if ((seenKeys.get(dupKey) || 0) > 1) {
      row.isDuplicate = true;
    }
  });

  return { rows: parsed, missingColumns: [], emptyRowsSkipped };
}

export function exportTransactionsToExcel(
  operationTitle: string,
  transactions: Transaction[],
  itemsByTx: Record<string, TransactionItem[]>
): void {
  const rows = transactions.map((tx) => {
    const items = itemsByTx[tx.id] || [];
    const itemsSummary = items
      .map((i) => `${i.designation}${i.reference ? ` [${i.reference}]` : ''} (x${i.quantity})`)
      .join(' ; ');

    return {
      'N° Transaction': tx.transactionNumber,
      'N° Décharge': tx.receiptNumber,
      'Date de remise': formatDateFR(tx.handoverDate),
      'Bénéficiaire': tx.beneficiaryName,
      'Matricule': tx.beneficiaryMatricule,
      'Fonction': tx.beneficiaryRole,
      'Direction': tx.beneficiaryDirection,
      'Département': tx.beneficiaryDepartment,
      'Remettant': tx.delivererName,
      'Nombre articles': tx.totalItemsCount,
      'Quantité totale': tx.totalQuantity,
      'Statut':
        tx.status === 'cancelled'
          ? 'Annulée'
          : tx.status === 'modified'
          ? 'Modifiée'
          : 'Validée',
      'Détail articles remis': itemsSummary,
      'Motif annulation': tx.cancellationReason || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
  const safeName = operationTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 35);
  XLSX.writeFile(wb, `Transactions_${safeName}.xlsx`);
}

export function downloadBeneficiaryTemplate(customFields: BeneficiaryCustomField[]): void {
  const headers = [
    'Nom et prénom',
    'Matricule',
    'Fonction',
    'Direction',
    'Département',
    'Service',
    'Téléphone',
    ...customFields.map((f) => f.name),
  ];
  const sample = [
    'Karim El Mansouri',
    'MAT-1042',
    'Responsable Parc',
    'Direction Logistique',
    'Exploitation',
    'Parc Auto',
    '0600000000',
    ...customFields.map(() => 'Exemple'),
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, sample]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(18, h.length + 5) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bénéficiaires');
  XLSX.writeFile(wb, 'Modele_Beneficiaires.xlsx');
}

export interface ParsedBeneficiaryImport {
  fullName: string;
  matricule: string;
  role: string;
  direction: string;
  department: string;
  service: string;
  phone: string;
  customValues: Record<string, string | number>;
  existingMatch?: Beneficiary;
  errors: string[];
  rowNumber: number;
}

export async function parseBeneficiaryExcel(
  file: File,
  customFields: BeneficiaryCustomField[],
  existingBeneficiaries: Beneficiary[]
): Promise<{
  rows: ParsedBeneficiaryImport[];
  missingColumns: string[];
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new Error('Fichier Excel vide.');

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (rawRows.length === 0) throw new Error('Le fichier Excel ne contient aucune ligne.');

  const headers = (rawRows[0] as unknown[]).map((c) => String(c ?? '').trim());
  const normHeaders = headers.map(normalizeHeader);

  const findCol = (aliases: string[]): number =>
    normHeaders.findIndex((h) => aliases.some((a) => h === normalizeHeader(a)));

  const colFullName = findCol(['Nom et prénom', 'Nom et prenom', 'Nom complet', 'Nom']);
  const colMatricule = findCol(['Matricule', 'Code']);
  const colRole = findCol(['Fonction', 'Poste']);
  const colDirection = findCol(['Direction']);
  const colDept = findCol(['Département', 'Departement']);
  const colService = findCol(['Service']);
  const colPhone = findCol(['Téléphone', 'Telephone', 'Tel']);

  const missingColumns: string[] = [];
  if (colFullName === -1) missingColumns.push('Nom et prénom');
  if (colMatricule === -1) missingColumns.push('Matricule');
  if (missingColumns.length > 0) {
    return { rows: [], missingColumns };
  }

  const byMatricule = new Map<string, Beneficiary>();
  existingBeneficiaries.forEach((b) => {
    byMatricule.set(b.matricule.trim().toUpperCase(), b);
  });

  const seenInFile = new Set<string>();
  const rows: ParsedBeneficiaryImport[] = [];

  for (let r = 1; r < rawRows.length; r++) {
    const arr = rawRows[r] as unknown[];
    if (!arr.some((c) => String(c ?? '').trim() !== '')) continue;

    const fullName = clampStr(arr[colFullName], 150);
    const matricule = clampStr(arr[colMatricule], 60);
    const errors: string[] = [];
    if (!fullName) errors.push('Nom et prénom manquant');
    if (!matricule) errors.push('Matricule manquant');

    const matKey = matricule.toUpperCase();
    if (matKey && seenInFile.has(matKey)) {
      errors.push('Matricule en double dans le fichier');
    }
    if (matKey) seenInFile.add(matKey);

    const customValues: Record<string, string | number> = {};
    customFields.forEach((cf) => {
      const idx = findCol([cf.name]);
      if (idx !== -1) {
        const val = String(arr[idx] ?? '').trim();
        customValues[cf.id] = cf.type === 'number' && val !== '' && !Number.isNaN(Number(val)) ? Number(val) : clampStr(val, 250);
      }
    });

    rows.push({
      rowNumber: r + 1,
      fullName,
      matricule,
      role: colRole !== -1 ? clampStr(arr[colRole], 120) : '',
      direction: colDirection !== -1 ? clampStr(arr[colDirection], 120) : '',
      department: colDept !== -1 ? clampStr(arr[colDept], 120) : '',
      service: colService !== -1 ? clampStr(arr[colService], 120) : '',
      phone: colPhone !== -1 ? clampStr(arr[colPhone], 40) : '',
      customValues,
      existingMatch: matKey ? byMatricule.get(matKey) : undefined,
      errors,
    });
  }

  return { rows, missingColumns: [] };
}

export function exportBeneficiariesToExcel(
  beneficiaries: Beneficiary[],
  customFields: BeneficiaryCustomField[]
): void {
  const rows = beneficiaries.map((b) => {
    const row: Record<string, string | number> = {
      'Nom et prénom': b.fullName,
      'Matricule': b.matricule,
      'Fonction': b.role,
      'Direction': b.direction,
      'Département': b.department,
      'Service': b.service,
      'Téléphone': b.phone,
    };
    customFields.forEach((cf) => {
      row[cf.name] = b.customValues?.[cf.id] ?? '';
    });
    return row;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bénéficiaires');
  XLSX.writeFile(wb, 'Liste_Beneficiaires.xlsx');
}
