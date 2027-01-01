import type { OpenCollection } from '@opencollection/types';
import type { ProtoFileItem, ProtoFileImportPath } from '@opencollection/types/config/protobuf';
import type { HttpRequestHeader } from '@opencollection/types/requests/http';
import type { ClientCertificate, PemCertificate, Pkcs12Certificate } from '@opencollection/types/config/certificates';
import type { Variable } from '@opencollection/types/common/variables';
import type { Action } from '@opencollection/types/common/actions';
import type { Scripts } from '@opencollection/types/common/scripts';
import { normalizeOpenApiSyncConfigs } from '@usebruno/common';
import { stringifyYml } from './utils';
import { toOpenCollectionAuth } from './common/auth';
import { toOpenCollectionHttpHeaders } from './common/headers';
import { toOpenCollectionVariables } from './common/variables';
import { toOpenCollectionActions } from './common/actions';
import { toOpenCollectionScripts } from './common/scripts';
import type { Auth } from '@opencollection/types/common/auth';
import type { RequestSettings } from '@opencollection/types/common/request-defaults';
import { HTTP_SCRIPT_KEYS } from '@usebruno/common';

const hasCollectionConfig = (brunoConfig: any): boolean => {
  // protobuf
  const hasProtobuf = (
    brunoConfig.protobuf?.protoFiles?.length > 0
    || brunoConfig.protobuf?.importPaths?.length > 0
  );

  // proxy - check if proxy is configured in newer format
  // Valid newer format: has 'inherit' property and 'config' object
  const isValidProxyFormat = brunoConfig.proxy
    && typeof brunoConfig.proxy === 'object'
    && 'inherit' in brunoConfig.proxy
    && brunoConfig.proxy.config
    && typeof brunoConfig.proxy.config === 'object';

  const hasProxy = isValidProxyFormat;

  // client certificates
  const hasClientCertificates = brunoConfig.clientCertificates?.certs?.length > 0;

  return hasProtobuf || hasProxy || hasClientCertificates;
};

const hasRequestDefaults = (collectionRoot: any): boolean => {
  const requestRoot = collectionRoot?.request;

  return Boolean((requestRoot?.headers?.length)
    || (requestRoot?.vars?.req?.length)
    || (requestRoot?.vars?.res?.length)
    || hasRequestScripts(collectionRoot)
    || hasRequestAuth(collectionRoot));
};

const hasRequestAuth = (collectionRoot: any): boolean => {
  const reqAuthMode = collectionRoot?.request?.auth?.mode;
  return Boolean(reqAuthMode && reqAuthMode !== 'none');
};

const hasRequestScripts = (collectionRoot: any): boolean => {
  if (!collectionRoot?.request) return false;

  return (collectionRoot.request.script?.req)
    || (collectionRoot.request.script?.res)
    || (collectionRoot.request.tests);
};

const hasPresets = (brunoConfig: any): boolean => {
  return brunoConfig?.presets?.requestType?.length
    || brunoConfig?.presets?.requestUrl?.length
    || brunoConfig?.presets?.defaultEnvironment?.length;
};

type ProxyConfigWithTargetProtocols = NonNullable<NonNullable<OpenCollection['config']>['proxy']> & {
  config?: NonNullable<NonNullable<NonNullable<OpenCollection['config']>['proxy']>['config']> & {
    targetProtocols?: string[];
  };
};

