import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { IconFileImport } from '@tabler/icons';
import Button from 'ui/Button';
import { browseMockServerSpec } from 'providers/ReduxStore/slices/mock-server/actions';
import StyledWrapper from './StyledWrapper';

const BROWSE_HINT = 'OpenAPI or Swagger file (.yaml, .yml, .json).';

const SpecSourceField = ({ value, options, error, onChange }) => {
  const dispatch = useDispatch();
  const [isBrowsing, setIsBrowsing] = useState(false);

  const handleBrowse = async () => {
    setIsBrowsing(true);
    try {
      const pathname = await dispatch(browseMockServerSpec());
      if (pathname) {
        onChange(pathname);
      }
    } catch (err) {
      toast.error(err.message || 'Could not open the API spec');
    } finally {
      setIsBrowsing(false);
    }
  };

  return (
    <StyledWrapper className="mt-4">
      <label htmlFor="mock-server-spec" className="block font-medium">
        API Spec
      </label>
      {options.length ? (
        <div className="flex items-center gap-2 mt-2">
          <select
            id="mock-server-spec"
            name="specPath"
            className="textbox flex-1 min-w-0"
            value={value}
            title={value || undefined}
            onChange={(event) => onChange(event.target.value)}
            data-testid="mock-server-spec-select"
          >
            <option value="">Select an API spec</option>
            {options.map((spec) => (
              <option key={spec.pathname} value={spec.pathname}>{spec.name}</option>
            ))}
          </select>
          <Button
            color="secondary"
            icon={<IconFileImport size={16} strokeWidth={1.5} />}
            loading={isBrowsing}
            onClick={handleBrowse}
            title={BROWSE_HINT}
            data-testid="mock-server-spec-browse-btn"
          >
            Browse
          </Button>
        </div>
      ) : (
        <>
          <button
            id="mock-server-spec"
            type="button"
            className="textbox browse-placeholder w-full mt-2 flex items-center gap-2 text-left"
            disabled={isBrowsing}
            onClick={handleBrowse}
            data-testid="mock-server-spec-browse-btn"
          >
            <IconFileImport size={16} strokeWidth={1.5} className="flex-shrink-0" />
            <span className="truncate">Choose an API spec file…</span>
          </button>
          <div className="text-xs mt-1 opacity-70">{BROWSE_HINT}</div>
        </>
      )}
      {error ? <div className="text-red-500 mt-1">{error}</div> : null}
    </StyledWrapper>
  );
};

export default SpecSourceField;
