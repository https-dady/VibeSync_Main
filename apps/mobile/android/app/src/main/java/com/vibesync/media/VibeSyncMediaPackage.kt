package com.vibesync.media

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import com.vibesync.qr.VibeSyncQrScannerModule

class VibeSyncMediaPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(
      VibeSyncMediaModule(reactContext),
      VibeSyncAppDiscoveryModule(reactContext),
      VibeSyncQrScannerModule(reactContext),
    )

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
