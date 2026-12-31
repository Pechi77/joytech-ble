import {NativeEventEmitter, NativeModules, Platform} from 'react-native';
import type {
  BpmError,
  BpmReading,
  JoytechBleDevice,
  JoytechConnectionEvent,
} from './types';

const NativeJoyBle = NativeModules.JoytechBleModule as
  | {
      startScan(): Promise<boolean>;
      stopScan(): Promise<void>;
      connectDevice(mac: string): Promise<void>;
      disconnectDevice(): Promise<void>;
      syncTime(): Promise<void>;
      addListener(eventName: string): void;
      removeListeners(count: number): void;
    }
  | undefined;

function native() {
  if (!NativeJoyBle) {
    throw new Error(
      `joytech-ble: native module not found (platform: ${Platform.OS}). ` +
        'Joytech BP devices are supported on Android only, and the app must be rebuilt after installing the library.',
    );
  }
  return NativeJoyBle;
}

let emitterInstance: NativeEventEmitter | undefined;
function emitter(): NativeEventEmitter {
  emitterInstance ??= new NativeEventEmitter(native() as never);
  return emitterInstance;
}

/** True when the native module is linked in this build. */
export function isAvailable(): boolean {
  return Boolean(NativeJoyBle);
}

/** Start a BLE scan. Resolves true when the scan has started. */
export function startScan(): Promise<boolean> {
  return native().startScan();
}

/** Stop the BLE scan. */
export function stopScan(): Promise<void> {
  return native().stopScan();
}

/** Connect to a cuff by MAC address. Resolves once the connect request is accepted;
 *  the actual result arrives via onConnectionStateChange. */
export function connectDevice(mac: string): Promise<void> {
  return native().connectDevice(mac);
}

/** Disconnect the current cuff. */
export function disconnectDevice(): Promise<void> {
  return native().disconnectDevice();
}

/** Write the phone's current time to the cuff. Requires an active connection. */
export function syncTime(): Promise<void> {
  return native().syncTime();
}

/** Fires for each device found during a scan. */
export function onDeviceFound(handler: (device: JoytechBleDevice) => void) {
  return emitter().addListener('JOY_DEVICE_FOUND', handler);
}

/** Fires on connect, disconnect, and connect failure. */
export function onConnectionStateChange(
  handler: (event: JoytechConnectionEvent) => void,
) {
  return emitter().addListener('JOY_CONNECTION_STATE', handler);
}

/** Fires once per completed measurement. */
export function onBpmData(handler: (reading: BpmReading) => void) {
  return emitter().addListener('JOY_BPM_DATA', handler);
}

/** Fires when the cuff reports a measurement error. */
export function onBpmError(handler: (error: BpmError) => void) {
  return emitter().addListener('JOY_BPM_ERROR', handler);
}
