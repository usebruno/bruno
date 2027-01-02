import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import BulkImportCollectionLocation from 'components/Sidebar/BulkImportCollectionLocation';
import ImportCollectionLocation from 'components/Sidebar/ImportCollectionLocation';
import ImportCollectionOverwriteModal from 'components/ImportCollectionOverwriteModal';
import PostmanPackageReport from 'components/Sidebar/PostmanPackageReport';
import ImportWorkspace from 'components/WorkspaceSidebar/ImportWorkspace';
import usePostmanPackagePrompt from 'hooks/usePostmanPackagePrompt';
import { importCollection, importCollectionFromZip } from 'providers/ReduxStore/slices/collections/actions';
import { importRequestTaken } from 'providers/ReduxStore/slices/open-collection-modal';
import { closeOpenCollectionModal, loadImportableFiles } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { formatIpcError } from 'utils/common/error';
import { isDirectory } from 'utils/filesystem';
import { sanitizeName } from 'utils/common/regex';
import path from 'utils/common/path';

export const ImportHandoffContext = createContext(null);

export const useImportHandoff = () => useContext(ImportHandoffContext);

const reportFailedImport = async (collectionLocation) => {
  const isFolder = await isDirectory(collectionLocation);
  toast.error(isFolder ? 'Failed to import the collection' : `Failed to import the collection: ${collectionLocation} is not an existing folder`);
};

const ImportHandoff = ({ children }) => {
  const dispatch = useDispatch();
  const [importData, setImportData] = useState(null);
  const importRequest = useSelector((state) => state.openCollectionModal.importRequest);
  const isImportingRef = useRef(false);
  const importSession = useRef(0);
  const [overwriteModal, setOverwriteModal] = useState(null);
  const { postmanPackagePrompt, clearPostmanPackagePrompt, handleImportResolved } = usePostmanPackagePrompt();

  const importFrom = useCallback(async (loadImportData) => {
    const loaded = await dispatch(loadImportData);
    if (loaded) {
      setImportData(loaded);
      dispatch(closeOpenCollectionModal());
    }
  }, [dispatch]);

  useEffect(() => {
    if (importRequest) {
      dispatch(importRequestTaken());
      importFrom(loadImportableFiles(importRequest.files));
    }
  }, [importRequest, importFrom, dispatch]);

  useEffect(() => {
    if (importData) {
      document.getElementById('collection-location')?.focus();
    }
  }, [importData]);

  const closeImport = () => {
    importSession.current++;
    setImportData(null);
  };

  /**
   * Actually dispatches the import action. Used both for the normal import flow and
   * after the user confirms an overwrite/create-new choice in the overwrite modal.
   */
  const performImport = (convertedCollection, collectionLocation, options = {}) => {
    if (isImportingRef.current) {
      return;
    }
    isImportingRef.current = true;

    const importAction = options.isZipImport
      ? importCollectionFromZip(convertedCollection.zipFilePath, collectionLocation)
      : importCollection(convertedCollection, collectionLocation, options);

    dispatch(importAction)
      .then((importedItem) => {
        if (!importedItem) {
          return reportFailedImport(collectionLocation);
        }
        closeImport();
        handleImportResolved(convertedCollection, importedItem);
      })
      .catch((error) => toast.error(formatIpcError(error) || 'Failed to import the collection'))
      .finally(() => {
        isImportingRef.current = false;
      });
  };

  const importToLocation = (convertedCollection, collectionLocation, options = {}) => {
    if (isImportingRef.current) {
      return;
    }

    // Only prompt for overwrite on single-collection imports (Postman, OpenAPI, etc.).
    // Bulk/zip imports keep the existing behaviour (auto-rename on folder collision).
    if (Array.isArray(convertedCollection) || options.isZipImport) {
      performImport(convertedCollection, collectionLocation, options);
      return;
    }

    const collectionFolderName = sanitizeName(convertedCollection.name);
    const targetPath = path.join(collectionLocation, collectionFolderName);
    const sessionId = ++importSession.current;

    isDirectory(targetPath)
      .then((exists) => {
        // Ignore results from a check that started before the dialog was closed.
        if (sessionId !== importSession.current) {
          return;
        }
        if (exists) {
          // Ask the user whether to overwrite the existing collection or create a new one.
          setOverwriteModal({
            convertedCollection,
            collectionLocation,
            collectionFolderName,
            options
          });
          return;
        }
        performImport(convertedCollection, collectionLocation, options);
      })
      .catch(() => {
        // Ignore results from a check that started before the dialog was closed.
        if (sessionId !== importSession.current) {
          return;
        }
        // If we cannot check the destination, proceed with the import; the main process
        // auto-renames on a folder collision when overwrite is not requested.
        performImport(convertedCollection, collectionLocation, options);
      });
  };

  const renderImportDialog = () => {
    if (!importData) {
      return null;
    }
    // Keep the import-location dialog mounted but visually hidden while the
    // overwrite/confirm modal is shown, so its form state (destination, format,
    // grouping, options) is preserved when the user cancels or goes back.
    const hideLocationDialog = overwriteModal ? true : undefined;
    if (importData.type === 'multiple') {
      return <BulkImportCollectionLocation importData={importData} onClose={closeImport} handleSubmit={importToLocation} />;
    }
    if (importData.type === 'workspace-zip') {
      return <ImportWorkspace initialFile={importData.file} onClose={closeImport} />;
    }
    return (
      <ImportCollectionLocation
        rawData={importData.rawData}
        format={importData.type}
        sourceUrl={importData.sourceUrl}
        filePath={importData.filePath}
        rawContent={importData.rawContent}
        onClose={closeImport}
        handleSubmit={importToLocation}
        isHidden={hideLocationDialog}
      />
    );
  };

  return (
    <ImportHandoffContext.Provider value={importFrom}>
      {children}
      {renderImportDialog()}
      {overwriteModal && (
        <ImportCollectionOverwriteModal
          isOpen={true}
          collectionName={overwriteModal.convertedCollection.name}
          collectionFolderName={overwriteModal.collectionFolderName}
          collectionLocation={overwriteModal.collectionLocation}
          onOverwrite={() => {
            setOverwriteModal(null);
            performImport(overwriteModal.convertedCollection, overwriteModal.collectionLocation, {
              ...overwriteModal.options,
              overwrite: true
            });
          }}
          onCreateNew={() => {
            setOverwriteModal(null);
            performImport(overwriteModal.convertedCollection, overwriteModal.collectionLocation, overwriteModal.options);
          }}
          onCancel={() => {
            setOverwriteModal(null);
            isImportingRef.current = false;
          }}
        />
      )}
      {postmanPackagePrompt ? (
        <PostmanPackageReport
          key={postmanPackagePrompt.collectionPath}
          report={postmanPackagePrompt.report}
          collectionPath={postmanPackagePrompt.collectionPath}
          onClose={clearPostmanPackagePrompt}
        />
      ) : null}
    </ImportHandoffContext.Provider>
  );
};

export default ImportHandoff;
