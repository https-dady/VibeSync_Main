package com.vibesync.media

import android.Manifest
import android.content.ContentUris
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.WindowManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.Executors

class VibeSyncMediaModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val NAME = "VibeSyncMedia"
    private const val REQUEST_CODE = 47622

    @Volatile
    private var pendingCallback: ((WritableMap) -> Unit)? = null

    @JvmStatic
    fun handlePermissionResult(
      requestCode: Int,
      permissions: Array<out String>,
      grantResults: IntArray,
    ): Boolean {
      if (requestCode != REQUEST_CODE) return false
      val callback = pendingCallback
      pendingCallback = null
      if (callback != null) {
        val result = Arguments.createMap().apply {
          val grantedAny = grantResults.isNotEmpty() && grantResults.any { it == PackageManager.PERMISSION_GRANTED }
          val grantedAll = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
          putBoolean("granted", grantedAny)
          putBoolean("grantedAll", grantedAll)
        }
        callback(result)
      }
      return true
    }
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()
  private var savedOrientation: Int? = null
  private var wasPortraitBeforeFullscreen = false
  @Volatile private var activeFullscreen = false

  override fun getName(): String = NAME

  @ReactMethod
  fun setFullscreenMode(fullscreen: Boolean, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.resolve(false)
      return
    }
    mainHandler.post {
      try {
        val window = activity.window
        if (fullscreen) {
          activeFullscreen = true
          if (savedOrientation == null) {
            savedOrientation = activity.requestedOrientation
            wasPortraitBeforeFullscreen =
              activity.resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT
          }
          activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
          if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, false)
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.hide(WindowInsetsCompat.Type.systemBars())
            controller.systemBarsBehavior =
              WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          }
        } else {
          activeFullscreen = false
          val targetSaved = savedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
          val restorePortraitFirst =
            wasPortraitBeforeFullscreen &&
              (targetSaved == ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED ||
                targetSaved == ActivityInfo.SCREEN_ORIENTATION_SENSOR)
          savedOrientation = null
          wasPortraitBeforeFullscreen = false
          if (restorePortraitFirst) {
            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            mainHandler.postDelayed({
              if (!activeFullscreen && !activity.isFinishing && !activity.isDestroyed) {
                activity.requestedOrientation = targetSaved
              }
            }, 750)
          } else {
            activity.requestedOrientation = targetSaved
          }
          if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, true)
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.show(WindowInsetsCompat.Type.systemBars())
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          }
        }
        promise.resolve(true)
      } catch (error: Exception) {
        promise.reject("E_FULLSCREEN_MODE", error.message ?: "Failed to update fullscreen mode.", error)
      }
    }
  }

  private fun permissionSnapshot(): WritableMap {
    val sdk = Build.VERSION.SDK_INT
    var audioGranted = false
    var videoGranted = false
    var partialAccess = false
    val missing = mutableListOf<String>()

    if (sdk >= Build.VERSION_CODES.TIRAMISU) {
      audioGranted =
        ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_MEDIA_AUDIO) ==
          PackageManager.PERMISSION_GRANTED
      videoGranted =
        ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_MEDIA_VIDEO) ==
          PackageManager.PERMISSION_GRANTED
      if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && !videoGranted) {
        partialAccess =
          ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
          ) == PackageManager.PERMISSION_GRANTED
      }
      if (!audioGranted) missing.add(Manifest.permission.READ_MEDIA_AUDIO)
      if (!videoGranted && !partialAccess) missing.add(Manifest.permission.READ_MEDIA_VIDEO)
    } else {
      val legacyGranted =
        ContextCompat.checkSelfPermission(reactContext, Manifest.permission.READ_EXTERNAL_STORAGE) ==
          PackageManager.PERMISSION_GRANTED
      audioGranted = legacyGranted
      videoGranted = legacyGranted
      if (!legacyGranted) missing.add(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    val granted = audioGranted || videoGranted || partialAccess
    return Arguments.createMap().apply {
      putBoolean("granted", granted)
      putBoolean("audioGranted", audioGranted)
      putBoolean("videoGranted", videoGranted)
      putBoolean("partialAccess", partialAccess)
      putInt("missingCount", missing.size)
      putInt("sdkInt", sdk)
    }
  }

  @ReactMethod
  fun getPermissionState(promise: Promise) {
    try {
      promise.resolve(permissionSnapshot())
    } catch (error: Exception) {
      promise.reject("E_MEDIA_PERMISSION", error.message, error)
    }
  }

  @ReactMethod
  fun requestMediaPermissions(promise: Promise) {
    val snapshot = permissionSnapshot()
    if (snapshot.getInt("missingCount") == 0) {
      promise.resolve(snapshot)
      return
    }
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.resolve(snapshot)
      return
    }

    val sdk = Build.VERSION.SDK_INT
    val toRequest = mutableListOf<String>()
    if (sdk >= Build.VERSION_CODES.TIRAMISU) {
      if (!snapshot.getBoolean("audioGranted")) toRequest.add(Manifest.permission.READ_MEDIA_AUDIO)
      if (!snapshot.getBoolean("videoGranted") && !snapshot.getBoolean("partialAccess")) {
        toRequest.add(Manifest.permission.READ_MEDIA_VIDEO)
      }
    } else {
      toRequest.add(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    if (toRequest.isEmpty()) {
      promise.resolve(snapshot)
      return
    }

    mainHandler.post {
      pendingCallback = {
        promise.resolve(permissionSnapshot())
      }
      try {
        ActivityCompat.requestPermissions(activity, toRequest.toTypedArray(), REQUEST_CODE)
      } catch (error: Exception) {
        pendingCallback = null
        promise.reject("E_MEDIA_PERMISSION", error.message, error)
      }
    }
  }

  private data class LocalItem(
    val id: String,
    val uri: String,
    val title: String,
    val artist: String,
    val type: String,
    val mimeType: String,
    val durationMs: Long,
    val sizeBytes: Long,
    val dateModified: Long,
  )

  @ReactMethod
  fun queryLocalMedia(options: ReadableMap?, promise: Promise) {
    val snapshot = permissionSnapshot()
    if (!snapshot.getBoolean("granted")) {
      val denied = Arguments.createMap().apply {
        putArray("items", Arguments.createArray())
        putInt("totalCount", 0)
        putBoolean("hasMore", false)
        putBoolean("permissionRequired", true)
        putMap("permission", snapshot)
      }
      promise.resolve(denied)
      return
    }

    val mediaType = options?.getString("mediaType")?.lowercase() ?: "all"
    val query = options?.getString("query")?.trim()?.lowercase() ?: ""
    val limit = if (options?.hasKey("limit") == true) options.getInt("limit").coerceIn(1, 500) else 120
    val offset = if (options?.hasKey("offset") == true) options.getInt("offset").coerceAtLeast(0) else 0

    executor.execute {
      try {
        val collected = mutableListOf<LocalItem>()
        if ((mediaType == "all" || mediaType == "audio") && snapshot.getBoolean("audioGranted")) {
          collected.addAll(queryAudioStore(query))
        }
        if ((mediaType == "all" || mediaType == "video") &&
          (snapshot.getBoolean("videoGranted") || snapshot.getBoolean("partialAccess"))
        ) {
          collected.addAll(queryVideoStore(query))
        }

        collected.sortByDescending { it.dateModified }
        val total = collected.size
        val safeStart = offset.coerceAtMost(total)
        val safeEnd = (safeStart + limit).coerceAtMost(total)
        val slice = collected.subList(safeStart, safeEnd)

        val itemsArray: WritableArray = Arguments.createArray()
        for (item in slice) {
          itemsArray.pushMap(
            Arguments.createMap().apply {
              putString("id", item.id)
              putString("uri", item.uri)
              putString("name", item.title)
              putString("title", item.title)
              putString("artist", item.artist)
              putString("type", item.type)
              putString("mimeType", item.mimeType)
              putDouble("durationMs", item.durationMs.toDouble())
              putDouble("size", item.sizeBytes.toDouble())
              putDouble("sizeBytes", item.sizeBytes.toDouble())
              putDouble("dateModified", item.dateModified.toDouble())
            },
          )
        }

        val result = Arguments.createMap().apply {
          putArray("items", itemsArray)
          putInt("totalCount", total)
          putBoolean("hasMore", safeEnd < total)
          putBoolean("permissionRequired", false)
          putMap("permission", snapshot)
        }
        mainHandler.post { promise.resolve(result) }
      } catch (error: Exception) {
        mainHandler.post { promise.reject("E_MEDIA_QUERY", error.message ?: "Could not scan local media.", error) }
      }
    }
  }

  private fun queryAudioStore(search: String): List<LocalItem> {
    val results = mutableListOf<LocalItem>()
    val resolver = reactContext.contentResolver
    val projection = arrayOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.Media.TITLE,
      MediaStore.Audio.Media.DISPLAY_NAME,
      MediaStore.Audio.Media.ARTIST,
      MediaStore.Audio.Media.MIME_TYPE,
      MediaStore.Audio.Media.DURATION,
      MediaStore.Audio.Media.SIZE,
      MediaStore.Audio.Media.DATE_MODIFIED,
    )
    val selection = "${MediaStore.Audio.Media.SIZE} > 0 AND ${MediaStore.Audio.Media.DURATION} > 500"
    resolver.query(
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
      projection,
      selection,
      null,
      "${MediaStore.Audio.Media.DATE_MODIFIED} DESC",
    )?.use { cursor ->
      val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
      val titleCol = cursor.getColumnIndex(MediaStore.Audio.Media.TITLE)
      val displayCol = cursor.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME)
      val artistCol = cursor.getColumnIndex(MediaStore.Audio.Media.ARTIST)
      val mimeCol = cursor.getColumnIndex(MediaStore.Audio.Media.MIME_TYPE)
      val durCol = cursor.getColumnIndex(MediaStore.Audio.Media.DURATION)
      val sizeCol = cursor.getColumnIndex(MediaStore.Audio.Media.SIZE)
      val modCol = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED)

      while (cursor.moveToNext()) {
        val rawId = cursor.getLong(idCol)
        val rawTitle = if (titleCol >= 0) cursor.getString(titleCol) else null
        val display = if (displayCol >= 0) cursor.getString(displayCol) else null
        val title = (rawTitle?.takeIf { it.isNotBlank() } ?: display ?: "Audio track").trim()
        val artistRaw = if (artistCol >= 0) cursor.getString(artistCol) else ""
        val artist = if (artistRaw == "<unknown>") "" else artistRaw.orEmpty().trim()
        val mime = (if (mimeCol >= 0) cursor.getString(mimeCol) else null)?.takeIf { it.contains('/') } ?: "audio/mpeg"
        val durationMs = if (durCol >= 0) cursor.getLong(durCol).coerceAtLeast(0L) else 0L
        val sizeBytes = if (sizeCol >= 0) cursor.getLong(sizeCol).coerceAtLeast(0L) else 0L
        val dateMod = if (modCol >= 0) cursor.getLong(modCol).coerceAtLeast(0L) else 0L

        if (search.isNotEmpty()) {
          val hay = "$title $artist $display".lowercase()
          if (!hay.contains(search)) continue
        }

        val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, rawId).toString()
        results.add(
          LocalItem(
            id = "audio:$rawId",
            uri = uri,
            title = title,
            artist = artist,
            type = "audio",
            mimeType = mime,
            durationMs = durationMs,
            sizeBytes = sizeBytes,
            dateModified = dateMod,
          ),
        )
      }
    }
    return results
  }

  private fun queryVideoStore(search: String): List<LocalItem> {
    val results = mutableListOf<LocalItem>()
    val resolver = reactContext.contentResolver
    val projection = arrayOf(
      MediaStore.Video.Media._ID,
      MediaStore.Video.Media.TITLE,
      MediaStore.Video.Media.DISPLAY_NAME,
      MediaStore.Video.Media.MIME_TYPE,
      MediaStore.Video.Media.DURATION,
      MediaStore.Video.Media.SIZE,
      MediaStore.Video.Media.DATE_MODIFIED,
    )
    val selection = "${MediaStore.Video.Media.SIZE} > 0"
    resolver.query(
      MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
      projection,
      selection,
      null,
      "${MediaStore.Video.Media.DATE_MODIFIED} DESC",
    )?.use { cursor ->
      val idCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
      val titleCol = cursor.getColumnIndex(MediaStore.Video.Media.TITLE)
      val displayCol = cursor.getColumnIndex(MediaStore.Video.Media.DISPLAY_NAME)
      val mimeCol = cursor.getColumnIndex(MediaStore.Video.Media.MIME_TYPE)
      val durCol = cursor.getColumnIndex(MediaStore.Video.Media.DURATION)
      val sizeCol = cursor.getColumnIndex(MediaStore.Video.Media.SIZE)
      val modCol = cursor.getColumnIndex(MediaStore.Video.Media.DATE_MODIFIED)

      while (cursor.moveToNext()) {
        val rawId = cursor.getLong(idCol)
        val rawTitle = if (titleCol >= 0) cursor.getString(titleCol) else null
        val display = if (displayCol >= 0) cursor.getString(displayCol) else null
        val title = (rawTitle?.takeIf { it.isNotBlank() } ?: display ?: "Video").trim()
        val mime = (if (mimeCol >= 0) cursor.getString(mimeCol) else null)?.takeIf { it.contains('/') } ?: "video/mp4"
        val durationMs = if (durCol >= 0) cursor.getLong(durCol).coerceAtLeast(0L) else 0L
        val sizeBytes = if (sizeCol >= 0) cursor.getLong(sizeCol).coerceAtLeast(0L) else 0L
        val dateMod = if (modCol >= 0) cursor.getLong(modCol).coerceAtLeast(0L) else 0L

        if (search.isNotEmpty()) {
          val hay = "$title $display".lowercase()
          if (!hay.contains(search)) continue
        }

        val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, rawId).toString()
        results.add(
          LocalItem(
            id = "video:$rawId",
            uri = uri,
            title = title,
            artist = "",
            type = "video",
            mimeType = mime,
            durationMs = durationMs,
            sizeBytes = sizeBytes,
            dateModified = dateMod,
          ),
        )
      }
    }
    return results
  }

  override fun invalidate() {
    executor.shutdownNow()
    super.invalidate()
  }
}
