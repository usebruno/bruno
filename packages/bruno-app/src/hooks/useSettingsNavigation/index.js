import { useDispatch } from 'react-redux';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { updateActivePreferencesTab } from 'providers/ReduxStore/slices/app';
import { updateSettingsSelectedTab, updateSettingsSection } from 'providers/ReduxStore/slices/collections';

const useSettingsNavigation = (collectionUid) => {
  const dispatch = useDispatch();

  const openCollectionSettings = (section) => {
    dispatch(addTab({ uid: collectionUid, collectionUid, type: 'collection-settings' }));
    dispatch(updateSettingsSelectedTab({ collectionUid, tab: 'settings' }));
    dispatch(updateSettingsSection({ collectionUid, section }));
  };

  const openPreferences = (tab) => {
    dispatch(updateActivePreferencesTab({ tab }));
    dispatch(addTab({ type: 'preferences', uid: `${collectionUid}-preferences`, collectionUid }));
  };

  return { openCollectionSettings, openPreferences };
};

export default useSettingsNavigation;
