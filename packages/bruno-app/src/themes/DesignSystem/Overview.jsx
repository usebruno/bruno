import React from 'react';
import { useTheme } from 'styled-components';
import { palette as darkPalette } from '../dark/dark';
import { palette as lightPalette } from '../light/light';

// Shared Components
export const Section = ({ title, description, children }) => (
  <div style={{ marginBottom: '48px' }}>
    <h2 style={{ fontSize: '20px', fontWeight: 600, marginBottom: '8px' }}>{title}</h2>
    {description && (
      <p style={{ fontSize: '14px', opacity: 0.7, marginBottom: '24px', maxWidth: '600px', lineHeight: 1.6 }}>
        {description}
      </p>
    )}
    {children}
  </div>
);

export const ColorToken = ({ name, color, description, example }) => {
  const theme = useTheme();
  return (
    <div style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '16px',
      padding: '16px',
      borderRadius: '8px',
      backgroundColor: theme.dropdown.hoverBg,
      marginBottom: '12px'
    }}
    >
      <div style={{
        width: '48px',
        height: '48px',
        borderRadius: '8px',
        backgroundColor: color,
        flexShrink: 0,
        border: `1px solid ${theme.border.border1}`
      }}
      />
      <div style={{ flex: 1 }}>
        <div style={{
          fontFamily: 'monospace',
          fontSize: '13px',
          fontWeight: 600,
          marginBottom: '4px'
        }}
        >
          {name}
        </div>
        <div style={{ fontSize: '13px', opacity: 0.8, marginBottom: '4px' }}>
          {description}
        </div>
        {example && (
          <div style={{
            fontSize: '12px',
            opacity: 0.6,
            fontStyle: 'italic'
          }}
          >
            Example: {example}
          </div>
        )}
      </div>
      <div style={{
        fontFamily: 'monospace',
        fontSize: '11px',
        opacity: 0.5,
        flexShrink: 0
      }}
      >
        {color}
      </div>
    </div>
  );
};

export const LayerDemo = ({ layers }) => {
  const theme = useTheme();
  return (
    <div style={{
      display: 'flex',
      gap: '24px',
      flexWrap: 'wrap',
      marginTop: '16px'
    }}
    >
      {layers.map(({ name, color, description }) => (
        <div key={name} style={{ textAlign: 'center' }}>
          <div style={{
            width: '120px',
            height: '80px',
            borderRadius: '8px',
            backgroundColor: color,
            border: `1px solid ${theme.border.border1}`,
            marginBottom: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '11px',
            fontFamily: 'monospace',
            opacity: 0.7
          }}
          >
            {color}
          </div>
          <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '2px' }}>{name}</div>
          <div style={{ fontSize: '11px', opacity: 0.6, maxWidth: '120px' }}>{description}</div>
        </div>
      ))}
    </div>
  );
};

