import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VirtuosoMockContext } from 'react-virtuoso';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import appReducer from 'providers/ReduxStore/slices/app';
import { toRowPathKey } from 'providers/ReduxStore/slices/open-collection-modal/collection-paths';
import CollectionList from './index';

jest.mock('providers/ReduxStore/slices/open-collection-modal/collection-paths', () => {
  const actual = jest.requireActual('providers/ReduxStore/slices/open-collection-modal/collection-paths');
  return { ...actual, toRowPathKey: jest.fn(actual.toRowPathKey) };
});

const collections = [
  { path: '/Users/me/work/payments', name: 'payments', meta: 'Opened 5m ago' },
  { path: '/Users/me/work/billing', name: 'Billing', meta: 'Closed 1h ago' },
  { path: '/Users/me/shop/orders-api', name: 'Orders', meta: 'Closed yesterday' },
  { path: '/Users/me/work/accounts', name: 'Accounts', meta: 'Opened 3d ago' }
];

const renderList = (props = {}, preferences = {}) => {
  const handlers = { onChooseFolder: jest.fn(), onOpen: jest.fn(), onSwitch: jest.fn(), onCancel: jest.fn() };
  const store = configureStore({
    reducer: { app: appReducer },
    preloadedState: { app: { ...appReducer(undefined, { type: 'init' }), preferences } }
  });
  const list = (listProps) => (
    <Provider store={store}>
      <ThemeProvider>
        <VirtuosoMockContext.Provider value={{ viewportHeight: 1000, itemHeight: 49 }}>
          <CollectionList
            collections={collections}
            openPathKeys={new Set()}
            homePath="/Users/me"
            getMeta={(collection) => collection.meta}
            noMatchText="Only collections you have opened before are listed."
            testIdPrefix="list"
            {...handlers}
            {...listProps}
          />
        </VirtuosoMockContext.Provider>
      </ThemeProvider>
    </Provider>
  );
  const { rerender } = render(list(props));
  return { ...handlers, rerender: (nextProps) => rerender(list({ ...props, ...nextProps })) };
};

const rows = () => screen.queryAllByTestId('list-row');
const rowNames = () => rows().map((row) => within(row).getByTestId('list-row-name').textContent);
const rowFor = (name) => rows().find((row) => within(row).getByTestId('list-row-name').textContent === name);
const checkboxFor = (name) => within(rowFor(name)).getByLabelText(`Select ${name}`);
const searchBox = () => screen.getByTestId('list-search');
const search = (text) => fireEvent.change(searchBox(), { target: { value: text } });
const openSelectedButton = () => screen.queryByTestId('list-open-selected');
const isShownAsOpen = (name) => within(rowFor(name)).queryByTestId('list-row-switch') !== null;
const everythingOpen = new Set(collections.map((collection) => collection.path));

