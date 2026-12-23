import React from 'react';
import { IconX } from '@tabler/icons';
import ClientCertificateError from 'components/ResponsePane/ClientCertificateError';
import { getTlsClientCertificateIssue } from 'utils/network/client-certificate-error';
import StyledWrapper from './StyledWrapper';

const GrpcError = ({ error, item, collection, onClose }) => {
  if (!error) return null;

  const errorMessage = typeof error === 'string' ? error : JSON.stringify(error, null, 2);
  const tlsCertificateIssue = getTlsClientCertificateIssue(error);

  return (
    <StyledWrapper>
      <div className="flex items-start gap-3 px-4 py-3">
        <div className="flex-1 min-w-0">
          {tlsCertificateIssue ? (
            <ClientCertificateError
              error={errorMessage}
              issue={tlsCertificateIssue}
              item={item}
              collection={collection}
            />
          ) : (
            <>
              <div className="error-title">gRPC Server Error</div>
              <div className="error-message">{errorMessage}</div>
            </>
          )}
        </div>
        <div className="close-button flex-shrink-0 cursor-pointer" onClick={onClose}>
          <IconX size={16} strokeWidth={1.5} />
        </div>
      </div>
    </StyledWrapper>
  );
};

export default GrpcError;
