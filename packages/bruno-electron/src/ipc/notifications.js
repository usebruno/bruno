require('dotenv').config();
const { ipcMain } = require('electron');
// Issue #10043: node-fetch is undeclared in bruno-electron; use fetchWithProxyAndCa
const { fetchWithProxyAndCa } = require('../utils/fetch-with-proxy-and-ca');

const fetchNotifications = async () => {
  const url = process.env.BRUNO_INFO_ENDPOINT || 'https://appinfo.usebruno.com';
  const res = await fetchWithProxyAndCa(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch notifications: ${res.status} ${res.statusText}`);
  }
  const data = await res.json();
  return data?.notifications || [];
};

const pushNotifications = async (mainWindow) => {
  try {
    const notifications = await fetchNotifications();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('main:load-notifications', notifications);
    }
  } catch (error) {
    console.error('Error while fetching notifications!', error);
  }
};

const registerNotificationsIpc = (mainWindow, watcher) => {
  mainWindow.webContents.on('did-finish-load', () => pushNotifications(mainWindow));
  ipcMain.on('renderer:notifications-opened', () => pushNotifications(mainWindow));
};

registerNotificationsIpc.fetchNotifications = fetchNotifications;
registerNotificationsIpc.pushNotifications = pushNotifications;

module.exports = registerNotificationsIpc;
