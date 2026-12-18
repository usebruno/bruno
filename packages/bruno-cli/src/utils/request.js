// Check for meaningful test() calls (not commented out or in strings)
const hasExecutableTestInScript = (script) => {
  if (!script) return false;

  // Remove single-line comments (// ...) and multi-line comments (/* ... */)
  let cleanScript = script
    .replace(/\/\/.*$/gm, '') // Remove line comments
    .replace(/\/\*[\s\S]*?\*\//g, ''); // Remove block comments

  // Remove string literals to avoid matching test() inside strings
  cleanScript = cleanScript
    .replace(/"(?:[^"\\]|\\.)*"/g, '""') // Remove double-quoted strings
    .replace(/'(?:[^'\\]|\\.)*'/g, '\'\'') // Remove single-quoted strings
    .replace(/`(?:[^`\\]|\\.)*`/g, '``'); // Remove template literals

  // Look for standalone test() calls (not object method calls like obj.test())
  // Find all test( occurrences and check they're not preceded by dots
  let hasValidTest = false;
  let searchFrom = 0;

  while (true) {
    const index = cleanScript.indexOf('test', searchFrom);
    if (index === -1) break;

    // Check if this looks like test( with optional whitespace
    const afterTest = cleanScript.substring(index + 4);
    if (/^\s*\(/.test(afterTest)) {
      // Found test( - check if it's not preceded by a dot
      if (index === 0 || cleanScript[index - 1] !== '.') {
        hasValidTest = true;
        break;
      }
    }

    searchFrom = index + 1;
  }

  return hasValidTest;
};

const hasScriptTests = (request) => [request?.tests, request?.script?.req, request?.script?.res].some(hasExecutableTestInScript);

// Follow the same collection/folder scopes as mergeScripts, without preparing or mutating requests.
const filterRequestsWithTests = (requestItems, collection) => {
  const collectionRoot = collection?.draft?.root || collection?.root || {};
  const testablePaths = new Set();

  const walk = (items, inheritedTests) => {
    for (const item of items || []) {
      if (item.type === 'folder') {
        const folderRoot = item?.draft || item?.root;
        walk(item.items, inheritedTests || hasScriptTests(folderRoot?.request));
      } else if (item.request && (inheritedTests || hasScriptTests(item.request) || item.request.assertions?.some((assertion) => assertion.enabled))) {
        testablePaths.add(item.pathname);
      }
    }
  };

  walk(collection.items, hasScriptTests(collectionRoot.request));
  return requestItems.filter((item) => testablePaths.has(item.pathname));
};

module.exports = {
  hasExecutableTestInScript,
  filterRequestsWithTests
};
