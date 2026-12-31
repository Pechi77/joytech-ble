package com.rlhealthcare.joytech

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.util.Log
import com.cj.boodpressurelibrary.BloodPressureBean
import com.cj.boodpressurelibrary.BloodPressureBluetoothUtil
import com.cj.boodpressurelibrary.BloodPressureTool
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

class JoytechBleModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val TAG = "JoytechBleModule"
        const val NAME = "JoytechBleModule"
        const val EVENT_DEVICE_FOUND = "JOY_DEVICE_FOUND"
        const val EVENT_CONNECTION_STATE = "JOY_CONNECTION_STATE"
        const val EVENT_BPM_DATA = "JOY_BPM_DATA"
        const val EVENT_BPM_ERROR = "JOY_BPM_ERROR"
    }

    @Volatile private var util: BloodPressureBluetoothUtil? = null
    @Volatile private var currentMac: String = ""

    override fun getName() = NAME

    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    private fun emit(eventName: String, params: WritableMap) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    /**
     * Callers must already be on the UI thread. The Joytech util's internal CountDownTimer
     * needs a Looper, and we must not block the UI thread waiting for a posted Runnable — so
     * every @ReactMethod wraps in UiThreadUtil.runOnUiThread and then calls this directly.
     */
    private fun ensureUtilOnUi(): BloodPressureBluetoothUtil? {
        val existing = util
        if (existing != null) return existing
        val activity = reactContext.currentActivity ?: return null
        val created = BloodPressureBluetoothUtil(activity).apply {
            setBloodPressureBluetoothListener(buildListener())
        }
        util = created
        return created
    }

    private fun buildListener() = object : BloodPressureBluetoothUtil.OnBloodPressureBluetoothListener {
        override fun onSearchStarted() { Log.d(TAG, "onSearchStarted") }
        override fun onSearchStopped() { Log.d(TAG, "onSearchStopped") }

        override fun onDeviceSpyListener(device: BluetoothDevice, rssi: Int?) {
            val mac = device.address ?: return
            val name = try { device.name } catch (_: SecurityException) { null } ?: "Unknown"
            val rssiInt = rssi ?: 0
            val map = Arguments.createMap().apply {
                putString("mac", mac)
                putString("name", name)
                putInt("rssi", rssiInt)
            }
            emit(EVENT_DEVICE_FOUND, map)
        }

        override fun onDeviceBreakListener() {
            Log.d(TAG, "onDeviceBreakListener")
            emitConnectionState("disconnected", null)
        }

        override fun onDeviceConnectSucceed() {
            Log.d(TAG, "onDeviceConnectSucceed")
            emitConnectionState("connected", null)
        }

        override fun onDeviceConnectFailing(code: Int) {
            Log.d(TAG, "onDeviceConnectFailing code=$code")
            emitConnectionState("failed", code)
        }

        override fun onDeviceValueReturnListener(bean: BloodPressureBean) {
            Log.d(TAG, "onDeviceValueReturnListener: sys=${bean.systolicPressure} dia=${bean.diastolicPressure}")
            emit(EVENT_BPM_DATA, bpmReadingMap(bean))
        }

        override fun onDeviceMemoryValueReturnListener(bean: BloodPressureBean) {
            // Memory download — deferred to a later phase. Intentional no-op.
        }

        override fun onErrorReturnListener(type: Int) {
            Log.d(TAG, "onErrorReturnListener type=$type")
            val reason = when (type) {
                BloodPressureTool.ERROR_REAL_TIME -> "time_sync"
                BloodPressureTool.ERROR_DOWNLOAD_MEMORY -> "memory_download"
                else -> "unknown"
            }
            val map = Arguments.createMap().apply {
                putString("reason", reason)
                putInt("code", type)
            }
            emit(EVENT_BPM_ERROR, map)
        }

        override fun onReturnDataListener(funcCode: String?, data: String?) {
            // Raw 92 function-word pipe — deferred to a later phase.
        }

        override fun onReadBluetoothRssi(rssi: Int?) { Log.d(TAG, "onReadBluetoothRssi $rssi") }
    }

    private fun bpmReadingMap(bean: BloodPressureBean): WritableMap {
        val sys = bean.systolicPressure?.toIntOrNull() ?: 0
        val dia = bean.diastolicPressure?.toIntOrNull() ?: 0
        val hr = bean.heartRate?.toIntOrNull() ?: 0
        val afib = (bean.heartFibrillation?.toIntOrNull() ?: 0) != 0
        val measuredAt = buildTimestamp(
            bean.year?.toIntOrNull() ?: 0,
            bean.month?.toIntOrNull() ?: 0,
            bean.day?.toIntOrNull() ?: 0,
            bean.hour?.toIntOrNull() ?: 0,
            bean.minute?.toIntOrNull() ?: 0,
        )
        val group = bean.group ?: ""
        return Arguments.createMap().apply {
            putString("mac", currentMac)
            putInt("systolic", sys)
            putInt("diastolic", dia)
            putInt("heartRate", hr)
            putBoolean("heartFibrillation", afib)
            putString("measuredAt", measuredAt)
            putString("group", group)
        }
    }

    private fun buildTimestamp(y: Int, m: Int, d: Int, h: Int, mi: Int): String {
        if (y == 0 && m == 0 && d == 0) return ""
        val yyyy = if (y in 1..99) 2000 + y else y
        return String.format("%04d-%02d-%02dT%02d:%02d:00", yyyy, m, d, h, mi)
    }

    private fun emitConnectionState(state: String, code: Int?) {
        val map = Arguments.createMap().apply {
            putString("mac", currentMac)
            putString("state", state)
            if (code != null) putInt("code", code)
        }
        emit(EVENT_CONNECTION_STATE, map)
    }

    @ReactMethod
    fun startScan(promise: Promise) {
        Log.d(TAG, "startScan called")
        UiThreadUtil.runOnUiThread {
            val u = ensureUtilOnUi()
            if (u == null) { promise.reject("NO_ACTIVITY", "No foreground activity to host BLE scan"); return@runOnUiThread }
            try {
                u.scanBluetooth()
                promise.resolve(true)
            } catch (t: Throwable) {
                Log.e(TAG, "scanBluetooth threw", t)
                promise.reject("SCAN_FAILED", t.message ?: "Scan failed", t)
            }
        }
    }

    @ReactMethod
    fun stopScan(promise: Promise) {
        Log.d(TAG, "stopScan called")
        UiThreadUtil.runOnUiThread {
            val u = util
            if (u == null) { promise.resolve(null); return@runOnUiThread }
            try {
                u.stopBluetooth()
                promise.resolve(null)
            } catch (t: Throwable) {
                promise.reject("STOP_FAILED", t.message ?: "Stop failed", t)
            }
        }
    }

    @ReactMethod
    fun connectDevice(mac: String, promise: Promise) {
        Log.d(TAG, "connectDevice mac=$mac")
        val device: BluetoothDevice? = try {
            BluetoothAdapter.getDefaultAdapter()?.getRemoteDevice(mac)
        } catch (_: IllegalArgumentException) { null }
        if (device == null) {
            promise.reject("BAD_MAC", "Could not resolve MAC $mac to a BluetoothDevice")
            return
        }
        currentMac = mac
        UiThreadUtil.runOnUiThread {
            val u = ensureUtilOnUi()
            if (u == null) { promise.reject("NO_ACTIVITY", "No foreground activity"); return@runOnUiThread }
            try {
                u.connectBluetooth(device)
                promise.resolve(null)
            } catch (t: Throwable) {
                Log.e(TAG, "connectBluetooth threw", t)
                promise.reject("CONNECT_FAILED", t.message ?: "Connect failed", t)
            }
        }
    }

    @ReactMethod
    fun disconnectDevice(promise: Promise) {
        Log.d(TAG, "disconnectDevice")
        UiThreadUtil.runOnUiThread {
            val u = util
            if (u == null) { promise.resolve(null); return@runOnUiThread }
            try {
                u.breakBluetooth()
                currentMac = ""
                promise.resolve(null)
            } catch (t: Throwable) {
                promise.reject("DISCONNECT_FAILED", t.message ?: "Disconnect failed", t)
            }
        }
    }

    @ReactMethod
    fun syncTime(promise: Promise) {
        Log.d(TAG, "syncTime")
        UiThreadUtil.runOnUiThread {
            val u = util
            if (u == null) { promise.reject("NOT_READY", "No active utility — connect first"); return@runOnUiThread }
            try {
                u.writeBluetoothTime()
                promise.resolve(null)
            } catch (t: Throwable) {
                promise.reject("TIME_SYNC_FAILED", t.message ?: "Time sync failed", t)
            }
        }
    }

    override fun invalidate() {
        val u = util
        util = null
        if (u != null) {
            UiThreadUtil.runOnUiThread {
                try { u.onDestroy() } catch (_: Throwable) {}
            }
        }
        super.invalidate()
    }
}
