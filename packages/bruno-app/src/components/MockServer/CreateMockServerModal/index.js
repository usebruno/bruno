import React, { useEffect, useRef, useMemo, useState } from 'react';
import { useDispatch, useSelector, useStore, shallowEqual } from 'react-redux';
import { useFormik } from 'formik';
import * as Yup from 'yup';
import toast from 'react-hot-toast';
import { IconCaretDown, IconTrash } from '@tabler/icons';
import Portal from 'components/Portal';
import Modal from 'components/Modal';
import Button from 'ui/Button';
import {
  areItemsLoading,
  getWorkspaceCollections,
  getGlobalEnvironmentVariables,
  getInitialExampleName
} from 'utils/collections';
import useWorkspaceApiSpecs from 'hooks/useWorkspaceApiSpecs';
import { findApiSpecByPathname, getSpecLabel } from 'utils/api-specs';
import {
  clearScriptVariableBaselines,
  mountCollection,
  saveRequest,
  persistActiveEnvironment,
  collectionVariablesUpdateEvent
} from 'providers/ReduxStore/slices/collections/actions';
import {
  generateMockResponsesFromSpec,
  loadMockResponses,
  loadMockResponsesFromSpec,
  syncMockResponsesFromExamples
} from 'providers/ReduxStore/slices/mock-server/index';
import {
  collectCollectionExamples,
  resolveMockResponseLocation,
  syncMockResponsesFromExamples as mergeMockResponsesFromExamples
} from 'utils/mock-server/mock-responses';
import {
  DEFAULT_MOCK_SERVER_PORT,
  createMockServerInstance,
  getMockServerInstances,
  checkMockServerPortAvailable,
  getMockServerPortError,
  getMockServerPortRangeError,
  getMockServerNameError,
  openMockServerDashboard,
  saveMockServerInstance,
  suggestAvailableMockServerPort,
  updateMockServerTabName,
  toMockServerDelayInputValue,
  blockMockServerDelayKeys
} from 'utils/mock-server/mock-server-instances';
import SpecSourceField from './SpecSourceField';
import { resolveEnvironmentInheritance } from '@usebruno/common/utils';
import {
  addResponseExample,
  scriptEnvironmentUpdateEvent
} from 'providers/ReduxStore/slices/collections';
import { globalEnvironmentsUpdateEvent } from 'providers/ReduxStore/slices/global-environments';
import { cancelNetworkRequest, sendNetworkRequest } from 'utils/network/index';
import { createResponseExample } from 'utils/responseExample';
import { uuid } from 'utils/common';
import statusCodePhraseMap from 'components/ResponsePane/StatusCode/get-status-code-phrase';

// A selected spec that is not loaded stays listed by filename: a just-browsed file before
// its watcher event arrives, or a linked spec that is no longer in this workspace.
const buildSpecSelectOptions = (workspaceSpecs, selectedSpecPath) => {
  const options = workspaceSpecs.map((spec) => ({
    name: getSpecLabel(spec),
    pathname: spec.pathname
  }));

  if (
    selectedSpecPath
    && !findApiSpecByPathname(workspaceSpecs, selectedSpecPath)
  ) {
    options.push({
      name: selectedSpecPath.split(/[\\/]/).pop(),
      pathname: selectedSpecPath
    });
  }

  return options.sort((a, b) => a.name.localeCompare(b.name));
};

// Selects the loaded spec's own pathname, so a stored path that differs only in
// normalization or case (Windows) still matches its option.
const resolveSpecPath = (specPath, workspaceSpecs) =>
  findApiSpecByPathname(workspaceSpecs, specPath)?.pathname || specPath || '';

