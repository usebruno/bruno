/**
 * Transform proxy config from old format to new format.
 * Old format: { enabled: true | false | 'global', protocol, hostname, port, auth: { enabled, ... }, ... }
 * New format: { disabled?, inherit, config: { protocol, hostname, port, auth: { disabled?, ... }, ... } }
 */

interface OldProxyAuth {
  enabled?: boolean;
  username?: string;
  password?: string;
}

interface OldProxyConfig {
  enabled?: true | false | 'global';
  protocol?: string;
  hostname?: string;
  port?: number | null;
  auth?: OldProxyAuth;
  bypassProxy?: string;
  targetProtocols?: string[];
}

interface NewProxyAuth {
  disabled?: boolean;
  username?: string;
  password?: string;
}

interface NewProxyConfig {
  disabled?: boolean;
  inherit: boolean;
  config: {
    protocol: string;
    hostname: string;
    port: number | null;
    auth: NewProxyAuth;
    bypassProxy: string;
    targetProtocols?: string[];
  };
}

export const transformProxyConfig = (proxy: OldProxyConfig | NewProxyConfig | null | undefined): NewProxyConfig | OldProxyConfig => {
  proxy = proxy || {};
  // Check if this is an old format (has 'enabled' property)
  if (proxy.hasOwnProperty('enabled')) {
    const oldProxy = proxy as OldProxyConfig;
    const enabled = oldProxy.enabled;

    const newProxy: NewProxyConfig = {
      inherit: true,
      config: {
        protocol: oldProxy.protocol || 'http',
        hostname: oldProxy.hostname || '',
        port: oldProxy.port || null,
        auth: {
          username: oldProxy.auth?.username || '',
          password: oldProxy.auth?.password || ''
        },
        bypassProxy: oldProxy.bypassProxy || '',
        targetProtocols: normalizeTargetProtocols(oldProxy.targetProtocols)
      }
    };

    // Handle old format: enabled (true | false | 'global')
    if (enabled === true) {
      newProxy.disabled = false;
      newProxy.inherit = false;
    } else if (enabled === false) {
      newProxy.disabled = true;
      newProxy.inherit = false;
    } else if (enabled === 'global') {
      newProxy.disabled = false;
      newProxy.inherit = true;
    }

    // Migrate auth.enabled to auth.disabled
    if (oldProxy.auth?.enabled === false) {
      newProxy.config.auth.disabled = true;
    }
    // If auth.enabled is true or undefined, omit disabled (defaults to false)

    // Omit disabled: false at top level (optional field)
    if (newProxy.disabled === false) {
      delete newProxy.disabled;
    }
    // Omit auth.disabled: false (optional field)
    if (newProxy.config.auth.disabled === false) {
      delete newProxy.config.auth.disabled;
    }

    return newProxy;
  }

  return proxy;
};

export const normalizeTargetProtocols = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return ['http', 'https'];
  }
  return ['http', 'https'].filter((protocol) => value.includes(protocol));
};

export const shouldProxyTargetProtocol = (url: string | null | undefined, targetProtocols: unknown): boolean => {
  if (!url) {
    return true;
  }
  let protocol: string;
  try {
    protocol = new URL(url).protocol.replace(':', '');
  } catch {
    return true;
  }
  if (protocol !== 'http' && protocol !== 'https') {
    return true;
  }
  return normalizeTargetProtocols(targetProtocols).includes(protocol);
};
