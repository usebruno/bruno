import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import CloneGitRepository from 'components/Sidebar/CloneGitRespository';
import { pageBusyChanged } from 'providers/ReduxStore/slices/open-collection-modal';
import { openCollectionsFromModal } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { selectHomePath } from 'providers/ReduxStore/slices/open-collection-modal/selectors';

const GitUrlTab = ({ params, closeModal }) => {
  const dispatch = useDispatch();
  const mountedRef = useRef(true);
  const homePath = useSelector(selectHomePath);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleBusyChange = (busy) => {
    if (!busy && !mountedRef.current) {
      return;
    }
    dispatch(pageBusyChanged(busy));
  };

  return (
    <CloneGitRepository
      variant="inline"
      initialUrl={params.url}
      homePath={homePath}
      onClose={closeModal}
      onOpenCollections={(paths) => dispatch(openCollectionsFromModal(paths))}
      onBusyChange={handleBusyChange}
    />
  );
};

export default GitUrlTab;
