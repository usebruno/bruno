import React from 'react';
import { useTheme } from 'providers/Theme';
import StyledWrapper from './StyledWrapper';

const DEFAULT_OPACITY = 0.15;

const FILL_STYLES = {
  scale: { backgroundSize: 'cover', backgroundRepeat: 'no-repeat' },
  contain: { backgroundSize: 'contain', backgroundRepeat: 'no-repeat' },
  tile: { backgroundSize: 'auto', backgroundRepeat: 'repeat' },
  center: { backgroundSize: 'auto', backgroundRepeat: 'no-repeat' }
};

const ANCHOR_POSITIONS = {
  'center': 'center',
  'top': 'center top',
  'bottom': 'center bottom',
  'left': 'left center',
  'right': 'right center',
  'top-left': 'left top',
  'top-right': 'right top',
  'bottom-left': 'left bottom',
  'bottom-right': 'right bottom'
};

const clampOpacity = (opacity) => {
  if (typeof opacity !== 'number' || Number.isNaN(opacity)) {
    return DEFAULT_OPACITY;
  }
  return Math.min(1, Math.max(0, opacity));
};

// Builds the inline style for a theme's optional backgroundImage block.
// Returns null when the theme has no usable image.
export const getBackgroundImageStyle = (backgroundImage) => {
  const image = backgroundImage?.image;
  if (typeof image !== 'string' || !image.trim()) {
    return null;
  }

  const safeImage = image.replace(/["\\\n\r]/g, (char) => encodeURIComponent(char));

  return {
    backgroundImage: `url("${safeImage}")`,
    backgroundPosition: ANCHOR_POSITIONS[backgroundImage.anchor] || ANCHOR_POSITIONS.center,
    opacity: clampOpacity(backgroundImage.opacity),
    ...(FILL_STYLES[backgroundImage.fill] || FILL_STYLES.scale)
  };
};

const ThemeBackgroundImage = () => {
  const { theme, showBackgroundImage } = useTheme();

  if (!showBackgroundImage) {
    return null;
  }

  const style = getBackgroundImageStyle(theme.backgroundImage);
  if (!style) {
    return null;
  }

  return <StyledWrapper aria-hidden="true" data-testid="theme-background-image" style={style} />;
};

export default ThemeBackgroundImage;
