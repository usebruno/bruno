import { validateItems } from './validate-items';

self.onmessage = ({ data: { items, indexes } }) => {
  self.postMessage(validateItems(items, indexes));
};
