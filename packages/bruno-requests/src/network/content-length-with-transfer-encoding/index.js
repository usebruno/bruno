import { applyInsecureParser } from './insecure-parser';
import { applyNarrowFlag } from './narrow-flag';
import { applyRewrite } from './rewrite';

// Need to add test case for this

const APPLY_BY_MODE = {
  'insecure-parser': applyInsecureParser,
  'narrow-flag': applyNarrowFlag,
  'rewrite': applyRewrite
};

// Node's strict parser rejects a response with both headers (#1680); the mode picks how to read it instead, and 'strict' changes nothing
export const applyContentLengthWithTransferEncodingMode = (config, mode) => {
  const apply = APPLY_BY_MODE[mode];
  if (apply) {
    apply(config);
  }
};
