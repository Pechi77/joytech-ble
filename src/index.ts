export * from './types';
export {
  isAvailable,
  startScan,
  stopScan,
  connectDevice,
  disconnectDevice,
  syncTime,
  onDeviceFound,
  onConnectionStateChange,
  onBpmData,
  onBpmError,
} from './JoytechBleModule';
export {
  createAutoConnector,
  useJoytechAutoConnect,
  requiredBlePermissions,
  hasBlePermissions,
  requestBlePermissions,
} from './autoConnect';
export type {AutoConnectOptions, AutoConnector} from './autoConnect';
