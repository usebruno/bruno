import React, { useRef, useEffect, useCallback } from 'react';
import get from 'lodash/get';
import debounce from 'lodash/debounce';
import { useFormik } from 'formik';
import { useSelector, useDispatch } from 'react-redux';
import { savePreferences } from 'providers/ReduxStore/slices/app';
import { browseDirectory } from 'providers/ReduxStore/slices/collections/actions';
import StyledWrapper from './StyledWrapper';
import * as Yup from 'yup';
import toast from 'react-hot-toast';
import { IconTrash, IconUpload, IconChevronDown } from '@tabler/icons';
import path from 'utils/common/path';
import { MAX_PREVIEW_SIZE_LIMIT_MB, HttpVersionMode } from '@usebruno/common';
import { SettingsGroup, CheckboxSetting, SettingsField } from '../SettingsLayout';
import MenuDropdown from 'ui/MenuDropdown';
import StatusBadge from 'ui/StatusBadge';
import InfoTip from 'components/InfoTip';
import { TAB_STATE_STORAGE } from 'utils/common/indexdbStorage';

const HTTP_VERSION_OPTIONS = [
  { id: HttpVersionMode.Auto, label: 'Auto' },
  { id: HttpVersionMode.Http1, label: 'HTTP/1.1' },
  { id: HttpVersionMode.Http2, label: 'HTTP/2' }
];

const TAB_STATE_STORAGE_OPTIONS = [
  { id: TAB_STATE_STORAGE.INDEXEDDB, label: 'IndexedDB' },
  { id: TAB_STATE_STORAGE.VSCODE, label: 'VS Code style' }
];

