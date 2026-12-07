import type { Item as BrunoItem, HttpItemSettings as BrunoHttpItemSettings } from '@usebruno/schema-types/collection/item';
import type { HttpRequest as BrunoHttpRequest } from '@usebruno/schema-types/requests/http';
import type { HttpRequest, HttpRequestBody, HttpRequestSettings } from '@opencollection/types/requests/http';
import { toBrunoAuth } from '../common/auth';
import { toBrunoHttpHeaders } from '../common/headers';
import { toBrunoParams } from '../common/params';
import { toBrunoBody } from '../common/body';
import { toBrunoVariables } from '../common/variables';
import { toBrunoPostResponseVariables } from '../common/actions';
import { toBrunoScripts } from '../common/scripts';
import { toBrunoAssertions } from '../common/assertions';
import { toBrunoApp } from '../common/app';
import { normalizeOmitHeaders } from '../common/omit-headers';
import { uuid, ensureString } from '../../../utils';
import { utils } from '@usebruno/common';
const { toBool, toMaxRedirects } = utils;

type OpenCollectionHttpSettings = HttpRequestSettings & {
  fileContentTypeCharset?: boolean;
};

const parseHttpRequest = (ocRequest: HttpRequest): BrunoItem => {
  const info = ocRequest.info;
  const http = ocRequest.http;
  const runtime = ocRequest.runtime;

  const brunoRequest: BrunoHttpRequest = {
    url: ensureString(http?.url),
    method: ensureString(http?.method, 'GET'),
    headers: toBrunoHttpHeaders(http?.headers) || [],
    params: toBrunoParams(http?.params) || [],
    auth: toBrunoAuth(http?.auth),
    body: toBrunoBody(http?.body as HttpRequestBody) || {
      mode: 'none',
      json: null,
      text: null,
      xml: null,
      sparql: null,
      formUrlEncoded: [],
      multipartForm: [],
      graphql: null,
      file: []
    },
    script: {
      req: null,
      res: null
    },
    vars: {
      req: [],
      res: []
    },
    assertions: [],
    tests: null,
    docs: null
  };

  // scripts
  const scripts = toBrunoScripts(runtime?.scripts);
  if (scripts?.script && brunoRequest.script) {
    if (scripts.script.req) {
      brunoRequest.script.req = scripts.script.req;
    }
    if (scripts.script.res) {
      brunoRequest.script.res = scripts.script.res;
    }
  }
  if (scripts?.tests) {
    brunoRequest.tests = scripts.tests;
  }

  // variables (pre-request from variables, post-response from actions)
  const variables = toBrunoVariables(runtime?.variables);
  const postResponseVars = toBrunoPostResponseVariables(runtime?.actions);
  brunoRequest.vars = {
    req: variables.req,
    res: postResponseVars
  };

  // assertions
  const assertions = toBrunoAssertions(runtime?.assertions);
  if (assertions) {
    brunoRequest.assertions = assertions;
  }

  // docs
  if (ocRequest.docs) {
    brunoRequest.docs = ocRequest.docs;
  }

  // app
  const app = toBrunoApp((ocRequest as any).app);

  // bruno item
  const brunoItem: BrunoItem = {
    uid: uuid(),
    type: 'http-request',
    seq: info?.seq || 1,
    name: ensureString(info?.name, 'Untitled Request'),
    tags: info?.tags || [],
    request: brunoRequest,
    settings: null,
    app,
    fileContent: null,
    root: null,
    items: [],
    examples: [],
    filename: null,
    pathname: null
  };

  // description
  if (info?.description) {
    const desc = typeof info.description === 'string' ? info.description : (info.description as any)?.content || '';
    if (desc.trim().length) {
      brunoItem.description = desc;
    }
  }

  // settings
  if (ocRequest.settings) {
    const settings: BrunoHttpItemSettings = {};

    settings.encodeUrl = toBool(ocRequest.settings.encodeUrl, true);

    if (typeof ocRequest.settings.timeout === 'number') {
      settings.timeout = ocRequest.settings.timeout;
    } else if (ocRequest.settings.timeout === 'inherit') {
      settings.timeout = 'inherit';
    } else {
      settings.timeout = 0;
    }

    settings.followRedirects = toBool(ocRequest.settings.followRedirects, true);
    settings.maxRedirects = toMaxRedirects(ocRequest.settings.maxRedirects);
    settings.forwardAuthorizationHeader = toBool(ocRequest.settings.forwardAuthorizationHeader, true);

    const ocSettings = ocRequest.settings as OpenCollectionHttpSettings;
    if (ocSettings.fileContentTypeCharset !== undefined) {
      settings.fileContentTypeCharset = toBool(ocSettings.fileContentTypeCharset, true);
    }

    const omitHeaders = normalizeOmitHeaders(ocRequest.settings.omitHeaders);
    if (omitHeaders) {
      settings.omitHeaders = omitHeaders;
    }

    brunoItem.settings = settings;
  }

  // examples
  if (ocRequest.examples?.length) {
    brunoItem.examples = ocRequest.examples.map((example) => {
      const brunoExample: any = {
        uid: uuid(),
        itemUid: uuid(),
        name: ensureString(example.name, 'Untitled Example'),
        type: 'http-request',
        request: null,
        response: null
      };

      if (example.description) {
        if (typeof example.description === 'string' && example.description.trim().length) {
          brunoExample.description = example.description;
        } else if (typeof example.description === 'object' && example.description.content?.trim().length) {
          brunoExample.description = example.description.content;
        }
      }

      if (example.request) {
        brunoExample.request = {
          url: ensureString(example.request.url),
          method: ensureString(example.request.method, 'GET'),
          headers: toBrunoHttpHeaders(example.request.headers) || [],
          params: toBrunoParams(example.request.params) || [],
          body: toBrunoBody(example.request.body) || {
            mode: 'none',
            json: null,
            text: null,
            xml: null,
            sparql: null,
            formUrlEncoded: null,
            multipartForm: null,
            graphql: null,
            file: null
          }
        };
      }

      if (example.response) {
        brunoExample.response = {
          status: typeof example.response.status === 'number' ? example.response.status
            : example.response.status !== undefined ? Number(example.response.status) : null,
          statusText: example.response.statusText || null,
          headers: toBrunoHttpHeaders(example.response.headers) || [],
          body: null
        };

        if (example.response.body) {
          brunoExample.response.body = {
            type: example.response.body.type || 'text',
            content: example.response.body.data || ''
          };
        }
      }

      return brunoExample;
    });
  }

  return brunoItem;
};

export default parseHttpRequest;
