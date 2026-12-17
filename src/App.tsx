/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { LoginPage } from './components/LoginPage';
import { ToastContainer } from './components/ToastContainer';
import { auth, OWNER_EMAIL } from './lib/firebase';
import { ArchivesPage } from './pages/ArchivesPage';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { OperationsPage } from './pages/OperationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import {
  ensureOwnerSetup,
  subscribeAuditLogs,
  subscribeBeneficiaries,
  subscribeOperations,
  subscribeSettings,
  subscribeTransactions,
} from './services/firestoreService';
import {
  AppSettings,
  AuditLog,
  Beneficiary,
  Operation,
  PageKey,
  ToastMessage,
  Transaction,
} from './types/models';
import { generateId } from './utils/format';

function MainApplication() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [ownerVerified, setOwnerVerified] = useState(false);

  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [loadingData, setLoadingData] = useState(true);

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, message?: string) => {
      const id = generateId('tst');
      setToasts((prev) => [...prev, { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (
        user &&
        user.emailVerified &&
        user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase()
      ) {
        try {
          await ensureOwnerSetup(user);
          setOwnerVerified(true);
        } catch (err) {
          console.error(err);
          setOwnerVerified(false);
        }
      } else {
        setOwnerVerified(false);
        setLoadingData(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = ownerVerified ? currentUser?.uid || null : null;

  useEffect(() => {
    if (!authReady || !uid) return;
    setLoadingData(true);

    const unsubSettings = subscribeSettings(uid, (data) => {
      setSettings(data);
    });
    const unsubOps = subscribeOperations(uid, (list) => {
      setOperations(list);
      setLoadingData(false);
    });
    const unsubBen = subscribeBeneficiaries(uid, setBeneficiaries);
    const unsubTx = subscribeTransactions(uid, setTransactions);
    const unsubLogs = subscribeAuditLogs(uid, setAuditLogs);

    return () => {
      unsubSettings();
      unsubOps();
      unsubBen();
      unsubTx();
      unsubLogs();
    };
  }, [authReady, uid]);

  const handleLogout = async () => {
    await signOut(auth);
    setActivePage('dashboard');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#0F1E36] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600 font-medium">
            Vérification de la session sécurisée...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser || !ownerVerified) {
    return (
      <>
        <LoginPage unauthorizedUser={currentUser} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const userName =
    currentUser.displayName || currentUser.email || 'Propriétaire';
  const actorEmail = currentUser.email || OWNER_EMAIL;

  return (
    <>
      <Layout
        activePage={activePage}
        onNavigate={setActivePage}
        userName={userName}
        settings={settings}
        onLogout={handleLogout}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            operations={operations}
            loading={loadingData}
            onNavigate={setActivePage}
          />
        )}

        {activePage === 'operations' && uid && (
          <OperationsPage
            uid={uid}
            actorEmail={actorEmail}
            onNotify={notify}
          />
        )}

        {activePage === 'transactions' && uid && (
          <TransactionsPage
            uid={uid}
            actorEmail={actorEmail}
            operations={operations}
            beneficiaries={beneficiaries}
            settings={settings}
            onNotify={notify}
          />
        )}

        {activePage === 'history' && uid && (
          <HistoryPage
            uid={uid}
            actorEmail={actorEmail}
            operations={operations}
            transactions={transactions}
            auditLogs={auditLogs}
            settings={settings}
            onNotify={notify}
          />
        )}

        {activePage === 'archives' && uid && (
          <ArchivesPage
            uid={uid}
            actorEmail={actorEmail}
            operations={operations}
            transactions={transactions}
            settings={settings}
            onNotify={notify}
          />
        )}

        {activePage === 'settings' && uid && (
          <SettingsPage
            uid={uid}
            actorEmail={actorEmail}
            beneficiaries={beneficiaries}
            settings={settings}
            auditLogs={auditLogs}
            onLogout={handleLogout}
            onNotify={notify}
          />
        )}
      </Layout>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApplication />
    </ErrorBoundary>
  );
}
