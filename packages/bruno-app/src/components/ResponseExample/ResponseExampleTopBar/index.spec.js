import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import ResponseExampleTopBar from './index';

const mockDispatch = jest.fn();

jest.mock('react-redux', () => ({ useDispatch: () => mockDispatch }));
jest.mock('providers/Theme', () => ({
  useTheme: () => ({ theme: { examples: { buttonIconColor: '#333' } } })
}));
jest.mock('providers/ReduxStore/slices/collections', () => ({
  updateResponseExampleName: (payload) => ({ type: 'updateResponseExampleName', payload }),
  updateResponseExampleDescription: (payload) => ({ type: 'updateResponseExampleDescription', payload })
}));
jest.mock('components/Icons/IconEdit', () => () => null);
jest.mock('@tabler/icons', () => ({
  IconCode: () => null,
  IconDeviceFloppy: () => null,
  IconPlayerPlay: () => null
}));
jest.mock('ui/Button', () => ({ children, onClick }) => <button onClick={onClick}>{children}</button>);

const theme = {
  bg: '#fff',
  text: '#222',
  textLink: '#00f',
  colors: { text: { muted: '#666' } },
  examples: { border: '#ccc', buttonColor: '#00f' },
  codemirror: { bg: '#eee' },
  font: { size: { base: '14px' } },
  input: { placeholder: { color: '#666', opacity: 1 }, focusBorder: '#00f' }
};

const renderTopBar = (description, props = {}) => render(
  <ThemeProvider theme={theme}>
    <ResponseExampleTopBar
      item={{ uid: 'item-1', name: 'Request', examples: [{ uid: 'example-1', name: 'Example', description }] }}
      collection={{ uid: 'collection-1' }}
      exampleUid="example-1"
      editMode={false}
      {...props}
    />
  </ThemeProvider>
);

describe('response example descriptions', () => {
  it('renders Markdown headings, lists, emphasis, links and fenced code', () => {
    renderTopBar('# Heading\n\n- **Bold** and *italic*\n- [Docs](https://example.com)\n\n```json\n{"ok": true}\n```');

    expect(screen.getByRole('heading', { name: 'Heading', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Bold').tagName).toBe('STRONG');
    expect(screen.getByText('italic').tagName).toBe('EM');
    expect(screen.getByText('{"ok": true}').closest('pre')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://example.com');
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('preserves plain text line breaks, consecutive spaces and tabs', () => {
    const description = 'First  line\nSecond\tline';
    renderTopBar(description);

    const paragraph = screen.getByTestId('response-example-description').querySelector('p');
    expect(paragraph.textContent).toBe(description);
    expect(paragraph).toHaveStyle({ whiteSpace: 'pre-wrap' });
  });

  it('escapes raw HTML and does not create unsafe links', () => {
    renderTopBar('<img src=x onerror="alert(1)">\n\n[unsafe](javascript:alert(1))');

    const description = screen.getByTestId('response-example-description');
    expect(description.querySelector('img')).toBeNull();
    expect(description.querySelector('a')).toBeNull();
    expect(description.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it('uses the selected draft example description', () => {
    renderTopBar('Saved', {
      item: {
        uid: 'item-1',
        name: 'Request',
        examples: [{ uid: 'example-1', description: 'Saved' }],
        draft: { examples: [{ uid: 'example-1', name: 'Draft', description: '## Draft heading' }] }
      }
    });

    expect(screen.getByRole('heading', { name: 'Draft heading', level: 2 })).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('keeps the Markdown source editable and dispatches the unchanged input', () => {
    const source = '**Bold**\n\n- Item';
    renderTopBar(source, { editMode: true });

    const input = screen.getByTestId('response-example-description-input');
    expect(input).toHaveValue(source);
    fireEvent.change(input, { target: { value: '# Updated\n  text' } });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'updateResponseExampleDescription',
      payload: {
        itemUid: 'item-1',
        collectionUid: 'collection-1',
        exampleUid: 'example-1',
        description: '# Updated\n  text'
      }
    });
  });

  it.each(['', ' \n\t '])('hides an empty description (%j)', (description) => {
    renderTopBar(description);
    expect(screen.queryByTestId('response-example-description')).not.toBeInTheDocument();
  });

  it('keeps the expand and collapse controls for long descriptions', () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, value: 200 });
    const originalGetComputedStyle = window.getComputedStyle;
    const getComputedStyle = jest.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const style = originalGetComputedStyle(element);
      style.lineHeight = '20px';
      return style;
    });

    try {
      renderTopBar('First line\nSecond line\nThird line');
      fireEvent.click(screen.getByRole('button', { name: 'View More' }));
      expect(screen.getByRole('button', { name: 'View Less' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'View Less' }));
      expect(screen.getByRole('button', { name: 'View More' })).toBeInTheDocument();
    } finally {
      getComputedStyle.mockRestore();
      if (originalScrollHeight) {
        Object.defineProperty(HTMLElement.prototype, 'scrollHeight', originalScrollHeight);
      } else {
        delete HTMLElement.prototype.scrollHeight;
      }
    }
  });
});
