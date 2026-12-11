// Candy Cane Snowfall Theme for Bruno
// Ported from the Candy Cane Snowfall JetBrains IDE theme by Jason Torres
// https://github.com/jasonetorres/candycanesnowfall
//
// Palette:
//   Candy      #E0353F   (tuned to #D9303A for AA button contrast)
//   Candy Deep #5E1320
//   Pine       #0F4A31
//   Pine Deep  #0B2418   (sidebars)
//   Gold       #FFD166   (focus, strings, active underline)
//   Snow       #F4EFE4   (text)
//   Mist       #9DB8A6   (muted text)

import { rgba } from 'polished';
import candyCaneSnowfallBg from 'assets/themes/candy-cane-snowfall-bg.webp';

const colors = {
  // Candy Cane Snowfall palette
  BACKGROUND: '#0F2A1D',
  CURRENT_LINE: '#1C3627',
  FOREGROUND: '#F4EFE4',
  COMMENT: '#7FA58C',
  CYAN: '#A8F0C6',
  GREEN: '#7EE2A8',
  ORANGE: '#FFB347',
  PINK: '#FF8FA3',
  PURPLE: '#FFD166', // gold: focus rings, active borders, highlights
  RED: '#FF5A5F',
  YELLOW: '#FFD166',

  // Auxiliary shades
  BG_DARKER: '#0B2418',
  BG_DARKEST: '#081A11',
  BG_ELEVATED: '#132A1F',
  BG_HOVER: '#22402E',
  BORDER: '#2A4A37',
  PINE_BUTTON: '#1A7A4D',
  CANDY_DEEP: '#5E1320',

  // Semantic aliases
  BRAND: '#D9303A',
  TEXT: '#F4EFE4',
  TEXT_MUTED: '#9DB8A6',
  TEXT_LINK: '#FFD166',
  BG: '#0F2A1D',

  WHITE: '#FFFFFF',
  BLACK: '#081A11',

  CODEMIRROR_TOKENS: {
    DEFINITION: '#7EE2A8',
    PROPERTY: '#C3E8D0',
    STRING: '#FFD166',
    NUMBER: '#FF9F6E',
    ATOM: '#FFE08A',
    VARIABLE: '#F4EFE4',
    KEYWORD: '#FF5A5F',
    COMMENT: '#7FA58C',
    OPERATOR: '#E9DCCB',
    TAG: '#FF5A5F',
    TAG_BRACKET: '#7FA58C'
  }
};

export const palette = {};

palette.intent = {
  INFO: colors.CYAN,
  SUCCESS: colors.GREEN,
  WARNING: colors.ORANGE,
  DANGER: colors.RED
};

