package com.vibesync.media

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.util.concurrent.Executors

class VibeSyncAppDiscoveryModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val NAME = "VibeSyncAppDiscovery"
    private val ALLOWED_SCHEMES = setOf(
      "https",
      "http",
      "youtube",
      "vnd.youtube",
      "spotify",
      "music",
      "nflx",
      "primevideo",
      "disneyplus",
      "vimeo",
      "soundcloud",
      "twitch",
    )
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()

  override fun getName(): String = NAME

  @ReactMethod
  fun getInstalledApps(packages: ReadableArray, promise: Promise) {
    val pkgList = mutableListOf<String>()
    for (index in 0 until packages.size()) {
      packages.getString(index)?.trim()?.takeIf { it.isNotEmpty() }?.let { pkgList.add(it) }
    }

    executor.execute {
      try {
        val pm = reactContext.packageManager
        val installed = Arguments.createArray()

        for (packageName in pkgList) {
          val info = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
              @Suppress("DEPRECATION")
              pm.getPackageInfo(packageName, 0)
            }
          } catch (_: PackageManager.NameNotFoundException) {
            null
          } catch (_: Exception) {
            null
          }

          if (info == null) continue
          val appInfo = info.applicationInfo ?: continue
          if (!appInfo.enabled) continue

          val launchIntent = pm.getLaunchIntentForPackage(packageName)
          val label = try {
            appInfo.loadLabel(pm).toString()
          } catch (_: Exception) {
            packageName
          }

          installed.pushMap(
            Arguments.createMap().apply {
              putString("packageName", packageName)
              putString("appName", label)
              putString("versionName", info.versionName ?: "")
              putBoolean("installed", true)
              putBoolean("launchable", launchIntent != null)
            },
          )
        }

        mainHandler.post { promise.resolve(installed) }
      } catch (error: Exception) {
        mainHandler.post { promise.reject("E_APP_DISCOVERY", error.message ?: "App discovery failed.", error) }
      }
    }
  }

  @ReactMethod
  fun discoverMediaCapableApps(promise: Promise) {
    executor.execute {
      try {
        val pm = reactContext.packageManager
        val seen = linkedMapOf<String, Pair<String, Boolean>>()
        val mimeTypes = listOf("video/*", "audio/*")
        for (mime in mimeTypes) {
          val intent = Intent(Intent.ACTION_VIEW).apply { setType(mime) }
          val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
          } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
          }
          for (entry in resolved) {
            val actInfo = entry.activityInfo ?: continue
            val pkg = actInfo.packageName ?: continue
            if (pkg == reactContext.packageName || seen.containsKey(pkg)) continue
            val label = try {
              entry.loadLabel(pm).toString()
            } catch (_: Exception) {
              pkg
            }
            seen[pkg] = label to (pm.getLaunchIntentForPackage(pkg) != null)
          }
        }

        val results = Arguments.createArray()
        for ((pkg, meta) in seen) {
          results.pushMap(
            Arguments.createMap().apply {
              putString("packageName", pkg)
              putString("appName", meta.first)
              putBoolean("installed", true)
              putBoolean("launchable", meta.second)
            },
          )
        }
        mainHandler.post { promise.resolve(results) }
      } catch (error: Exception) {
        mainHandler.post { promise.reject("E_APP_DISCOVERY", error.message ?: "Intent query failed.", error) }
      }
    }
  }

  @ReactMethod
  fun openAppOrUrl(packageName: String?, rawUrl: String?, promise: Promise) {
    val cleanUrl = rawUrl?.trim().orEmpty()
    val cleanPkg = packageName?.trim()?.takeIf { it.isNotEmpty() }

    try {
      val intent = if (cleanUrl.isNotEmpty()) {
        val uri = Uri.parse(cleanUrl)
        val scheme = uri.scheme?.lowercase() ?: ""
        if (scheme !in ALLOWED_SCHEMES) {
          promise.reject("E_UNSAFE_URI", "Unsupported external URI scheme: $scheme")
          return
        }
        Intent(Intent.ACTION_VIEW, uri).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          if (cleanPkg != null) setPackage(cleanPkg)
        }
      } else if (cleanPkg != null) {
        val launch = reactContext.packageManager.getLaunchIntentForPackage(cleanPkg)
        if (launch == null) {
          promise.resolve(Arguments.createMap().apply {
            putBoolean("opened", false)
            putString("reason", "APP_NOT_INSTALLED")
          })
          return
        }
        launch.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
      } else {
        promise.reject("E_INVALID_TARGET", "Provide a package name or destination URL.")
        return
      }

      try {
        reactContext.startActivity(intent)
        promise.resolve(Arguments.createMap().apply {
          putBoolean("opened", true)
          if (cleanPkg != null) putString("packageName", cleanPkg)
        })
      } catch (_: Exception) {
        if (cleanUrl.isNotEmpty() && cleanPkg != null && cleanUrl.startsWith("http")) {
          val browserFallback = Intent(Intent.ACTION_VIEW, Uri.parse(cleanUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          reactContext.startActivity(browserFallback)
          promise.resolve(Arguments.createMap().apply {
            putBoolean("opened", true)
            putBoolean("browserFallback", true)
          })
        } else {
          promise.resolve(Arguments.createMap().apply {
            putBoolean("opened", false)
            putString("reason", "APP_NOT_INSTALLED")
          })
        }
      }
    } catch (error: Exception) {
      promise.reject("E_APP_LAUNCH", error.message ?: "Could not open external app.", error)
    }
  }

  override fun invalidate() {
    executor.shutdownNow()
    super.invalidate()
  }
}
