import React, { useEffect, useRef, useState, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useFormik } from 'formik';
import * as Yup from 'yup';
import { DEFAULT_AUTH_PLACEMENT, DEFAULT_REQUEST_NAME_SOURCE } from '@usebruno/common';
import path from 'utils/common/path';
import { browseDirectory, importCollection } from 'providers/ReduxStore/slices/collections/actions';
import Portal from 'components/Portal';
import Modal from 'components/Modal';
import { isElectron } from 'utils/common/platform';
import { IconX, IconLoader2, IconCheck } from '@tabler/icons';
import InfoTip from 'components/InfoTip/index';
import Help from 'components/Help';
import { addGlobalEnvironment } from 'providers/ReduxStore/slices/global-environments';
import { addLog } from 'providers/ReduxStore/slices/logs';
import SelectionList from 'components/SelectionList';
import FolderArrangementOption from 'components/Sidebar/ImportSettings/FolderArrangementOption';
import CheckForSpecUpdatesOption from 'components/Sidebar/ImportSettings/CheckForSpecUpdatesOption';
import ImportAdvancedSection from 'components/Sidebar/ImportSettings/ImportAdvancedSection';
import AuthPlacementOption from 'components/Sidebar/ImportSettings/AuthPlacementOption';
import RequestNameSourceOption from 'components/Sidebar/ImportSettings/RequestNameSourceOption';
import ImportOptionsMenu from 'components/Sidebar/ImportSettings/ImportOptionsMenu';
import { postmanToBruno } from 'utils/importers/postman-collection';
import { convertInsomniaToBruno } from 'utils/importers/insomnia-collection';
import { convertOpenapiToBruno, isSwagger2Spec, buildOpenApiSyncBrunoConfig } from 'utils/importers/openapi-collection';
import { processBrunoCollection } from 'utils/importers/bruno-collection';
import { processOpenCollection } from 'utils/importers/opencollection';
import { convertWsdlToBruno } from 'utils/importers/wsdl-collection';
import StyledWrapper from './StyledWrapper';
import toast from 'react-hot-toast';
import { showImportIssuesToast } from 'components/Toast/ImportIssuesToast';
import get from 'lodash/get';
import { DEFAULT_COLLECTION_FORMAT } from 'utils/common/constants';

const STATUS = {
  LOADING: 'loading',
  SUCCESS: 'success',
  ERROR: 'error'
};

const IMPORT_TYPE = {
  BULK: 'bulk',
  MULTIPLE: 'multiple'
};

// Extract collection name from raw data
const getCollectionName = (format, rawData) => {
  if (!rawData) return 'Collection';

  switch (format) {
    case 'openapi':
      return rawData.info?.title || 'OpenAPI Collection';
    case 'postman':
      return rawData.info?.name || rawData.collection?.info?.name || rawData.name || 'Postman Collection';
    case 'insomnia':
      // For Insomnia v4 format, name is in the workspace resource
      if (rawData.resources && Array.isArray(rawData.resources)) {
        const workspace = rawData.resources.find((r) => r._type === 'workspace');
        if (workspace?.name) {
          return workspace.name;
        }
      }
      // Fallback to root name property
      return rawData.name || 'Insomnia Collection';
    case 'bruno':
      return rawData.name || 'Bruno Collection';
    case 'opencollection':
      return rawData.info?.name || 'OpenCollection';
    case 'wsdl':
      return 'WSDL Collection';
    default:
      return 'Collection';
  }
};

// Convert raw data to Bruno collection format
// Returns { collection, issues } where issues tracks items that were skipped or degraded
const convertCollection = async (format, rawData, { groupingType, authPlacement, requestNameSource, filePath, specText }) => {
  let collection;
  let issues = [];

  switch (format) {
    case 'openapi':
      collection = await convertOpenapiToBruno(rawData, { groupBy: groupingType, authPlacement, requestNameSource, specText });
      break;
    case 'wsdl':
      collection = await convertWsdlToBruno(rawData, filePath);
      break;
    case 'postman': {
      const result = await postmanToBruno(rawData);
      collection = result.collection;
      issues = result.issues || [];
      break;
    }
    case 'insomnia':
      collection = convertInsomniaToBruno(rawData);
      break;
    case 'bruno':
      collection = await processBrunoCollection(rawData);
      break;
    case 'opencollection':
      collection = await processOpenCollection(rawData);
      break;
    default:
      throw new Error('Unknown collection format');
  }

  return { collection, issues };
};

