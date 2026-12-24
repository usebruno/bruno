import '@testing-library/jest-dom';
import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import IncludeExcludeTags from './index';

const renderWithTheme = (ui) => render(<ThemeProvider theme={themes.light}>{ui}</ThemeProvider>);

describe('IncludeExcludeTags', () => {
  const submit = (value, direction = 'Include', allowMultiple = true) => {
    const onChange = jest.fn();
    const view = renderWithTheme(
      <IncludeExcludeTags
        tags={{ include: ['api'], exclude: ['wip'] }}
        availableTags={['api', 'wip', 'smoke', 'Production ready']}
        allowMultiple={allowMultiple}
        onChange={onChange}
      />
    );
    const input = view.getByLabelText(`${direction} Tags`);
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    return { ...view, input, onChange };
  };

  it.each(['Include', 'Exclude'])('adds a comma-separated list to %s in one update', (direction) => {
    const { input, onChange } = submit(' smoke, Production ready ', direction);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      include: direction === 'Include' ? ['Production ready', 'api', 'smoke'] : ['api'],
      exclude: direction === 'Exclude' ? ['Production ready', 'smoke', 'wip'] : ['wip']
    });
    expect(input).toHaveValue('');
  });

  it.each([
    ['smoke, unknown', /unknown/],
    ['smoke, smoke', /smoke/],
    ['smoke, api', /api/],
    ['smoke, wip', /wip/],
    ['smoke, bad!', /bad!/],
    ['smoke, , api', /empty/i]
  ])('keeps invalid input "%s" without adding any tags', (value, problem) => {
    const { getByRole, input, onChange } = submit(value);
    expect(getByRole('alert')).toHaveTextContent(problem);
    expect(input).toHaveValue(value);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps single-tag autocomplete when multiple tags are allowed', () => {
    const { onChange } = submit('smo');
    expect(onChange).toHaveBeenCalledWith({ include: ['api', 'smoke'], exclude: ['wip'] });
  });

  it('lets the user correct a conflict and retry without losing the other filter', () => {
    const { input, getByRole, queryByRole, onChange } = submit('smoke, api', 'Exclude');
    expect(getByRole('alert')).toHaveTextContent(/api.*include list/);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'smoke, Production ready' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(queryByRole('alert')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith({ include: ['api'], exclude: ['Production ready', 'smoke', 'wip'] });
  });

  it('rejects comma-separated input outside the runner', () => {
    const { onChange } = submit('smoke, Production ready', 'Include', false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders labelled include and exclude tag inputs', () => {
    const { getByText, getByLabelText } = renderWithTheme(
      <IncludeExcludeTags tags={{ include: [], exclude: [] }} availableTags={['prod']} onChange={() => {}} />
    );
    expect(getByText('Include Tags')).toBeInTheDocument();
    expect(getByText('Exclude Tags')).toBeInTheDocument();
    expect(getByLabelText('Include Tags')).toBeInTheDocument();
    expect(getByLabelText('Exclude Tags')).toBeInTheDocument();
  });

  it('adds an existing collection tag to the include list', () => {
    const onChange = jest.fn();
    const { getByLabelText } = renderWithTheme(
      <IncludeExcludeTags tags={{ include: [], exclude: [] }} availableTags={['prod', 'wip']} onChange={onChange} />
    );
    const input = getByLabelText('Include Tags');
    fireEvent.change(input, { target: { value: 'prod' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(onChange).toHaveBeenCalledWith({ include: ['prod'], exclude: [] });
  });

  it('rejects a tag that does not exist in the collection', () => {
    const onChange = jest.fn();
    const { getByLabelText, getByText } = renderWithTheme(
      <IncludeExcludeTags tags={{ include: [], exclude: [] }} availableTags={['prod']} onChange={onChange} />
    );
    const input = getByLabelText('Include Tags');
    fireEvent.change(input, { target: { value: 'ghost' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(getByText('Tag does not exist')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('rejects a tag that is already in the other (exclude) list', () => {
    const onChange = jest.fn();
    const { getByLabelText, getByText } = renderWithTheme(
      <IncludeExcludeTags tags={{ include: [], exclude: ['prod'] }} availableTags={['prod']} onChange={onChange} />
    );
    const input = getByLabelText('Include Tags');
    fireEvent.change(input, { target: { value: 'prod' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(getByText('Tag is already in the exclude list')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('removes a tag from the include list', () => {
    const onChange = jest.fn();
    const { getByLabelText } = renderWithTheme(
      <IncludeExcludeTags tags={{ include: ['prod'], exclude: [] }} availableTags={['prod']} onChange={onChange} />
    );
    fireEvent.click(getByLabelText('Remove prod'));

    expect(onChange).toHaveBeenCalledWith({ include: [], exclude: [] });
  });
});
