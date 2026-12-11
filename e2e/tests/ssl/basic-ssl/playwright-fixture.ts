import { test as base } from '../../../playwright';
import { startTlsFixture, writeCollection } from './fixture';

type TlsFixture = Awaited<ReturnType<typeof startTlsFixture>> & {
  collectionPath: string;
};

export const test = base.extend<{}, { tlsFixture: TlsFixture }>({
  tlsFixture: [
    async ({ createTmpDir }, use) => {
      const fixture = await startTlsFixture();
      try {
        const collectionPath = await createTmpDir('local-tls');
        writeCollection(collectionPath, fixture.endpoints, Object.keys(fixture.endpoints));
        await use({ ...fixture, collectionPath });
      } finally {
        await fixture.close();
      }
    },
    { scope: 'worker' }
  ],

  collectionFixturePath: async ({ tlsFixture }, use) => {
    await use(tlsFixture.collectionPath);
  },

  launchElectronApp: [
    async ({ launchElectronApp, tlsFixture }, use) => {
      await use((options) => launchElectronApp({
        ...options,
        dotEnv: {
          ...options?.dotEnv,
          NODE_EXTRA_CA_CERTS: tlsFixture.caPath,
          NO_PROXY: '127.0.0.1'
        }
      }));
    },
    { scope: 'worker' }
  ]
});