describe('CollectionList', () => {
  it('shows each collection with the folder it sits in and its meta', () => {
    renderList();

    const payments = rowFor('payments');
    expect(within(payments).getByTestId('list-row-path')).toHaveTextContent('~/work');
    expect(within(payments).getByTestId('list-row-path')).toHaveAttribute('title', '/Users/me/work/payments');
    expect(within(payments).getByTestId('list-row-meta')).toHaveTextContent('Opened 5m ago');
    expect(within(rowFor('Orders')).getByTestId('list-row-path')).toHaveTextContent('~/shop/orders-api');
  });

  it('lists the collections already open with the others, in the order it is given', () => {
    renderList({ openPathKeys: new Set(['/Users/me/work/payments', '/Users/me/shop/orders-api']) });

    expect(rowNames()).toEqual(['payments', 'Billing', 'Orders', 'Accounts']);
    expect(isShownAsOpen('payments')).toBe(true);
    expect(isShownAsOpen('Orders')).toBe(true);
    expect(isShownAsOpen('Billing')).toBe(false);
  });

  it('finds the collections already open when searching, like the others', () => {
    renderList({ openPathKeys: everythingOpen });

    search('bill');

    expect(rowNames()).toEqual(['Billing']);
    expect(screen.queryByTestId('list-no-match')).not.toBeInTheDocument();
  });

  it('ticks a collection that is already open like the others and opens it with the rest', () => {
    const { onOpen } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });

    fireEvent.click(rowFor('Billing'));
    fireEvent.keyDown(checkboxFor('Orders'), { key: ' ' });

    expect(checkboxFor('Billing')).toBeChecked();
    expect(openSelectedButton()).toHaveTextContent('Open 2 collections');

    fireEvent.click(openSelectedButton());
    expect(onOpen).toHaveBeenCalledWith(['/Users/me/work/billing', '/Users/me/shop/orders-api']);
  });

  it('switches to a collection that is already open with Enter on its checkbox, without ticking it', () => {
    const { onOpen, onSwitch } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });

    fireEvent.keyDown(checkboxFor('Billing'), { key: 'Enter' });

    expect(onSwitch).toHaveBeenCalledWith('/Users/me/work/billing');
    expect(onOpen).not.toHaveBeenCalled();
    expect(openSelectedButton()).not.toBeInTheDocument();
  });

  it('switches to a collection that is already open from its Open button, leaving Enter to the button', () => {
    const { onOpen, onSwitch } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });
    const openButton = within(rowFor('Billing')).getByRole('button', { name: 'Open Billing' });

    fireEvent.click(openButton);
    fireEvent.keyDown(openButton, { key: 'Enter' });

    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith('/Users/me/work/billing');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ticks rows with a click or Space and shows the footer only while something is ticked', () => {
    const { onOpen, onCancel } = renderList();
    expect(openSelectedButton()).not.toBeInTheDocument();

    fireEvent.click(rowFor('Orders'));
    expect(within(rowFor('Orders')).getByLabelText('Select Orders')).toBeChecked();
    expect(openSelectedButton()).toHaveTextContent('Open 1 collection');

    fireEvent.keyDown(checkboxFor('payments'), { key: ' ' });
    expect(openSelectedButton()).toHaveTextContent('Open 2 collections');
    expect(rowFor('Billing')).toHaveClass('is-selecting');

    fireEvent.click(openSelectedButton());
    expect(onOpen).toHaveBeenCalledWith(['/Users/me/work/payments', '/Users/me/shop/orders-api']);

    fireEvent.click(screen.getByTestId('list-cancel'));
    expect(onCancel).toHaveBeenCalled();

    fireEvent.click(rowFor('Orders'));
    fireEvent.click(rowFor('payments'));
    expect(openSelectedButton()).not.toBeInTheDocument();
    expect(rowFor('Billing')).not.toHaveClass('is-selecting');
  });

  it('opens one collection from its Open button or with Enter on its checkbox, without ticking it', () => {
    const { onOpen } = renderList();
    const openButton = within(rowFor('Billing')).getByRole('button', { name: 'Open Billing' });

    fireEvent.click(openButton);
    expect(onOpen).toHaveBeenCalledWith(['/Users/me/work/billing']);

    fireEvent.keyDown(checkboxFor('Accounts'), { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(['/Users/me/work/accounts']);

    fireEvent.keyDown(openButton, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(openSelectedButton()).not.toBeInTheDocument();
  });

  it('does nothing on a double click', () => {
    const { onOpen } = renderList();

    fireEvent.doubleClick(rowFor('Billing'));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ticks every row between the last ticked one and a shift-clicked one', () => {
    renderList();

    fireEvent.click(rowFor('payments'));
    fireEvent.click(rowFor('Orders'), { shiftKey: true });

    expect(openSelectedButton()).toHaveTextContent('Open 3 collections');
    expect(within(rowFor('Billing')).getByLabelText('Select Billing')).toBeChecked();
    expect(within(rowFor('Accounts')).getByLabelText('Select Accounts')).not.toBeChecked();
  });

  it('ticks a range with Shift and Space too, among the rows the search shows', () => {
    renderList();
    search('work');

    fireEvent.keyDown(checkboxFor('Accounts'), { key: ' ' });
    fireEvent.keyDown(checkboxFor('payments'), { key: ' ', shiftKey: true });

    expect(rowNames()).toEqual(['payments', 'Billing', 'Accounts']);
    expect(openSelectedButton()).toHaveTextContent('Open 3 collections');
  });

  it('takes a collection that is already open into a shift-click range, and keeps it ticked once it closes', () => {
    const { rerender } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });

    fireEvent.click(rowFor('payments'));
    fireEvent.click(rowFor('Orders'), { shiftKey: true });
    expect(checkboxFor('Billing')).toBeChecked();
    expect(openSelectedButton()).toHaveTextContent('Open 3 collections');

    rerender({ openPathKeys: new Set() });
    expect(checkboxFor('Billing')).toBeChecked();
    expect(openSelectedButton()).toHaveTextContent('Open 3 collections');
  });

  it('switches to an open collection with Space or Enter on its Open button', async () => {
    const user = userEvent.setup();
    const { onSwitch } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });
    within(rowFor('Billing')).getByRole('button', { name: 'Open Billing' }).focus();

    await user.keyboard(' ');
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith('/Users/me/work/billing');

    await user.keyboard('{Enter}');
    expect(onSwitch).toHaveBeenCalledTimes(2);
  });

  it('moves focus between rows with the arrow keys and stops at both ends', () => {
    renderList();
    checkboxFor('payments').focus();

    fireEvent.keyDown(checkboxFor('payments'), { key: 'ArrowDown' });
    expect(checkboxFor('Billing')).toHaveFocus();

    fireEvent.keyDown(checkboxFor('Billing'), { key: 'ArrowUp' });
    fireEvent.keyDown(checkboxFor('payments'), { key: 'ArrowUp' });
    expect(checkboxFor('payments')).toHaveFocus();

    checkboxFor('Accounts').focus();
    fireEvent.keyDown(checkboxFor('Accounts'), { key: 'ArrowDown' });
    expect(checkboxFor('Accounts')).toHaveFocus();
  });

  it('moves focus with the arrow keys onto the checkbox of a collection that is already open, and back', () => {
    renderList({ openPathKeys: new Set(['/Users/me/work/accounts']) });
    checkboxFor('Orders').focus();

    fireEvent.keyDown(checkboxFor('Orders'), { key: 'ArrowDown' });
    expect(checkboxFor('Accounts')).toHaveFocus();

    fireEvent.keyDown(checkboxFor('Accounts'), { key: 'ArrowUp' });
    expect(checkboxFor('Orders')).toHaveFocus();
  });

  it('makes the checkbox the keyboard stop of each row, so its ticked state is announced', () => {
    renderList();
    const checkbox = checkboxFor('Billing');

    expect(rowFor('Billing')).not.toHaveAttribute('tabindex');
    expect(checkbox).not.toHaveAttribute('tabindex');
    expect(screen.getByTestId('list-list').querySelectorAll('[tabindex="0"]')).toHaveLength(0);

    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: ' ' });

    expect(checkbox).toHaveFocus();
    expect(checkbox).toBeChecked();
  });

  it('finds collections by name, by path and by the path shown with ~, in the same order', () => {
    renderList();

    search('  BILL ');
    expect(rowNames()).toEqual(['Billing']);

    search('/users/me/shop');
    expect(rowNames()).toEqual(['Orders']);

    search('me\\shop');
    expect(rowNames()).toEqual(['Orders']);

    search('"/users/me/shop"');
    expect(rowNames()).toEqual(['Orders']);

    search('~/work/');
    expect(rowNames()).toEqual(['payments', 'Billing', 'Accounts']);
  });

  it('finds collections by what their rows show, not by the home folder hidden behind ~', () => {
    renderList({ collections: [...collections, { path: '/Users/sam/api', name: 'api', meta: null }] });

    search('users');

    expect(rowNames()).toEqual(['api']);
  });

  it('keeps rows ticked while the search hides them and opens them with the rest', () => {
    const { onOpen } = renderList();
    fireEvent.click(rowFor('Accounts'));

    search('bill');
    fireEvent.click(rowFor('Billing'));

    expect(openSelectedButton()).toHaveTextContent('Open 2 collections');
    fireEvent.click(openSelectedButton());
    expect(onOpen).toHaveBeenCalledWith(['/Users/me/work/billing', '/Users/me/work/accounts']);

    fireEvent.click(screen.getByTestId('list-search-clear'));
    expect(searchBox()).toHaveFocus();
    expect(within(rowFor('Accounts')).getByLabelText('Select Accounts')).toBeChecked();
  });

  it('says when nothing matches and offers to choose a folder', () => {
    const { onChooseFolder } = renderList();

    search('  zzz ');

    const noMatch = screen.getByTestId('list-no-match');
    expect(noMatch).toHaveTextContent('No collection matches “zzz”');
    expect(noMatch).toHaveTextContent('Only collections you have opened before are listed.');
    const chooseFolder = within(noMatch).getByRole('button', { name: 'Choose folder' });
    expect(chooseFolder).not.toHaveAttribute('title');
    fireEvent.click(chooseFolder);
    expect(onChooseFolder).toHaveBeenCalled();
  });

  it('keeps the ticked rows but hides the footer while nothing matches', () => {
    renderList();
    fireEvent.click(rowFor('Billing'));

    search('zzz');
    expect(openSelectedButton()).not.toBeInTheDocument();

    search('');
    expect(openSelectedButton()).toHaveTextContent('Open 1 collection');
  });

  it('leaves Choose folder out of the search row when asked, and still offers it when nothing matches', () => {
    const { onChooseFolder } = renderList({ showChooseFolderNextToSearch: false });

    expect(screen.queryByTestId('list-choose-folder')).not.toBeInTheDocument();

    search('zzz');
    fireEvent.click(within(screen.getByTestId('list-no-match')).getByRole('button', { name: 'Choose folder' }));
    expect(onChooseFolder).toHaveBeenCalled();
  });

  it('offers to choose a folder next to the search box', () => {
    const { onChooseFolder } = renderList();
    const chooseFolder = screen.getByTestId('list-choose-folder');

    expect(chooseFolder).toHaveTextContent('Choose folder');
    expect(chooseFolder).not.toHaveAttribute('title');
    expect(searchBox()).toHaveAttribute('placeholder', 'Search collections');
    expect(searchBox()).toHaveAccessibleName('Search collections');
    expect(searchBox()).toHaveAttribute('spellcheck', 'false');
    expect(searchBox()).toHaveAttribute('autocomplete', 'off');

    fireEvent.click(chooseFolder);
    expect(onChooseFolder).toHaveBeenCalled();
  });

  it('shows the search placeholder it is given and keeps the search box name', () => {
    renderList({ searchPlaceholder: 'Search 4 collections' });

    expect(searchBox()).toHaveAttribute('placeholder', 'Search 4 collections');
    expect(searchBox()).toHaveAccessibleName('Search collections');
  });

  it('shows a banner between the search row and the rows', () => {
    renderList({ banner: <div data-testid="list-banner">Add more folders to search.</div> });
    const banner = screen.getByTestId('list-banner');

    expect(screen.getByTestId('list-choose-folder').compareDocumentPosition(banner)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(banner.compareDocumentPosition(screen.getByTestId('list-list'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('shows the empty text while there are no collections and nothing is searched', () => {
    renderList({ collections: [], emptyText: 'Looking for collections…' });

    expect(screen.getByTestId('list-list-empty')).toHaveTextContent('Looking for collections…');

    search('   ');
    expect(screen.getByTestId('list-list-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('list-no-match')).not.toBeInTheDocument();
  });

  it('says nothing matches a search even while there are no collections', () => {
    renderList({ collections: [], emptyText: 'Looking for collections…' });

    search('orders');

    expect(screen.getByTestId('list-no-match')).toHaveTextContent('No collection matches “orders”');
    expect(screen.queryByTestId('list-list-empty')).not.toBeInTheDocument();
  });

  it('shows nothing in an empty list that has no empty text', () => {
    renderList({ collections: [] });

    expect(screen.queryByTestId('list-list-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('list-no-match')).not.toBeInTheDocument();
  });

  it('puts focus in the search box when it appears', () => {
    renderList();

    expect(searchBox()).toHaveFocus();
  });

  it('moves focus to the search box when the focused row goes away', async () => {
    const { rerender } = renderList();
    checkboxFor('Billing').focus();

    rerender({ collections: collections.filter((collection) => collection.name !== 'Billing') });
    await act(async () => {});

    expect(searchBox()).toHaveFocus();
  });

  it('moves focus to the search box when the ticked rows go away while the footer has it', async () => {
    const { rerender } = renderList();
    fireEvent.click(rowFor('Billing'));
    openSelectedButton().focus();

    rerender({ collections: collections.filter((collection) => collection.name !== 'Billing') });
    await act(async () => {});

    expect(openSelectedButton()).not.toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
  });

  it('leaves the divider off only the last row', () => {
    renderList();
    const itemFor = (name) => rowFor(name).closest('.collection-list-item');

    expect(itemFor('Accounts')).toHaveClass('is-last');
    expect(itemFor('Orders')).not.toHaveClass('is-last');
  });

  it('starts with the collections it is given already ticked', () => {
    renderList({ initialSelectedPaths: ['/Users/me/work/billing'] });

    expect(checkboxFor('Billing')).toBeChecked();
    expect(checkboxFor('payments')).not.toBeChecked();
    expect(openSelectedButton()).toHaveTextContent('Open 1 collection');
  });

  it('leaves out choosing a folder when it is not offered', () => {
    renderList({ onChooseFolder: undefined, noMatchText: undefined });

    expect(screen.queryByTestId('list-choose-folder')).not.toBeInTheDocument();

    search('zzz');

    expect(screen.getByTestId('list-no-match')).toHaveTextContent(/^No collection matches “zzz”$/);
    expect(screen.queryByTestId('list-no-match-choose-folder')).not.toBeInTheDocument();
  });

  it('leaves focus where it is when the search box should not take it', () => {
    renderList({ autoFocusSearch: false });

    expect(searchBox()).not.toHaveFocus();
    expect(searchBox()).not.toHaveAttribute('data-focus-on-show');
  });

  it('lists 5,000 collections the same with and without Select all, working out keys only for the rows it shows', () => {
    const manyCollections = Array.from({ length: 5000 }, (_value, index) => ({ path: `/Users/me/work/api-${index}`, name: `API ${index}` }));
    const listed = () => ({
      names: rowNames(),
      openNames: rowNames().filter(isShownAsOpen)
    });
    toRowPathKey.mockClear();

    const { rerender } = renderList({ collections: manyCollections, openPathKeys: new Set(['/Users/me/work/api-2']) });
    const keysWorkedOut = toRowPathKey.mock.calls.length;
    const shown = listed();
    rerender({ showSelectAll: true });

    expect(shown.names.slice(0, 3)).toEqual(['API 0', 'API 1', 'API 2']);
    expect(shown.openNames).toEqual(['API 2']);
    expect(listed()).toEqual(shown);
    expect(keysWorkedOut).toBeLessThan(manyCollections.length / 10);
  });

  describe('Select all', () => {
    const selectAll = () => screen.getByTestId('list-select-all');

    it('is only shown when asked for', () => {
      renderList();

      expect(screen.queryByTestId('list-select-all')).not.toBeInTheDocument();
    });

    it('ticks every row, the ones already open included, then clears them', () => {
      renderList({ showSelectAll: true, openPathKeys: new Set(['/Users/me/shop/orders-api']) });

      fireEvent.click(selectAll());

      expect(selectAll()).toBeChecked();
      expect(checkboxFor('Orders')).toBeChecked();
      expect(openSelectedButton()).toHaveTextContent('Open 4 collections');

      fireEvent.click(selectAll());

      expect(selectAll()).not.toBeChecked();
      expect(openSelectedButton()).not.toBeInTheDocument();
    });

    it('is partly ticked while only some rows are ticked', () => {
      renderList({ showSelectAll: true });

      fireEvent.click(rowFor('Billing'));

      expect(selectAll()).not.toBeChecked();
      expect(selectAll().indeterminate).toBe(true);
    });

    it('only ticks the rows the search shows', () => {
      renderList({ showSelectAll: true });
      search('work');

      fireEvent.click(selectAll());
      search('');

      expect(checkboxFor('Orders')).not.toBeChecked();
      expect(openSelectedButton()).toHaveTextContent('Open 3 collections');
    });

    it('can be used when every collection is already open', () => {
      renderList({ showSelectAll: true, openPathKeys: everythingOpen });

      fireEvent.click(selectAll());

      expect(openSelectedButton()).toHaveTextContent('Open 4 collections');
    });

    it('cannot be used while the search shows no row', () => {
      renderList({ showSelectAll: true });

      search('zzz');

      expect(selectAll()).toBeDisabled();
    });
  });
});
