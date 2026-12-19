import React, { useState } from 'react';
import { IconAlertCircle, IconChevronDown, IconKey } from '@tabler/icons';
import Select from 'ui/Select';
import StyledWrapper from './StyledWrapper';

const SshFallbackPanel = ({
  failureReason,
  rawError,
  sshKeys,
  sshKeyName,
  onSshKeyNameChange,
  repositoryUrl,
  onRepositoryUrlChange
}) => {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <StyledWrapper data-testid="clone-git-repository-ssh-fallback">
      <div className="ssh-fallback-notice flex items-start gap-3">
        <IconAlertCircle className="ssh-fallback-notice-icon" size={18} strokeWidth={1.5} />
        <div className="min-w-0">
          <div className="ssh-fallback-notice-title" data-testid="clone-git-repository-ssh-fallback-title">
            Use your SSH credentials instead?
          </div>
          <p className="ssh-fallback-notice-body">
            We ran into a <code>{failureReason}</code> error while cloning over
            HTTPS, Bruno can't read stored credentials for this repo. We found SSH keys on your machine. Want to
            clone with one of those instead?
          </p>
          <button
            type="button"
            className="ssh-fallback-details-toggle"
            onClick={() => setShowDetails((value) => !value)}
            data-testid="clone-git-repository-ssh-fallback-details-toggle"
          >
            {showDetails ? 'Hide details' : 'Show details'}
          </button>
          {showDetails && (
            <pre className="ssh-fallback-details" data-testid="clone-git-repository-ssh-fallback-details">
              {rawError}
            </pre>
          )}
        </div>
      </div>

      <div className="flex gap-3 mt-4">
        <div className="ssh-account-field">
          <Select
            className="clone-select"
            label="SSH account"
            data={sshKeys}
            value={sshKeyName}
            onChange={onSshKeyNameChange}
            allowDeselect={false}
            leftSection={<IconKey size={14} strokeWidth={1.5} />}
            rightSection={<IconChevronDown size={12} strokeWidth={2} />}
            data-testid="clone-git-repository-ssh-key-select"
          />
          <div className="text-muted text-xs mt-1">
            {sshKeys.length} {sshKeys.length === 1 ? 'key' : 'keys'} found in ~/.ssh
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <label htmlFor="ssh-repository-url" className="block font-semibold">
            Repository URL
          </label>
          <input
            id="ssh-repository-url"
            type="text"
            className="block textbox mt-2 w-full font-mono"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
            value={repositoryUrl}
            onChange={(e) => onRepositoryUrlChange(e.target.value)}
            data-testid="clone-git-repository-ssh-url"
          />
        </div>
      </div>
    </StyledWrapper>
  );
};

export default SshFallbackPanel;
