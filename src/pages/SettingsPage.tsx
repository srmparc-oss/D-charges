import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  Building2,
  Check,
  Download,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { auth, OWNER_EMAIL } from '../lib/firebase';
import {
  downloadBeneficiaryTemplate,
  exportBeneficiariesToExcel,
  parseBeneficiaryExcel,
  ParsedBeneficiaryImport,
} from '../services/excelService';
import {
  importBeneficiariesBatch,
  removeBeneficiary,
  updateAppSettings,
  uploadCompanyLogo,
  upsertBeneficiary,
} from '../services/firestoreService';
import {
  AppSettings,
  AuditLog,
  Beneficiary,
  BeneficiaryCustomField,
} from '../types/models';
import { DEFAULT_COMPANY_LOGO, formatDateTimeFR, generateId, paginate } from '../utils/format';

interface SettingsPageProps {
  uid: string;
  actorEmail: string;
  beneficiaries: Beneficiary[];
  settings: AppSettings | null;
  auditLogs: AuditLog[];
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  uid,
  actorEmail,
  beneficiaries,
  settings,
  auditLogs,
  onLogout,
  onNotify,
}) => {
  const [tab, setTab] = useState<'beneficiaries' | 'general' | 'security'>('beneficiaries');

  // Beneficiaries state
  const [benSearch, setBenSearch] = useState('');
  const [dirFilter, setDirFilter] = useState('');
  const [benPage, setBenPage] = useState(1);
  const [showBenModal, setShowBenModal] = useState(false);
  const [editingBen, setEditingBen] = useState<Beneficiary | null>(null);
  const [benForm, setBenForm] = useState({
    fullName: '',
    matricule: '',
    role: '',
    direction: '',
    department: '',
    service: '',
    phone: '',
    customValues: {} as Record<string, string | number>,
  });
  const [savingBen, setSavingBen] = useState(false);

  // Custom Beneficiary Fields manager
  const [showCustomFieldModal, setShowCustomFieldModal] = useState(false);
  const [newCfName, setNewCfName] = useState('');
  const [newCfType, setNewCfType] = useState<'text' | 'number' | 'date' | 'select'>('text');
  const [newCfOptions, setNewCfOptions] = useState('');

  // Excel import preview for beneficiaries
  const benFileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<ParsedBeneficiaryImport[] | null>(null);
  const [updateDuplicates, setUpdateDuplicates] = useState(true);
  const [importingBen, setImportingBen] = useState(false);

  // General Settings form
  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoStoragePath, setLogoStoragePath] = useState('');
  const [direction, setDirection] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [receiptFooterInfo, setReceiptFooterInfo] = useState('');
  const [defaultDelivererName, setDefaultDelivererName] = useState('');
  const [receiptTemplate, setReceiptTemplate] = useState<'standard' | 'administratif' | 'compact'>('administratif');
  const [receiptNumberFormat, setReceiptNumberFormat] = useState('DEC-{ANNEE}-{NUM}');
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Security
  const [sendingReset, setSendingReset] = useState(false);

  useEffect(() => {
    if (settings) {
      setCompanyName(settings.companyName || '');
      setLogoUrl(settings.logoUrl || '');
      setLogoStoragePath(settings.logoStoragePath || '');
      setDirection(settings.direction || '');
      setAddress(settings.address || '');
      setCity(settings.city || '');
      setReceiptFooterInfo(settings.receiptFooterInfo || '');
      setDefaultDelivererName(settings.defaultDelivererName || '');
      setReceiptTemplate(settings.receiptTemplate || 'administratif');
      setReceiptNumberFormat(settings.receiptNumberFormat || 'DEC-{ANNEE}-{NUM}');
    }
  }, [settings]);

  const customFields = useMemo(
    () => settings?.beneficiaryCustomFields || [],
    [settings]
  );

  const uniqueDirections = useMemo(() => {
    const set = new Set<string>();
    beneficiaries.forEach((b) => {
      if (b.direction) set.add(b.direction);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [beneficiaries]);

  const filteredBeneficiaries = useMemo(() => {
    const q = benSearch.trim().toLowerCase();
    return beneficiaries.filter((b) => {
      if (dirFilter && b.direction !== dirFilter) return false;
      if (!q) return true;
      return (
        b.fullName.toLowerCase().includes(q) ||
        b.matricule.toLowerCase().includes(q) ||
        b.role.toLowerCase().includes(q) ||
        b.direction.toLowerCase().includes(q) ||
        b.department.toLowerCase().includes(q) ||
        b.service.toLowerCase().includes(q)
      );
    });
  }, [beneficiaries, benSearch, dirFilter]);

  const pagedBen = paginate(filteredBeneficiaries, benPage, 10);

  const openAddBen = () => {
    setEditingBen(null);
    setBenForm({
      fullName: '',
      matricule: '',
      role: '',
      direction: '',
      department: '',
      service: '',
      phone: '',
      customValues: {},
    });
    setShowBenModal(true);
  };

  const openEditBen = (b: Beneficiary) => {
    setEditingBen(b);
    setBenForm({
      fullName: b.fullName,
      matricule: b.matricule,
      role: b.role,
      direction: b.direction,
      department: b.department,
      service: b.service,
      phone: b.phone,
      customValues: b.customValues || {},
    });
    setShowBenModal(true);
  };

  const handleSaveBen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!benForm.fullName.trim() || !benForm.matricule.trim()) {
      onNotify('error', 'Nom et matricule obligatoires.');
      return;
    }
    const dup = beneficiaries.find(
      (b) =>
        b.id !== editingBen?.id &&
        b.matricule.trim().toUpperCase() === benForm.matricule.trim().toUpperCase()
    );
    if (dup) {
      onNotify(
        'error',
        'Matricule en double',
        `Le matricule ${dup.matricule} est déjà attribué à ${dup.fullName}.`
      );
      return;
    }

    setSavingBen(true);
    try {
      await upsertBeneficiary({
        uid,
        actorEmail,
        existingId: editingBen?.id,
        data: benForm,
      });
      setShowBenModal(false);
      onNotify('success', editingBen ? 'Bénéficiaire mis à jour' : 'Bénéficiaire ajouté');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec de la sauvegarde.');
    } finally {
      setSavingBen(false);
    }
  };

  const handleDeleteBen = async (b: Beneficiary) => {
    try {
      await removeBeneficiary({ uid, actorEmail, beneficiary: b });
      onNotify('success', 'Bénéficiaire supprimé');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCfName.trim();
    if (!clean) return;
    if (customFields.some((f) => f.name.toLowerCase() === clean.toLowerCase())) {
      onNotify('error', 'Ce champ existe déjà.');
      return;
    }
    const nextField: BeneficiaryCustomField = {
      id: generateId('bcf'),
      name: clean,
      type: newCfType,
      required: false,
      ...(newCfType === 'select'
        ? {
            options: newCfOptions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
    };
    try {
      await updateAppSettings({
        uid,
        actorEmail,
        patch: { beneficiaryCustomFields: [...customFields, nextField] },
      });
      setNewCfName('');
      setNewCfOptions('');
      setShowCustomFieldModal(false);
      onNotify('success', 'Champ personnalisé ajouté');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec de mise à jour.');
    }
  };

  const handleDeleteCustomField = async (id: string) => {
    try {
      await updateAppSettings({
        uid,
        actorEmail,
        patch: { beneficiaryCustomFields: customFields.filter((f) => f.id !== id) },
      });
      onNotify('success', 'Champ supprimé');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec.');
    }
  };

  const handleBenExcelSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await parseBeneficiaryExcel(file, customFields, beneficiaries);
      if (res.missingColumns.length > 0) {
        onNotify(
          'error',
          'Colonnes obligatoires manquantes',
          `Colonnes attendues : ${res.missingColumns.join(', ')}`
        );
        return;
      }
      if (res.rows.length === 0) {
        onNotify('warning', 'Aucune ligne trouvée');
        return;
      }
      setImportPreview(res.rows);
      setUpdateDuplicates(true);
    } catch (err) {
      onNotify('error', 'Erreur lecture Excel', err instanceof Error ? err.message : 'Format invalide.');
    }
  };

  const handleConfirmBenImport = async () => {
    if (!importPreview) return;
    const validRows = importPreview.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      onNotify('error', 'Aucune ligne valide à importer.');
      return;
    }

    const toCreate = validRows
      .filter((r) => !r.existingMatch)
      .map((r) => ({
        fullName: r.fullName,
        matricule: r.matricule,
        role: r.role,
        direction: r.direction,
        department: r.department,
        service: r.service,
        phone: r.phone,
        customValues: r.customValues,
      }));

    const toUpdate = updateDuplicates
      ? validRows
          .filter((r) => Boolean(r.existingMatch))
          .map((r) => ({
            id: r.existingMatch!.id,
            data: {
              fullName: r.fullName,
              matricule: r.matricule,
              role: r.role,
              direction: r.direction,
              department: r.department,
              service: r.service,
              phone: r.phone,
              customValues: r.customValues,
            },
          }))
      : [];

    setImportingBen(true);
    try {
      const res = await importBeneficiariesBatch({
        uid,
        actorEmail,
        toCreate,
        toUpdate,
      });
      setImportPreview(null);
      onNotify(
        'success',
        'Importation terminée',
        `${res.createdCount} créé(s), ${res.updatedCount} mis à jour.`
      );
    } catch (err) {
      onNotify('error', 'Erreur import', err instanceof Error ? err.message : 'Échec.');
    } finally {
      setImportingBen(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('error', 'Veuillez sélectionner une image (PNG, JPG, SVG, WebP).');
      return;
    }
    setUploadingLogo(true);
    try {
      const res = await uploadCompanyLogo(uid, file);
      setLogoUrl(res.url);
      setLogoStoragePath(res.path);
      await updateAppSettings({
        uid,
        actorEmail,
        patch: { logoUrl: res.url, logoStoragePath: res.path },
      });
      onNotify('success', 'Logo enregistré dans Firebase Storage');
    } catch (err) {
      onNotify(
        'error',
        'Échec du téléversement Firebase Storage',
        err instanceof Error
          ? `${err.message}. Vous pouvez également renseigner une URL de logo ci-dessous.`
          : 'Vérifiez les règles Firebase Storage.'
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveGeneralSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGeneral(true);
    try {
      await updateAppSettings({
        uid,
        actorEmail,
        patch: {
          companyName,
          logoUrl,
          logoStoragePath,
          direction,
          address,
          city,
          receiptFooterInfo,
          defaultDelivererName,
          receiptTemplate,
          receiptNumberFormat,
        },
      });
      onNotify('success', 'Paramètres généraux enregistrés');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Sauvegarde échouée.');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSendPasswordReset = async () => {
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, OWNER_EMAIL);
      onNotify(
        'success',
        'Lien envoyé',
        `Un e-mail de réinitialisation a été envoyé à ${OWNER_EMAIL}.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Action impossible',
        err instanceof Error ? err.message : 'Vérifiez la configuration Firebase Auth.'
      );
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Paramètres</h1>
        <p className="text-sm text-slate-600 mt-1">
          Gérez le référentiel des bénéficiaires, l’identité de la société et la sécurité du compte propriétaire.
        </p>
      </div>

      {/* Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setTab('beneficiaries')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            tab === 'beneficiaries'
              ? 'bg-white text-[#0F1E36] shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Gestion des bénéficiaires</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('general')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            tab === 'general'
              ? 'bg-white text-[#0F1E36] shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Paramètres généraux</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('security')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            tab === 'security'
              ? 'bg-white text-[#0F1E36] shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Paramètres de sécurité</span>
        </button>
      </div>

      {/* A. GESTION DES BÉNÉFICIAIRES */}
      {tab === 'beneficiaries' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Liste des bénéficiaires ({beneficiaries.length})
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Importez via Excel (détection automatique des matricules en double) ou gérez manuellement.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => downloadBeneficiaryTemplate(customFields)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Modèle Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => benFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Importer Excel</span>
                </button>
                <input
                  ref={benFileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleBenExcelSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => exportBeneficiariesToExcel(beneficiaries, customFields)}
                  disabled={beneficiaries.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Exporter Excel</span>
                </button>
                <button
                  type="button"
                  onClick={openAddBen}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F1E36] text-white text-xs font-semibold rounded-lg hover:bg-[#193054] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter manuellement</span>
                </button>
              </div>
            </div>

            {/* Excel Import Preview with Duplicate Handling */}
            {importPreview && (
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[#0F1E36]">
                      Aperçu de l’importation ({importPreview.length} ligne(s))
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Nouveaux : {importPreview.filter((r) => !r.existingMatch && r.errors.length === 0).length} · Matricules déjà existants : {importPreview.filter((r) => Boolean(r.existingMatch)).length} · Erreurs : {importPreview.filter((r) => r.errors.length > 0).length}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateDuplicates}
                        onChange={(e) => setUpdateDuplicates(e.target.checked)}
                      />
                      <span>Mettre à jour les bénéficiaires existants</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setImportPreview(null)}
                      className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmBenImport}
                      disabled={importingBen}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg hover:bg-[#193054] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{importingBen ? 'Importation...' : 'Confirmer'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Search & Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="relative sm:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={benSearch}
                  onChange={(e) => {
                    setBenSearch(e.target.value);
                    setBenPage(1);
                  }}
                  placeholder="Rechercher par nom, matricule, fonction, direction..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <select
                value={dirFilter}
                onChange={(e) => {
                  setDirFilter(e.target.value);
                  setBenPage(1);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Toutes les directions</option>
                {uniqueDirections.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {filteredBeneficiaries.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                Aucun bénéficiaire enregistré.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <th className="py-2.5 px-3 font-semibold">Nom et prénom</th>
                      <th className="py-2.5 px-3 font-semibold">Matricule</th>
                      <th className="py-2.5 px-3 font-semibold">Fonction</th>
                      <th className="py-2.5 px-3 font-semibold">Direction</th>
                      <th className="py-2.5 px-3 font-semibold">Département</th>
                      <th className="py-2.5 px-3 font-semibold">Service</th>
                      <th className="py-2.5 px-3 font-semibold">Téléphone</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedBen.rows.map((b) => (
                      <tr key={b.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{b.fullName}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">{b.matricule}</td>
                        <td className="py-2.5 px-3 text-slate-600">{b.role || '—'}</td>
                        <td className="py-2.5 px-3 text-slate-600">{b.direction || '—'}</td>
                        <td className="py-2.5 px-3 text-slate-600">{b.department || '—'}</td>
                        <td className="py-2.5 px-3 text-slate-600">{b.service || '—'}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{b.phone || '—'}</td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditBen(b)}
                              className="p-1.5 text-slate-600 hover:text-[#1D4ED8] cursor-pointer"
                              title="Modifier"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBen(b)}
                              className="p-1.5 text-slate-500 hover:text-red-700 cursor-pointer"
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
            )}

            {pagedBen.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  Page {pagedBen.currentPage} sur {pagedBen.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setBenPage((p) => Math.max(1, p - 1))}
                    disabled={pagedBen.currentPage === 1}
                    className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    onClick={() => setBenPage((p) => Math.min(pagedBen.totalPages, p + 1))}
                    disabled={pagedBen.currentPage === pagedBen.totalPages}
                    className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Custom Fields for Beneficiaries */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Champs personnalisables des bénéficiaires
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Ajoutez des colonnes supplémentaires au référentiel et au modèle Excel des bénéficiaires.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomFieldModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F1E36] text-white text-xs font-medium rounded-lg hover:bg-[#193054] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Ajouter un champ</span>
              </button>
            </div>

            {customFields.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun champ personnalisé configuré.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {customFields.map((cf) => (
                  <div key={cf.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{cf.name}</span>
                      <span className="text-slate-500 ml-2">({cf.type})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomField(cf.id)}
                      className="text-slate-400 hover:text-red-700 p-1 cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* B. PARAMÈTRES GÉNÉRAUX */}
      {tab === 'general' && (
        <form onSubmit={handleSaveGeneralSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <h2 className="text-base font-bold text-slate-900 pb-4 border-b border-slate-100">
            Identité de la société et modèle de décharge
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nom de la société <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Direction par défaut
              </label>
              <input
                type="text"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Adresse
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Ville (lieu par défaut sur les décharges)
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nom du remettant par défaut
              </label>
              <input
                type="text"
                value={defaultDelivererName}
                onChange={(e) => setDefaultDelivererName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Modèle de décharge
              </label>
              <select
                value={receiptTemplate}
                onChange={(e) =>
                  setReceiptTemplate(e.target.value as 'standard' | 'administratif' | 'compact')
                }
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="administratif">Administratif officiel (recommandé)</option>
                <option value="standard">Standard</option>
                <option value="compact">Compact</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Format de numérotation des décharges
              </label>
              <input
                type="text"
                required
                value={receiptNumberFormat}
                onChange={(e) => setReceiptNumberFormat(e.target.value)}
                placeholder="Ex. : DEC-{ANNEE}-{NUM}"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Variables disponibles : {'{ANNEE}'}, {'{MOIS}'}, {'{NUM}'}, {'{OP}'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Logo de la société
              </label>
              <div className="flex items-center gap-3">
                <img
                  src={logoUrl || DEFAULT_COMPANY_LOGO}
                  alt="Aperçu logo"
                  referrerPolicy="no-referrer"
                  className="h-14 w-auto max-w-[100px] object-contain border border-slate-200 rounded p-1 bg-white shrink-0"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={uploadingLogo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingLogo ? 'Envoi...' : 'Importer un logo'}</span>
                </button>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoUrl('');
                      setLogoStoragePath('');
                    }}
                    className="text-xs text-red-700 hover:underline cursor-pointer"
                  >
                    Retirer
                  </button>
                )}
              </div>
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="Ou collez une URL d’image https://..."
                className="w-full mt-2 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Informations en pied de décharge
              </label>
              <textarea
                rows={2}
                value={receiptFooterInfo}
                onChange={(e) => setReceiptFooterInfo(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingGeneral}
              className="px-6 py-2.5 bg-[#0F1E36] text-white text-sm font-semibold rounded-lg hover:bg-[#193054] disabled:opacity-60 cursor-pointer"
            >
              {savingGeneral ? 'Enregistrement...' : 'Enregistrer les paramètres'}
            </button>
          </div>
        </form>
      )}

      {/* C. PARAMÈTRES DE SÉCURITÉ */}
      {tab === 'security' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-bold text-slate-900 pb-4 border-b border-slate-100">
              Sécurité du compte propriétaire unique
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-slate-500 font-medium">Compte propriétaire autorisé</p>
                <p className="text-sm font-bold font-mono text-slate-900">{OWNER_EMAIL}</p>
                <p className="text-emerald-700 font-medium">
                  Session active et vérifiée · Droits complets
                </p>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-slate-500 font-medium">Protection d’accès</p>
                <p className="text-slate-700 leading-relaxed">
                  L’inscription publique est désactivée. Les règles Cloud Firestore autorisent exclusivement l’adresse vérifiée du propriétaire à consulter et modifier les collections.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSendPasswordReset}
                disabled={sendingReset}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>
                  {sendingReset
                    ? 'Envoi en cours...'
                    : 'Envoyer un e-mail de réinitialisation de mot de passe'}
                </span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F1E36] text-white text-xs font-medium rounded-lg hover:bg-[#193054] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Fermer la session en cours</span>
              </button>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Journal d’audit récent ({auditLogs.length})
            </h2>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune entrée dans le journal.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs max-h-96 overflow-y-auto">
                {auditLogs.slice(0, 40).map((log) => (
                  <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-slate-900">{log.summary}</p>
                      <p className="text-slate-500 mt-0.5">
                        {log.action}
                        {log.justification ? ` · ${log.justification}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-slate-500">
                      {formatDateTimeFR(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Modal Add/Edit Beneficiary */}
      {showBenModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingBen ? 'Modifier le bénéficiaire' : 'Ajouter un bénéficiaire'}
              </h3>
              <button
                type="button"
                onClick={() => setShowBenModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveBen} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nom et prénom <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={benForm.fullName}
                    onChange={(e) => setBenForm((f) => ({ ...f, fullName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Matricule <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={benForm.matricule}
                    onChange={(e) => setBenForm((f) => ({ ...f, matricule: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fonction</label>
                  <input
                    type="text"
                    value={benForm.role}
                    onChange={(e) => setBenForm((f) => ({ ...f, role: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Direction</label>
                  <input
                    type="text"
                    value={benForm.direction}
                    onChange={(e) => setBenForm((f) => ({ ...f, direction: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Département</label>
                  <input
                    type="text"
                    value={benForm.department}
                    onChange={(e) => setBenForm((f) => ({ ...f, department: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Service</label>
                  <input
                    type="text"
                    value={benForm.service}
                    onChange={(e) => setBenForm((f) => ({ ...f, service: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Téléphone</label>
                  <input
                    type="text"
                    value={benForm.phone}
                    onChange={(e) => setBenForm((f) => ({ ...f, phone: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {customFields.map((cf) => (
                  <div key={cf.id}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {cf.name}
                    </label>
                    {cf.type === 'select' && cf.options ? (
                      <select
                        value={String(benForm.customValues[cf.id] ?? '')}
                        onChange={(e) =>
                          setBenForm((f) => ({
                            ...f,
                            customValues: { ...f.customValues, [cf.id]: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">—</option>
                        {cf.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                        value={String(benForm.customValues[cf.id] ?? '')}
                        onChange={(e) =>
                          setBenForm((f) => ({
                            ...f,
                            customValues: { ...f.customValues, [cf.id]: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    )}
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBenModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingBen}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg hover:bg-[#193054] disabled:opacity-60 cursor-pointer"
                >
                  {savingBen ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Add Beneficiary Custom Field */}
      {showCustomFieldModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-base font-bold text-slate-900">
                Ajouter un champ bénéficiaire
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomFieldModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddCustomField} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nom du champ
                </label>
                <input
                  type="text"
                  required
                  value={newCfName}
                  onChange={(e) => setNewCfName(e.target.value)}
                  placeholder="Ex. : Site d’affectation"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
                <select
                  value={newCfType}
                  onChange={(e) =>
                    setNewCfType(e.target.value as 'text' | 'number' | 'date' | 'select')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="text">Texte</option>
                  <option value="number">Nombre</option>
                  <option value="date">Date</option>
                  <option value="select">Liste déroulante</option>
                </select>
              </div>
              {newCfType === 'select' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Options (séparées par des virgules)
                  </label>
                  <input
                    type="text"
                    value={newCfOptions}
                    onChange={(e) => setNewCfOptions(e.target.value)}
                    placeholder="Siège, Agence Nord, Agence Sud"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomFieldModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg cursor-pointer"
                >
                  Ajouter
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
