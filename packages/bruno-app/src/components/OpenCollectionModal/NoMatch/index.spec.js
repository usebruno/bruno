import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import NoMatch from './index';

const renderNoMatch = ({ query = 'payroll', text, action } = {}) =>
  render(
    <ThemeProvider>
      <NoMatch query={query} action={action} data-testid="no-match">
        {text}
      </NoMatch>
    </ThemeProvider>
  );

describe('NoMatch', () => {
  it('says that no collection matches the search', () => {
    renderNoMatch({ query: 'payroll' });

    expect(screen.getByRole('heading', { name: 'No collection matches “payroll”' })).toBeInTheDocument();
  });

  it('shows only the heading when it has no text or action', () => {
    renderNoMatch();

    expect(screen.getByTestId('no-match')).toHaveTextContent(/^No collection matches “payroll”$/);
  });

  it('shows the text and the action it is given', () => {
    renderNoMatch({
      text: 'Bruno may not search the folder it lives in.',
      action: <button type="button">Choose folder</button>
    });

    expect(screen.getByText('Bruno may not search the folder it lives in.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeInTheDocument();
  });
});