const candyCaneSnowfallTheme = {
  mode: 'dark',
  brand: colors.BRAND,
  text: colors.TEXT,
  textLink: colors.TEXT_LINK,
  draftColor: colors.ORANGE,
  bg: colors.BG,

  backgroundImage: {
    image: candyCaneSnowfallBg,
    opacity: 0.14,
    fill: 'scale',
    anchor: 'center'
  },

  primary: {
    solid: colors.BRAND,
    text: colors.BRAND,
    strong: colors.BRAND,
    subtle: colors.BRAND
  },

  ws: {
    activeMessage: {
      label: colors.BRAND
    }
  },

  accents: {
    primary: colors.BRAND
  },

  background: {
    base: colors.BACKGROUND,
    mantle: colors.BG_DARKER,
    crust: colors.BG_DARKEST,
    surface0: colors.BG_ELEVATED,
    surface1: colors.CURRENT_LINE,
    surface2: colors.BORDER
  },

  status: {
    info: {
      background: rgba(palette.intent.INFO, 0.15),
      text: palette.intent.INFO,
      border: palette.intent.INFO
    },
    success: {
      background: rgba(palette.intent.SUCCESS, 0.15),
      text: palette.intent.SUCCESS,
      border: palette.intent.SUCCESS
    },
    warning: {
      background: rgba(palette.intent.WARNING, 0.15),
      text: palette.intent.WARNING,
      border: palette.intent.WARNING
    },
    danger: {
      background: rgba(palette.intent.DANGER, 0.15),
      text: palette.intent.DANGER,
      border: palette.intent.DANGER
    }
  },

  overlay: {
    overlay2: colors.COMMENT,
    overlay1: colors.CURRENT_LINE,
    overlay0: colors.BG_HOVER
  },

  font: {
    size: {
      xs: '0.6875rem',
      sm: '0.75rem',
      base: '0.8125rem',
      md: '0.875rem',
      lg: '1rem',
      xl: '1.125rem'
    }
  },

  shadow: {
    sm: '0 1px 3px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(0, 0, 0, 0.2)',
    md: '0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(0, 0, 0, 0.3)',
    lg: '0 2px 12px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(0, 0, 0, 0.3)'
  },

  border: {
    radius: {
      sm: '4px',
      base: '6px',
      md: '8px',
      lg: '10px',
      xl: '12px'
    },
    border3: colors.COMMENT,
    border2: colors.CURRENT_LINE,
    border1: colors.BG_ELEVATED,
    border0: colors.BG_DARKER,
    subtle: colors.BG_ELEVATED
  },

  colors: {
    text: {
      white: colors.WHITE,
      green: colors.GREEN,
      danger: colors.RED,
      warning: colors.ORANGE,
      muted: colors.TEXT_MUTED,
      purple: colors.PURPLE,
      yellow: colors.YELLOW,
      subtext2: colors.FOREGROUND,
      subtext1: colors.TEXT_MUTED,
      subtext0: colors.TEXT_MUTED
    },
    bg: {
      danger: colors.RED
    },
    accent: colors.BRAND
  },

  input: {
    bg: 'transparent',
    border: colors.CURRENT_LINE,
    focusBorder: colors.PURPLE,
    placeholder: {
      color: colors.TEXT_MUTED,
      opacity: 0.6
    }
  },

  sidebar: {
    color: colors.FOREGROUND,
    muted: colors.TEXT_MUTED,
    bg: colors.BG_DARKER,
    dragbar: {
      border: colors.BG_ELEVATED,
      activeBorder: colors.CURRENT_LINE
    },
    collection: {
      item: {
        bg: colors.BG_DARKER,
        hoverBg: colors.BG_ELEVATED,
        focusBorder: colors.CURRENT_LINE,
        indentBorder: colors.BG_ELEVATED,
        active: {
          indentBorder: colors.BG_ELEVATED
        },
        example: {
          iconColor: colors.TEXT_MUTED
        }
      }
    },
    dropdownIcon: {
      color: colors.FOREGROUND
    }
  },

  dropdown: {
    color: colors.FOREGROUND,
    iconColor: colors.FOREGROUND,
    bg: colors.BG_DARKER,
    hoverBg: colors.BG_ELEVATED,
    shadow: 'none',
    border: colors.CURRENT_LINE,
    separator: colors.BG_ELEVATED,
    selectedColor: colors.PURPLE,
    mutedText: colors.TEXT_MUTED
  },

  workspace: {
    accent: colors.BRAND,
    border: colors.CURRENT_LINE,
    button: {
      bg: colors.BG_ELEVATED
    }
  },

  request: {
    methods: {
      get: colors.GREEN,
      post: colors.PINK,
      put: colors.YELLOW,
      delete: colors.RED,
      patch: colors.ORANGE,
      options: colors.CYAN,
      head: colors.PURPLE
    },
    grpc: colors.CYAN,
    ws: colors.YELLOW,
    gql: colors.PINK
  },

  requestTabPanel: {
    url: {
      bg: colors.BG,
      icon: colors.FOREGROUND,
      iconDanger: colors.RED,
      border: `solid 1px ${colors.BG_ELEVATED}`
    },
    dragbar: {
      border: colors.CURRENT_LINE,
      activeBorder: colors.PURPLE
    },
    responseStatus: colors.FOREGROUND,
    responseOk: colors.GREEN,
    responseError: colors.RED,
    responsePending: colors.PURPLE,
    responseOverlayBg: 'rgba(40, 42, 54, 0.6)',
    card: {
      bg: colors.BG_DARKER,
      border: 'transparent',
      hr: colors.BG_ELEVATED
    },
    graphqlDocsExplorer: {
      bg: colors.BG,
      color: colors.FOREGROUND
    }
  },

  notifications: {
    bg: colors.BG_ELEVATED,
    list: {
      bg: colors.BG_DARKER,
      borderBottom: colors.BG_ELEVATED,
      hoverBg: colors.BG_ELEVATED,
      active: {
        bg: colors.BG_ELEVATED,
        hoverBg: colors.BG_ELEVATED
      }
    }
  },

  modal: {
    title: {
      color: colors.FOREGROUND,
      bg: colors.BG_DARKER
    },
    body: {
      color: colors.FOREGROUND,
      bg: colors.BG_DARKER
    },
    input: {
      bg: 'transparent',
      border: colors.CURRENT_LINE,
      focusBorder: colors.PURPLE
    },
    backdrop: {
      opacity: 0.3
    }
  },

  button: {
    secondary: {
      color: colors.FOREGROUND,
      bg: colors.PINE_BUTTON,
      border: colors.PINE_BUTTON,
      hoverBorder: colors.PINK
    },
    close: {
      color: colors.FOREGROUND,
      bg: 'transparent',
      border: 'transparent',
      hoverBorder: ''
    },
    disabled: {
      color: colors.TEXT_MUTED,
      bg: colors.CURRENT_LINE,
      border: colors.CURRENT_LINE
    },
    danger: {
      color: colors.WHITE,
      bg: colors.RED,
      border: colors.RED
    }
  },

  button2: {
    color: {
      primary: {
        bg: colors.BRAND,
        text: colors.WHITE,
        border: colors.BRAND
      },
      light: {
        bg: rgba(colors.BRAND, 0.08),
        text: colors.BRAND,
        border: rgba(colors.BRAND, 0.06)
      },
      secondary: {
        bg: colors.BG_DARKER,
        text: colors.FOREGROUND,
        border: colors.CURRENT_LINE
      },
      success: {
        bg: colors.GREEN,
        text: colors.BACKGROUND,
        border: colors.GREEN
      },
      warning: {
        bg: colors.YELLOW,
        text: colors.BACKGROUND,
        border: colors.YELLOW
      },
      danger: {
        bg: colors.RED,
        text: colors.FOREGROUND,
        border: colors.RED
      }
    }
  },

  tabs: {
    marginRight: '1.2rem',
    active: {
      fontWeight: 400,
      color: colors.FOREGROUND,
      border: colors.BRAND
    },
    secondary: {
      active: {
        bg: colors.BG_ELEVATED,
        color: colors.FOREGROUND
      },
      inactive: {
        bg: colors.BG_ELEVATED,
        color: colors.FOREGROUND
      }
    }
  },

  requestTabs: {
    color: colors.FOREGROUND,
    bg: colors.BG_DARKER,
    bottomBorder: colors.BG_ELEVATED,
    icon: {
      color: colors.TEXT_MUTED,
      hoverColor: colors.FOREGROUND,
      hoverBg: colors.BACKGROUND
    },
    example: {
      iconColor: colors.TEXT_MUTED
    }
  },

  codemirror: {
    bg: colors.BG,
    border: colors.BG,
    placeholder: {
      color: colors.TEXT_MUTED,
      opacity: 0.5
    },
    gutter: {
      bg: colors.BG
    },
    variable: {
      valid: colors.GREEN,
      invalid: colors.RED,
      prompt: colors.PURPLE
    },
    tokens: {
      definition: colors.CODEMIRROR_TOKENS.DEFINITION,
      property: colors.CODEMIRROR_TOKENS.PROPERTY,
      string: colors.CODEMIRROR_TOKENS.STRING,
      number: colors.CODEMIRROR_TOKENS.NUMBER,
      atom: colors.CODEMIRROR_TOKENS.ATOM,
      variable: colors.CODEMIRROR_TOKENS.VARIABLE,
      keyword: colors.CODEMIRROR_TOKENS.KEYWORD,
      comment: colors.CODEMIRROR_TOKENS.COMMENT,
      operator: colors.CODEMIRROR_TOKENS.OPERATOR,
      tag: colors.CODEMIRROR_TOKENS.TAG,
      tagBracket: colors.CODEMIRROR_TOKENS.TAG_BRACKET
    },
    searchLineHighlightCurrent: 'rgba(189, 147, 249, 0.15)',
    searchMatch: colors.YELLOW,
    searchMatchActive: colors.ORANGE
  },

  table: {
    border: colors.BG_ELEVATED,
    thead: {
      color: colors.FOREGROUND
    },
    striped: colors.BG_DARKER,
    input: {
      color: colors.FOREGROUND
    }
  },

  plainGrid: {
    hoverBg: colors.BG_ELEVATED
  },

  scrollbar: {
    color: colors.BG_ELEVATED
  },

  dragAndDrop: {
    border: colors.CURRENT_LINE,
    borderStyle: '2px solid',
    hoverBg: 'rgba(68, 71, 90, 0.15)',
    transition: 'all 0.1s ease'
  },

  infoTip: {
    bg: colors.BG_DARKER,
    border: colors.CURRENT_LINE,
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)'
  },

  statusBar: {
    border: colors.BG_ELEVATED,
    color: colors.TEXT_MUTED
  },

  console: {
    bg: colors.BG,
    headerBg: colors.BG_DARKER,
    contentBg: colors.BG,
    border: colors.BG_ELEVATED,
    titleColor: colors.FOREGROUND,
    countColor: colors.TEXT_MUTED,
    buttonColor: colors.FOREGROUND,
    buttonHoverBg: 'rgba(255, 255, 255, 0.1)',
    buttonHoverColor: colors.WHITE,
    messageColor: colors.FOREGROUND,
    timestampColor: colors.TEXT_MUTED,
    emptyColor: colors.TEXT_MUTED,
    logHoverBg: 'rgba(255, 255, 255, 0.05)',
    resizeHandleHover: colors.PURPLE,
    resizeHandleActive: colors.PURPLE,
    dropdownBg: colors.BG_DARKER,
    dropdownHeaderBg: colors.BG_ELEVATED,
    optionHoverBg: 'rgba(255, 255, 255, 0.05)',
    optionLabelColor: colors.FOREGROUND,
    optionCountColor: colors.TEXT_MUTED,
    checkboxColor: colors.BRAND,
    scrollbarTrack: colors.BG_DARKER,
    scrollbarThumb: colors.CURRENT_LINE,
    scrollbarThumbHover: colors.COMMENT
  },

  grpc: {
    tabNav: {
      container: {
        bg: colors.BG_DARKER
      },
      button: {
        active: {
          bg: colors.BG_ELEVATED,
          color: colors.WHITE
        },
        inactive: {
          bg: 'transparent',
          color: colors.TEXT_MUTED
        }
      }
    },
    importPaths: {
      header: {
        text: colors.TEXT_MUTED,
        button: {
          color: colors.TEXT_MUTED,
          hoverColor: colors.FOREGROUND
        }
      },
      error: {
        bg: 'transparent',
        text: colors.RED,
        link: {
          color: colors.RED,
          hoverColor: colors.ORANGE
        }
      },
      item: {
        bg: 'transparent',
        hoverBg: 'rgba(255, 255, 255, 0.05)',
        text: colors.FOREGROUND,
        icon: colors.TEXT_MUTED,
        checkbox: {
          color: colors.FOREGROUND
        },
        invalid: {
          opacity: 0.6,
          text: colors.RED
        }
      },
      empty: {
        text: colors.TEXT_MUTED
      },
      button: {
        bg: colors.PINE_BUTTON,
        color: colors.FOREGROUND,
        border: colors.PINE_BUTTON,
        hoverBorder: colors.PINK
      }
    },
    protoFiles: {
      header: {
        text: colors.TEXT_MUTED,
        button: {
          color: colors.TEXT_MUTED,
          hoverColor: colors.FOREGROUND
        }
      },
      error: {
        bg: 'transparent',
        text: colors.RED,
        link: {
          color: colors.RED,
          hoverColor: colors.ORANGE
        }
      },
      item: {
        bg: 'transparent',
        hoverBg: 'rgba(255, 255, 255, 0.05)',
        selected: {
          bg: 'rgba(189, 147, 249, 0.2)',
          border: colors.BRAND
        },
        text: colors.FOREGROUND,
        secondaryText: colors.TEXT_MUTED,
        icon: colors.TEXT_MUTED,
        invalid: {
          opacity: 0.6,
          text: colors.RED
        }
      },
      empty: {
        text: colors.TEXT_MUTED
      },
      button: {
        bg: colors.PINE_BUTTON,
        color: colors.FOREGROUND,
        border: colors.PINE_BUTTON,
        hoverBorder: colors.PINK
      }
    }
  },

  deprecationWarning: {
    bg: 'rgba(255, 85, 85, 0.1)',
    border: 'rgba(255, 85, 85, 0.2)',
    icon: colors.RED,
    text: colors.FOREGROUND
  },

  examples: {
    buttonBg: 'rgba(189, 147, 249, 0.1)',
    buttonColor: colors.BRAND,
    buttonText: colors.WHITE,
    buttonIconColor: colors.WHITE,
    border: colors.CURRENT_LINE,
    urlBar: {
      border: colors.BG_ELEVATED,
      bg: colors.BG_DARKER
    },
    table: {
      thead: {
        bg: colors.BG_DARKER,
        color: colors.TEXT_MUTED
      }
    },
    checkbox: {
      color: colors.BACKGROUND
    }
  },

  app: {
    collection: {
      toolbar: {
        environmentSelector: {
          bg: colors.BG,
          border: colors.BG_ELEVATED,
          icon: colors.BRAND,
          text: colors.TEXT,
          caret: colors.TEXT_MUTED,
          separator: colors.BG_ELEVATED,
          hoverBg: colors.BG,
          hoverBorder: colors.CURRENT_LINE,
          noEnvironment: {
            text: colors.TEXT_MUTED,
            bg: colors.BG,
            border: colors.BG_ELEVATED,
            hoverBg: colors.BG,
            hoverBorder: colors.CURRENT_LINE
          }
        },
        sandboxMode: {
          safeMode: {
            bg: 'rgba(80, 250, 123, 0.12)',
            color: colors.GREEN
          },
          developerMode: {
            bg: 'rgba(241, 250, 140, 0.12)',
            color: colors.YELLOW
          }
        }
      }
    }
  }
};

export default candyCaneSnowfallTheme;
