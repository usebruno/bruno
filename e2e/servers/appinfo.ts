import { createServer } from 'http';
import type { AddressInfo } from 'net';
import { once } from 'events';

/** A notification as the app reads it from the info service. */
export type AppNotification = {
  id: string;
  title: string;
  // Markdown, shown in the notification's detail pane
  description: string;
  // ISO date; the app hides notifications dated before it was installed
  date: string;
  minVersion?: string;
  maxVersion?: string;
};

export type MockAppInfo = {
  /** Value to point BRUNO_INFO_ENDPOINT at. */
  origin: string;
  /** What the next notifications request returns; empty until a spec sets it. */
  setNotifications: (notifications: AppNotification[]) => void;
  /** Request paths (with query) the app has made, oldest first. */
  requests: () => string[];
  close: () => Promise<void>;
};

/**
 * Stands in for the info service (appinfo.usebruno.com), which the app calls on every start, so no run
 * reaches production. The checkout's app fetches the endpoint root; the enterprise app fetches
 * /api/v1/notifications, so both answer with the same list.
 */
export const startMockAppInfo = async (): Promise<MockAppInfo> => {
  let notifications: AppNotification[] = [];
  const requests: string[] = [];

  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    requests.push(url);
    const { pathname } = new URL(url, 'http://localhost');
    if (pathname === '/' || pathname === '/api/v1/notifications') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ notifications, serverTime: new Date().toISOString() }));
      return;
    }
    res.writeHead(404);
    res.end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');

  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    setNotifications: (next) => {
      notifications = next;
    },
    requests: () => [...requests],
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    }
  };
};
