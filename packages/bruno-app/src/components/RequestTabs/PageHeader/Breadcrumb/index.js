import React, { Fragment } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import classNames from 'classnames';
import { IconBox, IconCategory } from '@tabler/icons';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { revealItemInSidebar } from 'providers/ReduxStore/slices/collections/actions';
import { getBreadcrumbTrail } from 'utils/tabs/breadcrumb';
import { openMockServerDashboard, resolveMockServerInstance } from 'utils/mock-server/mock-server-instances';
import StyledWrapper from './StyledWrapper';

const Breadcrumb = ({ collection, tab, isScratchCollection, rootName, onRootClick }) => {
  const dispatch = useDispatch();
  const routeMockServer = useSelector((state) => (tab.type === 'mock-response' ? resolveMockServerInstance(state, tab) : null));
  const trail = getBreadcrumbTrail(tab, collection);
  const crumbs = routeMockServer ? [{ name: routeMockServer.name, mockServer: routeMockServer }] : trail.crumbs;
  const { leafName } = trail;
  const RootIcon = isScratchCollection ? IconCategory : IconBox;

  const openCrumb = (crumb) => {
    if (crumb.mockServer) {
      dispatch(openMockServerDashboard(crumb.mockServer));
      return;
    }
    if (crumb.folderUid) {
      dispatch(addTab({ uid: crumb.folderUid, collectionUid: collection.uid, type: 'folder-settings', preview: false }));
      dispatch(revealItemInSidebar({ collectionUid: collection.uid, itemUid: crumb.folderUid, expandTarget: true }));
      return;
    }
    dispatch(addTab({ uid: crumb.requestUid, collectionUid: collection.uid, type: crumb.requestType, preview: false }));
  };

  return (
    <StyledWrapper className="flex items-center gap-x-1 min-w-0" data-testid="collection-header-breadcrumb">
      <RootIcon size={18} strokeWidth={1.5} className="cursor-pointer display-icon flex-shrink-0" onClick={onRootClick} />
      <button
        type="button"
        data-testid="workspace-switcher-name"
        className={classNames('switcher-name breadcrumb-root', { 'scratch-collection': isScratchCollection })}
        title={isScratchCollection ? 'Open workspace overview' : 'Open collection settings'}
        onClick={onRootClick}
      >
        {rootName}
      </button>
      {leafName && crumbs.map((crumb, index) => (
        <Fragment key={`${index}-${crumb.name}`}>
          <span className="breadcrumb-separator">/</span>
          {crumb.folderUid || crumb.requestUid || crumb.mockServer ? (
            <button
              type="button"
              className="breadcrumb-folder breadcrumb-link"
              title={crumb.folderUid ? `Open ${crumb.name} folder settings` : `Open ${crumb.name}`}
              onClick={() => openCrumb(crumb)}
              data-testid="collection-header-breadcrumb-folder"
            >
              {crumb.name}
            </button>
          ) : (
            <span className="breadcrumb-folder" title={crumb.name} data-testid="collection-header-breadcrumb-folder">{crumb.name}</span>
          )}
        </Fragment>
      ))}
      {leafName && (
        <>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-item" title={leafName} data-testid="collection-header-breadcrumb-item">{leafName}</span>
        </>
      )}
    </StyledWrapper>
  );
};

export default Breadcrumb;
