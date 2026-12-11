import React, { forwardRef } from 'react';
import { IconSearch } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

const SearchField = forwardRef(({ className, children, ...inputProps }, ref) => (
  <StyledWrapper className={className}>
    <IconSearch size={14} strokeWidth={1.5} aria-hidden="true" />
    <input ref={ref} type="text" autoComplete="off" spellCheck={false} {...inputProps} />
    {children}
  </StyledWrapper>
));

SearchField.displayName = 'SearchField';

export default SearchField;
