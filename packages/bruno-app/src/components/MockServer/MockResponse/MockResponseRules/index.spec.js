import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import MockResponseRules from './index';

jest.mock('utils/common', () => {
  let counter = 0;

  return {
    uuid: () => {
      counter += 1;
      return `row-${counter}`;
    }
  };
});

const renderRules = (conditions, onChange = jest.fn()) => {
  render(
    <ThemeProvider theme={themes.dark}>
      <VirtuosoMockContext.Provider value={{ viewportHeight: 1000, itemHeight: 40 }}>
        {/* EditableTable only renders rows inside a scrollable parent. */}
        <div style={{ overflowY: 'auto', height: 400 }}>
          <MockResponseRules rules={{ operator: 'AND', conditions }} editMode onChange={onChange} onAddRule={jest.fn()} />
        </div>
      </VirtuosoMockContext.Provider>
    </ThemeProvider>
  );
  return onChange;
};

describe('MockResponseRules', () => {
  it.each(['notEquals', 'not_equals'])('keeps a %s operator (text inequality) when another cell of the rule is edited', (operator) => {
    const onChange = renderRules([{ target: 'query', key: 'q', operator, value: '1' }]);

    fireEvent.change(screen.getByDisplayValue('1'), { target: { value: '2' } });

    expect(onChange).toHaveBeenCalled();
    const { conditions } = onChange.mock.calls.at(-1)[0];
    expect(conditions[0]).toEqual(expect.objectContaining({ target: 'query', key: 'q', operator, value: '2' }));
  });
});
