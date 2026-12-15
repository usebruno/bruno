import { DiffKind } from '../../common/diff-kind';

// Kept apart from transformDescription so a bug in the importer cannot hide on both sides of the diff.
const descriptionToText = (description) => {
  if (description && typeof description === 'object') {
    const { content } = description;
    if (content === undefined || content === null) {
      return '';
    }
    return typeof content === 'string' ? content : JSON.stringify(content);
  }
  return description || '';
};

const isFolder = (item) => Array.isArray(item.item);

const formatSegment = (kind, name) => `${kind} ${JSON.stringify(name ?? '')}`;

const labelSiblings = (siblings, segmentOf) => {
  const segments = siblings.map(segmentOf);
  const totals = new Map();
  segments.forEach((segment) => totals.set(segment, (totals.get(segment) ?? 0) + 1));

  const seen = new Map();
  return segments.map((segment) => {
    if (totals.get(segment) === 1) {
      return segment;
    }
    const occurrence = (seen.get(segment) ?? 0) + 1;
    seen.set(segment, occurrence);
    return `${segment} #${occurrence}`;
  });
};

const collectEntryDescriptions = (entries = [], kind, parentPath) => {
  const labels = labelSiblings(entries, (entry) => formatSegment(kind, entry.key));
  return entries.map((entry, index) => [[...parentPath, labels[index]], descriptionToText(entry.description)]);
};

const collectRequestDescriptions = (request = {}, requestPath) => [
  [requestPath, descriptionToText(request.description)],
  ...collectEntryDescriptions(request.header, 'header', requestPath),
  ...collectEntryDescriptions(request.url?.query, 'query', requestPath),
  ...collectEntryDescriptions(request.url?.variable, 'path', requestPath),
  ...collectEntryDescriptions(request.body?.urlencoded, 'urlencoded', requestPath),
  ...collectEntryDescriptions(request.body?.formdata, 'formdata', requestPath)
];

const collectItemDescriptions = (items = [], parentPath) => {
  const labels = labelSiblings(items, (item) => formatSegment(isFolder(item) ? 'folder' : 'request', item.name));
  return items.flatMap((item, index) => {
    const itemPath = [...parentPath, labels[index]];
    if (isFolder(item)) {
      return [[itemPath, descriptionToText(item.description)], ...collectItemDescriptions(item.item, itemPath)];
    }
    return collectRequestDescriptions(item.request, itemPath);
  });
};

const collectDescriptions = (collection) =>
  Object.fromEntries(
    [
      [['collection'], descriptionToText(collection.info?.description)],
      ...collectEntryDescriptions(collection.variable, 'variable', []),
      ...collectItemDescriptions(collection.item, [])
    ]
      .filter(([, text]) => text !== '')
      .map(([path, text]) => [path.join(' > '), text])
  );

export const diffDescriptionNodes = (originalCollection, roundTrippedCollection) => {
  const original = collectDescriptions(originalCollection);
  const roundTripped = collectDescriptions(roundTrippedCollection);
  const nodes = [...new Set([...Object.keys(original), ...Object.keys(roundTripped)])].sort();

  return nodes.flatMap((node) => {
    if (!(node in roundTripped)) {
      return [{ node, kind: DiffKind.KEY_MISSING_IN_ROUNDTRIP, original: original[node] }];
    }
    if (!(node in original)) {
      return [{ node, kind: DiffKind.KEY_ONLY_IN_ROUNDTRIP, roundTripped: roundTripped[node] }];
    }
    if (original[node] !== roundTripped[node]) {
      return [{ node, kind: DiffKind.VALUE_MISMATCH, original: original[node], roundTripped: roundTripped[node] }];
    }
    return [];
  });
};
