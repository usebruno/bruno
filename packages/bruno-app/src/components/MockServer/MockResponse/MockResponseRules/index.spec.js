jest.mock('nanoid', () => {
  let counter = 0;
  return {
    customAlphabet: () => () => {
      counter += 1;
      return `mock-uid-${counter}`;
    }
  };
});

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { ThemeProvider } from 'providers/Theme';
import MockResponseRules from './index';

const pathRule = (key) => ({ uid: `rule-${key}`, target: 'path', key, operator: 'eq', value: '5' });

const renderRules = (props = {}) => {
  const onChange = jest.fn();
  const onAddRule = jest.fn();
  render(
    <ThemeProvider>
      <VirtuosoMockContext.Provider value={{ viewportHeight: 1000, itemHeight: 32 }}>
        {/* EditableTable renders its rows inside the nearest scrolling ancestor. */}
        <div style={{ overflowY: 'auto' }}>
          <MockResponseRules
            rules={{ operator: 'AND', conditions: [] }}
            pathParamNames={['userId', 'postId']}
            editMode
            onChange={onChange}
            onAddRule={onAddRule}
            {...props}
          />
        </div>
      </VirtuosoMockContext.Provider>
    </ThemeProvider>
  );
  return { onChange, onAddRule };
};

const pathParamSelects = () => screen.queryAllByTestId('mock-response-rule-path-param-select');
const optionLabels = (select) => Array.from(select.options).map((option) => option.textContent);

describe('MockResponseRules', () => {
  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('offers the route path params as keys for a path rule', () => {
    const { onChange } = renderRules({ rules: { operator: 'AND', conditions: [pathRule('')] } });

    const [select] = pathParamSelects();
    expect(optionLabels(select)).toEqual(['Select path param', 'userId', 'postId']);

    fireEvent.change(select, { target: { value: 'postId' } });
    expect(onChange).toHaveBeenCalledWith({
      operator: 'AND',
      conditions: [expect.objectContaining({ target: 'path', key: 'postId' })]
    });
  });

  it('keeps a key that is no longer in the URL visible, so it can be changed', () => {
    renderRules({ rules: { operator: 'AND', conditions: [pathRule('id')] } });

    const [select] = pathParamSelects();
    expect(select).toHaveValue('id');
    expect(optionLabels(select)).toEqual(['Select path param', 'userId', 'postId', 'id']);
  });

  it('says so when the route has no path params', () => {
    renderRules({ pathParamNames: [], rules: { operator: 'AND', conditions: [pathRule('')] } });

    expect(optionLabels(pathParamSelects()[0])).toEqual(['No path params in URL']);
  });

  it('uses a free-text key for header, query and body rules', () => {
    renderRules({
      rules: { operator: 'AND', conditions: [{ uid: 'h', target: 'header', key: 'x-api-key', operator: 'eq', value: '1' }] }
    });

    expect(pathParamSelects()).toHaveLength(0);
    expect(screen.getByDisplayValue('x-api-key')).toBeInTheDocument();
  });

  describe('without rules', () => {
    it('explains what rules do and offers to add one or read the docs', () => {
      window.ipcRenderer = { openExternal: jest.fn(), send: jest.fn() };
      const { onAddRule } = renderRules({ editMode: false });

      expect(screen.getByTestId('mock-response-rules-empty')).toHaveTextContent('No rules yet');
      expect(screen.queryByLabelText('Match')).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('mock-response-add-rule-btn'));
      expect(onAddRule).toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('mock-response-rules-learn-more'));
      expect(window.ipcRenderer.openExternal).toHaveBeenCalledWith('https://docs.usebruno.com/mock-servers/run-mock-server#rules');
    });

    it('shows the editable table instead once editing starts', () => {
      renderRules({ editMode: true });

      expect(screen.queryByTestId('mock-response-rules-empty')).not.toBeInTheDocument();
      expect(screen.getByTestId('mock-response-rules-table')).toBeInTheDocument();
    });
  });

  it.each(['notEquals', 'not_equals'])('keeps a %s operator (text inequality) when another cell of the rule is edited', (operator) => {
    const { onChange } = renderRules({ rules: { operator: 'AND', conditions: [{ target: 'query', key: 'q', operator, value: '1' }] } });

    fireEvent.change(screen.getByDisplayValue('1'), { target: { value: '2' } });

    expect(onChange).toHaveBeenCalled();
    const { conditions } = onChange.mock.calls.at(-1)[0];
    expect(conditions[0]).toEqual(expect.objectContaining({ target: 'query', key: 'q', operator, value: '2' }));
  });

  it('keeps an Add Rule button above existing rules outside edit mode', () => {
    const { onAddRule } = renderRules({ editMode: false, rules: { operator: 'AND', conditions: [pathRule('userId')] } });

    expect(screen.getByLabelText('Match')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('mock-response-add-rule-btn'));
    expect(onAddRule).toHaveBeenCalled();
  });
});
