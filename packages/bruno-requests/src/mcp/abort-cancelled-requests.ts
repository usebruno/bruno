import type { FetchLike } from '@modelcontextprotocol/client';

type RequestId = string | number;

interface SentMessage {
  id?: RequestId;
  method?: string;
  params?: { requestId?: RequestId };
}

const readMessage = (body: unknown): SentMessage => {
  if (typeof body !== 'string') return {};
  try {
    return JSON.parse(body) || {};
  } catch {
    return {};
  }
};

/**
 * On an older server the SDK gives up on a timed-out or cancelled request but leaves its POST open.
 * This closes it when the SDK says it was cancelled. Only a request still waiting for its response
 * to start is closed.
 */
export const abortCancelledRequests = (send: FetchLike): FetchLike => {
  const unanswered = new Map<RequestId, AbortController>();

  return async (url, init) => {
    const { id, method, params } = readMessage(init?.body);

    if (method === 'notifications/cancelled' && params?.requestId !== undefined) {
      try {
        return send(url, init);
      } finally {
        // Even when the notice cannot be sent.
        unanswered.get(params.requestId)?.abort();
      }
    }
    if (id === undefined || !method) return send(url, init);

    const controller = new AbortController();
    unanswered.set(id, controller);
    // The transport's own signal still ends the request when the connection closes.
    const signals = init?.signal ? [init.signal, controller.signal] : [controller.signal];
    try {
      return await send(url, { ...init, signal: AbortSignal.any(signals) });
    } finally {
      unanswered.delete(id);
    }
  };
};
