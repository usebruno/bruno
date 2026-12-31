const { loadSpecMetadata, saveSpecMetadata } = require('./openapi-spec-metadata');

const AUTO_CHECK_INTERVALS = [5, 15, 30, 60];
const DEFAULT_AUTO_CHECK_INTERVAL = 5;
const APPROVAL_FIELDS = ['approvedSource', 'dismissedSource', 'autoCheck', 'autoCheckInterval'];

const toAutoCheckInterval = (value) => (AUTO_CHECK_INTERVALS.includes(value) ? value : DEFAULT_AUTO_CHECK_INTERVAL);

const pickApproval = (entry) => Object.fromEntries(APPROVAL_FIELDS.filter((field) => entry && field in entry).map((field) => [field, entry[field]]));

const withoutApproval = (entry) => Object.fromEntries(Object.entries(entry || {}).filter(([field]) => !APPROVAL_FIELDS.includes(field)));

// Kept in app data so a collection file can never approve its own source or turn auto check on.
// Owns only the approval fields of a collection's spec entry in specs/metadata.json; the rest of the entry
// belongs to the spec cache. Only the first spec is used today.
class OpenApiSyncSourcesStore {
  get(collectionPath) {
    const approval = pickApproval(loadSpecMetadata()[collectionPath]?.[0]);
    return Object.keys(approval).length > 0 ? approval : null;
  }

  set(collectionPath, record) {
    const metadata = loadSpecMetadata();
    const [first, ...rest] = metadata[collectionPath] || [];
    metadata[collectionPath] = [{ ...withoutApproval(first), ...pickApproval(record) }, ...rest];
    saveSpecMetadata(metadata);
  }

  collectionPaths() {
    return Object.entries(loadSpecMetadata())
      .filter(([, entries]) => Object.keys(pickApproval(entries?.[0])).length > 0)
      .map(([collectionPath]) => collectionPath);
  }

  remove(collectionPath) {
    const metadata = loadSpecMetadata();
    const [first, ...rest] = metadata[collectionPath] || [];
    if (!first || Object.keys(pickApproval(first)).length === 0) return;
    // An entry that only held the approval has no spec behind it, so it goes with the approval.
    const remaining = first.filename ? [withoutApproval(first), ...rest] : rest;
    if (remaining.length > 0) {
      metadata[collectionPath] = remaining;
    } else {
      delete metadata[collectionPath];
    }
    saveSpecMetadata(metadata);
  }
}

module.exports = {
  OpenApiSyncSourcesStore,
  toAutoCheckInterval
};
