# Spécification de Sécurité Firestore — GESTION DES DÉCHARGES

## 1. Invariants de Données et d'Accès

1. **Propriétaire Unique Strict** : Seul le compte authentifié avec `request.auth.token.email_verified == true` et `request.auth.token.email == 'srm.parc@gmail.com'` peut lire ou écrire dans la base. Aucune inscription publique, aucune lecture anonyme, aucun accès par d'autres utilisateurs.
2. **Intégrité d'Identité (`ownerUid`)** : Tout document créé ou mis à jour doit porter `ownerUid == request.auth.uid`, et `ownerUid` est immuable après création.
3. **Intégrité Relationnelle et Contrôle des Stocks** :
   - Un article d'opération (`/operations/{operationId}/items/{itemId}`) ne peut exister sans son opération parente appartenant au propriétaire, et doit respecter `initialQty > 0`, `distributedQty >= 0`, `remainingQty >= 0`, et `distributedQty + remainingQty == initialQty`.
   - Une transaction (`/transactions/{transactionId}`) doit référencer une opération existante et un bénéficiaire existant appartenant au propriétaire.
   - Une transaction annulée (`status == 'cancelled'`) est verrouillée en état terminal (aucune modification ou suppression ultérieure possible).
4. **Traçabilité Immuable (`auditLogs`)** : Les entrées du journal d'audit peuvent uniquement être créées avec un horodatage serveur (`createdAt == request.time`), jamais modifiées ni supprimées.
5. **Horodatage Serveur (`request.time`)** : `createdAt` sur création et `updatedAt` sur création/mise à jour doivent strictement correspondre à `request.time`.

## 2. Les 12 Payloads Malveillants ("Dirty Dozen")

1. **Lecture anonyme sur `/operations`** : Un client non authentifié tente de lister `operations`. -> `PERMISSION_DENIED`
2. **Usurpation d'e-mail non vérifié** : Un utilisateur connecté avec `email: 'srm.parc@gmail.com'` mais `email_verified: false` tente de lire `/settings/general`. -> `PERMISSION_DENIED`
3. **Accès par un autre compte Google vérifié** : Un utilisateur connecté avec `email: 'autre@gmail.com'`, `email_verified: true` tente de lire `/beneficiaries`. -> `PERMISSION_DENIED`
4. **Shadow Field Injection sur `/operations`** : Le propriétaire envoie un champ caché `isAdmin: true` lors de la création d'une opération. -> `PERMISSION_DENIED`
5. **Falsification de `ownerUid`** : Le propriétaire tente de créer un bénéficiaire avec `ownerUid: 'autre_uid'`. -> `PERMISSION_DENIED`
6. **Dépassement de stock dans `/operations/{id}/items/{itemId}`** : Tentative d'écrire `distributedQty: 120, initialQty: 100, remainingQty: -20`. -> `PERMISSION_DENIED`
7. **ID Path Poisoning** : Tentative d'écriture sur `/beneficiaries/id$invalid!123` ou un ID > 128 caractères. -> `PERMISSION_DENIED`
8. **Horodatage client falsifié** : Envoi d'une date `createdAt` client différente de `request.time` sur `/operations`. -> `PERMISSION_DENIED`
9. **Suppression d'une transaction validée** : Tentative de `delete` sur `/transactions/{transactionId}`. -> `PERMISSION_DENIED`
10. **Modification d'une transaction déjà annulée** : Tentative de `update` sur une transaction ayant `status == 'cancelled'`. -> `PERMISSION_DENIED`
11. **Altération du journal d'audit** : Tentative de `update` ou `delete` sur `/auditLogs/{logId}`. -> `PERMISSION_DENIED`
12. **Requête `list` sans filtre `ownerUid`** : Tentative de lister `/transactions` sans contraindre `ownerUid == request.auth.uid`. -> `PERMISSION_DENIED`
