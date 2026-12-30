import React from 'react';
import { getTabType } from 'providers/ReduxStore/slices/tabs/types';
import { SPECIAL_TAB_ICONS } from './icons';

const SpecialTabIcon = ({ type, size, className = 'special-tab-icon flex-shrink-0', fallback = null }) => {
  const iconKey = getTabType(type).label?.icon;
  const icon = SPECIAL_TAB_ICONS[iconKey];
  if (!icon) {
    return fallback;
  }

  const { Icon, hasStroke = true } = icon;
  return <Icon size={size || icon.size} className={className} {...(hasStroke ? { strokeWidth: 1.5 } : {})} />;
};

export default SpecialTabIcon;
