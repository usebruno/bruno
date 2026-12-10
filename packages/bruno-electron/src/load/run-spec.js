/**
 * Prepares the collection snapshot a load run or capacity estimate sends to
 * its workers.
 *
 * The renderer's collection carries UI state the engine never reads: stored
 * responses and timelines of past requests, examples, runner results. Each
 * worker gets its own copy of the snapshot, so that data is multiplied by the
 * worker count; in Electron all of a process's workers share one JavaScript
 * memory area, so a large snapshot can exhaust it. Only what the request
 * pipeline reads is kept.
 */
const { pick, omit } = require('lodash');

const ITEM_FIELDS = ['uid', 'name', 'type', 'seq', 'pathname', 'filename', 'request', 'settings', 'root', 'tags', 'isTransient'];
const UI_STATE_FIELDS = ['response', 'examples', 'timeline', 'requestState', 'requestSent', 'requestUid', 'testResults', 'assertionResults', 'preRequestTestResults', 'postResponseTestResults', 'cancelTokenUid'];

const slimItem = (item) => {
  const slim = pick(item, ITEM_FIELDS);
  if (item.draft) slim.draft = omit(item.draft, [...UI_STATE_FIELDS, 'items', 'draft']);
  if (Array.isArray(item.items)) slim.items = item.items.map(slimItem);
  return slim;
};

const slimCollectionForRun = (collection) => ({
  ...pick(collection, ['uid', 'name', 'pathname', 'format', 'root', 'brunoConfig', 'securityConfig', 'promptVariables', 'globalEnvironmentVariables', 'oauth2Credentials']),
  ...(collection.draft ? { draft: pick(collection.draft, ['root', 'brunoConfig']) } : {}),
  items: (collection.items || []).map(slimItem)
});

module.exports = { slimCollectionForRun };
