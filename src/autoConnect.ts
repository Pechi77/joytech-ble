import {useEffect, useRef} from 'react';
import {AppState, PermissionsAndroid, Platform} from 'react-native';
import type {AppStateStatus} from 'react-native';
import {
  connectDevice,
  onConnectionStateChange,
  onDeviceFound,
  startScan,
  stopScan,
} from './JoytechBleModule';
import type {JoytechConnectionEvent} from './types';

type PermissionName = Parameters<typeof PermissionsAndroid.check>[0];

const PERMS_ANDROID_12_PLUS: PermissionName[] = [
  'android.permission.BLUETOOTH_SCAN' as PermissionName,
  'android.permission.BLUETOOTH_CONNECT' as PermissionName,
];
const PERMS_LEGACY: PermissionName[] = [
  'android.permission.ACCESS_FINE_LOCATION' as PermissionName,
];

/** Permissions the app must hold before scanning (Android only). */
export function requiredBlePermissions(): PermissionName[] {
  if (Platform.OS !== 'android') return [];
  return Number(Platform.Version) >= 31 ? PERMS_ANDROID_12_PLUS : PERMS_LEGACY;
}

/** True when every required BLE permission is already granted. */
export async function hasBlePermissions(): Promise<boolean> {
  const perms = requiredBlePermissions();
  for (const p of perms) {
    if (!(await PermissionsAndroid.check(p))) return false;
  }
  return true;
}

/** Ask the user for the BLE permissions. Resolves true only if all are granted. */
export async function requestBlePermissions(): Promise<boolean> {
  const perms = requiredBlePermissions();
  if (perms.length === 0) return true;
  const result = await PermissionsAndroid.requestMultiple(perms);
  return perms.every(p => result[p] === PermissionsAndroid.RESULTS.GRANTED);
}

export interface AutoConnectOptions {
  /** MAC address of the cuff to keep connected to. */
  mac: string;
  /** Length of each scan window. Default 15 s. */
  scanWindowMs?: number;
  /** Pause between scan windows. Default 15 s. */
  restMs?: number;
  /** Called on every connection state change for this MAC. */
  onConnectionChange?: (event: JoytechConnectionEvent) => void;
  /** Called when a scan or connect call fails. Retries continue. */
  onError?: (error: unknown) => void;
}

export interface AutoConnector {
  /** Begin the scan/connect loop. No-op if already started. */
  start(): void;
  /** Stop scanning and stop listening. Does not disconnect a connected cuff. */
  stop(): void;
}

interface Subscription {
  remove(): void;
}

/**
 * Keeps trying to connect to one cuff while the app is in the foreground.
 *
 * Loop: scan for `scanWindowMs`, then rest for `restMs`, then scan again.
 * When the cuff is found, the scan stops and a connect is requested.
 * A disconnect or failed connect restarts the loop. Backgrounding the app
 * stops scanning, and returning to the foreground restarts it.
 *
 * This is not a React hook. Use it directly, or use `useJoytechAutoConnect`.
 */
export function createAutoConnector(options: AutoConnectOptions): AutoConnector {
  const target = options.mac;
  const scanWindowMs = options.scanWindowMs ?? 15000;
  const restMs = options.restMs ?? 15000;

  let running = false;
  let appActive = true;
  let scanning = false;
  let connecting = false;
  let connected = false;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  let foundSub: Subscription | null = null;
  let connSub: Subscription | null = null;
  let appSub: {remove(): void} | null = null;

  const report = (error: unknown) => options.onError?.(error);

  function clearTimers() {
    if (stopTimer) clearTimeout(stopTimer);
    if (restTimer) clearTimeout(restTimer);
    stopTimer = null;
    restTimer = null;
  }

  /** Stop the current scan window: clear timers, drop the listener, stop the radio. */
  function endScan() {
    clearTimers();
    foundSub?.remove();
    foundSub = null;
    if (scanning) {
      scanning = false;
      stopScan().catch(() => {});
    }
  }

  function canScan() {
    return running && appActive && !connected && !connecting;
  }

  function scheduleRest() {
    if (restTimer) clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      restTimer = null;
      cycle();
    }, restMs);
  }

  async function cycle() {
    if (!canScan() || scanning) return;

    if (!(await hasBlePermissions())) {
      report(new Error('joytech-ble: BLE permissions not granted'));
      scheduleRest();
      return;
    }
    // State may have changed while awaiting permissions.
    if (!canScan() || scanning) return;

    scanning = true;
    try {
      foundSub = onDeviceFound(device => {
        if (device.mac !== target) return;
        // Found the cuff: stop the scan and connect.
        foundSub?.remove();
        foundSub = null;
        clearTimers();
        scanning = false;
        connecting = true;
        stopScan().catch(() => {});
        Promise.resolve()
          .then(() => connectDevice(target))
          .catch(e => {
            connecting = false;
            report(e);
            scheduleRest();
          });
      });
      await startScan();
    } catch (e) {
      scanning = false;
      foundSub?.remove();
      foundSub = null;
      report(e);
      scheduleRest();
      return;
    }

    stopTimer = setTimeout(() => {
      stopTimer = null;
      endScan();
      scheduleRest();
    }, scanWindowMs);
  }

  function start() {
    if (running) return;
    running = true;
    appActive = AppState.currentState === 'active';

    connSub = onConnectionStateChange(event => {
      if (event.mac !== target) return;
      if (event.state === 'connected') {
        connecting = false;
        connected = true;
        endScan();
      } else if (event.state === 'disconnected' || event.state === 'failed') {
        connected = false;
        connecting = false;
        if (canScan()) scheduleRest();
      }
      options.onConnectionChange?.(event);
    });

    appSub = AppState.addEventListener('change', (next: AppStateStatus) => {
      appActive = next === 'active';
      if (appActive) {
        cycle();
      } else {
        endScan();
      }
    });

    cycle();
  }

  function stop() {
    running = false;
    connecting = false;
    endScan();
    connSub?.remove();
    connSub = null;
    appSub?.remove();
    appSub = null;
  }

  return {start, stop};
}

/**
 * React hook wrapper around `createAutoConnector`.
 * Pass `null` to disable. Changing `mac` restarts the loop.
 */
export function useJoytechAutoConnect(
  mac: string | null,
  options?: Omit<AutoConnectOptions, 'mac'>,
): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    if (!mac) return;
    const connector = createAutoConnector({
      mac,
      scanWindowMs: optionsRef.current?.scanWindowMs,
      restMs: optionsRef.current?.restMs,
      onConnectionChange: e => optionsRef.current?.onConnectionChange?.(e),
      onError: e => optionsRef.current?.onError?.(e),
    });
    connector.start();
    return () => connector.stop();
  }, [mac]);
}
