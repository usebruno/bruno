import RequestMethod from '../RequestMethod';
import { IconAlertTriangle, IconAlertCircle, IconAppWindow } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';
import Spinner from 'ui/Spinner';

const CollectionItemIcon = ({ item }) => {
  if (item?.error) {
    return <StyledWrapper><IconAlertCircle className="w-fit mr-2 error" size={18} strokeWidth={1.5} /></StyledWrapper>;
  }

  if (item?.loading) {
    return <Spinner className="w-fit ml-px mr-[9px]" />;
  }

  if (item?.partial) {
    return <StyledWrapper><IconAlertTriangle size={18} className="w-fit mr-2 partial" strokeWidth={1.5} /></StyledWrapper>;
  }

  if (item?.type === 'app') {
    return <IconAppWindow className="w-fit mr-2" size={16} strokeWidth={1.5} />;
  }

  return <RequestMethod item={item} />;
};

export default CollectionItemIcon;
