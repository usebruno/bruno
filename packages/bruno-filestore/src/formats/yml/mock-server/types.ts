import type { Description } from '@opencollection/types/common/description';
import type { HttpRequestHeader, HttpRequestParam, HttpRequestBody } from '@opencollection/types/requests/http';

export interface HttpRoute {
  info: { name: string; description?: Description; type: 'http' };
  http: {
    request: {
      method: string;
      url: string;
      headers?: HttpRequestHeader[];
      params?: HttpRequestParam[];
      body?: HttpRequestBody;
    };
    response: {
      status: number;
      statusText?: string;
      headers?: { name: string; value: string; disabled?: boolean }[];
      body?: { type: string; data: string };
    };
  };
  match?: {
    operation?: 'all' | 'any';
    conditions: { source: string; key?: string; operator: string; value?: string }[];
  };
  origin?: Record<string, unknown>;
  docs?: string;
}

export interface MockServerFile {
  mockserver: string;
  info: { name: string; summary?: string; version?: string; type: 'mock' };
  config: { port: number; delay?: number; source?: unknown };
  routes?: unknown[];
  extensions?: Record<string, unknown>;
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
    conditions: { target: string; key: string; operator: string; value: string }[];
  };
  origin?: Record<string, unknown>;
}

export interface BrunoUnsupportedMockRoute {
  uid?: string;
  name: string;
  raw: unknown;
}

export type BrunoMockRoute = BrunoHttpMockRoute | BrunoUnsupportedMockRoute;

export type BrunoMockServerSource
  = | { type: 'collection' | 'spec'; path: string }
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
