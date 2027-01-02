# Storybook

Storybook is our workbench and living documentation for the `bruno-app` UI — primarily the design-system primitives under `src/ui`. Use it to build a component in isolation, see every state at once, and check how it looks across Bruno's themes.

## Running

From the repo root:

```bash
npm run storybook --workspace=packages/bruno-app        # dev server on http://localhost:6006
npm run build-storybook --workspace=packages/bruno-app  # static build -> storybook-static/
```

Config lives in this folder: `main.js` (framework, addons, stories glob, webpack aliases) and `preview.jsx` (global decorators, the theme toolbar).

## Where stories live

Stories are co-located next to the component they document and picked up by the glob in `main.js`:

```text
src/**/*.stories.@(js|jsx|mjs|ts|tsx)
```

So `src/ui/Button/index.js` is documented by `src/ui/Button/Button.stories.jsx`. `main.js` mirrors the app's path aliases (`ui`, `components`, `themes`, `providers`, `utils`, …), so imports like `import Button from 'ui/Button'` work inside stories.

## Writing a story

Standard CSF. Give the component a `<Section>/<Name>` title (see [Sections](#sections)) and tag it `autodocs` so it gets a Docs page:

```jsx
import Button from './index';

export default {
  title: 'Actions/Button',
  component: Button,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  argTypes: {
    variant: { control: 'select', options: ['filled', 'outline', 'ghost'] }
  }
};

export const Default = { args: { children: 'Button' } };
```

Theming is automatic — `preview.jsx` wraps every story in the styled-components `ThemeProvider` (and the app's `ThemeContext`), so components read `props.theme` and `useTheme()` normally. Don't add your own theme provider.

### Sections

The first part of the title picks the sidebar section:

| Section | What goes there | Examples |
| --- | --- | --- |
| `Actions` | Things the user clicks to do something | `Button`, `Chip` |
| `Forms` | Controls that set a value, and form layout | `Input`, `FormField` |
| `Indicators` | Things the user only reads | `Spinner`, `StatusDot` |
| `Overlays` | Things that open on top of the page | `Modal`, `Tooltip` |
| `Layout` | Things that arrange other content | `Accordion` |

To add a section, also add it to `storySort` in `preview.jsx`.

### Which stories to write

Write one story per kind of difference, not one per value: a single `Sizes` story shows every size side by side. Use these names in this order, and skip any that don't apply.

| Story | Shows |
| --- | --- |
| `Default` | The most common use, with working controls. Always present. |
| `Variants` | Every look side by side |
| `Sizes` | Every size side by side |
| `States` | Disabled, loading, error, checked |
| One per feature | Something that needs explaining, e.g. `WithIcons` or `SelectAll` |

- Aim for two to six stories, all visible in the sidebar.
- Leave combinations (a small danger button with an icon) to the controls.
- Don't write a story per theme. the **Theme** picker covers that.
- Give every component a one-sentence `docs.description.component` that says when to use it.
- Name stories for `src/ui/patterns` components after their layouts (`Stacked`, `Inline`) instead.

## Theme switching

The toolbar has a **Theme** picker listing all of Bruno's registered themes (from `themes/index.js` `themeRegistry`). Selecting one re-renders the current story with that theme's real tokens and sets the preview's light/dark mode.

Note: components styled via styled-components `props.theme` (nearly all of `src/ui`) get full per-theme accuracy. Anything relying on raw `var(--color-*)` CSS variables only toggles light vs dark, since those variables aren't per-theme.

## Conventions & gotchas

These are worth following so components render correctly on the **Docs** page, where every story renders inline in one shared document (unlike Canvas, which isolates each story in an iframe).

**Keep the Docs description clean.** Storybook uses a component's leading JSDoc as the Docs description and does not strip `@param` tags, so a rich JSDoc block dumps as a run-on paragraph. Set an explicit description in the story instead of trimming the component's source comments:

```js
parameters: {
  docs: { description: { component: 'One clean paragraph. See the props table below.' } }
}
```

**Don't hardcode `name` on radio-based groups.** `RadioGroup`/`SegmentedControl` auto-generate a unique `name` per instance. On the Docs page the primary story renders twice and all stories share the DOM, so a hardcoded `name` makes separate instances collide into one native radio group (selecting in one unchecks another). Omit `name` unless you specifically want a shared native group.

**Give overlay components room.** Dropdowns, menus, and modals open a popover that gets clipped by the short, `overflow`-hidden inline Docs preview. Render those stories in an iframe with a height:

```js
parameters: { docs: { story: { inline: false, height: '360px' } } }
```

**Always give group components an accessible name.** Components like `RadioGroup`/`SegmentedControl` warn in development if they render without `label`, `ariaLabel`, or `ariaLabelledBy` — pass one in stories and real usage. Don't fabricate a placeholder name to silence the warning; a meaningless label is worse than none (only the shared native `name` attribute is auto-generated, because it carries no human meaning).

**Inline story state — don't wrap in a helper component.** For controlled components, put `useState` directly inside the story's `render` and return the component itself. Wrapping it in a `<Controlled>` helper makes the code panel show `<Controlled>` instead of the real component, because the generated source reflects the root element the `render` returns.

```jsx
export const Default = {
  render: (args) => {
    const [value, setValue] = useState('http');
    return <SegmentedControl {...args} value={value} onChange={setValue} items={items} />;
  }
};
```

**Demo wrappers, not component chrome.** If a story needs a sized/bordered container to demonstrate behavior (e.g. width for overflow), keep it clearly a demo wrapper so it isn't mistaken for the component's own styling.

## Docs addon

Autodocs (the Docs tab) requires `@storybook/addon-docs`, registered in `main.js` and pinned to the **same version** as the `storybook` core package — a version mismatch throws `docsParameter.renderer is not a function`. Run `npx storybook doctor` to check for mismatched Storybook packages.

## Code panel

`preview.jsx` turns on the source/code views that `@storybook/addon-docs` provides:

```js
docs: {
  codePanel: true,              // a "Code" tab in the Canvas addon panel
  canvas: { sourceState: 'shown' } // Docs "Show code" expanded by default
}
```

The snippet reflects the root element your story's `render` returns, so follow the "inline story state" note above to keep it showing the real component. There's also a `</>` Show code button in the Canvas toolbar.

## Adding a new primitive

1. Build the component under `src/ui/<Name>/` (`index.js` + `StyledWrapper.js`), following the existing conventions: `$`-prefixed transient style props, theme tokens, a `dataTestId`, forwarded refs, and forwarded `...rest`.
2. Add `<Name>.stories.jsx` next to it with a `<Section>/<Name>` title, `autodocs`, `argTypes`, a clean `docs.description.component`, and the stories from [Which stories to write](#which-stories-to-write).
3. Add `<Name>.spec.jsx` (React Testing Library) for behavior and accessibility.

### Group primitives (single-select)

Single-select group primitives (`RadioGroup`, `SegmentedControl`) follow a specific layout: the implementation lives in a `components/` subfolder and only the data-driven **list** API is exposed publicly, keeping the compound pieces internal so a compound API can be surfaced later without a rewrite.

```text
src/ui/<Name>/
├── components/
│   ├── <Name>Base.jsx    # compound: owns the context + renders the radiogroup
│   ├── <Option>.jsx      # the internal option (reads context)
│   ├── <Name>.jsx        # public list component — maps `items` → options
│   └── StyledWrapper.js  # styling
├── index.jsx             # exposes only the list <Name> (default export)
├── <Name>.stories.jsx
└── <Name>.spec.jsx
```

Consumers use the list API: `<SegmentedControl value onChange items={[{ value, label, ... }]} />`. To expose the compound API later, re-export `<Option>` / `<Name>Base` from `index.jsx`.

### Patterns

`src/ui/patterns/<Name>/` holds layout patterns: presentational wrappers that give screens consistent spacing and typography around controls they compose themselves (`FormField`, `FieldList`). A pattern has no state, context or behaviour and doesn't own a control, so it skips the `dataTestId`/forwarded-ref conventions above; accessibility attributes (`htmlFor`, `labelId`, `descriptionId`) are passed straight through. Title its stories like any other component, e.g. `Forms/<Name>`.
