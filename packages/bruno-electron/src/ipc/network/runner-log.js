const { requestLogs } = require('../../services/request-logs');

const createRunnerLogEmitters = (mainWindow) => {
  const storeRequestSent = async ({ requestUid, itemType, requestSent, eventData, workspaceUid }) => {
    try {
      const opened = requestLogs.open({
        requestUid,
        itemType,
        request: requestSent,
        views: ['runner'],
        workspaceUid,
        collectionUid: eventData.collectionUid,
        itemUid: eventData.itemUid,
        iterationIndex: eventData.iterationIndex,
        createdAt: Date.now()
      });
      return opened && (await requestLogs.storeRequest(requestUid, requestSent));
    } catch (error) {
      console.error('[runner] failed to open the request log', requestUid, error);
      return false;
    }
  };

  const sendRunnerRequestSent = async ({ requestUid, itemType, requestSent, eventData, workspaceUid }) => {
    const stored = await storeRequestSent({ requestUid, itemType, requestSent, eventData, workspaceUid });

    mainWindow.webContents.send('main:run-folder-event', {
      type: 'request-sent',
      ...(stored ? {} : { requestSent }),
      ...eventData
    });
  };

  const sendRunnerResponseReceived = async ({ requestUid, responseReceived, error, eventData, disableParsingResponseJson }) => {
    const stored = await requestLogs.storeResponse(requestUid, responseReceived, { disableParsingResponseJson });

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