const buildCollectionSelectOptions = (
  workspaceCollections,
  collections,
  editingInstance = null
) => {
  const optionsByUid = new Map(
    workspaceCollections.map((collection) => [collection.uid, collection])
  );

  const selectedCollectionUid = editingInstance?.collectionUid;
  if (selectedCollectionUid && !optionsByUid.has(selectedCollectionUid)) {
    const loadedCollection = collections.find(
      (collection) => collection.uid === selectedCollectionUid
    );
    if (loadedCollection) {
      optionsByUid.set(selectedCollectionUid, loadedCollection);
    }
  }

  return Array.from(optionsByUid.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
};

const collectEligibleRequests = (items = []) =>
  items.flatMap((item) => {
    if (Array.isArray(item.items)) {
      return collectEligibleRequests(item.items);
    }

    const examples = item.draft?.examples ?? item.examples ?? [];

    return item.type === 'http-request' && examples.length === 0 ? [item] : [];
  });

const appendExampleToCollection = (collection, itemUid, example) => ({
  ...collection,
  items: (collection.items || []).map((item) => {
    if (item.uid === itemUid) {
      const request = item.draft?.request || item.request || {};
      const requestBody = { ...(request.body || {}) };

      if (!requestBody.mode) {
        requestBody.mode = 'none';
      }

      const normalizedExample = {
        uid: example.uid || uuid(),
        itemUid: item.uid,
        name: example.name,
        description: example.description,
        type: item.draft?.type || item.type,
        request: {
          url: request.url,
          method: request.method,
          headers: request.headers,
          params: request.params,
          body: requestBody
        },
        response: {
          status: example.status ? Number(example.status) : null,
          statusText: String(
            example.statusText
            ?? (example.status
              ? statusCodePhraseMap[Number(example.status)] ?? ''
              : '')
          ),
          headers: (example.headers || []).map((header) => ({
            uid: uuid(),
            name: String(header.name),
            value: String(header.value),
            description: String(header.description || ''),
            enabled: header.enabled
          })),
          body: example.body
        }
      };

      const existingExamples = item.draft?.examples ?? item.examples ?? [];

      return {
        ...item,
        examples: [...existingExamples, normalizedExample]
      };
    }

    if (Array.isArray(item.items)) {
      return {
        ...item,
        items: appendExampleToCollection(
          { items: item.items },
          itemUid,
          example
        ).items
      };
    }

    return item;
  })
});

const SourceRadio = ({
  value,
  label,
  checked,
  disabled,
  onChange,
  onBlur,
  dataTestId
}) => (
  <div className="flex items-center gap-2">
    <input
      id={dataTestId}
      type="radio"
      name="sourceType"
      value={value}
      checked={checked}
      onChange={onChange}
      onBlur={onBlur}
      disabled={disabled}
      data-testid={dataTestId}
    />
    <label htmlFor={dataTestId} className="cursor-pointer select-none">
      {label}
    </label>
  </div>
);

const syncResponsesForNewInstance = async ({
  dispatch,
  instance,
  workspaces,
  activeWorkspace,
  collection,
  specPath
}) => {
  const location = resolveMockResponseLocation(
    instance,
    workspaces,
    activeWorkspace
  );

  if (instance.sourceType === 'collection') {
    const exampleEntries = collectCollectionExamples(collection);
    if (!exampleEntries.length) {
      return;
    }

    const responses = mergeMockResponsesFromExamples([], exampleEntries);
    await dispatch(
      syncMockResponsesFromExamples({
        ...location,
        responses
      })
    ).unwrap();
  } else if (instance.sourceType === 'spec' && specPath) {
    await dispatch(
      generateMockResponsesFromSpec({
        ...location,
        specPath,
        generateFromSchema: true
      })
    ).unwrap();
  } else {
    return;
  }

  // Reload from disk so the dashboard renders the just-persisted routes even if it
  // subscribed after the fulfilled action fired.
  await dispatch(loadMockResponses(location));
};

const CreateMockServerModal = ({
  onClose,
  onDelete,
  editingInstance = null,
  defaultCollectionUid = null,
  defaultSourceType = 'collection',
  defaultApiSpecUid = null
}) => {
  const dispatch = useDispatch();
  const store = useStore();
  const inputRef = useRef();
  const [showAdvancedPort, setShowAdvancedPort] = useState(
    Boolean(editingInstance)
  );
  // Kept in state so enableReinitialize cannot wipe a suggested free port back to 4000
  // when collections/specs finish loading after the modal opens.
  const [suggestedPort, setSuggestedPort] = useState(
    editingInstance?.port || DEFAULT_MOCK_SERVER_PORT
  );
  const collections = useSelector((state) => state.collections.collections);
  const { globalEnvironments, activeGlobalEnvironmentUid } = useSelector(
    (state) => state.globalEnvironments || {}
  );
  const [generateExamplesOnCreate, setGenerateExamplesOnCreate]
    = useState(false);
  const [selectedRequestUids, setSelectedRequestUids] = useState([]);
  const [selectedEnvironmentUid, setSelectedEnvironmentUid] = useState(null);
  const { workspaces, activeWorkspaceUid } = useSelector((state) => ({
    workspaces: state.workspaces.workspaces,
    activeWorkspaceUid: state.workspaces.activeWorkspaceUid
  }));

  const activeWorkspace = workspaces.find(
    (workspace) => workspace.uid === activeWorkspaceUid
  );
  const isEditing = Boolean(editingInstance);

  const workspaceCollections = useMemo(
    () => getWorkspaceCollections({ collections, workspaces, activeWorkspace }),
    [activeWorkspace, collections, workspaces]
  );

  const workspaceApiSpecs = useWorkspaceApiSpecs();

  const collectionSelectOptions = useMemo(
    () =>
      buildCollectionSelectOptions(
        workspaceCollections,
        collections,
        editingInstance
      ),
    [workspaceCollections, collections, editingInstance]
  );

  const defaultCollection = defaultCollectionUid
    ? workspaceCollections.find(
      (collection) => collection.uid === defaultCollectionUid
    ) || null
    : null;

  const existingInstances = useSelector((state) =>
    getMockServerInstances(state, activeWorkspaceUid)
  );

  const configuredInstances = useSelector(
    (state) => getMockServerInstances(state),
    shallowEqual
  );
  const hasCollectionOptions = collectionSelectOptions.length > 0;
  const hasSpecOptions = workspaceApiSpecs.length > 0;
  const defaultSpecPath
    = workspaceApiSpecs.find((spec) => spec.uid === defaultApiSpecUid)
      ?.pathname || '';
  const initialCollectionUid
    = editingInstance?.collectionUid || defaultCollection?.uid || '';
  const initialSpecPath = editingInstance
    ? resolveSpecPath(editingInstance.specPath, workspaceApiSpecs)
    : defaultSpecPath;

  const initialSourceType = (() => {
    if (editingInstance) {
      return editingInstance.sourceType || 'manual';
    }
    // defaultCollection instead of defaultCollectionUid: a uid the workspace can't
    // resolve would leave the form on Collection with an empty uid and refuse submit.
    if (defaultCollection) {
      return 'collection';
    }
    if (defaultSourceType === 'spec') {
      return 'spec';
    }
    if (hasCollectionOptions) {
      return 'collection';
    }
    if (hasSpecOptions) {
      return 'spec';
    }
    return 'manual';
  })();

  const requiresPortField = showAdvancedPort || isEditing;

  const validationSchema = useMemo(
    () =>
      Yup.object({
        name: Yup.string()
          .trim()
          .min(1, 'Must be at least 1 character')
          .max(255, 'Must be 255 characters or less')
          .test('is-valid-name', function (value) {
            const error = getMockServerNameError(value);
            return error ? this.createError({ message: error }) : true;
          })
          .required('Name is required')
          .test(
            'duplicate-name',
            'A mock server with this name already exists',
            (value) => {
              const normalized = value?.trim().toLowerCase();
              return !existingInstances.some(
                (instance) =>
                  instance.name.trim().toLowerCase() === normalized
                  && instance.uid !== editingInstance?.uid
              );
            }
          ),
        sourceType: Yup.string().oneOf(['collection', 'spec', 'manual']),
        collectionUid: Yup.string().when('sourceType', {
          is: 'collection',
          then: (schema) => schema.required('Collection is required'),
          otherwise: (schema) => schema.notRequired()
        }),
        specPath: Yup.string().when('sourceType', {
          is: 'spec',
          then: (schema) =>
            schema.required('Select an API spec or browse for one'),
          otherwise: (schema) => schema.notRequired()
        }),
        port: Yup.mixed().test('port-range', function (value) {
          if (!requiresPortField) {
            return true;
          }

          const error = getMockServerPortRangeError(value);
          return error ? this.createError({ message: error }) : true;
        }),
        globalDelay: Yup.number().min(0, 'Delay cannot be negative'),
        syncOnCreate: Yup.boolean()
      }),
    [requiresPortField, existingInstances, editingInstance?.uid]
  );

  const formik = useFormik({
    // No enableReinitialize: workspace data streams in async and reinit would rewrite
    // user edits (name, sourceType, syncOnCreate) mid-typing. Post-mount defaults
    // (e.g. suggested port) are set explicitly via setFieldValue.
    // validateOnBlur/Change off so errors surface at Create-click, not while typing.
    validateOnBlur: false,
    validateOnChange: false,
    initialValues: {
      name: editingInstance?.name || '',
      sourceType: initialSourceType,
      collectionUid: initialCollectionUid,
      specPath: initialSpecPath,
      port: editingInstance?.port || suggestedPort,
      globalDelay: editingInstance?.globalDelay || 0,
      syncOnCreate: !editingInstance
    },
    validationSchema,
    onSubmit: async (values, { setFieldError, setFieldTouched }) => {
      if (!activeWorkspaceUid) {
        toast.error('No active workspace found');
        return;
      }

      let resolvedPort = Number(values.port);
      const portUnchanged
        = isEditing && Number(editingInstance.port) === resolvedPort;

      // Advanced closed: pick a free port at create time (matches the helper copy).
      // Advanced open / edit: validate unless this mock is keeping its current port
      // (a running instance would otherwise look like a system conflict).
      if (!isEditing && !showAdvancedPort) {
        resolvedPort = await suggestAvailableMockServerPort(
          configuredInstances,
          {
            excludeUid: editingInstance?.uid
          }
        );
      } else if (!portUnchanged) {
        try {
          const portCheck = await checkMockServerPortAvailable(
            resolvedPort,
            configuredInstances,
            {
              excludeUid: editingInstance?.uid
            }
          );
          const availabilityError = getMockServerPortError(
            portCheck,
            resolvedPort
          );
          if (availabilityError) {
            setFieldError('port', availabilityError);
            return;
          }
        } catch (err) {
          setFieldError('port', err.message || 'Failed to validate port');
          return;
        }
      }

      const resolvedSourceType = values.sourceType;
      const selectedCollection
        = resolvedSourceType === 'collection'
          ? collections.find(
            (collection) => collection.uid === values.collectionUid
          ) || null
          : null;

      if (resolvedSourceType === 'collection' && !selectedCollection) {
        setFieldTouched('collectionUid', true, false);
        setFieldError('collectionUid', 'Selected collection is not available');
        return;
      }

      const specPath
        = resolvedSourceType === 'spec'
          ? resolveSpecPath(values.specPath, workspaceApiSpecs)
          : null;
      const collectionPathname = selectedCollection?.pathname || null;

      const instance = editingInstance
        ? {
            uid: editingInstance.uid,
            workspaceUid: editingInstance.workspaceUid,
            name: values.name.trim(),
            sourceType: resolvedSourceType,
            collectionUid:
              resolvedSourceType === 'collection' ? values.collectionUid : null,
            collectionPathname,
            specPath: resolvedSourceType === 'spec' ? specPath : null,
            port: resolvedPort,
            globalDelay: Number(values.globalDelay) || 0
          }
        : createMockServerInstance({
            name: values.name,
            sourceType: resolvedSourceType,
            collectionUid: values.collectionUid,
            collectionPathname,
            specPath,
            port: resolvedPort,
            globalDelay: values.globalDelay,
            workspaceUid: activeWorkspaceUid
          });

      if (resolvedSourceType === 'spec') {
        try {
          await dispatch(
            loadMockResponsesFromSpec({
              ...resolveMockResponseLocation(
                instance,
                workspaces,
                activeWorkspace
              ),
              specPath,
              generateFromSchema: false
            })
          ).unwrap();
        } catch (err) {
          setFieldTouched('specPath', true, false);
          setFieldError(
            'specPath',
            err.message || 'The selected API spec is not valid'
          );
          return;
        }
      }

      try {
        const savedInstance = await dispatch(saveMockServerInstance(instance));

        let generatedCount = 0;
        const generationErrors = [];
        let generationError = null;
        let collectionForSync = selectedCollection;

        if (!isEditing && generateExamplesOnCreate && selectedCollection) {
          const requestsToRun = collectEligibleRequests(
            selectedCollection.items || []
          ).filter((requestItem) =>
            selectedRequestUids.includes(requestItem.uid)
          );

          if (requestsToRun.length) {
            try {
              const environments = selectedCollection.environments || [];
              const environmentUid
                = selectedEnvironmentUid === null
                  ? selectedCollection.activeEnvironmentUid || ''
                  : selectedEnvironmentUid;
              const targetEnvironment
                = environments.find(
                  (environment) => environment.uid === environmentUid
                ) || null;

              let environment = resolveEnvironmentInheritance({
                environments,
                targetEnvironment
              });

              let collectionForRequest = {
                ...selectedCollection,
                globalEnvironmentVariables: getGlobalEnvironmentVariables({
                  globalEnvironments,
                  activeGlobalEnvironmentUid
                })
              };

              let runtimeVariables = selectedCollection.runtimeVariables;

              for (const requestItem of requestsToRun) {
                const requestLabel
                  = getInitialExampleName(requestItem)
                    || requestItem.pathname
                    || requestItem.uid;
                const recordFailure = (reason) => {
                  generationErrors.push(`${requestLabel}: ${reason}`);
                };

                try {
                  dispatch(clearScriptVariableBaselines(selectedCollection.uid));
                  const response = await sendNetworkRequest(
                    requestItem,
                    collectionForRequest,
                    environment,
                    runtimeVariables,
                    activeWorkspaceUid,
                    environmentUid
                  );

                  const updates = response?.scriptVariableUpdates;

                  if (updates?.envVariables) {
                    dispatch(scriptEnvironmentUpdateEvent({
                      envVariables: updates.envVariables,
                      collectionUid: selectedCollection.uid,
                      environmentUid
                    }));

                    if (environmentUid) {
                      dispatch(persistActiveEnvironment(selectedCollection.uid, environmentUid));
                    }
                  }

                  if (updates?.globalEnvironmentVariables) {
                    dispatch(globalEnvironmentsUpdateEvent({
                      globalEnvironmentVariables: updates.globalEnvironmentVariables
                    }));
                  }

                  if (updates?.collectionVariables) {
                    dispatch(collectionVariablesUpdateEvent({
                      collectionVariables: updates.collectionVariables,
                      collectionUid: selectedCollection.uid
                    }));
                  }

                  runtimeVariables = response?.runtimeVariables ?? runtimeVariables;

                  // Refresh script-updated variables before running the next request.
                  const latestState = store.getState();
                  const latestCollection
                    = latestState.collections.collections.find(
                      (collection) => collection.uid === selectedCollection.uid
                    ) || selectedCollection;
                  const latestGlobalEnvironments
                    = latestState.globalEnvironments?.globalEnvironments || [];
                  const latestActiveGlobalEnvironmentUid
                    = latestState.globalEnvironments?.activeGlobalEnvironmentUid;

                  const latestTargetEnvironment
                    = latestCollection.environments?.find(
                      (environment) => environment.uid === environmentUid
                    ) || null;

                  environment = resolveEnvironmentInheritance({
                    environments: latestCollection.environments || [],
                    targetEnvironment: latestTargetEnvironment
                  });

                  collectionForRequest = {
                    ...latestCollection,
                    globalEnvironmentVariables: getGlobalEnvironmentVariables({
                      globalEnvironments: latestGlobalEnvironments,
                      activeGlobalEnvironmentUid: latestActiveGlobalEnvironmentUid
                    })
                  };

                  if (!response || response.error || response.isError) {
                    recordFailure(
                      response?.error?.message
                      || response?.error
                      || 'Request failed'
                    );
                    continue;
                  }

                  const status = Number(response.status);
                  if (
                    !Number.isFinite(status)
                    || status < 200
                    || status >= 300
                  ) {
                    recordFailure(
                      `Request returned HTTP ${response.status || 'an invalid status'}`
                    );
                    continue;
                  }

                  if (response.stream) {
                    if (response.cancelTokenUid) {
                      try {
                        await cancelNetworkRequest(response.cancelTokenUid);
                      } catch (error) {
                        console.warn('Could not cancel streaming request:', error);
                      }
                    }

                    recordFailure('Streaming responses cannot be saved as examples');
                    continue;
                  }

                  if (Number(response.size) >= 5 * 1024 * 1024) {
                    recordFailure('Response exceeds the 5 MB limit');
                    continue;
                  }

                  const example = createResponseExample(
                    response,
                    getInitialExampleName(requestItem),
                    'Automatically generated from a selected request'
                  );

                  dispatch(
                    addResponseExample({
                      itemUid: requestItem.uid,
                      collectionUid: selectedCollection.uid,
                      example
                    })
                  );

                  collectionForSync = appendExampleToCollection(
                    collectionForSync,
                    requestItem.uid,
                    example
                  );

                  await dispatch(
                    saveRequest(requestItem.uid, selectedCollection.uid, true)
                  );
                  generatedCount += 1;
                } catch (error) {
                  recordFailure(error?.message || 'Request failed');
                }
              }
              if (generationErrors.length) {
                generationError = new Error(generationErrors.join('; '));
              }
            } catch (error) {
              generationError = error;
            }
          }
        }

        const shouldSyncOnCreate
          = !isEditing && values.syncOnCreate && resolvedSourceType !== 'manual';
        let syncError = null;

        if (shouldSyncOnCreate) {
          try {
            await syncResponsesForNewInstance({
              dispatch,
              instance: savedInstance,
              workspaces,
              activeWorkspace,
              collection: collectionForSync,
              specPath
            });
          } catch (err) {
            syncError = err;
          }
        }

        if (isEditing) {
          dispatch(updateMockServerTabName(savedInstance));
        } else {
          dispatch(openMockServerDashboard(savedInstance));
        }

        if (syncError) {
          toast.error(
            syncError.message
            || 'Mock server created, but syncing responses failed'
          );
        } else if (generationError) {
          toast.error(
            `Mock server created, but some examples could not be generated: ${
              generationError.message || 'Request failed'
            }`
          );
        } else if (generatedCount > 0) {
          toast.success(
            `Mock server created and ${generatedCount} example(s) generated`
          );
        } else {
          toast.success(
            isEditing ? 'Mock server settings saved' : 'Mock server created'
          );
        }
        onClose();
      } catch {
        toast.error('Failed to save mock server');
      }
    }
  });

  const { setFieldValue } = formik;

  const linkedCollection
    = formik.values.sourceType === 'collection' && formik.values.collectionUid
      ? collections.find(
        (collection) => collection.uid === formik.values.collectionUid
      ) || null
      : null;

  const availableRequests = useMemo(
    () => collectEligibleRequests(linkedCollection?.items || []),
    [linkedCollection?.items]
  );

  // A failed mount flips the collection back to 'unmounted', which would reopen
  // the mount effect below. Track attempts per uid so a persistent failure can't
  // spin forever, and so isLinkedCollectionLoading can tell "yet to attempt" from
  // "attempted and failed".
  const attemptedMountUidsRef = useRef(new Set());

  const isLinkedCollectionLoading
    = Boolean(linkedCollection)
      && (linkedCollection.mountStatus === 'mounting'
        || areItemsLoading(linkedCollection)
        || (linkedCollection.mountStatus !== 'mounted'
          && !attemptedMountUidsRef.current.has(linkedCollection.uid)));

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  useEffect(() => {
    if (!linkedCollection) return;
    if (
      linkedCollection.mountStatus === 'mounted'
      || linkedCollection.mountStatus === 'mounting'
    )
      return;
    if (attemptedMountUidsRef.current.has(linkedCollection.uid)) return;

    attemptedMountUidsRef.current.add(linkedCollection.uid);
    dispatch(
      mountCollection({
        collectionUid: linkedCollection.uid,
        collectionPathname: linkedCollection.pathname,
        brunoConfig: linkedCollection.brunoConfig
      })
    ).catch(() => {});
  }, [dispatch, linkedCollection]);

  const initializedRequestSelectionUidRef = useRef(null);

  useEffect(() => {
    if (!linkedCollection) {
      initializedRequestSelectionUidRef.current = null;
      setSelectedRequestUids([]);
      setSelectedEnvironmentUid(null);
      return;
    }

    if (isLinkedCollectionLoading) return;
    if (initializedRequestSelectionUidRef.current === linkedCollection.uid)
      return;

    setSelectedRequestUids(
      availableRequests
        .filter((item) => {
          const request = item.draft?.request || item.request || {};
          return String(request.method || '').toUpperCase() === 'GET';
        })
        .map((item) => item.uid)
    );
    setSelectedEnvironmentUid(null);
    initializedRequestSelectionUidRef.current = linkedCollection.uid;
  }, [linkedCollection, isLinkedCollectionLoading, availableRequests]);

  useEffect(() => {
    if (isEditing) {
      return;
    }

    let cancelled = false;

    suggestAvailableMockServerPort(configuredInstances, {
      excludeUid: editingInstance?.uid
    })
      .then((port) => {
        if (!cancelled) {
          setSuggestedPort(port);
          setFieldValue('port', port);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isEditing, configuredInstances, editingInstance?.uid, setFieldValue]);

  const handleConfirm = async () => {
    const errors = await formik.validateForm();
    if (Object.keys(errors).length > 0) {
      formik.setTouched(
        Object.keys(errors).reduce(
          (touched, key) => ({
            ...touched,
            [key]: true
          }),
          formik.touched
        )
      );
      return;
    }

    formik.handleSubmit();
  };

  const handleCancel = () => {
    formik.resetForm({ values: formik.values });
    onClose();
  };

  const handleDelete = () => {
    if (editingInstance && onDelete) {
      onDelete(editingInstance);
    }
  };

  return (
    <Portal>
      <Modal
        size="md"
        title={isEditing ? 'Mock Server Settings' : 'Create Mock Server'}
        confirmText={isEditing ? 'Save' : 'Create'}
        confirmDisabled={isLinkedCollectionLoading}
        handleConfirm={handleConfirm}
        handleCancel={handleCancel}
        footerLeft={
          isEditing && onDelete ? (
            <Button
              type="button"
              color="danger"
              variant="outline"
              icon={<IconTrash size={15} stroke={1.5} />}
              onClick={handleDelete}
              data-testid="mock-server-delete-btn"
            >
              Delete
            </Button>
          ) : null
        }
      >
        <form
          className="bruno-form w-[500px] max-w-full"
          onSubmit={(e) => e.preventDefault()}
        >
          <div>
            <label htmlFor="mock-server-name" className="block font-medium">
              Name
            </label>
            <input
              id="mock-server-name"
              type="text"
              name="name"
              ref={inputRef}
              className="block textbox w-full mt-2"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck="false"
              value={formik.values.name}
              onChange={(event) => {
                formik.setFieldValue(
                  'name',
                  event.target.value,
                  Boolean(formik.errors.name)
                );
              }}
              data-testid="mock-server-name-input"
            />
            {formik.touched.name && formik.errors.name ? (
              <div className="text-red-500 mt-1">{formik.errors.name}</div>
            ) : null}
          </div>

          <div className="mt-4">
            <label className="block font-medium mb-2">Source</label>
            <div className="flex items-center gap-4 flex-wrap">
              <SourceRadio
                value="collection"
                label="Collection"
                checked={formik.values.sourceType === 'collection'}
                disabled={!hasCollectionOptions}
                onChange={formik.handleChange}
                dataTestId="mock-server-source-collection"
                onBlur={formik.handleBlur}
              />
              <SourceRadio
                value="spec"
                label="API Spec"
                checked={formik.values.sourceType === 'spec'}
                onChange={formik.handleChange}
                dataTestId="mock-server-source-spec"
                onBlur={formik.handleBlur}
              />
              <SourceRadio
                value="manual"
                label="Standalone"
                checked={formik.values.sourceType === 'manual'}
                onChange={formik.handleChange}
                dataTestId="mock-server-source-manual"
                onBlur={formik.handleBlur}
              />
            </div>
          </div>

          {formik.values.sourceType === 'collection' ? (
            <div className="mt-4">
              <label
                htmlFor="mock-server-collection"
                className="block font-medium"
              >
                Collection
              </label>
              {hasCollectionOptions ? (
                <select
                  id="mock-server-collection"
                  name="collectionUid"
                  className="textbox w-full mt-2"
                  value={formik.values.collectionUid}
                  onChange={(event) => {
                    formik.setFieldValue(
                      'collectionUid',
                      event.target.value,
                      Boolean(formik.errors.collectionUid)
                    );
                    setSelectedRequestUids([]);
                    setSelectedEnvironmentUid(null);
                    initializedRequestSelectionUidRef.current = null;
                  }}
                  data-testid="mock-server-collection-select"
                >
                  <option value="">Select a collection</option>
                  {collectionSelectOptions.map((collection) => (
                    <option key={collection.uid} value={collection.uid}>
                      {collection.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-xs mt-2 opacity-70">
                  Open a collection in this workspace to link it here.
                </div>
              )}
              {formik.touched.collectionUid && formik.errors.collectionUid ? (
                <div className="text-red-500 mt-1">
                  {formik.errors.collectionUid}
                </div>
              ) : null}
              {isLinkedCollectionLoading ? (
                <div
                  className="text-xs mt-2 opacity-70"
                  data-testid="mock-server-collection-loading"
                >
                  Loading collection…
                </div>
              ) : null}
            </div>
          ) : null}

          {!isEditing
            && formik.values.sourceType === 'collection'
            && linkedCollection ? (
                <div className="mt-4 rounded border p-3">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={generateExamplesOnCreate}
                      onChange={(event) =>
                        setGenerateExamplesOnCreate(event.target.checked)}
                    />
                    <span className="font-medium">
                      Generate examples from selected requests
                    </span>
                  </label>

                  {generateExamplesOnCreate ? (
                    <div className="mt-3">
                      <label
                        className="block text-sm font-medium"
                        htmlFor="mock-server-example-environment"
                      >
                        Environment
                      </label>
                      <select
                        id="mock-server-example-environment"
                        className="textbox w-full mt-1"
                        value={
                          selectedEnvironmentUid === null
                            ? linkedCollection.activeEnvironmentUid || ''
                            : selectedEnvironmentUid
                        }
                        onChange={(event) =>
                          setSelectedEnvironmentUid(event.target.value)}
                      >
                        <option value="">No environment</option>
                        {(linkedCollection.environments || []).map(
                          (environment) => (
                            <option key={environment.uid} value={environment.uid}>
                              {environment.name}
                            </option>
                          )
                        )}
                      </select>

                      <div className="mt-3 text-sm font-medium">
                        Choose requests
                      </div>
                      {availableRequests.length ? (
                        availableRequests.map((requestItem) => (
                          <label
                            key={requestItem.uid}
                            className="mt-2 flex items-center gap-2 text-sm"
                          >
                            <input
                              type="checkbox"
                              checked={selectedRequestUids.includes(
                                requestItem.uid
                              )}
                              onChange={(event) => {
                                setSelectedRequestUids((current) =>
                                  event.target.checked
                                    ? [...current, requestItem.uid]
                                    : current.filter(
                                        (uid) => uid !== requestItem.uid
                                      )
                                );
                              }}
                            />
                            <span>{requestItem.name || requestItem.uid}</span>
                          </label>
                        ))
                      ) : (
                        <div className="mt-2 text-xs opacity-70">
                          No eligible HTTP requests without existing examples found
                          in this collection.
                        </div>
                      )}

                      {availableRequests.some((requestItem) => {
                        const request
                          = requestItem.draft?.request || requestItem.request || {};
                        return (
                          selectedRequestUids.includes(requestItem.uid)
                          && String(request.method || '').toUpperCase() !== 'GET'
                        );
                      }) ? (
                            <p className="mt-2 text-xs text-amber-700">
                              A selected non-GET request may modify data or trigger
                              other side effects.
                            </p>
                          ) : null}

                      <p className="mt-3 text-xs opacity-70">
                        Only selected requests will run. Non-GET requests may modify
                        data or trigger other side effects. Choose trusted requests.
                        Requests requiring interactive prompt variables may fail.
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

          {formik.values.sourceType === 'spec' ? (
            <SpecSourceField
              value={resolveSpecPath(formik.values.specPath, workspaceApiSpecs)}
              options={buildSpecSelectOptions(
                workspaceApiSpecs,
                formik.values.specPath
              )}
              error={formik.touched.specPath ? formik.errors.specPath : null}
              onChange={(specPath) => {
                formik.setFieldValue(
                  'specPath',
                  specPath,
                  Boolean(formik.errors.specPath)
                );
              }}
            />
          ) : null}

          {formik.values.sourceType === 'manual' ? (
            <div className="mt-4 text-xs opacity-70">
              A standalone mock server has no source. Add responses manually
              from the dashboard.
            </div>
          ) : null}

          {!isEditing && formik.values.sourceType !== 'manual' ? (
            <div className="mt-4">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="cursor-pointer"
                  checked={formik.values.syncOnCreate}
                  onChange={(event) =>
                    formik.setFieldValue('syncOnCreate', event.target.checked)}
                  data-testid="mock-server-sync-on-create-checkbox"
                />
                <span className="font-medium">
                  {formik.values.sourceType === 'spec'
                    ? 'Sync mock responses with API spec'
                    : 'Sync mock responses with collection examples'}
                </span>
              </label>
            </div>
          ) : null}

          <div className="mt-4">
            <button
              type="button"
              className="flex items-center text-link"
              onClick={() => setShowAdvancedPort((value) => !value)}
              data-testid="mock-server-advanced-settings-toggle"
            >
              Advanced settings
              <IconCaretDown
                className={`ml-1 ${showAdvancedPort ? 'rotate-180' : ''}`}
                size={14}
                strokeWidth={2}
              />
            </button>
            {showAdvancedPort ? (
              <>
                <div className="mt-4">
                  <label
                    htmlFor="mock-server-port"
                    className="block font-medium"
                  >
                    Port
                  </label>
                  <input
                    id="mock-server-port"
                    type="number"
                    name="port"
                    className="block textbox w-full mt-2"
                    min={1}
                    max={65535}
                    value={formik.values.port || ''}
                    onChange={(event) => {
                      formik.setFieldValue(
                        'port',
                        event.target.value ? Number(event.target.value) : ''
                      );
                      if (formik.errors.port) {
                        formik.setFieldError('port', undefined);
                      }
                    }}
                    onBlur={async (event) => {
                      formik.handleBlur(event);
                      const rangeError = getMockServerPortRangeError(
                        event.target.value
                      );
                      if (rangeError) {
                        formik.setFieldError('port', rangeError);
                        return;
                      }

                      if (
                        editingInstance
                        && Number(editingInstance.port)
                        === Number(event.target.value)
                      ) {
                        formik.setFieldError('port', undefined);
                        return;
                      }

                      try {
                        const portCheck = await checkMockServerPortAvailable(
                          event.target.value,
                          configuredInstances,
                          {
                            excludeUid: editingInstance?.uid
                          }
                        );
                        formik.setFieldError(
                          'port',
                          getMockServerPortError(
                            portCheck,
                            event.target.value
                          ) || undefined
                        );
                      } catch (err) {
                        formik.setFieldError(
                          'port',
                          err.message || 'Failed to validate port'
                        );
                      }
                    }}
                    data-testid="mock-server-port-input"
                  />
                  {formik.touched.port && formik.errors.port ? (
                    <div className="text-red-500 mt-1">
                      {formik.errors.port}
                    </div>
                  ) : null}
                </div>

                <div className="mt-4">
                  <label
                    htmlFor="mock-server-delay"
                    className="block font-medium"
                  >
                    Response delay (ms)
                  </label>
                  <input
                    id="mock-server-delay"
                    type="number"
                    name="globalDelay"
                    className="block textbox w-full mt-2"
                    min={0}
                    step={100}
                    value={formik.values.globalDelay}
                    onChange={(event) =>
                      formik.setFieldValue(
                        'globalDelay',
                        toMockServerDelayInputValue(event.target.value)
                      )}
                    onKeyDown={blockMockServerDelayKeys}
                    onBlur={formik.handleBlur}
                    data-testid="mock-server-settings-delay-input"
                  />
                  {formik.touched.globalDelay && formik.errors.globalDelay ? (
                    <div className="text-red-500 mt-1">
                      {formik.errors.globalDelay}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="text-xs mt-2 opacity-70">
                Bruno will pick the next available port automatically.
              </div>
            )}
          </div>
        </form>
      </Modal>
    </Portal>
  );
};

export default CreateMockServerModal;
