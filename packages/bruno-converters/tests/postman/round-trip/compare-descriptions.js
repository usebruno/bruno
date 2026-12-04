const descriptionToText = (description) => {
  if (description && typeof description === 'object') {
    return description.content || '';
  }
  return description || '';
};

const isFolder = (item) => Array.isArray(item.item);

const describeEntries = (entries = [], label) =>
  entries.map((entry) => [`${label} ${entry.key}`, descriptionToText(entry.description)]);

const describeRequest = (request = {}, requestPath) => [
  [requestPath, descriptionToText(request.description)],
  ...describeEntries(request.header, `${requestPath} header`),
  ...describeEntries(request.url?.query, `${requestPath} query`),
  ...describeEntries(request.url?.variable, `${requestPath} path`),
  ...describeEntries(request.body?.urlencoded, `${requestPath} urlencoded`),
  ...describeEntries(request.body?.formdata, `${requestPath} formdata`)
];

const describeItems = (items = [], parentPath) =>
  items.flatMap((item) => {
    const itemPath = `${parentPath} / ${item.name}`;
    if (isFolder(item)) {
      return [[itemPath, descriptionToText(item.description)], ...describeItems(item.item, itemPath)];
    }
    return describeRequest(item.request, itemPath);
  });

const numberRepeatedNodes = (descriptions) => {
  const occurrences = {};
  return descriptions.map(([node, text]) => {
    occurrences[node] = (occurrences[node] ?? 0) + 1;
    return [occurrences[node] > 1 ? `${node} #${occurrences[node]}` : node, text];
  });
};

const collectDescriptions = (collection) => {
  const descriptions = numberRepeatedNodes([
    ['collection', descriptionToText(collection.info?.description)],
    ...describeEntries(collection.variable, 'collection variable'),
    ...describeItems(collection.item, 'collection')
  ]);
  return Object.fromEntries(descriptions.filter(([, text]) => text !== ''));
};

export const diffDescriptionNodes = (originalCollection, roundTrippedCollection) => {
  const original = collectDescriptions(originalCollection);
  const roundTripped = collectDescriptions(roundTrippedCollection);
  const allNodes = Object.keys({ ...original, ...roundTripped });

  return allNodes
    .map((node) => ({ node, original: original[node] ?? '', roundTripped: roundTripped[node] ?? '' }))
    .filter((diff) => diff.original !== diff.roundTripped);
};