const General = () => {
  const preferences = useSelector((state) => state.app.preferences);
  const maxPreviewSizeMB = useSelector((state) => state.app.preferences.response.maxPreviewSizeMB);
  const dispatch = useDispatch();
  // The file input is hidden; the visible button forwards its click here.
  const inputFileCaCertificateRef = useRef();

  const preferencesSchema = Yup.object().shape({
    sslVerification: Yup.boolean(),
    customCaCertificate: Yup.object({
      enabled: Yup.boolean(),
      filePath: Yup.string().nullable()
    }),
    keepDefaultCaCertificates: Yup.object({
      enabled: Yup.boolean()
    }),
    storeCookies: Yup.boolean(),
    sendCookies: Yup.boolean(),
    httpVersion: Yup.string(),
    tabStateStorage: Yup.string(),
    timeout: Yup.mixed()
      .transform((value, originalValue) => {
        return originalValue === '' ? undefined : value;
      })
      .nullable()
      .test('isNumber', 'Request Timeout must be a number', (value) => {
        return value === undefined || !isNaN(value);
      })
      .test('isValidTimeout', 'Request Timeout must be greater than or equal to 0', (value) => {
        return value === undefined || Number(value) >= 0;
      }),
    autoSave: Yup.object({
      enabled: Yup.boolean(),
      interval: Yup.mixed()
        .transform((value, originalValue) => {
          return originalValue === '' ? undefined : value;
        })
        .test('isNumber', 'Save Delay must be a number', (value) => {
          return value === undefined || !isNaN(value);
        })
        .test('isValidInterval', 'Save Delay must be at least 500ms', (value) => {
          return value === undefined || Number(value) >= 500;
        })
        .test('intervalRequired', 'Save Delay is required when Auto Save is enabled', function (value) {
          return !(this.parent.enabled && (value === undefined || value === ''));
        })
    }),
    oauth2: Yup.object({
      useSystemBrowser: Yup.boolean()
    }),
    defaultLocation: Yup.string().max(1024),
    response: Yup.object({
      maxPreviewSizeMB: Yup.number()
        .transform((value, originalValue) => (originalValue === '' ? undefined : value))
        .typeError('Max response size must be a number')
        .positive('Number must be greater than 0')
        .max(MAX_PREVIEW_SIZE_LIMIT_MB, `Max response size must be ${MAX_PREVIEW_SIZE_LIMIT_MB} MB or less`)
    })
  });

  const formik = useFormik({
    initialValues: {
      sslVerification: preferences.request.sslVerification,
      customCaCertificate: {
        enabled: get(preferences, 'request.customCaCertificate.enabled', false),
        filePath: get(preferences, 'request.customCaCertificate.filePath', null)
      },
      keepDefaultCaCertificates: {
        enabled: get(preferences, 'request.keepDefaultCaCertificates.enabled', true)
      },
      timeout: preferences.request.timeout,
      httpVersion: get(preferences, 'request.httpVersion', HttpVersionMode.Http1),
      storeCookies: get(preferences, 'request.storeCookies', true),
      sendCookies: get(preferences, 'request.sendCookies', true),
      autoSave: {
        enabled: get(preferences, 'autoSave.enabled', false),
        interval: get(preferences, 'autoSave.interval', 1000)
      },
      oauth2: {
        useSystemBrowser: get(preferences, 'request.oauth2.useSystemBrowser', false)
      },
      defaultLocation: get(preferences, 'general.defaultLocation', ''),
      tabStateStorage: get(preferences, 'general.tabStateStorage', TAB_STATE_STORAGE.INDEXEDDB),
      response: {
        maxPreviewSizeMB
      }
    },
    validationSchema: preferencesSchema,
    onSubmit: async (values) => {
      try {
        const newPreferences = await preferencesSchema.validate(values, { abortEarly: true });
        handleSave(newPreferences);
      } catch (error) {
        console.error('Preferences validation error:', error.message);
      }
    }
  });

  const handleSave = useCallback((newPreferences) => {
    dispatch(
      savePreferences({
        ...preferences,
        request: {
          ...preferences.request,
          sslVerification: newPreferences.sslVerification,
          customCaCertificate: {
            enabled: newPreferences.customCaCertificate.enabled,
            filePath: newPreferences.customCaCertificate.filePath
          },
          keepDefaultCaCertificates: {
            enabled: newPreferences.keepDefaultCaCertificates.enabled
          },
          timeout: newPreferences.timeout,
          httpVersion: newPreferences.httpVersion,
          storeCookies: newPreferences.storeCookies,
          sendCookies: newPreferences.sendCookies,
          oauth2: {
            useSystemBrowser: newPreferences.oauth2.useSystemBrowser
          }
        },
        autoSave: {
          enabled: newPreferences.autoSave.enabled,
          interval: newPreferences.autoSave.interval
        },
        general: {
          defaultLocation: newPreferences.defaultLocation,
          tabStateStorage: newPreferences.tabStateStorage
        },
        response: {
          maxPreviewSizeMB: newPreferences.response.maxPreviewSizeMB ?? preferences.response.maxPreviewSizeMB
        }
      }))
      .catch((err) => {
        console.error(err);
        toast.error('Failed to update preferences');
      });
  }, [dispatch, preferences]);

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  const debouncedSave = useCallback(
    debounce((values) => {
      preferencesSchema.validate(values, { abortEarly: true })
        .then((validatedValues) => {
          handleSaveRef.current(validatedValues);
        })
        .catch((error) => {
        });
    }, 500),
    []
  );

  useEffect(() => {
    if (formik.dirty && formik.isValid) {
      debouncedSave(formik.values);
    }
    return () => {
      debouncedSave.flush();
    };
  }, [formik.values, formik.dirty, formik.isValid, debouncedSave]);

  const addCaCertificate = (e) => {
    const filePath = window?.ipcRenderer?.getFilePath(e?.target?.files?.[0]);
    if (filePath) {
      formik.setFieldValue('customCaCertificate.filePath', filePath);
    }
  };

  const deleteCaCertificate = () => {
    formik.setFieldValue('customCaCertificate.filePath', null);
  };

  const browseDefaultLocation = () => {
    dispatch(browseDirectory())
      .then((dirPath) => {
        if (typeof dirPath === 'string') {
          formik.setFieldValue('defaultLocation', dirPath);
        }
      })
      .catch((error) => {
        // cancelling resolves false, so this is a real failure: keep the existing value
        console.error(error);
        toast.error('Failed to browse for a default location');
      });
  };

  const customCaCertificateEnabled = formik.values.customCaCertificate.enabled;
  const customCaCertificatePath = formik.values.customCaCertificate.filePath;
  const keepDefaultCaCertificatesDisabled = !(customCaCertificateEnabled && customCaCertificatePath);
  const autoSaveEnabled = formik.values.autoSave.enabled;

  // gate typed field errors on touched so they are not flashed on every keystroke
  const autoSaveIntervalTouched = get(formik.touched, 'autoSave.interval', false);
  const autoSaveError = autoSaveIntervalTouched ? formik.errors.autoSave?.interval : undefined;
  const timeoutError = formik.touched.timeout ? formik.errors.timeout : undefined;
  const maxPreviewSizeError = formik.touched.response?.maxPreviewSizeMB ? formik.errors.response?.maxPreviewSizeMB : undefined;

  return (
    <StyledWrapper className="w-full">
      <div className="section-header">General Settings</div>
      <form className="bruno-form settings-form" onSubmit={formik.handleSubmit}>
        <SettingsGroup title="Requests">
          <SettingsField
            label={(
              <span className="inline-flex items-center gap-2">
                HTTP Version
                <StatusBadge status="info" size="xs">Beta</StatusBadge>
              </span>
            )}
            htmlFor="httpVersion"
            hint="Select the HTTP version to use for sending the request"
          >
            <MenuDropdown
              items={HTTP_VERSION_OPTIONS.map((option) => ({
                id: option.id,
                label: option.label,
                onClick: () => formik.setFieldValue('httpVersion', option.id)
              }))}
              selectedItemId={formik.values.httpVersion}
              placement="bottom-start"
              appendTo={() => document.body}
              popperOptions={{ strategy: 'fixed' }}
              sameWidth
            >
              <button type="button" className="http-version-trigger textbox" data-testid="general-http-version" id="httpVersion">
                <span>{HTTP_VERSION_OPTIONS.find((option) => option.id === formik.values.httpVersion)?.label || 'HTTP/1.1'}</span>
                <IconChevronDown className="caret" size={16} strokeWidth={1.5} />
              </button>
            </MenuDropdown>
          </SettingsField>
          <SettingsField label="Request Timeout (ms)" htmlFor="timeout" error={timeoutError}>
            <input
              id="timeout"
              type="text"
              name="timeout"
              className="textbox numeric-input"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck="false"
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.timeout}
            />
          </SettingsField>
        </SettingsGroup>

        <SettingsGroup title="Certificates">
          <CheckboxSetting
            id="sslVerification"
            name="sslVerification"
            label="SSL/TLS Certificate Verification"
            checked={formik.values.sslVerification}
            onChange={formik.handleChange}
          />
          <CheckboxSetting
            id="customCaCertificateEnabled"
            name="customCaCertificate.enabled"
            label="Use Custom CA Certificate"
            checked={customCaCertificateEnabled}
            onChange={formik.handleChange}
          >
            <div className={`ca-certificate-picker ${customCaCertificateEnabled ? '' : 'is-disabled'}`}>
              {customCaCertificatePath ? (
                <span className="ca-certificate-file">
                  {path.basename(customCaCertificatePath)}
                  <button
                    type="button"
                    className="ca-certificate-remove"
                    aria-label="Remove custom CA certificate"
                    data-testid="general-remove-ca-certificate"
                    disabled={!customCaCertificateEnabled}
                    onClick={deleteCaCertificate}
                  >
                    <IconTrash strokeWidth={1.5} size={14} />
                  </button>
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className="ca-certificate-select"
                    data-testid="general-select-ca-certificate"
                    disabled={!customCaCertificateEnabled}
                    onClick={() => inputFileCaCertificateRef.current.click()}
                  >
                    <IconUpload strokeWidth={1.5} size={14} aria-hidden="true" />
                    Select File
                  </button>
                  <input
                    id="caCertFilePath"
                    type="file"
                    name="customCaCertificate.filePath"
                    className="hidden"
                    ref={inputFileCaCertificateRef}
                    disabled={!customCaCertificateEnabled}
                    onChange={addCaCertificate}
                  />
                </>
              )}
            </div>
            <CheckboxSetting
              id="keepDefaultCaCertificatesEnabled"
              name="keepDefaultCaCertificates.enabled"
              label="Keep Default CA Certificates"
              checked={formik.values.keepDefaultCaCertificates.enabled}
              onChange={formik.handleChange}
              disabled={keepDefaultCaCertificatesDisabled}
            />
          </CheckboxSetting>
        </SettingsGroup>

        <SettingsGroup title="Cookies & Authorization">
          <CheckboxSetting
            id="storeCookies"
            name="storeCookies"
            label="Store Cookies automatically"
            checked={formik.values.storeCookies}
            onChange={formik.handleChange}
          />
          <CheckboxSetting
            id="sendCookies"
            name="sendCookies"
            label="Send Cookies automatically"
            checked={formik.values.sendCookies}
            onChange={formik.handleChange}
          />
          <CheckboxSetting
            id="oauth2.useSystemBrowser"
            name="oauth2.useSystemBrowser"
            label="Use System Browser for OAuth2 Authorization"
            checked={formik.values.oauth2.useSystemBrowser}
            onChange={formik.handleChange}
          />
        </SettingsGroup>

        <SettingsGroup title="Auto Save">
          <CheckboxSetting
            id="autoSaveEnabled"
            name="autoSave.enabled"
            label="Enable Auto Save"
            checked={autoSaveEnabled}
            onChange={formik.handleChange}
          />
          <SettingsField
            label="Auto Save Delay (ms)"
            htmlFor="autoSaveInterval"
            disabled={!autoSaveEnabled}
            error={autoSaveError}
          >
            <input
              id="autoSaveInterval"
              type="text"
              name="autoSave.interval"
              className="textbox numeric-input"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck="false"
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.autoSave.interval}
              disabled={!autoSaveEnabled}
            />
          </SettingsField>
        </SettingsGroup>

        <SettingsGroup title="Response">
          <SettingsField
            label={(
              <span className="inline-flex items-center">
                Max Preview Size (in MB)
                <InfoTip
                  className="tooltip-mod"
                  content="Higher limits may impact performance and memory usage."
                  infotipId="max-preview-size-info"
                />
              </span>
            )}
            htmlFor="maxPreviewSizeMB"
            error={maxPreviewSizeError}
          >
            <input
              id="maxPreviewSizeMB"
              type="text"
              name="response.maxPreviewSizeMB"
              className="textbox numeric-input"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck="false"
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              value={formik.values.response.maxPreviewSizeMB}
            />
          </SettingsField>
        </SettingsGroup>

        <SettingsGroup title="Tabs">
          <SettingsField
            label={(
              <span className="inline-flex items-center gap-2">
                Tab State Storage
                <StatusBadge status="info" size="xs">Beta</StatusBadge>
              </span>
            )}
            htmlFor="tabStateStorage"
            hint="Where tabs keep their scroll, folds, cursor and undo history. Switching clears the saved state of all tabs."
          >
            <MenuDropdown
              items={TAB_STATE_STORAGE_OPTIONS.map((option) => ({
                id: option.id,
                label: option.label,
                onClick: () => formik.setFieldValue('tabStateStorage', option.id)
              }))}
              selectedItemId={formik.values.tabStateStorage}
              placement="bottom-start"
              appendTo={() => document.body}
              popperOptions={{ strategy: 'fixed' }}
              sameWidth
            >
              <button type="button" className="tab-state-storage-trigger textbox" data-testid="general-tab-state-storage" id="tabStateStorage">
                <span>{TAB_STATE_STORAGE_OPTIONS.find((option) => option.id === formik.values.tabStateStorage)?.label || 'IndexedDB'}</span>
                <IconChevronDown className="caret" size={16} strokeWidth={1.5} />
              </button>
            </MenuDropdown>
          </SettingsField>
        </SettingsGroup>
        <SettingsGroup
          title="Default Location"
          description="Used as the default location for new workspaces and collections"
        >
          <SettingsField error={formik.errors.defaultLocation} className="default-location-field">
            <input
              type="text"
              name="defaultLocation"
              id="defaultLocation"
              aria-label="Default Location"
              data-testid="general-default-location-input"
              className="textbox cursor-pointer default-location-input"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck="false"
              readOnly={true}
              onChange={formik.handleChange}
              value={formik.values.defaultLocation || ''}
              onClick={browseDefaultLocation}
              placeholder="Click to browse for default location"
            />
            <button
              type="button"
              className="default-location-browse"
              data-testid="general-browse-default-location"
              onClick={browseDefaultLocation}
            >
              Browse
            </button>
          </SettingsField>
        </SettingsGroup>
      </form>
    </StyledWrapper>
  );
};

export default General;
