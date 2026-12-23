import React from 'react';
import { useSelector } from 'react-redux';
import { IconAlertTriangle } from '@tabler/icons';
import Button from 'ui/Button';
import useSettingsNavigation from 'hooks/useSettingsNavigation';
import { getClientCertificateGuidance } from 'utils/network/client-certificate-error';
import StyledWrapper from './StyledWrapper';

const ClientCertificateError = ({ error, issue, item, collection }) => {
  const preferences = useSelector((state) => state.app.preferences);
  const { openCollectionSettings, openPreferences } = useSettingsNavigation(collection.uid);
  const { title, message } = getClientCertificateGuidance({ issue, item, collection, preferences });

  return (
    <StyledWrapper data-testid="client-certificate-error" data-issue={issue}>
      <div className="client-certificate-error-card" role="alert">
        <IconAlertTriangle className="client-certificate-error-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
        <div className="client-certificate-error-content">
          <div className="client-certificate-error-title" data-testid="client-certificate-error-title">{title}</div>
          <div className="client-certificate-error-message" data-testid="client-certificate-error-message">{message}</div>
          <div className="client-certificate-error-actions">
            <Button
              color="secondary"
              size="sm"
              onClick={() => openCollectionSettings('clientCert')}
              data-testid="client-certificate-open-collection-settings"
            >
              Collection Client Certificates
            </Button>
            <Button
              color="secondary"
              size="sm"
              onClick={() => openPreferences('clientCert')}
              data-testid="client-certificate-open-preferences"
            >
              Global Client Certificates
            </Button>
          </div>
        </div>
      </div>
      <div className="client-certificate-error-details error" data-testid="client-certificate-error-details">{error}</div>
    </StyledWrapper>
  );
};

export default ClientCertificateError;