// Story Render Functions
export const PrimaryColorsRender = () => {
  const theme = useTheme();

  const primaryVariants = [
    {
      name: 'solid',
      token: 'primary.solid',
      color: theme.primary.solid,
      purpose: 'Buttons, toggles, active pills',
      desc: 'The foundation of interactive elements'
    },
    {
      name: 'text',
      token: 'primary.text',
      color: theme.primary.text,
      purpose: 'Links, emphasized text',
      desc: 'Optimized for readable colored text'
    },
    {
      name: 'strong',
      token: 'primary.strong',
      color: theme.primary.strong,
      purpose: 'Thick borders, tab underlines',
      desc: 'High-visibility accents and indicators'
    },
    {
      name: 'subtle',
      token: 'primary.subtle',
      color: theme.primary.subtle,
      purpose: 'Focus rings, subtle outlines',
      desc: 'Gentle emphasis without distraction'
    }
  ];

  return (
    <div style={{
      padding: '48px 32px',
      backgroundColor: theme.bg,
      color: theme.text,
      minHeight: '100vh'
    }}
    >
      {/* Hero */}
      <div style={{ marginBottom: '48px' }}>
        <h1 style={{ fontSize: '32px', fontWeight: 700, marginBottom: '12px' }}>
          Primary Colors
        </h1>
        <p style={{
          fontSize: '16px',
          opacity: 0.7,
          maxWidth: '540px',
          lineHeight: 1.7
        }}
        >
          Four variants of the theme's primary color, each with its own role. Some themes use the same color for all four.
        </p>
      </div>

      {/* Variant Cards */}
      <Section title="The Four Variants">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {primaryVariants.map(({ name, token, color, purpose, desc }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              {/* Color swatch */}
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0
              }}
              />

              {/* Content */}
              <div style={{ flex: 1 }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '12px',
                  marginBottom: '4px'
                }}
                >
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>{purpose}</span>
                  <code style={{
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    opacity: 0.4
                  }}
                  >
                    {token}
                  </code>
                </div>
                <div style={{
                  fontSize: '13px',
                  opacity: 0.6,
                  lineHeight: 1.4
                }}
                >
                  {desc}
                </div>
              </div>

              {/* Color value */}
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>

      {/* Live Examples */}
      <Section title="In Context">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '32px',
          marginTop: '24px'
        }}
        >
          {/* Solid example */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
            <div style={{ width: '100px', fontSize: '12px', opacity: 0.5, fontFamily: 'monospace' }}>solid</div>
            <button style={{
              backgroundColor: theme.primary.solid,
              color: theme.button2.color.primary.text,
              border: 'none',
              padding: '10px 20px',
              borderRadius: '6px',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer'
            }}
            >
              Primary Button
            </button>
            <div style={{
              display: 'flex',
              gap: '8px'
            }}
            >
              <div style={{
                padding: '6px 12px',
                backgroundColor: theme.primary.solid,
                color: theme.button2.color.primary.text,
                borderRadius: '16px',
                fontSize: '12px',
                fontWeight: 500
              }}
              >Active
              </div>
              <div style={{
                padding: '6px 12px',
                backgroundColor: theme.background.surface1,
                borderRadius: '16px',
                fontSize: '12px',
                opacity: 0.7
              }}
              >Inactive
              </div>
            </div>
          </div>

          {/* Text example */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
            <div style={{ width: '100px', fontSize: '12px', opacity: 0.5, fontFamily: 'monospace' }}>text</div>
            <span style={{ color: theme.primary.text, fontSize: '14px' }}>
              View documentation →
            </span>
            <span style={{ fontSize: '14px' }}>
              Click <span style={{ color: theme.primary.text, fontWeight: 500 }}>here</span> to learn more
            </span>
          </div>

          {/* Strong example */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
            <div style={{ width: '100px', fontSize: '12px', opacity: 0.5, fontFamily: 'monospace' }}>strong</div>
            <div style={{ display: 'flex', gap: '24px' }}>
              <div style={{
                padding: '8px 0',
                borderBottom: `3px solid ${theme.primary.strong}`,
                fontSize: '14px',
                fontWeight: 500
              }}
              >Active Tab
              </div>
              <div style={{
                padding: '8px 0',
                borderBottom: '3px solid transparent',
                fontSize: '14px',
                opacity: 0.6
              }}
              >Other Tab
              </div>
            </div>
            <div style={{
              width: '120px',
              height: '6px',
              backgroundColor: theme.background.surface1,
              borderRadius: '3px',
              overflow: 'hidden'
            }}
            >
              <div style={{
                width: '70%',
                height: '100%',
                backgroundColor: theme.primary.strong,
                borderRadius: '3px'
              }}
              />
            </div>
          </div>

          {/* Subtle example */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
            <div style={{ width: '100px', fontSize: '12px', opacity: 0.5, fontFamily: 'monospace' }}>subtle</div>
            <input
              type="text"
              placeholder="Focused input"
              readOnly
              style={{
                padding: '8px 12px',
                border: `1px solid ${theme.primary.subtle}`,
                borderRadius: '6px',
                fontSize: '14px',
                backgroundColor: theme.input?.bg || 'transparent',
                color: theme.text,
                outline: 'none',
                width: '200px'
              }}
            />
          </div>
        </div>
      </Section>
    </div>
  );
};

export const BackgroundLayersRender = () => {
  const theme = useTheme();
  const isDark = theme.mode === 'dark';
  const palette = isDark ? darkPalette : lightPalette;

  const layers = [
    {
      name: 'base',
      token: 'background.base',
      color: theme.background.base,
      purpose: 'Main content area',
      desc: 'Where primary content and interactions live'
    },
    {
      name: 'mantle',
      token: 'background.mantle',
      color: theme.background.mantle,
      purpose: 'Sidebars, panels',
      desc: 'Secondary areas that frame the content'
    },
    {
      name: 'crust',
      token: 'background.crust',
      color: theme.background.crust,
      purpose: 'Status bars, app shell',
      desc: 'The deepest layer forming the foundation'
    }
  ];

  return (
    <div style={{
      padding: '48px 32px',
      backgroundColor: theme.bg,
      color: theme.text,
      minHeight: '100vh'
    }}
    >
      {/* Hero */}
      <div style={{ marginBottom: '48px' }}>
        <h1 style={{ fontSize: '32px', fontWeight: 700, marginBottom: '12px' }}>
          Background Layers
        </h1>
        <p style={{
          fontSize: '16px',
          opacity: 0.7,
          maxWidth: '540px',
          lineHeight: 1.7
        }}
        >
          A layered background system inspired by geological strata. Each layer serves a distinct purpose in creating visual hierarchy.
        </p>
      </div>

      {/* App Skeleton */}
      <Section title="The Layer Model">
        <div style={{ marginTop: '24px' }}>
          {/* App frame */}
          <div style={{
            borderRadius: '12px',
            overflow: 'hidden',
            border: `1px solid ${theme.border.border1}`,
            maxWidth: '600px'
          }}
          >
            {/* Title bar */}
            <div style={{
              backgroundColor: theme.background.crust,
              padding: '8px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              borderBottom: `1px solid ${theme.border.border0}`
            }}
            >
              <div style={{ display: 'flex', gap: '6px' }}>
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: theme.colors?.text?.danger || '#ff5f57' }} />
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: theme.colors?.text?.warning || '#ffbd2e' }} />
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: theme.colors?.text?.green || '#28c840' }} />
              </div>
              <div style={{ flex: 1, textAlign: 'center', fontSize: '12px', opacity: 0.5 }}>Bruno</div>
            </div>

            {/* Main area */}
            <div style={{ display: 'flex', minHeight: '360px' }}>
              {/* Sidebar - Mantle */}
              <div style={{
                width: '160px',
                backgroundColor: theme.background.mantle,
                padding: '16px 12px',
                borderRight: `1px solid ${theme.border.border0}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
              >
                <div style={{
                  fontSize: '10px',
                  fontFamily: 'monospace',
                  color: theme.primary?.text || theme.brand,
                  marginBottom: '8px'
                }}
                >mantle
                </div>
                {['Stripe API', 'GitHub REST', 'Internal Auth', 'Analytics', 'Payments'].map((item, i) => (
                  <div
                    key={item}
                    style={{
                      padding: '6px 10px',
                      fontSize: '12px',
                      borderRadius: '4px',
                      backgroundColor: i === 0 ? theme.background.surface0 : 'transparent',
                      opacity: i === 0 ? 1 : 0.6
                    }}
                  >{item}
                  </div>
                ))}
              </div>

              {/* Content - Base */}
              <div style={{
                flex: 1,
                backgroundColor: theme.background.base,
                padding: '16px',
                display: 'flex',
                flexDirection: 'column'
              }}
              >
                <div style={{
                  fontSize: '10px',
                  fontFamily: 'monospace',
                  color: theme.primary?.text || theme.brand,
                  marginBottom: '12px'
                }}
                >base
                </div>

                {/* URL bar */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 12px',
                  backgroundColor: isDark ? theme.background.base : '#ffffff',
                  border: `1px solid ${theme.border.border1}`,
                  borderRadius: '6px',
                  marginBottom: '16px'
                }}
                >
                  <span style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: palette.hues.GREEN
                  }}
                  >GET
                  </span>
                  <span style={{
                    fontSize: '12px',
                    opacity: 0.6
                  }}
                  >https://api.example.com/users
                  </span>
                </div>

                {/* Two-pane content */}
                <div style={{
                  flex: 1,
                  display: 'flex',
                  gap: '12px'
                }}
                >
                  {/* Payload pane */}
                  <div style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column'
                  }}
                  >
                    <div style={{
                      fontSize: '11px',
                      fontWeight: 500,
                      opacity: 0.5,
                      marginBottom: '8px'
                    }}
                    >Payload
                    </div>
                    <div style={{
                      flex: 1,
                      border: `1px solid ${theme.border.border0}`,
                      borderRadius: '4px',
                      padding: '10px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      opacity: 0.5
                    }}
                    >
                      {'{\n  "name": "...",\n  "email": "..."\n}'}
                    </div>
                  </div>
                  {/* Response pane */}
                  <div style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column'
                  }}
                  >
                    <div style={{
                      fontSize: '11px',
                      fontWeight: 500,
                      opacity: 0.5,
                      marginBottom: '8px'
                    }}
                    >Response
                    </div>
                    <div style={{
                      flex: 1,
                      border: `1px solid ${theme.border.border0}`,
                      borderRadius: '4px',
                      padding: '10px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      opacity: 0.5
                    }}
                    >
                      {'{\n  "status": 200,\n  "data": [...]\n}'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Status bar - Crust */}
            <div style={{
              backgroundColor: theme.background.crust,
              padding: '6px 12px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: `1px solid ${theme.border.border0}`
            }}
            >
              <div style={{
                fontSize: '10px',
                fontFamily: 'monospace',
                color: theme.primary?.text || theme.brand
              }}
              >crust
              </div>
              <div style={{ fontSize: '11px', opacity: 0.5 }}>Ready</div>
            </div>
          </div>
        </div>
      </Section>

      {/* Layer Definitions */}
      <Section title="Layer Definitions">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {layers.map(({ name, token, color, purpose, desc }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0,
                border: `1px solid ${theme.border.border1}`
              }}
              />
              <div style={{ flex: 1 }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '12px',
                  marginBottom: '4px'
                }}
                >
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>{purpose}</span>
                  <code style={{
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    opacity: 0.4
                  }}
                  >
                    {token}
                  </code>
                </div>
                <div style={{
                  fontSize: '13px',
                  opacity: 0.6,
                  lineHeight: 1.4
                }}
                >
                  {desc}
                </div>
              </div>
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>

      {/* Surface Variants */}
      <Section title="Surface Variants">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {[
            { name: 'surface0', token: 'background.surface0', color: theme.background.surface0, purpose: 'Cards & Inputs', desc: 'Slightly elevated from base, used for cards, input fields, and contained elements.' },
            { name: 'surface1', token: 'background.surface1', color: theme.background.surface1, purpose: 'Hover States', desc: 'One step brighter, indicates hover or light interaction feedback.' },
            { name: 'surface2', token: 'background.surface2', color: theme.background.surface2, purpose: 'Active States', desc: 'Highest elevation surface, used for active selections and pressed states.' }
          ].map(({ name, token, color, purpose, desc }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0,
                border: `1px solid ${theme.border.border1}`
              }}
              />
              <div style={{ flex: 1 }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '12px',
                  marginBottom: '4px'
                }}
                >
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>{purpose}</span>
                  <code style={{
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    opacity: 0.4
                  }}
                  >
                    {token}
                  </code>
                </div>
                <div style={{
                  fontSize: '13px',
                  opacity: 0.6,
                  lineHeight: 1.4
                }}
                >
                  {desc}
                </div>
              </div>
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
};

export const TextColorsRender = () => {
  const theme = useTheme();

  const hierarchyLevels = [
    { name: 'Base', color: theme.text, desc: 'Primary content, headings, and emphasized information' },
    { name: 'Subtext2', color: theme.colors.text.subtext2, desc: 'Strong secondary text, labels, and descriptions' },
    { name: 'Subtext1', color: theme.colors.text.subtext1, desc: 'Supporting content and supplementary details' },
    { name: 'Subtext0', color: theme.colors.text.subtext0, desc: 'Timestamps, hints, placeholders, and disabled states' }
  ];

  const semanticColors = [
    { name: 'Success', color: theme.colors.text.green, desc: 'Positive states and confirmations', example: 'GET method, success messages' },
    { name: 'Danger', color: theme.colors.text.danger, desc: 'Errors and destructive actions', example: 'DELETE method, error messages' },
    { name: 'Warning', color: theme.colors.text.warning, desc: 'Caution states and notices', example: 'PUT/PATCH methods, deprecation notices' },
    { name: 'Accent', color: theme.colors.text.purple, desc: 'Special content markers', example: 'GraphQL indicators, unique tags' },
    { name: 'Link', color: theme.textLink, desc: 'Interactive text and navigation', example: 'Hyperlinks, clickable references' }
  ];

  return (
    <div style={{
      padding: '32px',
      backgroundColor: theme.bg,
      color: theme.text,
      minHeight: '100vh'
    }}
    >
      {/* Hero */}
      <div style={{ marginBottom: '48px' }}>
        <h1 style={{ fontSize: '32px', fontWeight: 700, marginBottom: '12px' }}>
          Text Colors
        </h1>
        <p style={{
          fontSize: '16px',
          opacity: 0.7,
          maxWidth: '540px',
          lineHeight: 1.7
        }}
        >
          Text colors create visual hierarchy and convey meaning. Use progressively muted colors for less important information.
        </p>
      </div>

      {/* Text Hierarchy Demo */}
      <Section title="Text Hierarchy">
        {/* Demo: Collection item style */}
        <div style={{
          marginTop: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          maxWidth: '320px'
        }}
        >
          {/* Request item 1 */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '8px 12px',
            borderRadius: '6px',
            border: `1px solid ${theme.border.border0}`
          }}
          >
            <span style={{ color: theme.colors.text.green, fontSize: '11px', fontWeight: 600 }}>GET</span>
            <div style={{ flex: 1 }}>
              <div style={{ color: theme.text, fontSize: '13px', fontWeight: 500 }}>Get Users</div>
              <div style={{ color: theme.colors.text.subtext0, fontSize: '11px' }}>/api/v1/users</div>
            </div>
          </div>
          {/* Request item 2 */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '8px 12px',
            borderRadius: '6px',
            border: `1px solid ${theme.border.border0}`
          }}
          >
            <span style={{ color: theme.colors.text.warning, fontSize: '11px', fontWeight: 600 }}>POST</span>
            <div style={{ flex: 1 }}>
              <div style={{ color: theme.text, fontSize: '13px', fontWeight: 500 }}>Create User</div>
              <div style={{ color: theme.colors.text.subtext0, fontSize: '11px' }}>/api/v1/users</div>
            </div>
          </div>
        </div>

        {/* Hierarchy Definitions */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '32px'
        }}
        >
          {hierarchyLevels.map(({ name, color, desc }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0,
                border: `1px solid ${theme.border.border1}`
              }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '4px' }}>{name}</div>
                <div style={{ fontSize: '13px', opacity: 0.6 }}>{desc}</div>
              </div>
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>

      {/* Semantic Colors */}
      <Section title="Semantic Colors">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {semanticColors.map(({ name, color, desc, example }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0,
                border: `1px solid ${theme.border.border1}`
              }}
              />
              <div style={{ flex: 1 }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '12px',
                  marginBottom: '4px'
                }}
                >
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>{name}</span>
                  <span style={{ fontSize: '12px', opacity: 0.4 }}>{example}</span>
                </div>
                <div style={{ fontSize: '13px', opacity: 0.6 }}>{desc}</div>
              </div>
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
};

export const StatusColorsRender = () => {
  const theme = useTheme();

  const statuses = [
    { name: 'info', desc: 'Tips and helpful details' },
    { name: 'success', desc: 'Something worked' },
    { name: 'warning', desc: 'Something to be careful about' },
    { name: 'danger', desc: 'Errors and destructive actions' }
  ];
  const tokens = ['background', 'text', 'border'];

  return (
    <div style={{
      padding: '48px 32px',
      backgroundColor: theme.bg,
      color: theme.text,
      minHeight: '100vh'
    }}
    >
      <div style={{ marginBottom: '48px' }}>
        <h1 style={{ fontSize: '32px', fontWeight: 700, marginBottom: '12px' }}>
          Status Colors
        </h1>
        <p style={{
          fontSize: '16px',
          opacity: 0.7,
          maxWidth: '540px',
          lineHeight: 1.7
        }}
        >
          Each status has a background, a text and a border color. Use them together for badges and messages.
        </p>
      </div>

      {statuses.map(({ name, desc }) => {
        const status = theme.status[name];

        return (
          <Section key={name} title={name} description={desc}>
            <div style={{
              display: 'inline-block',
              padding: '10px 12px',
              marginBottom: '16px',
              fontSize: '12px',
              color: status.text,
              backgroundColor: status.background,
              border: `1px solid ${status.border}`,
              borderRadius: theme.border.radius.base
            }}
            >
              All three colors together
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '32px' }}>
              {tokens.map((token) => (
                <div key={token} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '8px',
                    backgroundColor: status[token],
                    flexShrink: 0
                  }}
                  />
                  <div>
                    <code style={{ fontSize: '12px', fontFamily: 'monospace' }}>{`status.${name}.${token}`}</code>
                    <div style={{ fontSize: '11px', fontFamily: 'monospace', opacity: 0.6 }}>{status[token]}</div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        );
      })}
    </div>
  );
};

export const BordersAndOverlaysRender = () => {
  const theme = useTheme();

  const overlays = [
    { name: 'Overlay0', color: theme.overlay.overlay0, purpose: 'Subtle', desc: 'Light dimming, gentle hover states' },
    { name: 'Overlay1', color: theme.overlay.overlay1, purpose: 'Medium', desc: 'Standard overlays, dropdown backdrops' },
    { name: 'Overlay2', color: theme.overlay.overlay2, purpose: 'Strong', desc: 'Modal backdrops, disabled content' }
  ];

  const radii = [
    { name: 'sm', value: theme.border.radius.sm },
    { name: 'base', value: theme.border.radius.base },
    { name: 'md', value: theme.border.radius.md },
    { name: 'lg', value: theme.border.radius.lg },
    { name: 'xl', value: theme.border.radius.xl }
  ];

  return (
    <div style={{
      padding: '32px',
      backgroundColor: theme.bg,
      color: theme.text,
      minHeight: '100vh'
    }}
    >
      {/* Hero */}
      <div style={{ marginBottom: '48px' }}>
        <h1 style={{ fontSize: '32px', fontWeight: 700, marginBottom: '12px' }}>
          Borders & Overlays
        </h1>
        <p style={{
          fontSize: '16px',
          opacity: 0.7,
          maxWidth: '540px',
          lineHeight: 1.7
        }}
        >
          Borders define boundaries and create structure. Overlays add depth for focus states and modal backdrops.
        </p>
      </div>

      <Section title="Border Hierarchy">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '400px', marginTop: '24px' }}>
          <div style={{
            padding: '16px',
            border: `1px solid ${theme.border.border0}`,
            borderRadius: '8px'
          }}
          >
            <div style={{ fontSize: '13px', fontWeight: 600 }}>border0 (Subtle)</div>
            <div style={{ fontSize: '12px', opacity: 0.6 }}>Gentle separations, card outlines</div>
          </div>

          <div style={{
            padding: '16px',
            border: `1px solid ${theme.border.border1}`,
            borderRadius: '8px'
          }}
          >
            <div style={{ fontSize: '13px', fontWeight: 600 }}>border1 (Default)</div>
            <div style={{ fontSize: '12px', opacity: 0.6 }}>Standard dividers, input borders</div>
          </div>

          <div style={{
            padding: '16px',
            border: `1px solid ${theme.border.border2}`,
            borderRadius: '8px'
          }}
          >
            <div style={{ fontSize: '13px', fontWeight: 600 }}>border2 (Prominent)</div>
            <div style={{ fontSize: '12px', opacity: 0.6 }}>Focus states, selected items</div>
          </div>

          <div style={{
            padding: '16px',
            border: `1px solid ${theme.border.border3}`,
            borderRadius: '8px'
          }}
          >
            <div style={{ fontSize: '13px', fontWeight: 600 }}>border3 (Strong)</div>
            <div style={{ fontSize: '12px', opacity: 0.6 }}>Checkbox outlines</div>
          </div>
        </div>
      </Section>

      <Section title="Overlay Colors">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {overlays.map(({ name, color, purpose, desc }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0,
                border: `1px solid ${theme.border.border1}`
              }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '4px' }}>{purpose}</div>
                <div style={{ fontSize: '13px', opacity: 0.6 }}>{desc}</div>
              </div>
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Border Colors">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {[
            { name: 'border0', color: theme.border.border0, desc: 'Subtle separations, card outlines' },
            { name: 'border1', color: theme.border.border1, desc: 'Standard dividers, input borders' },
            { name: 'border2', color: theme.border.border2, desc: 'Focus states, selected items' },
            { name: 'border3', color: theme.border.border3, desc: 'Checkbox outlines' }
          ].map(({ name, color, desc }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: color,
                flexShrink: 0,
                border: `1px solid ${theme.border.border1}`
              }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '4px' }}>{name}</div>
                <div style={{ fontSize: '13px', opacity: 0.6 }}>{desc}</div>
              </div>
              <code style={{
                fontSize: '11px',
                fontFamily: 'monospace',
                opacity: 0.4,
                flexShrink: 0
              }}
              >
                {color}
              </code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Border Radius">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          marginTop: '24px'
        }}
        >
          {radii.map(({ name, value }) => (
            <div
              key={name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '20px',
                padding: '12px 0',
                borderBottom: `1px solid ${theme.border.border0}`
              }}
            >
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: value,
                flexShrink: 0,
                border: `2px solid ${theme.primary?.text || theme.brand}`
              }}
              />
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: '15px', fontWeight: 600 }}>{name}</span>
              </div>
              <code style={{ fontSize: '12px', fontFamily: 'monospace', opacity: 0.4 }}>{value}</code>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
};
