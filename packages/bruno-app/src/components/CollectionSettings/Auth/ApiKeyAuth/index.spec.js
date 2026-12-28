import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import { updateCollectionAuth } from 'providers/ReduxStore/slices/collections';
import ApiKeyAuth from './index';

jest.mock('react-redux', () => ({ useDispatch: () => jest.fn() }));
jest.mock('providers/Theme', () => ({ useTheme: () => ({ storedTheme: 'light' }) }));
jest.mock('providers/ReduxStore/slices/collections', () => ({ updateCollectionAuth: jest.fn() }));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({ saveCollectionSettings: jest.fn() }));
jest.mock('components/SingleLineEditor', () => () => null);
jest.mock('components/SensitiveFieldWarning', () => () => null);

describe('Collection ApiKeyAuth placement', () => {
  it('updates the placement and keeps the other fields', async () => {
    const user = userEvent.setup();
    const apikey = { key: 'k', value: 'v', placement: 'header' };
    render(
      <ThemeProvider theme={themes.light}>
        <ApiKeyAuth collection={{ uid: 'c1', root: { request: { auth: { apikey } } } }} />
      </ThemeProvider>
    );

    await user.click(screen.getByTestId('auth-placement-label'));
    await user.click(await screen.findByRole('menuitem', { name: 'Query Params' }));

    expect(updateCollectionAuth).toHaveBeenCalledWith({
      mode: 'apikey',
      collectionUid: 'c1',
      content: { key: 'k', value: 'v', placement: 'queryparams' }
    });
  });
});
