import type { Description } from '@opencollection/types/common/description';
import type {
  HttpRequestHeader,
  HttpResponseHeader,
  HttpRequestParam,
  HttpRequestBody
} from '@opencollection/types/requests/http';

export interface MockServerInfo {
  name: string;
  summary?: string;
  version?: string;
  type: 'mock';
}

export interface OpenCollectionSource {
  type: 'opencollection';
  path: string;
}

export interface OpenApiFileSource {
  type: 'openapi';
  path: string;
}

export interface OpenApiUrlSource {
  type: 'openapi';
  url: string;
}

export type OpenApiSource = OpenApiFileSource | OpenApiUrlSource;

export type MockServerSource = OpenCollectionSource | OpenApiSource;

export interface MockServerConfig {
  port: number;
  delay?: number;
  source?: MockServerSource;
}

export interface MockMatchCondition {
  source: string;
  key?: string;
  operator: string;
  value?: string;
}

export interface MockMatch {
  operation?: 'all' | 'any';
  conditions: MockMatchCondition[];
}

export interface OpenCollectionOrigin {
  type: 'opencollection';
  request: string;
  example?: string;
}

export interface OpenApiOrigin {
  type: 'openapi';
  operationId?: string;
  path?: string;
  method?: string;
  response?: string;
  example?: string;
}

export type MockOrigin = OpenCollectionOrigin | OpenApiOrigin;

export interface HttpRouteInfo {
  name: string;
  description?: Description;
  type: 'http';
}

export interface HttpRouteRequest {
  method: string;
  url: string;
  headers?: HttpRequestHeader[];
  params?: HttpRequestParam[];
  body?: HttpRequestBody;
}

export interface HttpRouteResponseBody {
  type: string;
  data: string;
}

export interface HttpRouteResponse {
  status: number;
  statusText?: string;
  headers?: HttpResponseHeader[];
  body?: HttpRouteResponseBody;
}

export interface HttpRouteDetails {
  request: HttpRouteRequest;
  response: HttpRouteResponse;
}

export interface HttpRoute {
  info: HttpRouteInfo;
  http: HttpRouteDetails;
  match?: MockMatch;
  origin?: MockOrigin;
  docs?: string;
}

export type MockRoute = HttpRoute | unknown;

export interface MockServerFile {
  mockserver: string;
  info: MockServerInfo;
  config: MockServerConfig;
  routes?: MockRoute[];
  extensions?: Record<string, unknown>;
}

export type BrunoMockOrigin
  = | { type: 'opencollection'; request: string; example?: string }
    | { type: 'openapi'; operationId?: string; path?: string; method?: string; response?: string; example?: string };

export interface BrunoMockRuleCondition {
  target: string;
  key: string;
  operator: string;
  value: string;
}

export interface BrunoHttpMockRoute {
  uid?: string;
  name: string;
  description: string;
  docs?: string;
  request: {
    url: string;
    method: string;
    headers: any[];
    params: any[];
    body: any;
  };
  response: {
    status: number;
    statusText: string;
    headers: any[];
    body: {
      type: string;
      content: string;
    };
  };
  rules: {
    operator: 'AND' | 'OR';
    conditions: BrunoMockRuleCondition[];
  };
  origin?: BrunoMockOrigin;
}

export interface BrunoUnsupportedMockRoute {
  uid?: string;
  name: string;
  raw: unknown;
}

export type BrunoMockRoute = BrunoHttpMockRoute | BrunoUnsupportedMockRoute;

export type BrunoMockServerSource
  = | { type: 'collection'; path: string }
    | { type: 'spec'; path: string }
    | { type: 'unsupported'; raw: Record<string, unknown> };

export interface BrunoMockServer {
  name: string;
  summary?: string;
  version?: string;
  port: number | null;
  delay: number;
  source: BrunoMockServerSource | null;
  routes: BrunoMockRoute[];
  extensions?: Record<string, unknown>;
  legacyFormat?: boolean;
  newerFormatVersion?: string;
}
