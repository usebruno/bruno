import { removeCollection } from 'providers/ReduxStore/slices/collections';
import { dropTreeLoads } from 'providers/App/treeLoadQueue';

export const treeLoadsMiddleware = () => (next) => (action) => {
  if (removeCollection.match(action)) {
    dropTreeLoads(action.payload.collectionUid);
  }
  return next(action);
};
