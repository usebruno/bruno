import type { OpenCollection } from '@opencollection/types';
import type { FolderRoot } from '@usebruno/schema-types/collection/folder';
import { normalizeOpenApiSyncConfigs, normalizeHttpVersion } from '@usebruno/common';
import { parseYml } from './utils';
import { toBrunoAuth } from './common/auth';
import { toBrunoHttpHeaders } from './common/headers';
import { toBrunoVariables } from './common/variables';
import { toBrunoPostResponseVariables } from './common/actions';
import { toBrunoScripts } from './common/scripts';
import { ensureString } from '../../utils';
import type { BrunoPresetsExtension } from '../../types';

interface ParsedCollection {
  collectionRoot: FolderRoot;
  brunoConfig: Record<string, any>;
}

const parseCollection = (ymlString: string): ParsedCollection => {
  try {
    const oc: OpenCollection = parseYml(ymlString);

    // bruno config
    const brunoConfig: Record<string, any> = {
      opencollection: oc.opencollection || '1.0.0',
      name: ensureString(oc.info?.name, 'Untitled Collection'),
      type: 'collection',
      ignore: []
    };

    if (oc.info?.version != null && oc.info.version !== '') {
      brunoConfig.version = ensureString(oc.info.version, '');
    }

    const brunoExtension = (oc.extensions as any)?.bruno;
    if (brunoExtension?.ignore && Array.isArray(brunoExtension.ignore)) {
      brunoConfig.ignore = brunoExtension.ignore;
    }

    // presets
    if (brunoExtension?.presets) {
      const presets = brunoExtension.presets as BrunoPresetsExtension;
      if (presets.request || presets.defaultEnvironment) {
        brunoConfig.presets = {
          requestType: presets.request?.type || '',
          requestUrl: presets.request?.url || ''
        };
        if (presets.defaultEnvironment) {
          brunoConfig.presets.defaultEnvironment = presets.defaultEnvironment;
        }
      }
    }

    // bruno-specific extensions
    const brunoExtensions = oc.extensions?.bruno as any;
    if (Array.isArray(brunoExtensions?.scripts?.additionalContextRoots)) {
      const sanitizedRoots = brunoExtensions.scripts.additionalContextRoots
        .filter((item: any) => typeof item === 'string');

      if (sanitizedRoots.length > 0) {
        brunoConfig.scripts = {
          ...brunoConfig.scripts,
          additionalContextRoots: sanitizedRoots
        };
      }
    }
    // scripts.flow controls collection/folder/request script execution order
    // ('sandwich' | 'sequential'); unrecognized values fall back to the runtime default.
    if (brunoExtensions?.scripts?.flow === 'sandwich' || brunoExtensions?.scripts?.flow === 'sequential') {
      brunoConfig.scripts = {
        ...brunoConfig.scripts,
        flow: brunoExtensions.scripts.flow
      };
    }

    const openApiEntries = normalizeOpenApiSyncConfigs(brunoExtensions?.openapi);
    if (openApiEntries.length > 0) {
      brunoConfig.openapi = openApiEntries;
    }

    // protobuf
    if (oc.config?.protobuf) {
      brunoConfig.protobuf = {
        protoFiles: oc.config.protobuf.protoFiles?.map((protoFile: any) => ({
          path: protoFile.path
        })) || [],
        importPaths: oc.config.protobuf.importPaths?.map((importPath: any) => ({
          path: importPath.path,
          enabled: importPath.disabled !== true
        })) || []
      };
    }

    // proxy - only support newer format
    // Default: inherit from global preferences
    brunoConfig.proxy = {
      inherit: true,
      config: {
        protocol: 'http',
        hostname: '',
        port: '',
        auth: {
          username: '',
          password: ''
        },
        bypassProxy: '',
        targetProtocols: ['http', 'https']
      }
    };

    if (oc.config?.proxy && typeof oc.config.proxy === 'object') {
      // Validate newer format: must have 'inherit' and 'config' properties
      const proxyConfig = oc.config.proxy as any;

      if ('inherit' in proxyConfig && typeof proxyConfig.inherit === 'boolean' && proxyConfig.config && typeof proxyConfig.config === 'object') {
        // Valid newer format
        brunoConfig.proxy = {
          inherit: proxyConfig.inherit,
          config: {
            protocol: proxyConfig.config.protocol || 'http',
            hostname: proxyConfig.config.hostname || '',
            port: proxyConfig.config.port || '',
            auth: {
              username: proxyConfig.config.auth?.username || '',
              password: proxyConfig.config.auth?.password || ''
            },
            bypassProxy: proxyConfig.config.bypassProxy || '',
            targetProtocols: Array.isArray(proxyConfig.config.targetProtocols) ? proxyConfig.config.targetProtocols.filter((p: string) => p === 'http' || p === 'https') : ['http', 'https']
          }
        };

        // Handle optional disabled field
        if (proxyConfig.disabled === true) {
          brunoConfig.proxy.disabled = true;
        }

        // Handle optional auth.disabled field
        if (proxyConfig.config.auth?.disabled === true) {
          brunoConfig.proxy.config.auth.disabled = true;
        }
      }
      // If not in newer format, use default (inherit: true)
    }

    // http version per request type. a missing slot, or an explicit 'inherit', means Inherit (the app preference)
    const requestSettings = oc.request?.settings;
    const readHttpVersion = (version: unknown): string | undefined =>
      normalizeHttpVersion(version) ?? (typeof version === 'string' && version !== '' && version !== 'inherit' ? version : undefined);
    const brunoRequestSettings: Record<string, { httpVersion: string }> = {};
    const httpVersion = readHttpVersion(requestSettings?.http?.httpVersion);
    if (httpVersion) {
      brunoRequestSettings.http = { httpVersion };
    }
    const graphqlHttpVersion = readHttpVersion(requestSettings?.graphql?.httpVersion);
    if (graphqlHttpVersion) {
      brunoRequestSettings.graphql = { httpVersion: graphqlHttpVersion };
    }
    if (Object.keys(brunoRequestSettings).length) {
      brunoConfig.requestSettings = brunoRequestSettings;
    }

    // client certificates
    if (oc.config?.clientCertificates?.length) {
      brunoConfig.clientCertificates = {
        certs: oc.config.clientCertificates.map((cert: any) => {
          if (cert.type === 'pem') {
            return {
              domain: cert.domain,
              type: 'cert',
              certFilePath: cert.certificateFilePath,
              keyFilePath: cert.privateKeyFilePath,
              passphrase: cert.passphrase || '',
              ...(cert.disabled === true && { disabled: true })
            };
          } else if (cert.type === 'pkcs12') {
            return {
              domain: cert.domain,
              type: 'pfx',
              pfxFilePath: cert.pkcs12FilePath,
              passphrase: cert.passphrase || '',
              ...(cert.disabled === true && { disabled: true })
            };
          }
          return null;
        }).filter((cert: any) => cert !== null)
      };
    }

    // collection root
    const collectionRoot: FolderRoot = {
      meta: null,
      request: null,
      docs: null
    };

    // request defaults
    if (oc.request) {
      collectionRoot.request = {
        headers: null,
        auth: null,
        script: {
          req: null,
          res: null
        },
        vars: {
          req: [],
          res: []
        },
        tests: null
      };

      // headers
      const headers = toBrunoHttpHeaders(oc.request.headers);
      collectionRoot.request.headers = headers || [];

      // auth
      const auth = toBrunoAuth(oc.request.auth);
      if (auth) {
        collectionRoot.request.auth = auth;
      }

      // variables
      const variables = toBrunoVariables(oc.request.variables);
      const postResponseVars = toBrunoPostResponseVariables((oc.request as any).actions);
      collectionRoot.request.vars = {
        req: variables.req,
        res: postResponseVars
      };

      // scripts
      const scripts = toBrunoScripts(oc.request.scripts);
      if (scripts?.script && collectionRoot.request.script) {
        if (scripts.script.req) {
          collectionRoot.request.script.req = scripts.script.req;
        }
        if (scripts.script.res) {
          collectionRoot.request.script.res = scripts.script.res;
        }
      }
      if (scripts?.tests) {
        collectionRoot.request.tests = scripts.tests;
      }
    }

    // docs
    if (oc.docs) {
      if (typeof oc.docs === 'string') {
        collectionRoot.docs = oc.docs;
      } else if (typeof oc.docs === 'object' && oc.docs.content) {
        collectionRoot.docs = oc.docs.content;
      }
    }

    return {
      collectionRoot,
      brunoConfig
    };
  } catch (error) {
    console.error('Error parsing collection:', error);
    throw error;
  }
};

export default parseCollection;
