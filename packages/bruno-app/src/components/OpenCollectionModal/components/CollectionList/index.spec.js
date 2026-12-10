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
            hiddenPathKeys={new Set()}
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
const openLine = () => screen.queryByTestId('list-open-line');
const openToggle = () => screen.getByTestId('list-open-toggle');
const toggleOpenCollections = () => fireEvent.click(openToggle());
const everythingOpen = new Set(collections.map((collection) => collection.path));
const openAndHidden = (pathKeys) => ({ openPathKeys: pathKeys, hiddenPathKeys: pathKeys });

describe('CollectionList', () => {
  it('shows each collection with the folder it sits in and its meta', () => {
    renderList();

    const payments = rowFor('payments');
    expect(within(payments).getByTestId('list-row-path')).toHaveTextContent('~/work');
    expect(within(payments).getByTestId('list-row-path')).toHaveAttribute('title', '/Users/me/work/payments');
    expect(within(payments).getByTestId('list-row-meta')).toHaveTextContent('Opened 5m ago');
    expect(within(rowFor('Orders')).getByTestId('list-row-path')).toHaveTextContent('~/shop/orders-api');
  });

  it('hides the collections already open and says how many are not shown', () => {
    const { rerender } = renderList(openAndHidden(new Set(['/Users/me/work/payments'])));

    expect(rowNames()).toEqual(['Billing', 'Orders', 'Accounts']);
    expect(openLine()).toHaveTextContent('1 collection already open in this workspace isn’t shown. Show');

    rerender(openAndHidden(new Set(['/Users/me/work/payments', '/Users/me/work/accounts'])));
    expect(rowNames()).toEqual(['Billing', 'Orders']);
    expect(openLine()).toHaveTextContent('2 collections already open in this workspace aren’t shown. Show');
  });

  it('keeps an open collection it is not asked to hide in the list, greyed', () => {
    renderList({
      openPathKeys: new Set(['/Users/me/work/payments', '/Users/me/work/billing']),
      hiddenPathKeys: new Set(['/Users/me/work/payments'])
    });

    expect(rowNames()).toEqual(['Billing', 'Orders', 'Accounts']);
    expect(rowFor('Billing')).toHaveClass('is-open');
    expect(openLine()).toHaveTextContent('1 collection already open in this workspace isn’t shown. Show');
  });

  it('shows the collections already open in the given order once asked, and hides them again', () => {
    const { rerender } = renderList(openAndHidden(new Set(['/Users/me/work/payments'])));

    toggleOpenCollections();
    expect(rowNames()).toEqual(['payments', 'Billing', 'Orders', 'Accounts']);
    expect(rowFor('payments')).toHaveClass('is-open');
    expect(openLine()).toHaveTextContent('Showing collections already open in this workspace. Hide');

    toggleOpenCollections();
    expect(rowNames()).toEqual(['Billing', 'Orders', 'Accounts']);

    rerender(openAndHidden(new Set()));
    expect(openLine()).not.toBeInTheDocument();
  });

  it('keeps focus on the Show and Hide toggle', () => {
    renderList(openAndHidden(new Set(['/Users/me/work/payments'])));
    openToggle().focus();

    toggleOpenCollections();
    expect(openToggle()).toHaveTextContent('Hide');
    expect(openToggle()).toHaveFocus();

    toggleOpenCollections();
    expect(openToggle()).toHaveTextContent('Show');
    expect(openToggle()).toHaveFocus();
  });

  it('starts with the collections already open hidden even when every collection is open', () => {
    renderList(openAndHidden(everythingOpen));

    expect(rowNames()).toEqual([]);
    expect(screen.queryByTestId('list-no-match')).not.toBeInTheDocument();
    expect(openLine()).toHaveTextContent('4 collections already open in this workspace aren’t shown. Show');

    toggleOpenCollections();
    expect(rowNames()).toEqual(['payments', 'Billing', 'Orders', 'Accounts']);
    expect(openLine()).toHaveTextContent('Showing collections already open in this workspace. Hide');
  });

  it('keeps the search and the toggle focus while the open ones are shown and hidden during a search', () => {
    renderList(openAndHidden(everythingOpen));

    search('bill');
    expect(screen.getByTestId('list-no-match')).toHaveTextContent('No collection matches “bill”');
    expect(openLine()).toHaveTextContent('1 collection already open in this workspace isn’t shown. Show');
    openToggle().focus();

    toggleOpenCollections();
    expect(rowNames()).toEqual(['Billing']);
    expect(openToggle()).toHaveFocus();

    toggleOpenCollections();
    expect(searchBox()).toHaveValue('bill');
    expect(screen.getByTestId('list-no-match')).toBeInTheDocument();
    expect(openToggle()).toHaveFocus();
  });

  it('counts only the collections already open that the search matches', () => {
    renderList(openAndHidden(new Set(['/Users/me/work/payments', '/Users/me/work/billing'])));

    search('billing');
    expect(screen.getByTestId('list-no-match')).toHaveTextContent('No collection matches “billing”');
    expect(openLine()).toHaveTextContent('1 collection already open in this workspace isn’t shown. Show');

    search('orders');
    expect(rowNames()).toEqual(['Orders']);
    expect(openLine()).not.toBeInTheDocument();
  });

  it('greys out a collection that is already open and never ticks it', () => {
    renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });
    const billing = rowFor('Billing');

    expect(billing).toHaveClass('is-open');
    expect(within(billing).queryByLabelText('Select Billing')).not.toBeInTheDocument();
    expect(within(billing).queryByTestId('list-row-open')).not.toBeInTheDocument();

    fireEvent.click(billing);
    fireEvent.keyDown(within(billing).getByRole('button', { name: 'Switch to Billing' }), { key: ' ' });

    expect(openSelectedButton()).not.toBeInTheDocument();
  });

  it('switches to a collection that is already open from its Switch button, leaving Enter to the button', () => {
    const { onOpen, onSwitch } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });
    const switchButton = within(rowFor('Billing')).getByRole('button', { name: 'Switch to Billing' });

    fireEvent.click(switchButton);
    fireEvent.keyDown(switchButton, { key: 'Enter' });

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

  it('leaves a shown open collection out of a shift-click range, even after it closes', () => {
    const { rerender } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });

    fireEvent.click(rowFor('payments'));
    fireEvent.click(rowFor('Orders'), { shiftKey: true });
    expect(openSelectedButton()).toHaveTextContent('Open 2 collections');

    rerender({ openPathKeys: new Set() });
    expect(checkboxFor('Billing')).not.toBeChecked();
    expect(openSelectedButton()).toHaveTextContent('Open 2 collections');
  });

  it('switches to an open collection with Space or Enter on its Switch button', async () => {
    const user = userEvent.setup();
    const { onSwitch } = renderList({ openPathKeys: new Set(['/Users/me/work/billing']) });
    within(rowFor('Billing')).getByRole('button', { name: 'Switch to Billing' }).focus();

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

  it('moves focus with the arrow keys onto the Switch button of a collection that is already open, and back', () => {
    renderList({ openPathKeys: new Set(['/Users/me/work/accounts']) });
    const switchButton = within(rowFor('Accounts')).getByRole('button', { name: 'Switch to Accounts' });
    checkboxFor('Orders').focus();

    fireEvent.keyDown(checkboxFor('Orders'), { key: 'ArrowDown' });
    expect(switchButton).toHaveFocus();

    fireEvent.keyDown(switchButton, { key: 'ArrowUp' });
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

  it('lists 5,000 collections the same with and without hidden rows and Select all, working out keys only for the rows it shows', () => {
    const manyCollections = Array.from({ length: 5000 }, (_value, index) => ({ path: `/Users/me/work/api-${index}`, name: `API ${index}` }));
    const listed = () => ({
      names: rowNames(),
      openNames: rows().filter((row) => row.classList.contains('is-open')).map((row) => within(row).getByTestId('list-row-name').textContent),
      footer: openLine()
    });
    toRowPathKey.mockClear();

    const { rerender } = renderList({ collections: manyCollections, openPathKeys: new Set(['/Users/me/work/api-2']) });
    const keysWorkedOut = toRowPathKey.mock.calls.length;
    const shown = listed();
    rerender({ hiddenPathKeys: new Set(['/Users/me/elsewhere/api']), showSelectAll: true });

    expect(shown.names.slice(0, 3)).toEqual(['API 0', 'API 1', 'API 2']);
    expect(shown.openNames).toEqual(['API 2']);
    expect(shown.footer).toBeNull();
    expect(listed()).toEqual(shown);
    expect(keysWorkedOut).toBeLessThan(manyCollections.length / 10);
  });

  describe('Select all', () => {
    const selectAll = () => screen.getByTestId('list-select-all');

    it('is only shown when asked for', () => {
      renderList();

      expect(screen.queryByTestId('list-select-all')).not.toBeInTheDocument();
    });

    it('ticks every row that can be opened, then clears them', () => {
      renderList({ showSelectAll: true, openPathKeys: new Set(['/Users/me/shop/orders-api']) });

      fireEvent.click(selectAll());

      expect(selectAll()).toBeChecked();
      expect(within(rowFor('Orders')).queryByRole('checkbox')).not.toBeInTheDocument();
      expect(openSelectedButton()).toHaveTextContent('Open 3 collections');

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

    it('cannot be used when no shown row can be ticked', () => {
      renderList({ showSelectAll: true, ...openAndHidden(everythingOpen) });

      expect(selectAll()).toBeDisabled();
    });
  });
});
