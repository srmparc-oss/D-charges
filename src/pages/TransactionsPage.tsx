import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  FileCheck2,
  ClipboardList,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ReceiptModal } from '../components/ReceiptModal';
import {
  createGeneralTransactionAtomic,
  createTransactionAtomic,
  getOperationItems,
  upsertBeneficiary,
} from '../services/firestoreService';
import {
  AppSettings,
  Beneficiary,
  Operation,
  OperationItem,
  Transaction,
  TransactionItem,
} from '../types/models';
import { formatDateFR, formatNumberFR, generateId, paginate, todayISO } from '../utils/format';

interface TransactionsPageProps {
  uid: string;
  actorEmail: string;
  operations: Operation[];
  beneficiaries: Beneficiary[];
  settings: AppSettings | null;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
}

interface DraftLine {
  lineId: string;
  operationItemId: string;
  quantity: number;
}

interface GeneralDraftLine {
  lineId: string;
  designation: string;
  reference: string;
  quantity: number;
  observation: string;
}

export const TransactionsPage: React.FC<TransactionsPageProps> = ({
  uid,
  actorEmail,
  operations,
  beneficiaries,
  settings,
  onNotify,
}) => {
  const activeOperations = useMemo(
    () => operations.filter((op) => op.status === 'active' && op.totalRemainingQty > 0),
    [operations]
  );

  // Mode selector: choice screen vs existing operation flow vs general transaction flow
  const [txMode, setTxMode] = useState<'select' | 'operation' | 'general'>('select');

  // Step 1..4 state (operation mode)
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedOpId, setSelectedOpId] = useState<string>('');
  const [confirmedOp, setConfirmedOp] = useState<Operation | null>(null);
  const [opSearch, setOpSearch] = useState('');

  // General transaction manual lines state
  const [generalLines, setGeneralLines] = useState<GeneralDraftLine[]>([]);
  const [genDesignation, setGenDesignation] = useState('');
  const [genReference, setGenReference] = useState('');
  const [genQuantity, setGenQuantity] = useState('1');
  const [genObservation, setGenObservation] = useState('');
  const [editingGenLineId, setEditingGenLineId] = useState<string | null>(null);
  const [generalStep, setGeneralStep] = useState<1 | 2 | 3>(1);
  const genDesigInputRef = useRef<HTMLInputElement | null>(null);

  // Step 2: Beneficiary selection
  const [showStep2Modal, setShowStep2Modal] = useState(false);
  const [benSearch, setBenSearch] = useState('');
  const [filterMatricule, setFilterMatricule] = useState('');
  const [filterName, setFilterName] = useState('');
  const [selectedBenId, setSelectedBenId] = useState<string>('');
  const [confirmedBen, setConfirmedBen] = useState<Beneficiary | null>(null);
  const [benPage, setBenPage] = useState(1);

  // Exceptional new beneficiary modal
  const [showQuickBenModal, setShowQuickBenModal] = useState(false);
  const [newBenFullName, setNewBenFullName] = useState('');
  const [newBenMatricule, setNewBenMatricule] = useState('');
  const [newBenRole, setNewBenRole] = useState('');
  const [newBenDirection, setNewBenDirection] = useState('');
  const [newBenDepartment, setNewBenDepartment] = useState('');
  const [newBenService, setNewBenService] = useState('');
  const [newBenPhone, setNewBenPhone] = useState('');
  const [savingQuickBen, setSavingQuickBen] = useState(false);

  // Step 3: Multi-item Search, Pick & Summary Table
  const [opItems, setOpItems] = useState<OperationItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [articleSearch, setArticleSearch] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [pickedItemId, setPickedItemId] = useState<string>('');
  const [pickedQty, setPickedQty] = useState<string>('1');
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const searchDropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [delivererName, setDelivererName] = useState('');
  const [location, setLocation] = useState('Taounate');
  const [handoverDate, setHandoverDate] = useState(todayISO());
  const [handoverDateDisplay, setHandoverDateDisplay] = useState(() => formatDateFR(todayISO()));
  const nativeDatePickerRef = useRef<HTMLInputElement | null>(null);
  const [submittingTx, setSubmittingTx] = useState(false);

  // Step 4: Generated Receipt
  const [completedTx, setCompletedTx] = useState<{
    transaction: Transaction;
    items: TransactionItem[];
  } | null>(null);

  useEffect(() => {
    if (settings) {
      setDelivererName((prev) => prev || settings.defaultDelivererName || 'Gestionnaire');
      setLocation((prev) => {
        if (prev && prev !== 'Taounate' && prev !== 'Casablanca') return prev;
        if (!settings.city || settings.city === 'Casablanca') return 'Taounate';
        return settings.city;
      });
    }
  }, [settings]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchDropdownRef.current &&
        !searchDropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOps = useMemo(() => {
    const q = opSearch.trim().toLowerCase();
    if (!q) return activeOperations;
    return activeOperations.filter(
      (op) =>
        op.title.toLowerCase().includes(q) ||
        op.code.toLowerCase().includes(q)
    );
  }, [activeOperations, opSearch]);

  const filteredBeneficiaries = useMemo(() => {
    const q = benSearch.trim().toLowerCase();
    const mQ = filterMatricule.trim().toLowerCase();
    const nQ = filterName.trim().toLowerCase();
    return beneficiaries.filter((b) => {
      if (
        q &&
        !b.fullName.toLowerCase().includes(q) &&
        !b.matricule.toLowerCase().includes(q) &&
        !b.direction.toLowerCase().includes(q) &&
        !b.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (mQ && !b.matricule.toLowerCase().includes(mQ)) return false;
      if (nQ && !b.fullName.toLowerCase().includes(nQ)) return false;
      return true;
    });
  }, [beneficiaries, benSearch, filterMatricule, filterName]);

  const pagedBeneficiaries = paginate(filteredBeneficiaries, benPage, 8);

  const handleConfirmStep1 = async () => {
    const op = activeOperations.find((o) => o.id === selectedOpId);
    if (!op) {
      onNotify('warning', 'Sélection requise', 'Veuillez sélectionner une opération en cours.');
      return;
    }
    setConfirmedOp(op);
    setLoadingItems(true);
    try {
      const items = await getOperationItems(uid, op.id);
      setOpItems(items);
      setDraftLines([]);
      setArticleSearch('');
      setPickedItemId('');
      setPickedQty('1');
      setEditingLineId(null);
      setStep(2);
      setShowStep2Modal(true);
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

  const handleConfirmStep2 = () => {
    const ben = beneficiaries.find((b) => b.id === selectedBenId);
    if (!ben) {
      onNotify('warning', 'Sélection requise', 'Veuillez sélectionner un bénéficiaire.');
      return;
    }
    setConfirmedBen(ben);
    setShowStep2Modal(false);
    if (txMode === 'general') {
      setGeneralStep(2);
    } else {
      setStep(3);
    }
  };

  const handleQuickAddBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBenFullName.trim() || !newBenMatricule.trim()) {
      onNotify('error', 'Nom et matricule obligatoires.');
      return;
    }
    const existingDup = beneficiaries.find(
      (b) => b.matricule.trim().toLowerCase() === newBenMatricule.trim().toLowerCase()
    );
    if (existingDup) {
      onNotify(
        'error',
        'Matricule déjà existant',
        `Le matricule ${existingDup.matricule} appartient déjà à ${existingDup.fullName}.`
      );
      return;
    }
    setSavingQuickBen(true);
    try {
      const newId = await upsertBeneficiary({
        uid,
        actorEmail,
        data: {
          fullName: newBenFullName.trim(),
          matricule: newBenMatricule.trim(),
          role: newBenRole.trim(),
          direction: newBenDirection.trim(),
          department: newBenDepartment.trim(),
          service: newBenService.trim(),
          phone: newBenPhone.trim(),
          customValues: {},
        },
      });
      setSelectedBenId(newId);
      setShowQuickBenModal(false);
      setNewBenFullName('');
      setNewBenMatricule('');
      setNewBenRole('');
      setNewBenDirection('');
      setNewBenDepartment('');
      setNewBenService('');
      setNewBenPhone('');
      onNotify('success', 'Bénéficiaire ajouté et sélectionné.');
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec de l’ajout.');
    } finally {
      setSavingQuickBen(false);
    }
  };

  const itemMap = useMemo(() => {
    const map = new Map<string, OperationItem>();
    opItems.forEach((i) => map.set(i.id, i));
    return map;
  }, [opItems]);

  const availableOpItems = useMemo(
    () => opItems.filter((i) => i.remainingQty > 0),
    [opItems]
  );

  const filteredDropdownItems = useMemo(() => {
    const q = articleSearch.trim().toLowerCase();
    if (!q) return availableOpItems;
    return availableOpItems.filter((item) => {
      if (item.designation.toLowerCase().includes(q)) return true;
      if (item.reference.toLowerCase().includes(q)) return true;
      if (item.observation.toLowerCase().includes(q)) return true;
      return Object.values(item.values || {}).some((val) =>
        String(val ?? '').toLowerCase().includes(q)
      );
    });
  }, [availableOpItems, articleSearch]);

  const pickedItem = useMemo(
    () => (pickedItemId ? itemMap.get(pickedItemId) || null : null),
    [pickedItemId, itemMap]
  );

  const existingLineForPicked = useMemo(
    () =>
      pickedItem
        ? draftLines.find((l) => l.operationItemId === pickedItem.id) || null
        : null,
    [pickedItem, draftLines]
  );

  const handleSelectFromDropdown = (item: OperationItem) => {
    setPickedItemId(item.id);
    setArticleSearch(
      item.reference ? `${item.designation} (${item.reference})` : item.designation
    );
    const already = draftLines.find((l) => l.operationItemId === item.id);
    setPickedQty(already ? String(already.quantity) : '1');
    setDropdownOpen(false);
  };

  const handleAddOrUpdatePickedArticle = () => {
    if (!pickedItem) {
      onNotify('warning', 'Article requis', 'Sélectionnez un article dans la liste déroulante.');
      return;
    }
    const qty = Number(pickedQty);
    if (Number.isNaN(qty) || qty <= 0) {
      onNotify('error', 'Quantité invalide', 'La quantité à remettre doit être strictement supérieure à zéro.');
      return;
    }
    if (qty > pickedItem.remainingQty) {
      onNotify(
        'error',
        'Stock insuffisant',
        `La quantité demandée (${qty}) dépasse le stock restant (${pickedItem.remainingQty}) pour « ${pickedItem.designation} ».`
      );
      return;
    }

    if (existingLineForPicked) {
      setDraftLines((prev) =>
        prev.map((l) =>
          l.operationItemId === pickedItem.id ? { ...l, quantity: qty } : l
        )
      );
      onNotify(
        'info',
        'Quantité mise à jour',
        `La ligne « ${pickedItem.designation} » a été actualisée à ${qty} unité(s) sans doublon.`
      );
    } else {
      setDraftLines((prev) => [
        ...prev,
        { lineId: generateId('ln'), operationItemId: pickedItem.id, quantity: qty },
      ]);
    }

    // Reset search & selection for immediate next article
    setPickedItemId('');
    setArticleSearch('');
    setPickedQty('1');
    setDropdownOpen(false);
    setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const handleRemoveLine = (lineId: string) => {
    setDraftLines((prev) => prev.filter((l) => l.lineId !== lineId));
    if (editingLineId === lineId) setEditingLineId(null);
  };

  const handleLineQtyChange = (lineId: string, val: string) => {
    const parsed = val === '' ? 0 : Number(val);
    setDraftLines((prev) =>
      prev.map((l) =>
        l.lineId === lineId ? { ...l, quantity: Number.isNaN(parsed) ? 0 : parsed } : l
      )
    );
  };

  const stockValidationErrors = useMemo(() => {
    const errors: string[] = [];
    if (draftLines.length === 0) {
      errors.push('Sélectionnez et ajoutez au moins un article à remettre.');
      return errors;
    }
    draftLines.forEach((l, idx) => {
      const opItem = itemMap.get(l.operationItemId);
      if (!opItem) {
        errors.push(`Ligne ${idx + 1} : article introuvable.`);
        return;
      }
      if (Number.isNaN(l.quantity) || l.quantity <= 0) {
        errors.push(`« ${opItem.designation} » : la quantité à remettre doit être supérieure à 0.`);
      } else if (l.quantity > opItem.remainingQty) {
        errors.push(
          `« ${opItem.designation} » : quantité demandée (${l.quantity}) supérieure à la quantité disponible (${opItem.remainingQty}).`
        );
      }
    });
    return errors;
  }, [draftLines, itemMap]);

  const totalSelectedQuantity = useMemo(
    () => draftLines.reduce((sum, l) => sum + (l.quantity > 0 ? l.quantity : 0), 0),
    [draftLines]
  );

  const parseFrenchDateToISO = (val: string): string | null => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(val.trim());
    if (!m) return null;
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
      return null;
    }
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
      return null;
    }
    return `${m[3]}-${m[2]}-${m[1]}`;
  };

  const isHandoverDateValid = useMemo(
    () => parseFrenchDateToISO(handoverDateDisplay) !== null,
    [handoverDateDisplay]
  );

  const handleHandoverDateTextChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d/]/g, '').slice(0, 10);
    let formatted = cleaned;
    if (!cleaned.includes('/') && cleaned.length > 2) {
      const digits = cleaned.slice(0, 8);
      if (digits.length <= 4) {
        formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
      } else {
        formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
      }
    }
    setHandoverDateDisplay(formatted);
    const iso = parseFrenchDateToISO(formatted);
    if (iso) {
      setHandoverDate(iso);
    }
  };

  const handleSaveTransaction = async () => {
    if (submittingTx) return; // Prevent double click
    if (!confirmedOp || !confirmedBen) return;
    if (stockValidationErrors.length > 0) {
      onNotify('error', 'Contrôle des quantités', stockValidationErrors[0]);
      return;
    }
    if (!delivererName.trim()) {
      onNotify('error', 'Le nom du remettant est obligatoire.');
      return;
    }
    const validIsoDate = parseFrenchDateToISO(handoverDateDisplay);
    if (!validIsoDate) {
      onNotify('error', 'Date invalide', 'Veuillez saisir une date valide au format JJ/MM/AAAA.');
      return;
    }

    const linesPayload = draftLines
      .map((l) => {
        const opItem = itemMap.get(l.operationItemId);
        return opItem ? { operationItem: opItem, quantity: l.quantity } : null;
      })
      .filter((x): x is { operationItem: OperationItem; quantity: number } => x !== null);

    setSubmittingTx(true);
    try {
      const res = await createTransactionAtomic({
        uid,
        actorEmail,
        operation: confirmedOp,
        beneficiary: confirmedBen,
        delivererName: delivererName.trim(),
        location: location.trim() || 'Taounate',
        handoverDate: validIsoDate,
        lines: linesPayload,
      });

      setCompletedTx(res);
      setStep(4);
      onNotify(
        'success',
        'Transaction enregistrée avec succès',
        `Décharge N° ${res.transaction.receiptNumber} générée avec ${res.items.length} article(s).`
      );
    } catch (err) {
      onNotify(
        'error',
        'Transaction annulée (aucune modification enregistrée)',
        err instanceof Error ? err.message : 'Erreur lors de la mise à jour Firestore.'
      );
    } finally {
      setSubmittingTx(false);
    }
  };

  const resetTransactionFlow = () => {
    setStep(1);
    setSelectedOpId('');
    setConfirmedOp(null);
    setSelectedBenId('');
    setConfirmedBen(null);
    setOpItems([]);
    setDraftLines([]);
    setArticleSearch('');
    setPickedItemId('');
    setPickedQty('1');
    setEditingLineId(null);
    setCompletedTx(null);
    setShowStep2Modal(false);
    const today = todayISO();
    setHandoverDate(today);
    setHandoverDateDisplay(formatDateFR(today));
    setLocation(settings?.city && settings.city !== 'Casablanca' ? settings.city : 'Taounate');
  };

  const resetGeneralFlow = (returnToSelect = false) => {
    setGeneralStep(1);
    setSelectedBenId('');
    setConfirmedBen(null);
    setGeneralLines([]);
    setGenDesignation('');
    setGenReference('');
    setGenQuantity('1');
    setGenObservation('');
    setEditingGenLineId(null);
    setCompletedTx(null);
    setShowStep2Modal(!returnToSelect);
    const today = todayISO();
    setHandoverDate(today);
    setHandoverDateDisplay(formatDateFR(today));
    setLocation(settings?.city && settings.city !== 'Casablanca' ? settings.city : 'Taounate');
    if (returnToSelect) {
      setTxMode('select');
    }
  };

  const handleStartGeneralMode = () => {
    setTxMode('general');
    setGeneralStep(1);
    setSelectedBenId('');
    setConfirmedBen(null);
    setGeneralLines([]);
    setGenDesignation('');
    setGenReference('');
    setGenQuantity('1');
    setGenObservation('');
    setEditingGenLineId(null);
    setCompletedTx(null);
    setBenSearch('');
    setFilterMatricule('');
    setFilterName('');
    setBenPage(1);
    const today = todayISO();
    setHandoverDate(today);
    setHandoverDateDisplay(formatDateFR(today));
    setLocation(settings?.city && settings.city !== 'Casablanca' ? settings.city : 'Taounate');
    setShowStep2Modal(true);
  };

  const handleAddOrUpdateGeneralLine = () => {
    const cleanDesig = genDesignation.trim();
    if (!cleanDesig) {
      onNotify('warning', 'Désignation requise', 'Veuillez saisir la désignation de l’article.');
      return;
    }
    const qty = Number(genQuantity);
    if (Number.isNaN(qty) || qty <= 0) {
      onNotify('error', 'Quantité invalide', 'La quantité doit être strictement supérieure à zéro.');
      return;
    }

    if (editingGenLineId) {
      setGeneralLines((prev) =>
        prev.map((l) =>
          l.lineId === editingGenLineId
            ? {
                ...l,
                designation: cleanDesig,
                reference: genReference.trim(),
                quantity: qty,
                observation: genObservation.trim(),
              }
            : l
        )
      );
      setEditingGenLineId(null);
      onNotify('info', 'Article mis à jour', `La ligne « ${cleanDesig} » a été actualisée.`);
    } else {
      setGeneralLines((prev) => [
        ...prev,
        {
          lineId: generateId('gln'),
          designation: cleanDesig,
          reference: genReference.trim(),
          quantity: qty,
          observation: genObservation.trim(),
        },
      ]);
    }

    setGenDesignation('');
    setGenReference('');
    setGenQuantity('1');
    setGenObservation('');
    setTimeout(() => genDesigInputRef.current?.focus(), 0);
  };

  const handleEditGeneralLine = (line: GeneralDraftLine) => {
    setEditingGenLineId(line.lineId);
    setGenDesignation(line.designation);
    setGenReference(line.reference);
    setGenQuantity(String(line.quantity));
    setGenObservation(line.observation);
    setTimeout(() => genDesigInputRef.current?.focus(), 0);
  };

  const handleRemoveGeneralLine = (lineId: string) => {
    setGeneralLines((prev) => prev.filter((l) => l.lineId !== lineId));
    if (editingGenLineId === lineId) {
      setEditingGenLineId(null);
      setGenDesignation('');
      setGenReference('');
      setGenQuantity('1');
      setGenObservation('');
    }
  };

  const totalGeneralQuantity = useMemo(
    () => generalLines.reduce((sum, l) => sum + (l.quantity > 0 ? l.quantity : 0), 0),
    [generalLines]
  );

  const handleSaveGeneralTransaction = async () => {
    if (submittingTx) return;
    if (!confirmedBen) {
      onNotify('error', 'Bénéficiaire requis', 'Veuillez sélectionner un bénéficiaire.');
      return;
    }
    if (generalLines.length === 0) {
      onNotify('error', 'Articles requis', 'Ajoutez au moins un article à la transaction générale.');
      return;
    }
    const invalidLine = generalLines.find((l) => !l.designation.trim() || Number.isNaN(l.quantity) || l.quantity <= 0);
    if (invalidLine) {
      onNotify('error', 'Ligne invalide', 'Chaque article doit avoir une désignation et une quantité > 0.');
      return;
    }
    if (!delivererName.trim()) {
      onNotify('error', 'Le nom du remettant est obligatoire.');
      return;
    }
    const validIsoDate = parseFrenchDateToISO(handoverDateDisplay);
    if (!validIsoDate) {
      onNotify('error', 'Date invalide', 'Veuillez saisir une date valide au format JJ/MM/AAAA.');
      return;
    }

    setSubmittingTx(true);
    try {
      const res = await createGeneralTransactionAtomic({
        uid,
        actorEmail,
        beneficiary: confirmedBen,
        delivererName: delivererName.trim(),
        location: location.trim() || 'Taounate',
        handoverDate: validIsoDate,
        lines: generalLines.map((l) => ({
          designation: l.designation,
          reference: l.reference,
          quantity: l.quantity,
          observation: l.observation,
        })),
      });

      setCompletedTx(res);
      setGeneralStep(3);
      onNotify(
        'success',
        'Transaction générale enregistrée',
        `Décharge N° ${res.transaction.receiptNumber} générée avec ${res.items.length} article(s).`
      );
    } catch (err) {
      onNotify(
        'error',
        'Enregistrement impossible',
        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde Firestore.'
      );
    } finally {
      setSubmittingTx(false);
    }
  };

  if (txMode === 'select') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Transactions
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Choisissez le type de transaction que vous souhaitez enregistrer.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <button
            type="button"
            onClick={() => {
              resetTransactionFlow();
              setTxMode('operation');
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
                  Sélectionnez une opération en cours, choisissez un bénéficiaire et remettez des articles suivis en stock avec mise à jour automatique des quantités.
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8]">
              <span>Continuer avec une opération</span>
              <ArrowRight className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={handleStartGeneralMode}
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
                  Enregistrez une remise libre sans opération ni import Excel. Sélectionnez le bénéficiaire et saisissez manuellement vos articles (désignation, référence, quantité, observation).
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D4ED8]">
              <span>Créer une transaction générale</span>
              <ArrowRight className="w-4 h-4" />
            </div>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {txMode === 'general' ? 'Transaction générale' : 'Transactions'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {txMode === 'general'
              ? 'Sélectionnez le bénéficiaire, saisissez manuellement les articles à remettre et générez la décharge officielle.'
              : 'Enregistrez une remise d’articles en 4 étapes et générez immédiatement la décharge officielle.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (txMode === 'general') {
                resetGeneralFlow(true);
              } else {
                resetTransactionFlow();
                setTxMode('select');
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Changer de type</span>
          </button>
          {txMode === 'operation' && step > 1 && step < 4 && (
            <button
              type="button"
              onClick={resetTransactionFlow}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Recommencer une transaction
            </button>
          )}
          {txMode === 'general' && generalStep === 2 && (
            <button
              type="button"
              onClick={() => resetGeneralFlow(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Recommencer
            </button>
          )}
        </div>
      </div>

      {/* Stepper indicator */}
      {txMode === 'general' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { num: 1, label: 'Sélection du bénéficiaire' },
              { num: 2, label: 'Saisie des articles & vérification' },
              { num: 3, label: 'Décharge PDF' },
            ].map((s) => {
              const active = generalStep === s.num;
              const done = generalStep > s.num;
              return (
                <div
                  key={s.num}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
                    active
                      ? 'border-[#1D4ED8] bg-blue-50/70 text-[#0F1E36]'
                      : done
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-md flex items-center justify-center font-mono font-bold shrink-0 ${
                      active
                        ? 'bg-[#1D4ED8] text-white'
                        : done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {done ? <Check className="w-3.5 h-3.5" /> : s.num}
                  </span>
                  <span className="truncate">{s.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { num: 1, label: 'Sélection de l’opération' },
            { num: 2, label: 'Sélection du bénéficiaire' },
            { num: 3, label: 'Articles à remettre' },
            { num: 4, label: 'Décharge PDF' },
          ].map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <div
                key={s.num}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
                  active
                    ? 'border-[#1D4ED8] bg-blue-50/70 text-[#0F1E36]'
                    : done
                    ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-md flex items-center justify-center font-mono font-bold shrink-0 ${
                    active
                      ? 'bg-[#1D4ED8] text-white'
                      : done
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : s.num}
                </span>
                <span className="truncate">{s.label}</span>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* ÉTAPE 1 : SÉLECTION DE L'OPÉRATION */}
      {txMode === 'operation' && step === 1 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Étape 1 : Sélection de l’opération en cours
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Seules les opérations actives disposant d’articles en stock sont sélectionnables.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={opSearch}
                onChange={(e) => setOpSearch(e.target.value)}
                placeholder="Rechercher une opération..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          {filteredOps.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50">
              <FileCheck2 className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">
                Aucune opération en cours disponible
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Créez une nouvelle opération dans la rubrique « Opérations » pour démarrer une distribution.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredOps.map((op) => {
                const isSelected = selectedOpId === op.id;
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => setSelectedOpId(op.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-wrap items-center justify-between gap-4 ${
                      isSelected
                        ? 'border-[#1D4ED8] bg-blue-50/50'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-semibold text-[#1D4ED8]">
                          {op.code}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-xs text-slate-500">
                          Créée le {formatDateFR(op.createdAt || op.startDate)}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 mt-1 truncate">
                        {op.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-6 shrink-0 text-right">
                      <div>
                        <p className="text-xs text-slate-500">Articles disponibles</p>
                        <p className="text-sm font-bold font-mono tabular-nums text-slate-900">
                          {formatNumberFR(op.totalRemainingQty)} / {formatNumberFR(op.totalInitialQty)}
                        </p>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                          isSelected
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-slate-300'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleConfirmStep1}
              disabled={!selectedOpId || loadingItems}
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F1E36] text-white text-sm font-semibold rounded-lg hover:bg-[#193054] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <span>{loadingItems ? 'Chargement...' : 'CONFIRMER'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}


      {/* ÉTAPE 2 (RÉSUMÉ SI MODALE FERMÉE + MODALE DE SÉLECTION) */}
      {((txMode === 'operation' && step === 2) || (txMode === 'general' && generalStep === 1)) && !showStep2Modal && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
          <p className="text-sm text-slate-700">
            {txMode === 'general' ? (
              <>Mode sélectionné : <strong>Transaction générale</strong></>
            ) : (
              <>Opération sélectionnée : <strong>{confirmedOp?.title}</strong></>
            )}
          </p>
          <button
            type="button"
            onClick={() => setShowStep2Modal(true)}
            className="px-5 py-2.5 bg-[#0F1E36] text-white text-sm font-medium rounded-lg hover:bg-[#193054] cursor-pointer"
          >
            Ouvrir la sélection du bénéficiaire
          </button>
        </section>
      )}

      {showStep2Modal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {txMode === 'general'
                    ? 'Étape 1 : Sélection du bénéficiaire'
                    : 'Étape 2 : Sélection du bénéficiaire'}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {txMode === 'general'
                    ? 'Transaction générale (saisie manuelle des articles)'
                    : `Opération : ${confirmedOp?.code} — ${confirmedOp?.title}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickBenModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Ajouter exceptionnellement un bénéficiaire</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowStep2Modal(false)}
                  className="p-2 text-slate-400 hover:text-slate-700"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Search and Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={benSearch}
                    onChange={(e) => {
                      setBenSearch(e.target.value);
                      setBenPage(1);
                    }}
                    placeholder="Recherche globale..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <input
                  type="text"
                  value={filterMatricule}
                  onChange={(e) => {
                    setFilterMatricule(e.target.value);
                    setBenPage(1);
                  }}
                  placeholder="Filtrer par matricule..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={filterName}
                  onChange={(e) => {
                    setFilterName(e.target.value);
                    setBenPage(1);
                  }}
                  placeholder="Filtrer par nom..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              {filteredBeneficiaries.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50">
                  <p className="text-sm font-medium text-slate-700">
                    Aucun bénéficiaire trouvé
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Importez vos collaborateurs dans Paramètres ou utilisez le bouton d’ajout exceptionnel ci-dessus.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2.5 px-3 w-10"></th>
                        <th className="py-2.5 px-3 font-semibold">Nom et prénom</th>
                        <th className="py-2.5 px-3 font-semibold">Matricule</th>
                        <th className="py-2.5 px-3 font-semibold">Fonction</th>
                        <th className="py-2.5 px-3 font-semibold">Direction</th>
                        <th className="py-2.5 px-3 font-semibold">Département</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedBeneficiaries.rows.map((b) => {
                        const selected = selectedBenId === b.id;
                        return (
                          <tr
                            key={b.id}
                            onClick={() => setSelectedBenId(b.id)}
                            className={`border-b border-slate-100 cursor-pointer transition-colors ${
                              selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-2.5 px-3">
                              <input
                                type="radio"
                                name="selectedBeneficiary"
                                checked={selected}
                                onChange={() => setSelectedBenId(b.id)}
                              />
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900">{b.fullName}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-700">{b.matricule}</td>
                            <td className="py-2.5 px-3 text-slate-600">{b.role || '—'}</td>
                            <td className="py-2.5 px-3 text-slate-600">{b.direction || '—'}</td>
                            <td className="py-2.5 px-3 text-slate-600">{b.department || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {pagedBeneficiaries.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Page {pagedBeneficiaries.currentPage} sur {pagedBeneficiaries.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setBenPage((p) => Math.max(1, p - 1))}
                      disabled={pagedBeneficiaries.currentPage === 1}
                      className="px-3 py-1.5 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                    >
                      Précédent
                    </button>
                    <button
                      type="button"
                      onClick={() => setBenPage((p) => Math.min(pagedBeneficiaries.totalPages, p + 1))}
                      disabled={pagedBeneficiaries.currentPage === pagedBeneficiaries.totalPages}
                      className="px-3 py-1.5 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                    >
                      Suivant
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setShowStep2Modal(false);
                  if (txMode === 'general') {
                    setTxMode('select');
                  } else {
                    setStep(1);
                  }
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                {txMode === 'general' ? 'Retour au choix' : 'Retour à l’étape 1'}
              </button>
              <button
                type="button"
                onClick={handleConfirmStep2}
                disabled={!selectedBenId}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F1E36] text-white text-xs font-semibold rounded-lg hover:bg-[#193054] disabled:opacity-50 cursor-pointer"
              >
                <span>CONFIRMER</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODE TRANSACTION GÉNÉRALE — ÉTAPE 2 : SAISIE MANUELLE DES ARTICLES */}
      {txMode === 'general' && generalStep === 2 && confirmedBen && (
        <div className="space-y-6">
          {/* Context summary */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <p className="text-slate-500 font-medium">Type de transaction</p>
              <p className="text-sm font-bold text-slate-900">
                <span className="font-mono text-[#1D4ED8] mr-2">GEN</span>
                Transaction générale (sans opération)
              </p>
            </div>
            <div className="space-y-1 md:border-l md:border-slate-200 md:pl-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-slate-500 font-medium">Bénéficiaire</p>
                <p className="text-sm font-bold text-slate-900">
                  {confirmedBen.fullName}{' '}
                  <span className="font-mono text-xs font-normal text-slate-600">
                    ({confirmedBen.matricule})
                  </span>
                </p>
                <p className="text-slate-600 mt-0.5">
                  {[confirmedBen.role, confirmedBen.direction, confirmedBen.department]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGeneralStep(1);
                  setShowStep2Modal(true);
                }}
                className="text-xs font-medium text-[#1D4ED8] hover:underline shrink-0 cursor-pointer"
              >
                Changer
              </button>
            </div>
          </div>

          {/* Delivery metadata */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-slate-900 mb-4">
              Informations de remise
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nom du remettant <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={delivererName}
                  onChange={(e) => setDelivererName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Lieu de remise
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ex. : Taounate"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Date de remise <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={handoverDateDisplay}
                    onChange={(e) => handleHandoverDateTextChange(e.target.value)}
                    placeholder="JJ/MM/AAAA"
                    className={`w-full pl-3.5 pr-10 py-2 text-sm border rounded-lg font-mono tabular-nums ${
                      isHandoverDateValid ? 'border-slate-300' : 'border-red-500 bg-red-50'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const picker = nativeDatePickerRef.current;
                      if (!picker) return;
                      if (typeof picker.showPicker === 'function') {
                        picker.showPicker();
                      } else {
                        picker.focus();
                        picker.click();
                      }
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 rounded hover:bg-slate-100 cursor-pointer"
                    title="Choisir une date"
                    aria-label="Choisir une date"
                  >
                    <Calendar className="w-4 h-4" />
                  </button>
                  <input
                    ref={nativeDatePickerRef}
                    type="date"
                    tabIndex={-1}
                    aria-hidden="true"
                    value={handoverDate}
                    onChange={(e) => {
                      if (e.target.value) {
                        setHandoverDate(e.target.value);
                        setHandoverDateDisplay(formatDateFR(e.target.value));
                      }
                    }}
                    className="sr-only"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Manual article entry & summary table */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Étape 2 : Saisie manuelle des articles à remettre
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Renseignez directement chaque article ci-dessous (aucun fichier Excel requis). Vous pouvez ajouter, modifier ou supprimer des lignes avant validation.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end p-4 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Désignation de l’article <span className="text-red-600">*</span>
                </label>
                <input
                  ref={genDesigInputRef}
                  type="text"
                  value={genDesignation}
                  onChange={(e) => setGenDesignation(e.target.value)}
                  placeholder="Ex. : Clé de bureau, Ordinateur..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Référence
                </label>
                <input
                  type="text"
                  value={genReference}
                  onChange={(e) => setGenReference(e.target.value)}
                  placeholder="Ex. : REF-001"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Quantité <span className="text-red-600">*</span>
                </label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={genQuantity}
                  onChange={(e) => setGenQuantity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Observation (facultatif)
                </label>
                <input
                  type="text"
                  value={genObservation}
                  onChange={(e) => setGenObservation(e.target.value)}
                  placeholder="Remarque éventuelle..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div className="md:col-span-12 flex flex-wrap justify-end gap-2 pt-1">
                {editingGenLineId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGenLineId(null);
                      setGenDesignation('');
                      setGenReference('');
                      setGenQuantity('1');
                      setGenObservation('');
                    }}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    Annuler la modification
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddOrUpdateGeneralLine}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg hover:bg-[#1E40AF] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{editingGenLineId ? 'Mettre à jour la ligne' : 'Ajouter l’article'}</span>
                </button>
              </div>
            </div>

            {/* Summary table */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <h3 className="font-bold text-slate-800">
                  Tableau récapitulatif ({generalLines.length} ligne{generalLines.length > 1 ? 's' : ''})
                </h3>
                <span className="font-mono font-semibold text-slate-700">
                  Quantité totale : {formatNumberFR(totalGeneralQuantity)}
                </span>
              </div>

              {generalLines.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50 text-xs text-slate-500">
                  Aucun article ajouté pour le moment. Utilisez le formulaire ci-dessus pour saisir vos articles.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2.5 px-3 text-center w-12 font-semibold">N°</th>
                        <th className="py-2.5 px-3 font-semibold">Désignation</th>
                        <th className="py-2.5 px-3 font-semibold">Référence</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Quantité</th>
                        <th className="py-2.5 px-3 font-semibold">Observation</th>
                        <th className="py-2.5 px-3 text-right font-semibold w-44">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {generalLines.map((line, index) => (
                        <tr
                          key={line.lineId}
                          className={`border-b border-slate-100 ${
                            editingGenLineId === line.lineId ? 'bg-blue-50/60' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center font-mono text-slate-500">
                            {index + 1}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            {line.designation}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600">
                            {line.reference || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatNumberFR(line.quantity)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {line.observation || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleEditGeneralLine(line)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Modifier</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveGeneralLine(line.lineId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Supprimer</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Review summary before submit */}
            {generalLines.length > 0 && (
              <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 text-xs text-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#0F1E36]">
                    Vérification avant soumission
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Bénéficiaire : <strong>{confirmedBen.fullName}</strong> ({confirmedBen.matricule}) · Remettant : <strong>{delivererName || '—'}</strong> · Lieu : <strong>{location || 'Taounate'}</strong> · Date : <strong className="font-mono">{handoverDateDisplay}</strong>
                  </p>
                </div>
                <span className="font-mono font-bold text-[#0F1E36]">
                  {generalLines.length} article(s) · Total : {formatNumberFR(totalGeneralQuantity)}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setGeneralStep(1);
                  setShowStep2Modal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour</span>
              </button>

              <button
                type="button"
                onClick={handleSaveGeneralTransaction}
                disabled={submittingTx || generalLines.length === 0 || !isHandoverDateValid}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F1E36] text-white text-sm font-semibold rounded-lg hover:bg-[#193054] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {submittingTx ? 'Enregistrement sécurisé...' : 'ENREGISTRER LA TRANSACTION'}
                </span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ÉTAPE 3 : SÉLECTION DES ARTICLES À REMETTRE */}
      {txMode === 'operation' && step === 3 && confirmedOp && confirmedBen && (
        <div className="space-y-6">
          {/* Context summary */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <p className="text-slate-500 font-medium">Opération sélectionnée</p>
              <p className="text-sm font-bold text-slate-900">
                <span className="font-mono text-[#1D4ED8] mr-2">{confirmedOp.code}</span>
                {confirmedOp.title}
              </p>
            </div>
            <div className="space-y-1 md:border-l md:border-slate-200 md:pl-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-slate-500 font-medium">Bénéficiaire</p>
                <p className="text-sm font-bold text-slate-900">
                  {confirmedBen.fullName}{' '}
                  <span className="font-mono text-xs font-normal text-slate-600">
                    ({confirmedBen.matricule})
                  </span>
                </p>
                <p className="text-slate-600 mt-0.5">
                  {[confirmedBen.role, confirmedBen.direction, confirmedBen.department]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep(2);
                  setShowStep2Modal(true);
                }}
                className="text-xs font-medium text-[#1D4ED8] hover:underline shrink-0 cursor-pointer"
              >
                Changer
              </button>
            </div>
          </div>

          {/* Delivery metadata */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-slate-900 mb-4">
              Informations de remise
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nom du remettant <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={delivererName}
                  onChange={(e) => setDelivererName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Lieu de remise
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ex. : Taounate"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Date de remise <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={handoverDateDisplay}
                    onChange={(e) => handleHandoverDateTextChange(e.target.value)}
                    placeholder="JJ/MM/AAAA"
                    className={`w-full pl-3.5 pr-10 py-2 text-sm border rounded-lg font-mono tabular-nums ${
                      isHandoverDateValid ? 'border-slate-300' : 'border-red-500 bg-red-50'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const picker = nativeDatePickerRef.current;
                      if (!picker) return;
                      if (typeof picker.showPicker === 'function') {
                        picker.showPicker();
                      } else {
                        picker.focus();
                        picker.click();
                      }
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 rounded hover:bg-slate-100 cursor-pointer"
                    title="Choisir une date"
                    aria-label="Choisir une date"
                  >
                    <Calendar className="w-4 h-4" />
                  </button>
                  <input
                    ref={nativeDatePickerRef}
                    type="date"
                    tabIndex={-1}
                    aria-hidden="true"
                    value={handoverDate}
                    onChange={(e) => {
                      if (e.target.value) {
                        setHandoverDate(e.target.value);
                        setHandoverDateDisplay(formatDateFR(e.target.value));
                      }
                    }}
                    className="sr-only"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* A & B. Recherche avec liste déroulante dynamique + Ajout */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Étape 3 : Sélection multiple des articles à remettre
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Recherchez un article disponible, indiquez la quantité à remettre et cliquez sur « + Ajouter » pour constituer la liste de cette transaction unique.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              {/* Searchable Dropdown */}
              <div className="lg:col-span-7 relative" ref={searchDropdownRef}>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Rechercher un article
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={articleSearch}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setArticleSearch(e.target.value);
                      setPickedItemId('');
                      setDropdownOpen(true);
                    }}
                    placeholder="Rechercher un article (désignation, référence ou autre champ)..."
                    className="w-full pl-9 pr-9 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  />
                  {articleSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setArticleSearch('');
                        setPickedItemId('');
                        setDropdownOpen(true);
                        searchInputRef.current?.focus();
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      aria-label="Effacer la recherche"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {filteredDropdownItems.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">
                        Aucun article disponible ne correspond à votre recherche.
                      </div>
                    ) : (
                      filteredDropdownItems.slice(0, 60).map((item) => {
                        const inList = draftLines.find((l) => l.operationItemId === item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectFromDropdown(item)}
                            className="w-full text-left px-4 py-3 hover:bg-blue-50/60 transition-colors cursor-pointer flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900 truncate">
                                  {item.designation}
                                </span>
                                {item.reference && (
                                  <span className="font-mono text-xs text-[#1D4ED8]">
                                    {item.reference}
                                  </span>
                                )}
                              </div>
                              {inList && (
                                <p className="text-[11px] font-medium text-amber-700 mt-0.5">
                                  Déjà sélectionné dans le tableau (qté : {formatNumberFR(inList.quantity)})
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-4 text-xs shrink-0 font-mono tabular-nums">
                              <div className="text-right">
                                <span className="block text-[10px] font-sans text-slate-500">Initiale</span>
                                <span className="text-slate-700">{formatNumberFR(item.initialQty)}</span>
                              </div>
                              <div className="text-right">
                                <span className="block text-[10px] font-sans text-slate-500">Distribuée</span>
                                <span className="text-slate-700">{formatNumberFR(item.distributedQty)}</span>
                              </div>
                              <div className="text-right">
                                <span className="block text-[10px] font-sans text-slate-500">Restante</span>
                                <span className="font-bold text-emerald-700">
                                  {formatNumberFR(item.remainingQty)}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Quantity input & + Ajouter button */}
              {pickedItem ? (
                <>
                  <div className="lg:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Quantité à remettre{' '}
                      <span className="font-mono text-slate-500 font-normal">
                        (max {formatNumberFR(pickedItem.remainingQty)})
                      </span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={pickedItem.remainingQty}
                      step="any"
                      value={pickedQty}
                      onChange={(e) => setPickedQty(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddOrUpdatePickedArticle();
                        }
                      }}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <button
                      type="button"
                      onClick={handleAddOrUpdatePickedArticle}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{existingLineForPicked ? 'Mettre à jour' : 'Ajouter'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="lg:col-span-5 text-xs text-slate-500 py-2.5">
                  Cliquez sur le champ « Rechercher un article » pour choisir un article en stock.
                </div>
              )}
            </div>

            {pickedItem && existingLineForPicked && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Cet article figure déjà dans le tableau récapitulatif (quantité actuelle :{' '}
                <strong className="font-mono">{formatNumberFR(existingLineForPicked.quantity)}</strong>
                ). Valider actualisera sa ligne sans créer de doublon.
              </div>
            )}

            {/* C. Tableau récapitulatif des articles sélectionnés */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Tableau récapitulatif des articles sélectionnés
                </h3>
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span>
                    Lignes sélectionnées :{' '}
                    <strong className="font-mono text-slate-900">{draftLines.length}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Quantité totale à remettre :{' '}
                    <strong className="font-mono text-[#1D4ED8]">
                      {formatNumberFR(totalSelectedQuantity)}
                    </strong>
                  </span>
                </div>
              </div>

              {draftLines.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50/70">
                  <p className="text-sm font-medium text-slate-700">
                    Aucun article ajouté à la transaction
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Utilisez le champ « Rechercher un article » ci-dessus pour ajouter un ou plusieurs articles.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2.5 px-3 font-semibold w-12 text-center">N°</th>
                        <th className="py-2.5 px-3 font-semibold">Désignation</th>
                        <th className="py-2.5 px-3 font-semibold">Référence</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Quantité disponible</th>
                        <th className="py-2.5 px-3 font-semibold w-40">Quantité à remettre</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-44">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftLines.map((line, index) => {
                        const selectedItem = itemMap.get(line.operationItemId);
                        if (!selectedItem) return null;
                        const exceeds = line.quantity > selectedItem.remainingQty;
                        const invalidQty = line.quantity <= 0;
                        const projectedRemaining = Math.max(
                          0,
                          selectedItem.remainingQty - Math.max(0, line.quantity)
                        );
                        const isEditing = editingLineId === line.lineId;

                        return (
                          <tr key={line.lineId} className="border-b border-slate-100 hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 text-center font-mono text-slate-500">
                              {index + 1}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900">
                              {selectedItem.designation}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              {selectedItem.reference || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <span className="font-semibold text-slate-900">
                                {formatNumberFR(selectedItem.remainingQty)}
                              </span>
                              <span className="block text-[11px] text-slate-500">
                                reste après remise : {formatNumberFR(projectedRemaining)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                ref={(el) => {
                                  qtyInputRefs.current[line.lineId] = el;
                                }}
                                type="number"
                                min={1}
                                max={selectedItem.remainingQty}
                                step="any"
                                value={line.quantity || ''}
                                onChange={(e) => handleLineQtyChange(line.lineId, e.target.value)}
                                onFocus={() => setEditingLineId(line.lineId)}
                                onBlur={() => {
                                  if (editingLineId === line.lineId) setEditingLineId(null);
                                }}
                                className={`w-full px-2.5 py-1.5 border rounded-lg font-mono tabular-nums text-xs ${
                                  exceeds || invalidQty
                                    ? 'border-red-500 bg-red-50 text-red-900'
                                    : isEditing
                                    ? 'border-[#1D4ED8] bg-blue-50/40 ring-2 ring-[#1D4ED8]/20'
                                    : 'border-slate-300 bg-white'
                                }`}
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLineId(line.lineId);
                                    qtyInputRefs.current[line.lineId]?.focus();
                                    qtyInputRefs.current[line.lineId]?.select();
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                  title="Modifier la quantité"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Modifier</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLine(line.lineId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded cursor-pointer"
                                  title="Supprimer l'article"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Supprimer</span>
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
            </div>

            {stockValidationErrors.length > 0 && draftLines.length > 0 && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                <div className="space-y-1">
                  {stockValidationErrors.map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              </div>
            )}

            {/* D. Boutons Retour & ENREGISTRER LA TRANSACTION */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setStep(2);
                  setShowStep2Modal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour</span>
              </button>

              <button
                type="button"
                onClick={handleSaveTransaction}
                disabled={submittingTx || stockValidationErrors.length > 0}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F1E36] text-white text-sm font-semibold rounded-lg hover:bg-[#193054] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {submittingTx ? 'Enregistrement sécurisé...' : 'ENREGISTRER LA TRANSACTION'}
                </span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ÉTAPE 4 : FENÊTRE DE DÉCHARGE */}
      {((txMode === 'operation' && step === 4) || (txMode === 'general' && generalStep === 3)) &&
        completedTx &&
        settings && (
          <ReceiptModal
            transaction={completedTx.transaction}
            items={completedTx.items}
            settings={settings}
            onClose={() => {
              if (txMode === 'general') {
                resetGeneralFlow(true);
              } else {
                resetTransactionFlow();
              }
            }}
            onError={(msg) => onNotify('error', 'Erreur PDF', msg)}
          />
        )}

      {/* Quick Exceptional Beneficiary Creation Modal */}
      {showQuickBenModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-base font-bold text-slate-900">
                Ajouter un nouveau bénéficiaire
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickBenModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleQuickAddBeneficiary} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nom et prénom <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newBenFullName}
                    onChange={(e) => setNewBenFullName(e.target.value)}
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
                    value={newBenMatricule}
                    onChange={(e) => setNewBenMatricule(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fonction</label>
                  <input
                    type="text"
                    value={newBenRole}
                    onChange={(e) => setNewBenRole(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Direction</label>
                  <input
                    type="text"
                    value={newBenDirection}
                    onChange={(e) => setNewBenDirection(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Département</label>
                  <input
                    type="text"
                    value={newBenDepartment}
                    onChange={(e) => setNewBenDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Service</label>
                  <input
                    type="text"
                    value={newBenService}
                    onChange={(e) => setNewBenService(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Téléphone</label>
                  <input
                    type="text"
                    value={newBenPhone}
                    onChange={(e) => setNewBenPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowQuickBenModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingQuickBen}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] rounded-lg hover:bg-[#193054] disabled:opacity-60 cursor-pointer"
                >
                  {savingQuickBen ? 'Enregistrement...' : 'Enregistrer et sélectionner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
