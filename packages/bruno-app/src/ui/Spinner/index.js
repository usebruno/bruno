import React from 'react';
import classnames from 'classnames';
import { IconLoader2 } from '@tabler/icons';

const SIZES = { sm: 14, md: 16, lg: 20 };

/**
 * Loading spinner that inherits the text color.
 *
 * @param {'sm'|'md'|'lg'} props.size - Icon size (14, 16, or 20px)
 * @param {string} props.label - Accessible label, if needed
 * @param {string} props.className - Additional CSS classes
 */
const Spinner = ({ size = 'md', label, className, ...rest }) => (
  <IconLoader2
    size={SIZES[size] ?? SIZES.md}
    strokeWidth={1.5}
    className={classnames('animate-spin shrink-0', className)}
    {...(label ? { 'role': 'status', 'aria-label': label } : { 'aria-hidden': true })}
    {...rest}
  />
);

export default Spinner;