const stringifyCollection = (collectionRoot: any, brunoConfig: any): string => {
  try {
    const oc: OpenCollection = {};

    oc.opencollection = '1.0.0';
    oc.info = {
      name: brunoConfig.name || 'Untitled Collection'
    };

    if (brunoConfig.version != null && brunoConfig.version !== '') {
      oc.info.version = String(brunoConfig.version);
    }

    // collection config
    if (hasCollectionConfig(brunoConfig)) {
      oc.config = {};

      if (brunoConfig.protobuf?.protoFiles?.length || brunoConfig.protobuf?.importPaths?.length) {
        oc.config.protobuf = {};

        if (brunoConfig.protobuf.protoFiles?.length) {
          oc.config.protobuf.protoFiles = brunoConfig.protobuf.protoFiles.map((protoFile: any): ProtoFileItem => ({
            type: 'file' as const,
            path: protoFile.path
          }));
        }

        if (brunoConfig.protobuf.importPaths?.length) {
          oc.config.protobuf.importPaths = brunoConfig.protobuf.importPaths.map((importPath: any): ProtoFileImportPath => {
            const item: ProtoFileImportPath = { path: importPath.path };
            if (importPath.enabled === false) {
              item.disabled = true;
            }
            return item;
          });
        }
      }

      // proxy - only write newer format
      // Validate that brunoConfig.proxy is in newer format before writing
      const isValidProxyFormat = brunoConfig.proxy
        && typeof brunoConfig.proxy === 'object'
        && 'inherit' in brunoConfig.proxy
        && brunoConfig.proxy.config
        && typeof brunoConfig.proxy.config === 'object';

      if (isValidProxyFormat) {
        const proxyConfig: ProxyConfigWithTargetProtocols = {
          inherit: brunoConfig.proxy.inherit,
          config: {
            protocol: brunoConfig.proxy.config.protocol || 'http',
            hostname: brunoConfig.proxy.config.hostname || '',
            port: brunoConfig.proxy.config.port || '',
            auth: {
              username: brunoConfig.proxy.config.auth?.username || '',
              password: brunoConfig.proxy.config.auth?.password || ''
            },
            bypassProxy: brunoConfig.proxy.config.bypassProxy || '',
            targetProtocols: Array.isArray(brunoConfig.proxy.config.targetProtocols) ? brunoConfig.proxy.config.targetProtocols.filter((p: string) => p === 'http' || p === 'https') : ['http', 'https']
          }
        };
        oc.config.proxy = proxyConfig as NonNullable<NonNullable<OpenCollection['config']>['proxy']>;

        // Add optional disabled field if true
        if (brunoConfig.proxy.disabled === true) {
          oc.config.proxy.disabled = true;
        }

        // Add optional auth.disabled field if true
        if (brunoConfig.proxy.config?.auth?.disabled === true) {
          if (oc.config.proxy.config && oc.config.proxy.config.auth) {
            oc.config.proxy.config.auth.disabled = true;
          }
        }
      }

      // client certificates
      if (brunoConfig.clientCertificates?.certs?.length) {
        oc.config.clientCertificates = brunoConfig.clientCertificates.certs
          .map((cert: any): ClientCertificate | null => {
            if (cert.type === 'cert') {
              const pemCert: PemCertificate = {
                domain: cert.domain,
                type: 'pem',
                certificateFilePath: cert.certFilePath,
                privateKeyFilePath: cert.keyFilePath,
                ...(cert.passphrase && { passphrase: cert.passphrase }),
                ...(cert.disabled === true && { disabled: true })
              };
              return pemCert;
            } else if (cert.type === 'pfx') {
              const pkcs12Cert: Pkcs12Certificate = {
                domain: cert.domain,
                type: 'pkcs12',
                pkcs12FilePath: cert.pfxFilePath,
                ...(cert.passphrase && { passphrase: cert.passphrase }),
                ...(cert.disabled === true && { disabled: true })
              };
              return pkcs12Cert;
            } else {
              // Unsupported certificate type - ignore silently
              return null;
            }
          })
          .filter((cert: ClientCertificate | null): cert is ClientCertificate => cert !== null);
      }
    }

    // request defaults
    const httpVersion = brunoConfig.requestSettings?.http?.httpVersion;
    const graphqlHttpVersion = brunoConfig.requestSettings?.graphql?.httpVersion;
    if (hasRequestDefaults(collectionRoot) || httpVersion || graphqlHttpVersion) {
      oc.request = {};

      // headers
      if (collectionRoot.request?.headers?.length) {
        const ocHeaders: HttpRequestHeader[] | undefined = toOpenCollectionHttpHeaders(collectionRoot.request?.headers);
        if (ocHeaders) {
          oc.request.headers = ocHeaders;
        }
      }

      // auth
      if (hasRequestAuth(collectionRoot)) {
        const ocAuth: Auth | undefined = toOpenCollectionAuth(collectionRoot.request?.auth);
        if (ocAuth) {
          oc.request.auth = ocAuth;
        }
      }

      // variables
      if (collectionRoot.request?.vars?.req?.length) {
        const ocVariables: Variable[] | undefined = toOpenCollectionVariables(collectionRoot.request?.vars);
        if (ocVariables) {
          oc.request.variables = ocVariables;
        }
      }

      // actions (post-response variables)
      if (collectionRoot.request?.vars?.res?.length) {
        const ocActions: Action[] | undefined = toOpenCollectionActions(collectionRoot.request?.vars?.res);
        if (ocActions) {
          (oc.request as any).actions = ocActions;
        }
      }

      // scripts
      if (hasRequestScripts(collectionRoot)) {
        // TODO: Widen scope to include GRPC scripts once Collection/Folder level inheritance is added to gRPC.
        const ocScripts: Scripts | undefined = toOpenCollectionScripts(collectionRoot.request, HTTP_SCRIPT_KEYS);
        if (ocScripts) {
          oc.request.scripts = ocScripts;
        }
      }

      // settings: http version per request type. a slot is only written when set (unset = Inherit)
      const settings: RequestSettings = {};
      if (httpVersion) {
        settings.http = { httpVersion };
      }
      if (graphqlHttpVersion) {
        settings.graphql = { httpVersion: graphqlHttpVersion };
      }
      if (Object.keys(settings).length) {
        oc.request.settings = settings;
      }
    }

    // docs
    if (collectionRoot?.docs?.trim().length) {
      oc.docs = {
        content: collectionRoot.docs,
        type: 'text/markdown'
      };
    }

    // bundled
    oc.bundled = false;

    // extensions
    oc.extensions = {};

    const hasBrunoExtensions = brunoConfig.ignore?.length || hasPresets(brunoConfig);

    if (hasBrunoExtensions) {
      const brunoExtension: any = {};

      if (brunoConfig.ignore?.length) {
        const ignoreList: string[] = [];
        brunoConfig.ignore.forEach((ignore: string) => {
          ignoreList.push(ignore);
        });
        brunoExtension.ignore = ignoreList;
      }

      if (hasPresets(brunoConfig)) {
        const presetsExtension: any = {};
        const presetsRequest: any = {};
        if (brunoConfig.presets.requestType?.length) {
          presetsRequest.type = brunoConfig.presets.requestType;
        }
        if (brunoConfig.presets.requestUrl?.length) {
          presetsRequest.url = brunoConfig.presets.requestUrl;
        }
        if (Object.keys(presetsRequest).length) {
          presetsExtension.request = presetsRequest;
        }
        if (brunoConfig.presets.defaultEnvironment?.length) {
          presetsExtension.defaultEnvironment = brunoConfig.presets.defaultEnvironment;
        }
        brunoExtension.presets = presetsExtension;
      }

      oc.extensions.bruno = brunoExtension;
    }

    // bruno-specific script extensions
    const brunoScripts: Record<string, unknown> = {};
    if (brunoConfig.scripts?.additionalContextRoots?.length) {
      brunoScripts.additionalContextRoots = brunoConfig.scripts.additionalContextRoots;
    }
    if (brunoConfig.scripts?.flow === 'sandwich' || brunoConfig.scripts?.flow === 'sequential') {
      brunoScripts.flow = brunoConfig.scripts.flow;
    }
    if (Object.keys(brunoScripts).length > 0) {
      if (!oc.extensions.bruno) {
        oc.extensions.bruno = {};
      }
      (oc.extensions.bruno as any).scripts = brunoScripts;
    }

    // bruno-specific extensions
    const openApiEntries = normalizeOpenApiSyncConfigs(brunoConfig.openapi);
    if (openApiEntries.length > 0) {
      if (!oc.extensions.bruno) {
        oc.extensions.bruno = {};
      }
      (oc.extensions.bruno as any).openapi = openApiEntries;
    }

    return stringifyYml(oc);
  } catch (error) {
    console.error('Error stringifying opencollection.yml:', error);
    throw error;
  }
};

export default stringifyCollection;
