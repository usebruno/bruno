const { requestLogs } = require('../../services/request-logs');
const { notifyIfStored } = require('../sqlite');

const createRunnerLogEmitters = (mainWindow) => {
  const storeRequestSent = async ({ requestUid, itemType, itemName, itemPath, requestSent, eventData, workspaceUid, collectionEnvironment, globalEnvironment }) => {
    try {
      const opened = requestLogs.open({
        requestUid,
        itemType,
        request: requestSent,
        views: ['runner', 'history'],
        workspaceUid,
        collectionUid: eventData.collectionUid,
        itemUid: eventData.itemUid,
        itemName,
        itemPath,
        iterationIndex: eventData.iterationIndex,
        collectionEnvironment,
        globalEnvironment,
        createdAt: Date.now()
      });
      return opened && (await requestLogs.storeRequest(requestUid, requestSent));
    } catch (error) {
      console.error('[runner] failed to open the request log', requestUid, error);
      return false;
    }
  };

  const sendRunnerRequestSent = async (sent) => {
    const { requestSent, eventData } = sent;
    const stored = await storeRequestSent(sent);
    notifyIfStored(mainWindow, stored, { requestUid: sent.requestUid });

    mainWindow.webContents.send('main:run-folder-event', {
      type: 'request-sent',
      ...(stored ? {} : { requestSent }),
      ...eventData
    });
  };

  const sendRunnerResponseReceived = async ({ requestUid, responseReceived, error, eventData, disableParsingResponseJson }) => {
    const stored = await requestLogs.storeResponse(requestUid, responseReceived, { disableParsingResponseJson });
    notifyIfStored(mainWindow, stored, { requestUid });

    mainWindow.webContents.send('main:run-folder-event', {
      type: 'response-received',
      ...(error ? { error } : {}),
      responseReceived: stored
        ? {
            status: responseReceived?.status,
            statusText: responseReceived?.statusText
          }
        : responseReceived,
      ...eventData
    });
  };

  return { sendRunnerRequestSent, sendRunnerResponseReceived };
};

module.exports = { createRunnerLogEmitters };
