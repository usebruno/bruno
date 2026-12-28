const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const { stringifyMockServer } = require('@usebruno/filestore');
const { createCollectionJsonFromPathname } = require('../../src/utils/collection');

const writeFile = (root, relativePath, content) => {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
};

const ymlRequest = (name) => `info:
  name: ${name}
  type: http
  seq: 1

http:
  method: GET
  url: https://api.example.com/${name}
`;

const bruRequest = (name) => `meta {
  name: ${name}
  type: http
  seq: 1
}

get {
  url: https://api.example.com/${name}
}
`;

const opencollectionConfig = (ignore) => `opencollection: "1.0.0"
info:
  name: Ignore List

extensions:
  bruno:
    ignore:
${ignore.map((entry) => `      - ${entry}`).join('\n')}
`;

const collectRequestPaths = (items, collectionPath) => {
  const paths = [];
  const visit = (list) => {
    for (const item of list) {
      if (item.type === 'folder') {
        visit(item.items);
      } else {
        paths.push(path.relative(collectionPath, item.pathname).split(path.sep).join('/'));
      }
    }
  };
  visit(items);
  return paths.sort();
};

const collectFolderPaths = (items, collectionPath) => {
  const paths = [];
  const visit = (list) => {
    for (const item of list) {
      if (item.type !== 'folder') continue;
      paths.push(path.relative(collectionPath, item.pathname).split(path.sep).join('/'));
      visit(item.items);
    }
  };
  visit(items);
  return paths.sort();
};

describe('createCollectionJsonFromPathname - ignore list', () => {
  let collectionPath;

  beforeEach(() => {
    collectionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-cli-ignore-list-'));
  });

  afterEach(() => {
    fs.rmSync(collectionPath, { recursive: true, force: true });
  });

  describe('yml collection', () => {
    it('skips a folder listed in the ignore list along with all of its requests', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig(['node_modules', '.git', 'drafts']));
      writeFile(collectionPath, 'users/get-user.yml', ymlRequest('get-user'));
      writeFile(collectionPath, 'drafts/try-this.yml', ymlRequest('try-this'));
      writeFile(collectionPath, 'drafts/nested/and-this.yml', ymlRequest('and-this'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectFolderPaths(collection.items, collectionPath)).toEqual(['users']);
      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['users/get-user.yml']);
    });

    it('skips a nested folder entry without touching its siblings', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig(['users/legacy']));
      writeFile(collectionPath, 'users/get-user.yml', ymlRequest('get-user'));
      writeFile(collectionPath, 'users/legacy/get-user-v1.yml', ymlRequest('get-user-v1'));
      writeFile(collectionPath, 'legacy/still-runs.yml', ymlRequest('still-runs'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectFolderPaths(collection.items, collectionPath)).toEqual(['legacy', 'users']);
      expect(collectRequestPaths(collection.items, collectionPath)).toEqual([
        'legacy/still-runs.yml',
        'users/get-user.yml'
      ]);
    });

    it('skips a single ignored request file', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig(['users/delete-user.yml']));
      writeFile(collectionPath, 'users/get-user.yml', ymlRequest('get-user'));
      writeFile(collectionPath, 'users/delete-user.yml', ymlRequest('delete-user'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['users/get-user.yml']);
    });

    it('keeps folders whose name only starts with an ignored entry', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig(['drafts']));
      writeFile(collectionPath, 'drafts/try-this.yml', ymlRequest('try-this'));
      writeFile(collectionPath, 'drafts-v2/keep-this.yml', ymlRequest('keep-this'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['drafts-v2/keep-this.yml']);
    });
  });

  describe('node_modules and .git', () => {
    it('skips folders named exactly node_modules or .git, even when the ignore list is empty', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig([]));
      writeFile(collectionPath, 'users/get-user.yml', ymlRequest('get-user'));
      writeFile(collectionPath, 'node_modules/some-package/request.yml', ymlRequest('from-package'));
      writeFile(collectionPath, 'users/node_modules/request.yml', ymlRequest('nested-package'));
      writeFile(collectionPath, '.git/request.yml', ymlRequest('from-git'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectFolderPaths(collection.items, collectionPath)).toEqual(['users']);
      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['users/get-user.yml']);
    });

    it('keeps folders whose name only contains node_modules', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig([]));
      writeFile(collectionPath, 'old_node_modules_tests/get-user.yml', ymlRequest('get-user'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['old_node_modules_tests/get-user.yml']);
    });

    it('loads a collection stored under a directory whose name contains node_modules', () => {
      const nestedCollectionPath = path.join(collectionPath, 'node_modules_cache', 'collection');
      writeFile(nestedCollectionPath, 'opencollection.yml', opencollectionConfig([]));
      writeFile(nestedCollectionPath, 'users/get-user.yml', ymlRequest('get-user'));

      const collection = createCollectionJsonFromPathname(nestedCollectionPath);

      expect(collectRequestPaths(collection.items, nestedCollectionPath)).toEqual(['users/get-user.yml']);
    });
  });

  describe('mocks folder', () => {
    it('skips mock-server files in mocks/ at the collection root without reporting them as skipped', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig([]));
      writeFile(collectionPath, 'users/get-user.yml', ymlRequest('get-user'));
      writeFile(collectionPath, 'mocks/users-api.yml', stringifyMockServer({ name: 'Users API', port: 4000 }, { format: 'yml' }));
      global.brunoSkippedFiles = [];

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectFolderPaths(collection.items, collectionPath)).toEqual(['users']);
      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['users/get-user.yml']);
      expect(global.brunoSkippedFiles).toEqual([]);
    });

    it('keeps a mocks folder nested below the collection root', () => {
      writeFile(collectionPath, 'opencollection.yml', opencollectionConfig([]));
      writeFile(collectionPath, 'users/mocks/get-mock-user.yml', ymlRequest('get-mock-user'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectFolderPaths(collection.items, collectionPath)).toEqual(['users', 'users/mocks']);
      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['users/mocks/get-mock-user.yml']);
    });
  });

  describe('bru collection', () => {
    it('skips folders and files listed in the bruno.json ignore list', () => {
      writeFile(
        collectionPath,
        'bruno.json',
        JSON.stringify({ version: '1', name: 'Ignore List', type: 'collection', ignore: ['node_modules', '.git', 'drafts', 'users/delete-user.bru'] })
      );
      writeFile(collectionPath, 'users/get-user.bru', bruRequest('get-user'));
      writeFile(collectionPath, 'users/delete-user.bru', bruRequest('delete-user'));
      writeFile(collectionPath, 'drafts/try-this.bru', bruRequest('try-this'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectFolderPaths(collection.items, collectionPath)).toEqual(['users']);
      expect(collectRequestPaths(collection.items, collectionPath)).toEqual(['users/get-user.bru']);
    });

    it('skips only node_modules when bruno.json has no ignore list', () => {
      writeFile(collectionPath, 'bruno.json', JSON.stringify({ version: '1', name: 'Ignore List', type: 'collection' }));
      writeFile(collectionPath, 'users/get-user.bru', bruRequest('get-user'));
      writeFile(collectionPath, 'drafts/try-this.bru', bruRequest('try-this'));
      writeFile(collectionPath, 'node_modules/some-package/request.bru', bruRequest('from-package'));

      const collection = createCollectionJsonFromPathname(collectionPath);

      expect(collectRequestPaths(collection.items, collectionPath)).toEqual([
        'drafts/try-this.bru',
        'users/get-user.bru'
      ]);
    });
  });
});
