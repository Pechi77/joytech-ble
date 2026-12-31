# joytech-ble

React Native bridge for Joytech blood pressure cuffs (DBP-6xxxB / DBP-8xxxB family, dbp1307).
It covers BLE scan, connect and disconnect, measurement events, and an auto-connect loop.

- **Android only.** The iOS SDK has not been supplied, so there is no iOS module.
- **Needs a real device.** BLE does not work in emulators or simulators.
- **React Native 0.73 or newer**, with autolinking (the default).

## Install

From a local copy:

```bash
npm install ../path/to/joytech-ble
```

Or from git:

```bash
npm install git+https://<your-git-host>/joytech-ble.git
```

Then rebuild the Android app. Autolinking picks up the native module, and the
Joytech AARs in `android/libs/` are bundled through the library's own Gradle file.
You don't need to copy the AARs into your app.

## Permissions

The library's manifest merges the BLE permissions into your app. You still have to request them at runtime:

```ts
import {requestBlePermissions} from 'joytech-ble';

const ok = await requestBlePermissions(); // true only if all were granted
```

Android 12 and newer need `BLUETOOTH_SCAN` and `BLUETOOTH_CONNECT`. Older versions need `ACCESS_FINE_LOCATION`.

## Usage

### Scan and connect manually

```ts
import {
  startScan, stopScan, connectDevice, disconnectDevice,
  onDeviceFound, onConnectionStateChange, onBpmData, onBpmError, syncTime,
} from 'joytech-ble';

const subs = [
  onDeviceFound(d => console.log('found', d.mac, d.name, d.rssi)),
  onConnectionStateChange(e => console.log('state', e.mac, e.state)),
  onBpmData(r => console.log('reading', r.systolic, r.diastolic, r.heartRate, r.measuredAt)),
  onBpmError(e => console.warn('cuff error', e.reason, e.code)),
];

await startScan();
// ... when the target cuff appears in onDeviceFound:
await stopScan();
await connectDevice(mac);
// after the connected event:
await syncTime();
// when done:
await disconnectDevice();
subs.forEach(s => s.remove());
```

### Keep connected automatically (React hook)

```ts
import {useJoytechAutoConnect} from 'joytech-ble';

function Monitor({savedMac}: {savedMac: string | null}) {
  useJoytechAutoConnect(savedMac, {
    onConnectionChange: e => console.log('connection', e.state),
    onError: e => console.warn('auto-connect', e),
  });
  return null;
}
```

Or use the plain controller outside React:

```ts
import {createAutoConnector} from 'joytech-ble';

const auto = createAutoConnector({mac, scanWindowMs: 15000, restMs: 15000});
auto.start();
// later
auto.stop();
```

How the loop works:

1. Scan for `scanWindowMs`, then rest for `restMs`, then repeat.
2. When the cuff is found, stop scanning and connect.
3. On disconnect or failed connect, go back to step 1.
4. Pause while the app is in the background, and resume when it returns to the foreground.
5. Stop scanning once connected.

`stop()` does not disconnect a connected cuff. Call `disconnectDevice()` yourself if you need that.

## API

| Function | Purpose |
|---|---|
| `isAvailable()` | True when the native module is linked |
| `startScan()` / `stopScan()` | BLE scan control |
| `connectDevice(mac)` | Request a connection. The result arrives via `onConnectionStateChange` |
| `disconnectDevice()` | Disconnect the current cuff |
| `syncTime()` | Write the phone's time to the cuff (needs an active connection) |
| `onDeviceFound`, `onConnectionStateChange`, `onBpmData`, `onBpmError` | Event subscriptions |
| `createAutoConnector`, `useJoytechAutoConnect` | Auto-connect loop |
| `requiredBlePermissions`, `hasBlePermissions`, `requestBlePermissions` | Permission helpers |

Types: `JoytechBleDevice`, `BpmReading`, `BpmError`, `JoytechConnectionEvent`, `ConnectionState`.

## Notes

- Keep the vendor package name `com.cj.boodpressurelibrary` in the AARs. It is a typo in the vendor's package, and the AARs depend on it.
- **Licence:** the AARs come from the Joytech vendor SDK. Confirm the vendor allows redistributing them before sharing this library outside your organisation.
- The native module emits a `BpmReading` with `mac` set from the last `connectDevice` call. Do not change the target MAC while a connection is in progress.
- Memory download and raw data callbacks are intentionally not implemented yet.
