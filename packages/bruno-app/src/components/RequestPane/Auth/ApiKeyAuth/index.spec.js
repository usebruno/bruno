import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import ApiKeyAuth from './index';

jest.mock('react-redux', () => ({ useDispatch: () => jest.fn() }));
jest.mock('providers/Theme', () => ({ useTheme: () => ({ storedTheme: 'light' }) }));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({ sendRequest: jest.fn() }));
jest.mock('components/SingleLineEditor', () => () => null);
jest.mock('components/SensitiveFieldWarning', () => () => null);

const renderApiKeyAuth = (props = {}) => {
  const updateAuth = jest.fn();
  render(
    <ThemeProvider theme={themes.light}>
      <ApiKeyAuth
        item={{ uid: 'i1' }}
        collection={{ uid: 'c1' }}
        request={{ auth: { apikey: { key: 'k', value: 'v', placement: 'header' } } }}
        updateAuth={updateAuth}
        save={jest.fn()}
        {...props}
      />
    </ThemeProvider>
  );
  return { updateAuth };
};

describe('Request ApiKeyAuth placement', () => {
  it('updates the placement and keeps the other fields', async () => {
    const user = userEvent.setup();
    const { updateAuth } = renderApiKeyAuth();

    await user.click(screen.getByTestId('auth-placement-label'));
    await user.click(await screen.findByRole('menuitem', { name: 'Query Param' }));

    expect(updateAuth).toHaveBeenCalledWith({
      mode: 'apikey',
      collectionUid: 'c1',
      itemUid: 'i1',
      content: { key: 'k', value: 'v', placement: 'queryparams' }
    });
  });

  it('does not open when read-only', async () => {
    renderApiKeyAuth({ readOnly: true });

    await userEvent.setup().click(screen.getByTestId('auth-placement-label'));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
