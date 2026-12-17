import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { createOperationWithItems } from '../services/firestoreService';
import { downloadOperationTemplate, parseOperationExcel } from '../services/excelService';
import { FieldType, ImportedArticleRow, OperationField } from '../types/models';
import { formatNumberFR, generateId, paginate, todayISO } from '../utils/format';

interface OperationsPageProps {
  uid: string;
  actorEmail: string;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
}

function createDefaultFields(): OperationField[] {
  return [
    {
      id: 'fld_designation',
      name: "Désignation de l'article",
      type: 'text',
      required: true,
      order: 0,
      role: 'designation',
    },
    {
      id: 'fld_reference',
      name: 'Référence',
      type: 'text',
      required: false,
      order: 1,
      role: 'reference',
    },
    {
      id: 'fld_quantity',
      name: 'Quantité',
      type: 'number',
      required: true,
      order: 2,
      role: 'quantity',
    },
    {
      id: 'fld_observation',
      name: 'Observation',
      type: 'text',
      required: false,
      order: 3,
      role: 'observation',
    },
  ];
}

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texte',
  number: 'Nombre',
  date: 'Date',
  select: 'Liste déroulante',
};

export const OperationsPage: React.FC<OperationsPageProps> = ({
  uid,
  actorEmail,
  onNotify,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(todayISO());
  const [expectedEndDate, setExpectedEndDate] = useState('');
  const [observations, setObservations] = useState('');

  const [fields, setFields] = useState<OperationField[]>(createDefaultFields);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Field Editor Modal / Form
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [showFieldForm, setShowFieldForm] = useState(false);
  const [fieldName, setFieldName] = useState('');
  const [fieldType, setFieldType] = useState<FieldType>('text');
  const [fieldRequired, setFieldRequired] = useState(false);
  const [fieldOptionsText, setFieldOptionsText] = useState('');

  // Excel Import State
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importedRows, setImportedRows] = useState<ImportedArticleRow[]>([]);
  const [importConfirmed, setImportConfirmed] = useState(false);
  const [emptyRowsSkipped, setEmptyRowsSkipped] = useState(0);
  const [importPage, setImportPage] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const sortedFields = useMemo(
    () => [...fields].sort((a, b) => a.order - b.order),
    [fields]
  );

  const openAddField = () => {
    setEditingFieldId(null);
    setFieldName('');
    setFieldType('text');
    setFieldRequired(false);
    setFieldOptionsText('');
    setShowFieldForm(true);
  };

  const openEditField = (f: OperationField) => {
    setEditingFieldId(f.id);
    setFieldName(f.name);
    setFieldType(f.type);
    setFieldRequired(f.required);
    setFieldOptionsText((f.options || []).join(', '));
    setShowFieldForm(true);
  };

  const handleSaveField = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fieldName.trim();
    if (!cleanName) {
      onNotify('error', 'Nom du champ requis');
      return;
    }
    const duplicate = fields.some(
      (f) => f.id !== editingFieldId && f.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      onNotify('error', 'Un champ portant ce nom existe déjà.');
      return;
    }

    const parsedOptions =
      fieldType === 'select'
        ? fieldOptionsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (fieldType === 'select' && (!parsedOptions || parsedOptions.length === 0)) {
      onNotify('error', 'Indiquez au moins une option pour la liste déroulante (séparées par des virgules).');
      return;
    }

    if (editingFieldId) {
      setFields((prev) =>
        prev.map((f) => {
          if (f.id !== editingFieldId) return f;
          const nextField: OperationField = {
            id: f.id,
            name: cleanName,
            type: f.role === 'quantity' ? 'number' : fieldType,
            required: f.role === 'designation' || f.role === 'quantity' ? true : fieldRequired,
            order: f.order,
            ...(f.role ? { role: f.role } : {}),
            ...(parsedOptions ? { options: parsedOptions } : {}),
          };
          return nextField;
        })
      );
    } else {
      const newField: OperationField = {
        id: generateId('fld'),
        name: cleanName,
        type: fieldType,
        required: fieldRequired,
        order: fields.length,
        ...(parsedOptions ? { options: parsedOptions } : {}),
        role: 'custom',
      };
      setFields((prev) => [...prev, newField]);
    }

    setShowFieldForm(false);
    setImportConfirmed(false);
  };

  const handleDeleteField = (f: OperationField) => {
    if (f.role === 'designation' || f.role === 'quantity') {
      onNotify(
        'warning',
        'Champ protégé',
        'Les champs « Désignation » et « Quantité » sont nécessaires au suivi des stocks.'
      );
      return;
    }
    setFields((prev) =>
      prev
        .filter((item) => item.id !== f.id)
        .map((item, idx) => ({ ...item, order: idx }))
    );
    setImportConfirmed(false);
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sortedFields.length) return;
    const next = [...sortedFields];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setFields(next.map((item, idx) => ({ ...item, order: idx })));
  };

  const handleDropField = (dropIndex: number) => {
    if (dragIndex === null || dragIndex === dropIndex) return;
    const next = [...sortedFields];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(dropIndex, 0, moved);
    setFields(next.map((item, idx) => ({ ...item, order: idx })));
    setDragIndex(null);
  };

  const handleDownloadTemplate = () => {
    downloadOperationTemplate(sortedFields, title);
    onNotify('info', 'Modèle Excel téléchargé', 'Complétez le fichier puis importez-le.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const result = await parseOperationExcel(file, sortedFields);
      if (result.missingColumns.length > 0) {
        onNotify(
          'error',
          'Colonnes manquantes dans le fichier Excel',
          `Colonnes attendues non trouvées : ${result.missingColumns.join(', ')}`
        );
        return;
      }
      if (result.rows.length === 0) {
        onNotify('warning', 'Aucune ligne valide détectée', 'Le fichier Excel ne contient aucun article.');
        return;
      }
      setImportedRows(result.rows);
      setEmptyRowsSkipped(result.emptyRowsSkipped);
      setImportConfirmed(false);
      setImportPage(1);
      onNotify(
        'success',
        'Fichier lu avec succès',
        `${result.rows.length} ligne(s) analysée(s). Vérifiez l’aperçu puis confirmez l’importation.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Erreur de lecture Excel',
        err instanceof Error ? err.message : 'Format de fichier non reconnu.'
      );
    }
  };

  const revalidateRow = (row: ImportedArticleRow): ImportedArticleRow => {
    const errors: string[] = [];
    const designationField =
      sortedFields.find((f) => f.role === 'designation') || sortedFields[0];
    const referenceField = sortedFields.find((f) => f.role === 'reference');
    const quantityField =
      sortedFields.find((f) => f.role === 'quantity') ||
      sortedFields.find((f) => f.type === 'number');
    const observationField = sortedFields.find((f) => f.role === 'observation');

    sortedFields.forEach((f) => {
      const val = row.values[f.id];
      const strVal = String(val ?? '').trim();
      if (f.required && !strVal && f.type !== 'number') {
        errors.push(`"${f.name}" est obligatoire`);
      }
      if (f.type === 'number') {
        const num = Number(val);
        if (Number.isNaN(num)) errors.push(`"${f.name}" doit être numérique`);
      }
    });

    const designation = designationField ? String(row.values[designationField.id] ?? '').trim() : row.designation;
    const reference = referenceField ? String(row.values[referenceField.id] ?? '').trim() : row.reference;
    const observation = observationField ? String(row.values[observationField.id] ?? '').trim() : row.observation;
    const initialQty = quantityField ? Number(row.values[quantityField.id]) : row.initialQty;

    if (!designation) errors.push('La désignation ne peut pas être vide');
    if (Number.isNaN(initialQty) || initialQty <= 0) {
      errors.push('La quantité doit être strictement supérieure à 0');
    }

    return {
      ...row,
      designation,
      reference,
      observation,
      initialQty: Number.isNaN(initialQty) ? 0 : initialQty,
      errors,
    };
  };

  const refreshDuplicates = (rows: ImportedArticleRow[]): ImportedArticleRow[] => {
    const counts = new Map<string, number>();
    rows.forEach((r) => {
      const key = `${r.designation.toLowerCase()}||${r.reference.toLowerCase()}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return rows.map((r) => {
      const key = `${r.designation.toLowerCase()}||${r.reference.toLowerCase()}`;
      return { ...r, isDuplicate: (counts.get(key) || 0) > 1 };
    });
  };

  const handleUpdateImportedCell = (tempId: string, field: OperationField, rawValue: string) => {
    setImportConfirmed(false);
    setImportedRows((prev) => {
      const updated = prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const nextVal =
          field.type === 'number'
            ? rawValue === ''
              ? 0
              : Number(rawValue)
            : rawValue;
        const updatedRow: ImportedArticleRow = {
          ...row,
          values: {
            ...row.values,
            [field.id]: Number.isNaN(nextVal as number) ? 0 : nextVal,
          },
        };
        return revalidateRow(updatedRow);
      });
      return refreshDuplicates(updated);
    });
  };

  const handleDeleteImportedRow = (tempId: string) => {
    setImportConfirmed(false);
    setImportedRows((prev) => refreshDuplicates(prev.filter((r) => r.tempId !== tempId)));
  };

  const errorCount = useMemo(
    () => importedRows.filter((r) => r.errors.length > 0).length,
    [importedRows]
  );
  const duplicateCount = useMemo(
    () => importedRows.filter((r) => r.isDuplicate).length,
    [importedRows]
  );
  const totalImportedQty = useMemo(
    () => importedRows.reduce((acc, r) => acc + (r.initialQty > 0 ? r.initialQty : 0), 0),
    [importedRows]
  );

  const handleConfirmImport = () => {
    if (importedRows.length === 0) {
      onNotify('error', 'Aucun article à confirmer.');
      return;
    }
    if (errorCount > 0) {
      onNotify(
        'error',
        'Lignes erronées détectées',
        `Corrigez ou supprimez les ${errorCount} ligne(s) en erreur avant de confirmer.`
      );
      return;
    }
    setImportConfirmed(true);
    onNotify('success', 'Importation confirmée', `${importedRows.length} article(s) prêts à être enregistrés.`);
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setStartDate(todayISO());
    setExpectedEndDate('');
    setObservations('');
    setFields(createDefaultFields());
    setImportedRows([]);
    setImportConfirmed(false);
    setEmptyRowsSkipped(0);
    setImportPage(1);
  };

  const handleSubmitOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessBanner(null);

    if (!title.trim()) {
      onNotify('error', 'Le titre de l’opération est obligatoire.');
      return;
    }
    if (!startDate) {
      onNotify('error', 'La date de début est obligatoire.');
      return;
    }
    if (importedRows.length === 0) {
      onNotify('error', 'Importez la liste des articles depuis Excel avant d’enregistrer.');
      return;
    }
    if (errorCount > 0) {
      onNotify('error', 'Corrigez toutes les erreurs dans l’aperçu Excel avant de continuer.');
      return;
    }
    if (!importConfirmed) {
      onNotify('warning', 'Confirmation requise', 'Cliquez sur « Confirmer l’importation » avant d’enregistrer l’opération.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createOperationWithItems({
        uid,
        actorEmail,
        title: title.trim(),
        description: description.trim(),
        startDate,
        expectedEndDate,
        observations: observations.trim(),
        customFields: sortedFields,
        articles: importedRows,
      });

      setSuccessBanner(`Votre opération a été créée avec succès. (Réf. ${res.code})`);
      onNotify('success', 'Votre opération a été créée avec succès.', `Référence attribuée : ${res.code}`);
      resetForm();
    } catch (err) {
      onNotify(
        'error',
        'Échec de l’enregistrement',
        err instanceof Error ? err.message : 'Erreur Firestore lors de la création.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const pagedImport = paginate(importedRows, importPage, 10);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Opérations
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Créez une opération de distribution, configurez ses colonnes d’articles et importez le stock initial via Excel.
        </p>
      </div>

      {successBanner && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <p className="text-sm font-semibold">{successBanner}</p>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-emerald-700 hover:text-emerald-900 p-1"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmitOperation} className="space-y-6">
        {/* A. Formulaire de création */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-bold text-slate-900 pb-4 border-b border-slate-100">
            Informations générales de l’opération
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-5">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Titre de l’opération <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex. : Attestations d'assurance Flotte MCMA 2027"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Description
              </label>
              <textarea
                rows={3}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Objet, périmètre et bénéficiaires concernés par cette distribution..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Date de début <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Date de fin prévisionnelle (facultative)
              </label>
              <input
                type="date"
                value={expectedEndDate}
                onChange={(e) => setExpectedEndDate(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Observations (facultatives)
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Consignes particulières pour la remise des articles..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>
          </div>
        </section>

        {/* B. Définition dynamique des champs des articles */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                CONFIGURATION DES ARTICLES À DISTRIBUER
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Définissez les colonnes du modèle Excel et du formulaire de remise. Glissez-déposez les lignes pour réorganiser l’ordre.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddField}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F1E36] text-white text-xs font-medium rounded-lg hover:bg-[#193054] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>+ Ajouter un champ</span>
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="py-2.5 px-3 w-12">Ordre</th>
                  <th className="py-2.5 px-3">Nom du champ</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Obligatoire</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedFields.map((field, index) => (
                  <tr
                    key={field.id}
                    draggable
                    onDragStart={() => setDragIndex(index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropField(index)}
                    className={`border-b border-slate-100 hover:bg-slate-50 transition-colors ${
                      dragIndex === index ? 'opacity-50 bg-blue-50' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <GripVertical className="w-4 h-4 cursor-grab" />
                        <span className="font-mono text-xs text-slate-700">{index + 1}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {field.name}
                      {field.type === 'select' && field.options && (
                        <span className="block text-xs text-slate-500 font-normal">
                          Options : {field.options.join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 text-xs">
                      {FIELD_TYPE_LABELS[field.type]}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      {field.required ? (
                        <span className="font-semibold text-[#0F1E36]">Oui</span>
                      ) : (
                        <span className="text-slate-500">Non</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => moveField(index, -1)}
                          disabled={index === 0}
                          className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                          title="Monter"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveField(index, 1)}
                          disabled={index === sortedFields.length - 1}
                          className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                          title="Descendre"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditField(field)}
                          className="p-1.5 text-slate-600 hover:text-[#1D4ED8] rounded cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteField(field)}
                          className="p-1.5 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* C. Importation Excel */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Importation de la liste des articles (Excel)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Téléchargez le modèle généré selon vos champs ci-dessus, puis importez votre fichier rempli.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger le modèle Excel</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#1D4ED8] text-white text-xs font-medium rounded-lg hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                <span>Importer la liste des articles</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

          {importedRows.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50/70">
              <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">
                Aucun fichier importé pour le moment
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Téléchargez le modèle Excel ou importez un classeur contenant exactement les colonnes configurées.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <span>
                    Articles importés :{' '}
                    <strong className="font-mono text-slate-900">{formatNumberFR(importedRows.length)}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Quantité totale initiale :{' '}
                    <strong className="font-mono text-slate-900">{formatNumberFR(totalImportedQty)}</strong>
                  </span>
                  {emptyRowsSkipped > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600">{emptyRowsSkipped} ligne(s) vide(s) ignorée(s)</span>
                    </>
                  )}
                  {errorCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-700 font-semibold">
                        {errorCount} ligne(s) en erreur à corriger
                      </span>
                    </>
                  )}
                  {duplicateCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 font-semibold">
                        {duplicateCount} doublon(s) détecté(s)
                      </span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={errorCount > 0 || importConfirmed}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    importConfirmed
                      ? 'bg-emerald-700 text-white'
                      : 'bg-[#0F1E36] text-white hover:bg-[#193054] disabled:opacity-50'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>{importConfirmed ? 'Importation confirmée' : 'Confirmer l’importation'}</span>
                </button>
              </div>

              {/* Editable Preview Table */}
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <th className="py-2.5 px-3 font-semibold">Ligne</th>
                      {sortedFields.map((f) => (
                        <th key={f.id} className="py-2.5 px-3 font-semibold">
                          {f.name}
                        </th>
                      ))}
                      <th className="py-2.5 px-3 font-semibold">Contrôle</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Suppr.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedImport.rows.map((row) => (
                      <tr
                        key={row.tempId}
                        className={`border-b border-slate-100 ${
                          row.errors.length > 0
                            ? 'bg-red-50/70'
                            : row.isDuplicate
                            ? 'bg-amber-50/60'
                            : 'bg-white'
                        }`}
                      >
                        <td className="py-2 px-3 font-mono text-slate-500">{row.rowNumber}</td>
                        {sortedFields.map((f) => (
                          <td key={f.id} className="py-1.5 px-2 min-w-[140px]">
                            {f.type === 'select' && f.options ? (
                              <select
                                value={String(row.values[f.id] ?? '')}
                                onChange={(e) => handleUpdateImportedCell(row.tempId, f, e.target.value)}
                                className="w-full px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                              >
                                <option value="">—</option>
                                {f.options.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                                value={String(row.values[f.id] ?? '')}
                                onChange={(e) => handleUpdateImportedCell(row.tempId, f, e.target.value)}
                                className={`w-full px-2 py-1 border border-slate-300 rounded bg-white text-xs ${
                                  f.type === 'number' ? 'font-mono tabular-nums' : ''
                                }`}
                              />
                            )}
                          </td>
                        ))}
                        <td className="py-2 px-3 min-w-[180px]">
                          {row.errors.length > 0 ? (
                            <span className="inline-flex items-start gap-1 text-red-700 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{row.errors.join(' ; ')}</span>
                            </span>
                          ) : row.isDuplicate ? (
                            <span className="text-amber-700 font-medium">
                              Doublon potentiel
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-medium">Valide</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteImportedRow(row.tempId)}
                            className="p-1 text-slate-500 hover:text-red-700 cursor-pointer"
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

              {pagedImport.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Page {pagedImport.currentPage} sur {pagedImport.totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setImportPage((p) => Math.max(1, p - 1))}
                      disabled={pagedImport.currentPage === 1}
                      className="px-3 py-1.5 border border-slate-300 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Précédent
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportPage((p) => Math.min(pagedImport.totalPages, p + 1))}
                      disabled={pagedImport.currentPage === pagedImport.totalPages}
                      className="px-3 py-1.5 border border-slate-300 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Suivant
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Submit bar */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={resetForm}
            disabled={submitting}
            className="px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Réinitialiser le formulaire
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 bg-[#0F1E36] text-white text-sm font-semibold rounded-lg hover:bg-[#193054] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting ? 'Enregistrement en cours...' : 'Enregistrer l’opération'}
          </button>
        </div>
      </form>

      {/* Modal Add/Edit Dynamic Field */}
      {showFieldForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingFieldId ? 'Modifier le champ' : 'Ajouter un champ'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFieldForm(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveField} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nom du champ <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fieldName}
                  onChange={(e) => setFieldName(e.target.value)}
                  placeholder="Ex. : Numéro de série, Taille..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Type de donnée
                </label>
                <select
                  value={fieldType}
                  onChange={(e) => setFieldType(e.target.value as FieldType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="text">Texte</option>
                  <option value="number">Nombre</option>
                  <option value="date">Date</option>
                  <option value="select">Liste déroulante</option>
                </select>
              </div>
              {fieldType === 'select' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Options (séparées par des virgules)
                  </label>
                  <input
                    type="text"
                    value={fieldOptionsText}
                    onChange={(e) => setFieldOptionsText(e.target.value)}
                    placeholder="Ex. : Neuf, Reconditionné, Bon état"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fieldRequired}
                  onChange={(e) => setFieldRequired(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Champ obligatoire</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFieldForm(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg hover:bg-[#193054] cursor-pointer"
                >
                  Valider
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
