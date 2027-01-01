package com.vibesync.qr

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class VibeSyncQrScannerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val NAME = "VibeSyncQrScanner"
    private const val PERMISSION_REQUEST_CODE = 47623
    private const val SCAN_ACTIVITY_REQUEST_CODE = 47624

    @Volatile
    private var pendingPermissionCallback: ((Boolean) -> Unit)? = null

    @JvmStatic
    fun handlePermissionResult(
      requestCode: Int,
      permissions: Array<out String>,
      grantResults: IntArray,
    ): Boolean {
      if (requestCode != PERMISSION_REQUEST_CODE) return false
      val callback = pendingPermissionCallback
      pendingPermissionCallback = null
      val granted = grantResults.isNotEmpty() &&
        grantResults[0] == PackageManager.PERMISSION_GRANTED
      callback?.invoke(granted)
      return true
    }
  }

  private var activePromise: Promise? = null

  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?,
    ) {
      if (requestCode != SCAN_ACTIVITY_REQUEST_CODE) return
      val promise = activePromise ?: return
      activePromise = null
      if (resultCode != Activity.RESULT_OK || data == null) {
        promise.reject("QR_CANCELLED", "QR scan was cancelled.")
        return
      }
      val raw = data.getStringExtra(QrScannerActivity.EXTRA_QR_VALUE)
      if (raw.isNullOrBlank()) {
        promise.reject("QR_EMPTY", "No QR code was detected.")
        return
      }
      val result = Arguments.createMap().apply {
        putString("rawValue", raw)
        putString("format", data.getStringExtra(QrScannerActivity.EXTRA_QR_FORMAT) ?: "QR_CODE")
      }
      promise.resolve(result)
    }
  }

  init {
    reactContext.addActivityEventListener(activityListener)
  }

  override fun getName(): String = NAME

  @ReactMethod
  fun isSupported(promise: Promise) {
    val hasCamera = reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
    promise.resolve(hasCamera)
  }

  @ReactMethod
  fun scanQrCode(options: ReadableMap?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("E_NO_ACTIVITY", "App is not in the foreground.")
      return
    }
    if (!reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
      promise.reject("CAMERA_UNAVAILABLE", "No camera hardware is available on this device.")
      return
    }
    if (activePromise != null) {
      promise.reject("QR_SCAN_IN_PROGRESS", "A QR scanner is already open.")
      return
    }

    val title = options?.getString("title") ?: "Scan Room QR"
    val hint = options?.getString("hint") ?: "Align a VibeSync QR code inside the frame."

    ensureCameraPermission(activity) { granted ->
      if (!granted) {
        promise.reject(
          "CAMERA_PERMISSION_DENIED",
          "Camera permission is required to scan room QR codes. Allow camera access in settings or enter the code manually.",
        )
        return@ensureCameraPermission
      }
      if (activePromise != null) {
        promise.reject("QR_SCAN_IN_PROGRESS", "A QR scanner is already open.")
        return@ensureCameraPermission
      }
      activePromise = promise
      try {
        val intent = Intent(activity, QrScannerActivity::class.java).apply {
          putExtra(QrScannerActivity.EXTRA_TITLE, title)
          putExtra(QrScannerActivity.EXTRA_HINT, hint)
        }
        activity.startActivityForResult(intent, SCAN_ACTIVITY_REQUEST_CODE)
      } catch (error: Exception) {
        activePromise = null
        promise.reject("QR_LAUNCH_FAILED", error.message ?: "Could not open camera scanner.", error)
      }
    }
  }

  private fun ensureCameraPermission(activity: Activity, callback: (Boolean) -> Unit) {
    if (ContextCompat.checkSelfPermission(reactContext, Manifest.permission.CAMERA) ==
      PackageManager.PERMISSION_GRANTED
    ) {
      callback(true)
      return
    }
    if (pendingPermissionCallback != null) {
      callback(false)
      return
    }
    pendingPermissionCallback = callback
    activity.runOnUiThread {
      try {
        ActivityCompat.requestPermissions(
          activity,
          arrayOf(Manifest.permission.CAMERA),
          PERMISSION_REQUEST_CODE,
        )
      } catch (_: Exception) {
        pendingPermissionCallback = null
        callback(false)
      }
    }
  }

  override fun invalidate() {
    pendingPermissionCallback = null
    activePromise = null
    reactContext.removeActivityEventListener(activityListener)
    super.invalidate()
  }
}
