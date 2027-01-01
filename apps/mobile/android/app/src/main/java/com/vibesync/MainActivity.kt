package com.vibesync

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.swmansion.rnscreens.fragment.restoration.RNScreensFragmentFactory
import com.vibesync.media.VibeSyncMediaModule
import com.vibesync.nearby.VibeSyncNearbyModule
import com.vibesync.qr.VibeSyncQrScannerModule

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "VibeSync"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onRequestPermissionsResult(
      requestCode: Int,
      permissions: Array<out String>,
      grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    VibeSyncNearbyModule.handlePermissionResult(requestCode, permissions, grantResults)
    VibeSyncMediaModule.handlePermissionResult(requestCode, permissions, grantResults)
    VibeSyncQrScannerModule.handlePermissionResult(requestCode, permissions, grantResults)
  }
}