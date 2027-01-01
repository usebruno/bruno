import { get } from 'lodash';
import {
  getTreePathFromCollectionToItem
} from 'utils/collections/index';
import { AUTH_MODES } from 'utils/common/constants';

// Resolve inherited auth by traversing up the folder hierarchy
export const resolveInheritedAuth = (item, collection, scanContext = null) => {
  if (scanContext?.inheritedAuthByItemUid?.has(item.uid)) {
    return scanContext.inheritedAuthByItemUid.get(item.uid);
  }

  const mergedRequest = {
    ...(item.request || {}),
    ...(item.draft?.request || {})
  };

  const authMode = mergedRequest.auth?.mode;

  // If auth is not inherit or no auth defined, return the merged request as is
  if (!authMode || authMode !== 'inherit') {
    if (scanContext?.inheritedAuthByItemUid) {
      scanContext.inheritedAuthByItemUid.set(item.uid, mergedRequest);
    }
    return mergedRequest;
  }

  // Get the tree path from collection to item
  const requestTreePath = scanContext?.treePathsByItemUid?.get(item.uid)
    ?? getTreePathFromCollectionToItem(collection, item);

  // Default to collection auth
  const collectionRoot = collection?.draft?.root || collection?.root || {};
  const collectionAuth = get(collectionRoot, 'request.auth', { mode: 'none' });
  let effectiveAuth = collectionAuth;

  // Walk ancestor folders from deepest up; pick the first one with a concrete auth mode (skip 'none'/'inherit').
  for (let idx = requestTreePath.length - 1; idx >= 0; idx--) {
    const i = requestTreePath[idx];
    if (i.type === 'folder') {
      const folderAuth = i?.draft ? get(i, 'draft.request.auth') : get(i, 'root.request.auth');
      if (folderAuth && folderAuth.mode && folderAuth.mode !== 'none' && folderAuth.mode !== 'inherit') {
        effectiveAuth = folderAuth;
        break;
      }
    }
  }

  const resolvedRequest = {
    ...mergedRequest,
    auth: effectiveAuth
  };

  if (scanContext?.inheritedAuthByItemUid) {
    scanContext.inheritedAuthByItemUid.set(item.uid, resolvedRequest);
  }

  return resolvedRequest;
};

export const getEffectiveAuthSource = (collection, item) => {
  const authMode = item?.draft
    ? get(item, 'draft.request.auth.mode')
    : (get(item, 'request.auth.mode') ?? get(item, 'root.request.auth.mode'));
  if (authMode !== AUTH_MODES.INHERIT) return null;

  const collectionRoot = collection?.draft?.root || collection?.root || {};
  const collectionAuth = get(collectionRoot, 'request.auth');
  let effectiveSource = {
    type: 'collection',
    name: 'Collection',
    uid: collection?.uid,
    auth: collectionAuth
  };

  const requestTreePath = getTreePathFromCollectionToItem(collection, item);
  for (let idx = requestTreePath.length - 1; idx >= 0; idx--) {
    const i = requestTreePath[idx];
    if (i?.uid === item?.uid) continue;
    if (i?.type !== 'folder') continue;
    const folderAuth = i?.draft ? get(i, 'draft.request.auth') : get(i, 'root.request.auth');
    if (!folderAuth || !folderAuth.mode) continue;
    if (folderAuth.mode === AUTH_MODES.INHERIT) continue;
    effectiveSource = {
      type: 'folder',
      name: i.name,
      uid: i.uid,
      auth: folderAuth
    };
    break;
  }

  return effectiveSource;
};

// Mirrors the matching in bruno-electron's ipc/network/cert-utils.js, so a certificate is reported as
// matching exactly when it would be sent. Tightening the pattern here alone would misreport it.
export const getClientCertDomainRegex = (domain) => {
  if (typeof domain !== 'string' || !domain) return null;

  return new RegExp(
    '^(https:\\/\\/|grpc:\\/\\/|grpcs:\\/\\/|ws:\\/\\/|wss:\\/\\/)?'
    + domain.replaceAll('.', '\\.').replaceAll('*', '.*')
  );
};

export const findMatchingClientCert = (requestUrl, certs = []) => {
  if (typeof requestUrl !== 'string' || !requestUrl) return null;

  for (const cert of certs || []) {
    if (cert?.disabled) continue;

    try {
      const hostRegex = getClientCertDomainRegex(cert?.domain);
      if (hostRegex && hostRegex.test(requestUrl)) {
        return cert;
      }
    } catch (err) {
      // Ignore malformed domain patterns so one bad cert doesn't break the panel
    }
  }

  return null;
};

export const getConfiguredClientCertificates = (collection, preferences) => {
  const collectionCerts = collection?.draft?.brunoConfig
    ? get(collection, 'draft.brunoConfig.clientCertificates.certs', [])
    : get(collection, 'brunoConfig.clientCertificates.certs', []);
  const globalCerts = get(preferences, 'request.clientCertificates.certs', []);

  return [
    ...(Array.isArray(collectionCerts) ? collectionCerts : []),
    ...(Array.isArray(globalCerts) ? globalCerts : [])
  ];
};

// Returns true when an item actually has auth applied — resolves `inherit` up
// the chain, then checks that the effective mode is set, not 'none', and (if a
// supportedModes list is passed) is one the protocol can apply.
export const hasEffectiveAuth = (collection, item, supportedModes) => {
  const auth = item?.draft
    ? get(item, 'draft.request.auth')
    : (get(item, 'request.auth') ?? get(item, 'root.request.auth'));
  const mode = auth?.mode === AUTH_MODES.INHERIT
    ? getEffectiveAuthSource(collection, item)?.auth?.mode
    : auth?.mode;
  if (!mode || mode === AUTH_MODES.NONE) return false;
  if (supportedModes && !supportedModes.includes(mode)) return false;
  return true;
};
