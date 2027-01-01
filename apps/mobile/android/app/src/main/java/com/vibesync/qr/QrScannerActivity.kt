package com.vibesync.qr

import android.app.Activity
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.util.EnumMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class QrScannerActivity : AppCompatActivity() {

  companion object {
    const val EXTRA_TITLE = "qr_title"
    const val EXTRA_HINT = "qr_hint"
    const val EXTRA_QR_VALUE = "qr_value"
    const val EXTRA_QR_FORMAT = "qr_format"
  }

  private lateinit var previewView: PreviewView
  private lateinit var cameraExecutor: ExecutorService
  private var camera: Camera? = null
  private var torchEnabled = false
  private val decoded = AtomicBoolean(false)

  private val qrReader = QRCodeReader()
  private val decodeHints = EnumMap<DecodeHintType, Any>(DecodeHintType::class.java).apply {
    put(DecodeHintType.POSSIBLE_FORMATS, listOf(BarcodeFormat.QR_CODE))
    put(DecodeHintType.TRY_HARDER, true)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val titleText = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
      ?: "Scan Room QR"
    val hintText = intent.getStringExtra(EXTRA_HINT)?.takeIf { it.isNotBlank() }
      ?: "Point your camera at a VibeSync room QR code."

    val root = FrameLayout(this).apply {
      setBackgroundColor(Color.BLACK)
    }

    previewView = PreviewView(this).apply {
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT,
      )
      implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    }
    root.addView(previewView)

    val reticle = ViewfinderOverlay(this)
    root.addView(
      reticle,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT,
      ),
    )

    val topHeader = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(24), dp(52), dp(24), dp(12))
    }
    val titleView = TextView(this).apply {
      text = titleText
      setTextColor(Color.parseColor("#F1F3F5"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
      setTypeface(typeface, android.graphics.Typeface.BOLD)
      gravity = Gravity.CENTER
    }
    val hintView = TextView(this).apply {
      text = hintText
      setTextColor(Color.parseColor("#B8BDC4"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      gravity = Gravity.CENTER
      setPadding(0, dp(6), 0, 0)
    }
    topHeader.addView(titleView)
    topHeader.addView(hintView)
    root.addView(
      topHeader,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.TOP,
      ),
    )

    val actionsRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
      setPadding(dp(24), dp(16), dp(24), dp(42))
    }

    val torchBtn = makePillButton("Flash off", "#1A1C23", "#F1F3F5") { btn ->
      val activeCamera = camera ?: return@makePillButton
      if (!activeCamera.cameraInfo.hasFlashUnit()) return@makePillButton
      torchEnabled = !torchEnabled
      activeCamera.cameraControl.enableTorch(torchEnabled)
      btn.text = if (torchEnabled) "Flash on" else "Flash off"
    }
    val cancelBtn = makePillButton("Cancel", "#FD8549", "#000000") {
      setResult(Activity.RESULT_CANCELED)
      finish()
    }

    actionsRow.addView(
      torchBtn,
      LinearLayout.LayoutParams(0, dp(48), 1f).apply { rightMargin = dp(10) },
    )
    actionsRow.addView(
      cancelBtn,
      LinearLayout.LayoutParams(0, dp(48), 1f).apply { leftMargin = dp(10) },
    )

    root.addView(
      actionsRow,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.BOTTOM,
      ),
    )

    setContentView(root)
    cameraExecutor = Executors.newSingleThreadExecutor()
    startCamera()
  }

  private fun makePillButton(
    label: String,
    bgHex: String,
    fgHex: String,
    onClick: (TextView) -> Unit,
  ): TextView {
    return TextView(this).apply {
      text = label
      setTextColor(Color.parseColor(fgHex))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      setTypeface(typeface, android.graphics.Typeface.BOLD)
      gravity = Gravity.CENTER
      background = android.graphics.drawable.GradientDrawable().apply {
        setColor(Color.parseColor(bgHex))
        cornerRadius = dp(24).toFloat()
        setStroke(dp(1), Color.parseColor("#33F1F3F5"))
      }
      setOnClickListener { onClick(this) }
    }
  }

  private fun startCamera() {
    val providerFuture = ProcessCameraProvider.getInstance(this)
    providerFuture.addListener({
      try {
        val cameraProvider = providerFuture.get()
        val preview = Preview.Builder().build().also {
          it.surfaceProvider = previewView.surfaceProvider
        }
        val analyzer = ImageAnalysis.Builder()
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .build()
        analyzer.setAnalyzer(cameraExecutor) { image ->
          analyzeFrame(image)
        }
        cameraProvider.unbindAll()
        camera = cameraProvider.bindToLifecycle(
          this,
          CameraSelector.DEFAULT_BACK_CAMERA,
          preview,
          analyzer,
        )
      } catch (_: Exception) {
        setResult(Activity.RESULT_CANCELED)
        finish()
      }
    }, ContextCompat.getMainExecutor(this))
  }

  private fun analyzeFrame(image: ImageProxy) {
    if (decoded.get()) {
      image.close()
      return
    }
    try {
      val plane = image.planes.firstOrNull() ?: return
      val width = image.width
      val height = image.height
      if (width <= 0 || height <= 0) return

      val rowStride = plane.rowStride
      val buffer = plane.buffer
      val yBytes = ByteArray(width * height)
      if (rowStride == width) {
        buffer.get(yBytes, 0, yBytes.size)
      } else {
        for (row in 0 until height) {
          buffer.position(row * rowStride)
          buffer.get(yBytes, row * width, width)
        }
      }

      val cropSize = (minOf(width, height) * 0.72).toInt().coerceAtLeast(1)
      val left = (width - cropSize) / 2
      val top = (height - cropSize) / 2
      val source = PlanarYUVLuminanceSource(
        yBytes,
        width,
        height,
        left,
        top,
        cropSize,
        cropSize,
        false,
      )

      val result = try {
        qrReader.decode(BinaryBitmap(HybridBinarizer(source)), decodeHints)
      } catch (_: Exception) {
        try {
          qrReader.decode(BinaryBitmap(HybridBinarizer(source.invert())), decodeHints)
        } catch (_: Exception) {
          null
        }
      } finally {
        qrReader.reset()
      }

      val rawText = result?.text?.trim()
      if (!rawText.isNullOrEmpty() && decoded.compareAndSet(false, true)) {
        runOnUiThread {
          val data = Intent().apply {
            putExtra(EXTRA_QR_VALUE, rawText)
            putExtra(EXTRA_QR_FORMAT, result.barcodeFormat?.name ?: "QR_CODE")
          }
          setResult(Activity.RESULT_OK, data)
          finish()
        }
      }
    } catch (_: Exception) {
      // Ignore individual malformed frame and continue scanning next camera frame.
    } finally {
      image.close()
    }
  }

  override fun onDestroy() {
    super.onDestroy()
    if (::cameraExecutor.isInitialized) {
      cameraExecutor.shutdownNow()
    }
  }

  private fun dp(value: Int): Int =
    (value * resources.displayMetrics.density).toInt()

  private class ViewfinderOverlay(context: android.content.Context) : View(context) {
    private val scrimPaint = Paint().apply {
      color = Color.parseColor("#99000000")
      style = Paint.Style.FILL
    }
    private val clearPaint = Paint().apply {
      xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
    }
    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#FD8549")
      style = Paint.Style.STROKE
      strokeWidth = 6f * resources.displayMetrics.density
      strokeCap = Paint.Cap.ROUND
    }
    private val boxRect = RectF()

    init {
      setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), scrimPaint)

      val side = minOf(width, height) * 0.66f
      val left = (width - side) / 2f
      val top = (height - side) / 2f
      boxRect.set(left, top, left + side, top + side)

      val radius = 20f * resources.displayMetrics.density
      canvas.drawRoundRect(boxRect, radius, radius, clearPaint)

      val len = side * 0.14f
      // Top-left
      canvas.drawLine(left, top + len, left, top, cornerPaint)
      canvas.drawLine(left, top, left + len, top, cornerPaint)
      // Top-right
      canvas.drawLine(left + side - len, top, left + side, top, cornerPaint)
      canvas.drawLine(left + side, top, left + side, top + len, cornerPaint)
      // Bottom-left
      canvas.drawLine(left, top + side - len, left, top + side, cornerPaint)
      canvas.drawLine(left, top + side, left + len, top + side, cornerPaint)
      // Bottom-right
      canvas.drawLine(left + side - len, top + side, left + side, top + side, cornerPaint)
      canvas.drawLine(left + side, top + side - len, left + side, top + side, cornerPaint)
    }
  }
}
