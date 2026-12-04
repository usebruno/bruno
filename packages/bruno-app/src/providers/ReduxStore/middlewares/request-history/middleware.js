import { createListenerMiddleware, isAnyOf } from '@reduxjs/toolkit';
import { clearNetworkHistory, clearRequestTimeline, clearTimeline, removeCollection } from '../../slices/collections';
import { deleteStoredRequests } from 'utils/network/request-history';

const getHistoryIds = ({ collections }) => collections.flatMap((collection) =>
  (collection.timeline ?? []).flatMap((entry) => entry.historyId ? [entry.historyId] : []));

export const requestHistoryMiddleware = createListenerMiddleware();

requestHistoryMiddleware.startListening({
  matcher: isAnyOf(clearNetworkHistory, clearRequestTimeline, clearTimeline, removeCollection),
  effect: async (_action, { getState, getOriginalState }) => {
    const previousIds = getHistoryIds(getOriginalState().collections);
    const currentIds = new Set(getHistoryIds(getState().collections));
    await deleteStoredRequests(previousIds.filter((id) => !currentIds.has(id)));
  }
});
