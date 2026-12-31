export type ConnectionState =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'failed'
  | 'timeout';

/** A device seen during a BLE scan. */
export interface JoytechBleDevice {
  mac: string;
  name: string;
  rssi: number;
}

/** A completed blood pressure measurement. */
export interface BpmReading {
  mac: string;
  systolic: number;
  diastolic: number;
  heartRate: number;
  heartFibrillation: boolean;
  /** ISO-like local time, e.g. "2026-05-16T09:30:00". Empty if the cuff clock was unset. */
  measuredAt: string;
  group: string;
}

/** An error reported by the cuff during a measurement. */
export interface BpmError {
  reason: 'time_sync' | 'memory_download' | 'unknown';
  code: number;
}

export interface JoytechConnectionEvent {
  mac: string;
  state: ConnectionState;
  code?: number;
}