const DEFAULT_OPENAPI_SETTINGS = { groupingType: 'tags', authPlacement: DEFAULT_AUTH_PLACEMENT, requestNameSource: DEFAULT_REQUEST_NAME_SOURCE };

const isOpenApiFile = (fileData) => fileData.type === 'openapi';

const canSyncSpec = (fileData) => fileData.type === 'openapi' && !isSwagger2Spec(fileData.data) && Boolean(fileData.filePath);

export function normalizeName(name) {
  if (typeof name !== 'string') {
    return '';
  }
  return name.trim().toLowerCase();
}

/**
 * Generate a unique name by adding "copy" suffix if the name already exists.
 * @param {string} baseName - The original name
 * @param {function} checkExists - Function that returns true if name exists
 * @returns {string} - Unique name with "copy" suffix if needed
 */
export function generateUniqueName(baseName, checkExists) {
  const normalizedBase = normalizeName(baseName);
  if (!checkExists(normalizedBase)) {
    return baseName;
  }

  let counter = 1;
  let uniqueName = `${baseName} copy`;

  while (checkExists(normalizeName(uniqueName))) {
    counter++;
    uniqueName = `${baseName} copy ${counter}`;
  }

  return uniqueName;
}

export const BulkImportCollectionLocation = ({
  onClose,
  handleSubmit,
  importData
}) => {
  const dispatch = useDispatch();

  const { workspaces, activeWorkspaceUid } = useSelector((state) => state.workspaces);
  const preferences = useSelector((state) => state.app.preferences);
  const activeWorkspace = workspaces.find((w) => w.uid === activeWorkspaceUid);
  const isDefaultWorkspace = !activeWorkspace || activeWorkspace.type === 'default';
  const defaultLocation = isDefaultWorkspace
    ? get(preferences, 'general.defaultLocation', '')
    : (activeWorkspace?.pathname ? path.join(activeWorkspace.pathname, 'collections') : '');

  const [status, setStatus] = useState({});
  const [errorMessages, setErrorMessages] = useState({});
  const [importStarted, setImportStarted] = useState(false);
  // set when a submit starts converting, so a second submit or a closed dialog cannot import too
  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const [environmentStatus, setEnvironmentStatus] = useState({});
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [selectedError, setSelectedError] = useState(null);
  const [applyToGlobal, setApplyToGlobal] = useState(true);
  const [applyToCollection, setApplyToCollection] = useState(false);
  const [openApiSettings, setOpenApiSettings] = useState(DEFAULT_OPENAPI_SETTINGS);
  const [collectionFormat, setCollectionFormat] = useState(DEFAULT_COLLECTION_FORMAT);
  const [showFileFormat, setShowFileFormat] = useState(false);
  const [enableCheckForSpecUpdates, setEnableCheckForSpecUpdates] = useState(false);
  const [renamedCollectionNames, setRenamedCollectionNames] = useState({});
  const [renamedEnvironmentNames, setRenamedEnvironmentNames] = useState({});
  const [importIssues, setImportIssues] = useState({});

  // Extract data based on import type
  const importType = importData?.type;
  const isBulkImport = importType === IMPORT_TYPE.BULK;
  const isMultipleImport = importType === IMPORT_TYPE.MULTIPLE;

  // For bulk import (ZIP files)
  const importedCollectionFromBulk = isBulkImport ? importData.collection : [];
  const importedEnvironmentFromBulk = isBulkImport ? (importData.environment || []) : [];

  // Extract per-collection issues from bulk import data
  useEffect(() => {
    if (isBulkImport && importData.issues) {
      const issuesMap = {};
      importData.issues.forEach((entry, index) => {
        if (entry.issues && entry.issues.length > 0 && importedCollectionFromBulk[index]) {
          issuesMap[importedCollectionFromBulk[index].uid] = entry.issues;
        }
      });
      setImportIssues(issuesMap);
    } else {
      setImportIssues({});
    }
  }, [isBulkImport, importData]);

  // For multiple files import
  const filesData = isMultipleImport ? importData.filesData : [];
  const hasOpenApiSpec = filesData.some((f) => f.type === 'openapi');

  // Create unified collection structure for display
  const importedCollection = isMultipleImport
    ? filesData.map((fileData, index) => ({
        uid: `file-${index}`,
        name: getCollectionName(fileData.type, fileData.data),
        _fileData: fileData
      }))
    : importedCollectionFromBulk;

  const importedEnvironment = isBulkImport ? importedEnvironmentFromBulk : [];

  const globalEnvironments = useSelector((state) => state?.globalEnvironments?.globalEnvironments);
  const existingCollections = useSelector((state) => state?.collections?.collections || []);

  // Initialize selected items based on import type
  const [selectedCollections, setSelectedCollections] = useState(importedCollection.map((col) => col.uid));
  const [selectedEnvironments, setSelectedEnvironments] = useState(isBulkImport ? importedEnvironmentFromBulk.map((env) => env.uid) : []);

  const filesOf = (collectionUids) => importedCollection
    .filter((col) => collectionUids.includes(col.uid) && col._fileData)
    .map((col) => col._fileData);
  const selectedFiles = filesOf(selectedCollections);
  const hasSelectedOpenApiSpec = selectedFiles.some(isOpenApiFile);
  const hasSyncableSpec = selectedFiles.some(canSyncSpec);
  const { groupingType, authPlacement, requestNameSource } = openApiSettings;
  const changeOpenApiSetting = (name) => (value) => setOpenApiSettings((settings) => ({ ...settings, [name]: value }));
  const showOpenApiOptions = isMultipleImport && hasOpenApiSpec;
  const filesForSyncReason = hasSelectedOpenApiSpec ? selectedFiles : filesData;
  const showSwagger2SyncReason = filesForSyncReason.some((fileData) => fileData.type === 'openapi' && isSwagger2Spec(fileData.data)) && !filesForSyncReason.some(canSyncSpec);
  const hasSelectedSwagger2Spec = selectedFiles.some((fileData) => fileData.type === 'openapi' && isSwagger2Spec(fileData.data));

  // Sort collections to show selected items first, then unselected items
  // This helps users see their selections at the top of the list
  const sortedCollections = useMemo(() => {
    const arr = [...importedCollection];
    arr.sort((a, b) => {
      const aSelected = selectedCollections.includes(a.uid);
      const bSelected = selectedCollections.includes(b.uid);
      // Convert boolean to number: true = 1, false = 0
      // bSelected - aSelected means: selected items (1) come before unselected (0)
      return Number(bSelected) - Number(aSelected);
    });
    return arr;
  }, [importedCollection, selectedCollections]);

  // Sort environments to show selected items first, then unselected items
  // This helps users see their selections at the top of the list
  const sortedEnvironments = useMemo(() => {
    const arr = [...importedEnvironment];
    arr.sort((a, b) => {
      const aSelected = selectedEnvironments.includes(a.uid);
      const bSelected = selectedEnvironments.includes(b.uid);
      // selected (true) should come before unselected (false)
      return Number(bSelected) - Number(aSelected);
    });
    return arr;
  }, [importedEnvironment, selectedEnvironments]);

  const importStatus = useMemo(() => {
    const selectedSet = new Set(selectedCollections);
    const totalSelected = selectedCollections.length;
    const failedCount = Object.entries(status).reduce((acc, [uid, s]) => {
      return selectedSet.has(uid) && s === STATUS.ERROR ? acc + 1 : acc;
    }, 0);

    return {
      totalSelected,
      failedCount
    };
  }, [status, selectedCollections]);

  // Handlers
  const changeSelectedCollections = (nextSelected) => {
    const nextFiles = filesOf(nextSelected);
    setSelectedCollections(nextSelected);
    if (!nextFiles.some(canSyncSpec)) {
      setEnableCheckForSpecUpdates(false);
    }
    if (!nextFiles.some(isOpenApiFile)) {
      setOpenApiSettings(DEFAULT_OPENAPI_SETTINGS);
    }
  };
  const handleCollectionToggle = (uid) => {
    changeSelectedCollections(
      selectedCollections.includes(uid) ? selectedCollections.filter((id) => id !== uid) : [...selectedCollections, uid]
    );
  };
  const handleEnvironmentToggle = (uid) => {
    setSelectedEnvironments((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };
  const handleSelectAllCollections = (e, filteredCollectionUids) => {
    changeSelectedCollections(
      e.target.checked
        ? Array.from(new Set([...selectedCollections, ...filteredCollectionUids]))
        : selectedCollections.filter((uid) => !filteredCollectionUids.includes(uid))
    );
  };
  const handleSelectAllEnvironments = (e, filteredEnvironmentUids) => {
    setSelectedEnvironments((prevSelected) => (
      e.target.checked
        ? Array.from(new Set([...prevSelected, ...filteredEnvironmentUids]))
        : prevSelected.filter((uid) => !filteredEnvironmentUids.includes(uid))
    ));
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const formik = useFormik({
    enableReinitialize: true,
    initialValues: {
      collectionLocation: defaultLocation
    },
    validationSchema: Yup.object({
      collectionLocation: Yup.string()
        .min(1, 'must be at least 1 character')
        .max(500, 'must be 500 characters or less')
        .required('Location is required')
    }),
    onSubmit: async (values) => {
      if (isSubmittingRef.current) {
        return;
      }
      isSubmittingRef.current = true;
      let filteredCollections = [];
      const selectedItems = importedCollection.filter((col) => selectedCollections.includes(col.uid));
      const rawOpenAPISpecs = {};

      if (isMultipleImport) {
        // Convert selected files to collections at submit time
        const collectedIssues = {};
        for (const item of selectedItems) {
          try {
            const { collection, issues } = await convertCollection(item._fileData.type, item._fileData.data, { groupingType, authPlacement, requestNameSource, filePath: item._fileData.filePath, specText: item._fileData.specText });
            if (collection) {
              // Preserve the synthetic UID so status tracking, rename tracking,
              // and UI rendering all use the same key
              collection.uid = item.uid;
              filteredCollections.push(collection);
              if (enableCheckForSpecUpdates && canSyncSpec(item._fileData)) {
                rawOpenAPISpecs[item.uid] = item._fileData.rawContent;
              }
              if (issues && issues.length > 0) {
                collectedIssues[item.uid] = issues;
              }
            }
          } catch (err) {
            console.warn(`Failed to convert file ${item._fileData.file.name}:`, err);
          }
        }
        if (Object.keys(collectedIssues).length > 0) {
          setImportIssues(collectedIssues);

          const allIssues = [];
          const timestamp = new Date().toISOString();
          Object.entries(collectedIssues).forEach(([uid, issues]) => {
            const item = selectedItems.find((s) => s.uid === uid);
            const name = item?.name || uid;
            const skipped = issues.filter((i) => i.severity === 'error').length;
            const warnings = issues.filter((i) => i.severity === 'warning').length;
            const parts = [];
            if (skipped > 0) parts.push(`skipped ${skipped} item(s)`);
            if (warnings > 0) parts.push(`${warnings} warning(s)`);

            // Per-collection summary header
            dispatch(addLog({ type: 'warn', args: [`Import: ${name} — ${parts.join(', ')}`], timestamp }));

            // Individual issues for this collection
            issues.forEach((issue) => {
              allIssues.push({ ...issue, path: `${name} > ${issue.path}` });
              const logType = issue.severity === 'error' ? 'error' : 'warn';
              const logArgs = [`[${issue.path}] ${issue.message}`];
              if (issue.sourceItem) logArgs.push(issue.sourceItem);
              dispatch(addLog({ type: logType, args: logArgs, timestamp }));
            });
          });

          // Single toast for all collections
          showImportIssuesToast(allIssues);
        }
      } else if (isBulkImport) {
        // For bulk import, use selected collections directly
        filteredCollections = selectedItems;
      }

      if (!isMountedRef.current) {
        return;
      }

      const initialStatus = {};
      filteredCollections.forEach((col) => {
        initialStatus[col.uid] = STATUS.LOADING;
      });

      setStatus(initialStatus);
      setErrorMessages({});

      const filteredEnvironments = importedEnvironment.filter((env) =>
        selectedEnvironments.includes(env.uid)
      );

      // Handle duplicate collection names by renaming new ones to a unique "{originalName} N" suffix
      const existingCollectionNames = new Set(existingCollections.map((col) => normalizeName(col.name)));
      const usedNames = new Set();
      const renamedNames = {};

      filteredCollections.forEach((collection) => {
        const originalName = collection.name;
        let finalName = originalName;
        let index = 0;

        while (existingCollectionNames.has(normalizeName(finalName)) || usedNames.has(normalizeName(finalName))) {
          finalName = `${originalName} ${index + 1}`;
          index++;
        }

        collection.name = finalName;
        usedNames.add(normalizeName(finalName));
        // Store renamed name for summary display
        if (finalName !== originalName) {
          renamedNames[collection.uid] = finalName;
        }

        if (Object.hasOwn(rawOpenAPISpecs, collection.uid)) {
          const fileData = selectedItems.find((item) => item.uid === collection.uid)._fileData;
          collection.brunoConfig = buildOpenApiSyncBrunoConfig(collection, { sourceUrl: fileData.filePath, groupBy: groupingType, authPlacement, requestNameSource });
        }
      });

      setRenamedCollectionNames(renamedNames);

      // Process all selected environments and rename duplicates
      // Don't use getUniqueEnvironments as it filters out duplicates - we want to rename them instead
      const collectionRenamedEnvNames = {};
      const globalRenamedEnvNames = {};

      if (applyToCollection) {
        // add selected environments to each selected collection
        // Rename duplicates with "copy" suffix instead of filtering them out
        filteredCollections.forEach((collection) => {
          const existingNamesSet = new Set((collection.environments || []).map((e) => normalizeName(e?.name)));
          const usedNamesInBatch = new Set();

          const envsForCollection = filteredEnvironments.map((env) => {
            const originalName = env.name;
            const normalizedOriginalName = normalizeName(originalName);

            // Check if name exists in collection or was already used in this batch
            const checkExists = (name) => existingNamesSet.has(name) || usedNamesInBatch.has(name);
            const finalName = generateUniqueName(originalName, checkExists);

            // Track renamed name for summary display
            if (finalName !== originalName) {
              collectionRenamedEnvNames[env.uid] = finalName;
            }

            usedNamesInBatch.add(normalizeName(finalName));
            existingNamesSet.add(normalizeName(finalName));
            return { ...env, name: finalName };
          });

          collection.environments = envsForCollection;
        });

        // Mark all collection environments as success (they're processed with the collection import)
        const envStatusUpdate = {};
        filteredEnvironments.forEach((env) => {
          envStatusUpdate[env.uid] = STATUS.SUCCESS;
        });
        setEnvironmentStatus((prev) => ({ ...prev, ...envStatusUpdate }));

        if (Object.keys(collectionRenamedEnvNames).length > 0) {
          setRenamedEnvironmentNames((prev) => ({ ...prev, ...collectionRenamedEnvNames }));
        }
      }

      if (applyToGlobal && filteredEnvironments.length > 0) {
        // Pre-compute unique names for all environments to avoid race conditions
        const existingGlobalNames = new Set((globalEnvironments || []).map((env) => normalizeName(env?.name)));
        const usedNamesInBatch = new Set();
        const envsToImport = [];

        filteredEnvironments.forEach((environment) => {
          const checkExists = (name) => existingGlobalNames.has(name) || usedNamesInBatch.has(name);
          const uniqueName = generateUniqueName(environment.name, checkExists);

          if (uniqueName !== environment.name) {
            globalRenamedEnvNames[environment.uid] = uniqueName;
          }
          usedNamesInBatch.add(normalizeName(uniqueName));
          envsToImport.push({ ...environment, name: uniqueName });
        });

        if (Object.keys(globalRenamedEnvNames).length > 0) {
          setRenamedEnvironmentNames((prev) => ({ ...prev, ...globalRenamedEnvNames }));
        }

        envsToImport.forEach((envToImport) => {
          const originalUid = envToImport.uid;
          setEnvironmentStatus((prev) => ({ ...prev, [originalUid]: STATUS.LOADING }));

          dispatch(addGlobalEnvironment(envToImport))
            .then(() => setEnvironmentStatus((prev) => ({ ...prev, [originalUid]: STATUS.SUCCESS })))
            .catch((error) => {
              setEnvironmentStatus((prev) => ({ ...prev, [originalUid]: STATUS.ERROR }));
              setErrorMessages((prev) => ({ ...prev, [originalUid]: error.message || 'Failed to add environment' }));
            });
        });
      }

      setImportStarted(true);

      if (filteredCollections.length > 1 || isBulkImport || isMultipleImport) {
        dispatch(importCollection(filteredCollections, values.collectionLocation, { format: collectionFormat, rawOpenAPISpecs }))
          .catch((err) => {
            console.error('Failed to import collections', err);
            filteredCollections.forEach((collection) => {
              setStatus((prev) => ({ ...prev, [collection.uid]: STATUS.ERROR }));
              setErrorMessages((prev) => ({ ...prev, [collection.uid]: err.message || 'Failed to import collection' }));
            });
          });
      } else {
        handleSubmit(filteredCollections[0], values.collectionLocation, { format: collectionFormat });
      }
    }
  });

  const browse = () => {
    dispatch(browseDirectory())
      .then((dirPath) => {
        if (typeof dirPath === 'string' && dirPath.length > 0) {
          formik.setFieldValue('collectionLocation', dirPath);
        }
      })
      .catch((error) => {
        formik.setFieldValue('collectionLocation', '');
        console.error(error);
      });
  };

  useEffect(() => {
    if (!isElectron()) {
      return () => { };
    }

    const { ipcRenderer } = window;

    const handleImportStatus = (collectionId, status, errorMessage = '') => {
      setStatus((prev) => ({ ...prev, [collectionId]: status }));
      if (status === STATUS.ERROR) {
        setErrorMessages((prev) => ({
          ...prev,
          [collectionId]: errorMessage
        }));
      }
    };

    const importingCollectionStarted = ipcRenderer.on(
      'main:collection-import-started',
      (collectionId) => {
        handleImportStatus(collectionId, STATUS.LOADING);
      }
    );
    const importingCollectionCompleted = ipcRenderer.on(
      'main:collection-import-ended',
      (collectionId) => {
        handleImportStatus(collectionId, STATUS.SUCCESS);
      }
    );
    const importingCollectionFailed = ipcRenderer.on(
      'main:collection-import-failed',
      (collectionId, { message }) => {
        handleImportStatus(collectionId, STATUS.ERROR, message);
      }
    );
    const allCollectionsImportCompleted = ipcRenderer.on(
      'main:all-collections-import-ended',
      (report) => {
        toast.success(report?.message);
      }
    );
    return () => {
      importingCollectionStarted();
      importingCollectionCompleted();
      importingCollectionFailed();
      allCollectionsImportCompleted();
    };
  }, []);

  const onSubmit = () => {
    if (importStarted) {
      onClose();
    } else {
      formik.handleSubmit();
    }
  };

  const handleErrorClick = (error, uid) => {
    setSelectedError({ message: error, uid });
    setShowErrorModal(true);
  };

  const ErrorModal = ({ error, onClose }) => (
    <Modal
      size="sm"
      title="Error Details"
      handleConfirm={onClose}
      handleCancel={onClose}
      showCancelButton={false}
      disableCloseOnOutsideClick={true}
      hideFooter={true}
    >
      <div className="p-4">
        <pre className="whitespace-pre-wrap text-red-600 text-sm">{error}</pre>
      </div>
    </Modal>
  );

  return (
    <Portal>
      <StyledWrapper>
        <Modal
          size="md"
          title="Bulk Import"
          dataTestId="bulk-import-collection-location-modal"
          confirmText={importStarted ? 'Close' : 'Import'}
          confirmDisabled={Boolean(!selectedCollections?.length)}
          handleConfirm={onSubmit}
          handleCancel={onClose}
          showConfirm={true}
          disableCloseOnOutsideClick={true}
          disableEscapeKey={false}
          hideCancel={importStarted}
          footerLeft={
            !importStarted ? (
              <ImportOptionsMenu showFileFormat={showFileFormat} onToggleFileFormat={() => setShowFileFormat(!showFileFormat)} />
            ) : null
          }
        >
          <form className="bruno-form" onSubmit={(e) => e.preventDefault()}>
            <div className="flex flex-col">
              {importStarted ? (
                <>
                  <div className="mb-6">
                    <div className="flex items-center justify-between relative mb-5 w-full">
                      <div className="font-semibold">Location</div>
                      <div className="text-sm border border-slate-600 rounded px-3 py-1.5 ml-4 flex-1">
                        {formik.values.collectionLocation
                          || 'No location selected'}
                      </div>
                    </div>

                    <div className="flex items-center justify-between mb-2">
                      <div className="font-semibold">
                        Importing Collections ({importStatus.totalSelected})
                      </div>
                      {importStatus.failedCount > 0 && importStatus.totalSelected > 0 && (
                        <div className="text-sm text-red-500">
                          ({importStatus.failedCount}/{importStatus.totalSelected} failed)
                        </div>
                      )}
                    </div>
                    <div className="max-h-[180px] overflow-y-scroll border border-slate-600 rounded-md py-2 scrollbar-visible">
                      {sortedCollections
                        .filter((collection) =>
                          selectedCollections.includes(collection.uid)
                        )
                        .map((collection) => (
                          <div
                            key={collection.uid}
                            className="flex items-center px-4 py-1.5 text-sm font-normal justify-between"
                          >
                            <div className="flex items-center flex-1">
                              <div className="flex items-center mr-2">
                                {status[collection.uid] === STATUS.LOADING && (
                                  <IconLoader2
                                    className="animate-spin text-blue-500"
                                    size={16}
                                    strokeWidth={1.5}
                                  />
                                )}
                                {status[collection.uid] === STATUS.SUCCESS && (
                                  <div className="flex items-center text-green-500">
                                    <IconCheck size={16} strokeWidth={1.5} />
                                  </div>
                                )}
                                {status[collection.uid] === STATUS.ERROR && (
                                  <div className="flex items-center">
                                    <IconX
                                      className="text-red-500"
                                      size={16}
                                      strokeWidth={1.5}
                                    />
                                  </div>
                                )}
                              </div>
                              <span>{renamedCollectionNames[collection.uid] || collection.name}</span>
                            </div>
                            {status[collection.uid] === STATUS.ERROR && (
                              <button
                                onClick={() =>
                                  handleErrorClick(
                                    errorMessages[collection.uid],
                                    collection.uid
                                  )}
                                className="text-red-500 text-sm hover:underline"
                              >
                                See error
                              </button>
                            )}
                            {status[collection.uid] === STATUS.SUCCESS && importIssues[collection.uid] && (
                              <div className="flex items-center gap-2">
                                <span className="text-yellow-600 text-xs">
                                  {importIssues[collection.uid].filter((i) => i.severity === 'error').length} item(s) skipped
                                </span>
                                <button
                                  onClick={async () => {
                                    const text = importIssues[collection.uid]
                                      .map((i) => `[${i.severity.toUpperCase()}] ${i.path} — ${i.message}`)
                                      .join('\n');
                                    try {
                                      await navigator.clipboard.writeText(text);
                                      toast.success('Copied to clipboard', { duration: 2000 });
                                    } catch (err) {
                                      toast.error('Failed to copy to clipboard', { duration: 3000 });
                                    }
                                  }}
                                  className="text-yellow-600 text-xs hover:underline"
                                >
                                  Copy
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>

                  {selectedEnvironments.length > 0 && (
                    <div className="mb-6">
                      <div className="font-semibold mb-2">
                        Importing Environments ({selectedEnvironments.length})
                      </div>
                      <div className="max-h-[180px] overflow-y-scroll border border-slate-600 rounded-md py-2 scrollbar-visible">
                        {sortedEnvironments
                          .filter((env) => selectedEnvironments.includes(env.uid))
                          .map((env) => (
                            <div
                              key={env.uid}
                              className="flex items-center px-4 py-1.5 text-sm font-normal justify-between"
                            >
                              <div className="flex items-center flex-1">
                                <div className="flex items-center mr-2">
                                  {!environmentStatus[env.uid] || environmentStatus[env.uid] === STATUS.LOADING ? (
                                    <IconLoader2
                                      className="animate-spin text-blue-500"
                                      size={16}
                                      strokeWidth={1.5}
                                    />
                                  ) : environmentStatus[env.uid] === STATUS.SUCCESS ? (
                                    <div className="flex items-center text-green-500">
                                      <IconCheck size={16} strokeWidth={1.5} />
                                    </div>
                                  ) : environmentStatus[env.uid] === STATUS.ERROR ? (
                                    <div className="flex items-center">
                                      <IconX
                                        className="text-red-500"
                                        size={16}
                                        strokeWidth={1.5}
                                      />
                                    </div>
                                  ) : null}
                                </div>
                                <span>{renamedEnvironmentNames[env.uid] || env.name}</span>
                              </div>
                              {environmentStatus[env.uid] === STATUS.ERROR && (
                                <button
                                  onClick={() =>
                                    handleErrorClick(
                                      errorMessages[env.uid],
                                      env.uid
                                    )}
                                  className="text-red-500 text-sm hover:underline"
                                >
                                  See error
                                </button>
                              )}
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="w-full mb-6">
                    <SelectionList
                      dataTestId="selection-section-collections"
                      title="Collections"
                      searchPlaceholder="Search Collections"
                      items={sortedCollections}
                      selectedItems={selectedCollections}
                      onSelectAll={handleSelectAllCollections}
                      onItemToggle={handleCollectionToggle}
                      getItemId={(collection) => collection.uid}
                      renderItemTitle={(collection) => collection.name}
                      renderItemDescription={(collection) => collection._fileData?.file?.name}
                      visibleRows={5}
                      rowHeight={isMultipleImport ? 60 : 30}
                      rowGap={4}
                      emptyMessage="No collections found"
                      showSelectedCount={true}
                    />
                  </div>

                  {importType === 'bulk' && (
                    <>
                      <div className="w-full mb-6">
                        <SelectionList
                          dataTestId="selection-section-environments"
                          title="Environments"
                          searchPlaceholder="Search Environments"
                          items={sortedEnvironments}
                          selectedItems={selectedEnvironments}
                          onSelectAll={handleSelectAllEnvironments}
                          onItemToggle={handleEnvironmentToggle}
                          getItemId={(env) => env.uid}
                          renderItemTitle={(env) => env.name}
                          visibleRows={4}
                          rowHeight={30}
                          rowGap={4}
                          emptyMessage="No environments found"
                          showSelectedCount={true}
                        />
                      </div>

                      <div className="mb-6">
                        <div className="font-semibold mb-2">
                          Environment Assignment
                        </div>
                        <div className="flex gap-8 mt-2 ml-2">
                          <label className="flex items-center">
                            <input
                              type="checkbox"
                              checked={applyToGlobal}
                              onChange={(e) => setApplyToGlobal(e.target.checked)}
                              className="mr-2"
                            />
                            <span className="ml-2">
                              Global Environment
                              <InfoTip
                                content="Environments will be imported and stored as global, accessible across collections."
                                infotipId="apply-to-global-infotip"
                              />
                            </span>
                          </label>
                          <label className="flex items-center">
                            <input
                              type="checkbox"
                              checked={applyToCollection}
                              onChange={(e) =>
                                setApplyToCollection(e.target.checked)}
                              className="mr-2"
                            />
                            <span className="ml-2">
                              Duplicate Across Collections
                              <InfoTip
                                content="Each imported collection will receive its own copy of the environments."
                                infotipId="apply-to-each-infotip"
                              />
                            </span>
                          </label>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex items-start flex-col relative">
                    <div className="font-semibold mb-2">Location</div>
                    <input
                      id="collection-location"
                      data-testid="bulk-import-collection-location-input"
                      type="text"
                      placeholder="Select a location to save the collection"
                      name="collectionLocation"
                      className="block textbox w-full cursor-pointer"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck="false"
                      value={formik.values.collectionLocation || ''}
                      onClick={browse}
                      onChange={(e) => {
                        formik.setFieldValue('collectionLocation', e.target.value);
                      }}
                    />
                    {formik.touched.collectionLocation && formik.errors.collectionLocation ? (
                      <div className="text-red-500 mt-1">
                        {formik.errors.collectionLocation}
                      </div>
                    ) : null}
                    <div className="mt-1">
                      <span className="text-link cursor-pointer hover:underline" onClick={browse}>
                        Browse
                      </span>
                    </div>
                  </div>

                  {showFileFormat && (
                    <div className="mt-4">
                      <label htmlFor="format" className="flex items-center font-semibold">
                        File Format
                        <Help width="300">
                          <p>Choose the file format for storing requests in this collection.</p>
                          <p className="mt-2">
                            <strong>OpenCollection (YAML):</strong> Industry-standard YAML format (.yml files)
                          </p>
                          <p className="mt-1">
                            <strong>BRU:</strong> Bruno's native file format (.bru files)
                          </p>
                        </Help>
                      </label>
                      <select
                        id="format"
                        name="format"
                        data-testid="bulk-import-collection-format-selector"
                        className="block textbox mt-2 w-full"
                        value={collectionFormat}
                        onChange={(e) => setCollectionFormat(e.target.value)}
                      >
                        <option value="yml">OpenCollection (YAML)</option>
                        <option value="bru">BRU Format (.bru)</option>
                      </select>
                    </div>
                  )}

                  {showOpenApiOptions && (
                    <ImportAdvancedSection title="OpenAPI Import configuration">
                      <FolderArrangementOption
                        value={groupingType}
                        onChange={changeOpenApiSetting('groupingType')}
                        disabled={!hasSelectedOpenApiSpec}
                      />
                      <div>
                        <CheckForSpecUpdatesOption
                          checked={enableCheckForSpecUpdates}
                          onChange={setEnableCheckForSpecUpdates}
                          disabled={!hasSyncableSpec}
                          showSwagger2Note={showSwagger2SyncReason}
                          testId="bulk-import-check-for-spec-updates"
                          descriptionTestId="bulk-import-check-for-spec-updates-description"
                        />
                        <div role="status">
                          {enableCheckForSpecUpdates && hasSelectedSwagger2Spec && (
                            <p className="swagger2-sync-note mt-2" data-testid="bulk-import-swagger2-sync-note">
                              Swagger 2.0 specs are not supported in OpenAPI sync.
                            </p>
                          )}
                        </div>
                      </div>
                      <RequestNameSourceOption
                        value={requestNameSource}
                        onChange={changeOpenApiSetting('requestNameSource')}
                        disabled={!hasSelectedOpenApiSpec}
                      />
                      <AuthPlacementOption
                        value={authPlacement}
                        onChange={changeOpenApiSetting('authPlacement')}
                        disabled={!hasSelectedOpenApiSpec}
                      />
                    </ImportAdvancedSection>
                  )}
                </>
              )}
            </div>
          </form>
        </Modal>

        {showErrorModal && (
          <ErrorModal
            error={selectedError?.message}
            onClose={() => setShowErrorModal(false)}
          />
        )}
      </StyledWrapper>
    </Portal>
  );
};

export default BulkImportCollectionLocation;
