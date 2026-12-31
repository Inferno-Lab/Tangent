package com.tangent.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.media.ThumbnailUtils
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Size
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.concurrent.thread

class MainActivity : FlutterActivity() {
    private var upiResult: MethodChannel.Result? = null

    // The app's splash takes over from the phone's launch screen at once: Android's own way out fades the logo away and back in.
    override fun onCreate(savedInstanceState: Bundle?) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.setOnExitAnimationListener { it.remove() }
        super.onCreate(savedInstanceState)
    }

    // A fee paid in Google Pay or another UPI app: only an activity started for its result is told what the app answered.
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "tangent/upi").setMethodCallHandler { call, result ->
            val url = call.argument<String>("url")
            when {
                call.method != "pay" -> result.notImplemented()
                url == null || !url.startsWith("upi://pay?") -> result.error("bad_link", null, null)
                upiResult != null -> result.error("busy", null, null)
                else -> {
                    val pay = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    val open = if (call.argument<Boolean>("googlePay") == true) pay.setPackage(GOOGLE_PAY) else Intent.createChooser(pay, null)
                    if (pay.resolveActivity(packageManager) == null) {
                        result.error("no_app", null, null)
                    } else {
                        try {
                            upiResult = result
                            startActivityForResult(open, UPI_REQUEST)
                        } catch (e: ActivityNotFoundException) {
                            upiResult = null
                            result.error("no_app", null, null)
                        }
                    }
                }
            }
        }
        // The small picture lists show for a photo or a video, made off the main thread by Android itself.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "tangent/media").setMethodCallHandler { call, result ->
            val path = call.argument<String>("path")
            if (call.method != "picture" || path == null) {
                result.notImplemented()
            } else {
                thread {
                    val jpeg = try { smallPicture(File(path)) } catch (e: Exception) { null }
                    runOnUiThread { result.success(jpeg) }
                }
            }
        }
    }

    /** A JPEG of at most 480 pixels a side; null where the phone cannot make one (a photo before Android 10: the photo itself shows). */
    private fun smallPicture(file: File): ByteArray? {
        val video = file.extension.lowercase() in setOf("mp4", "mov", "webm")
        val picture = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ->
                if (video) ThumbnailUtils.createVideoThumbnail(file, Size(480, 480), null) else ThumbnailUtils.createImageThumbnail(file, Size(480, 480), null)
            video -> {
                val reader = MediaMetadataRetriever()
                try { reader.setDataSource(file.path); reader.getFrameAtTime(1_000_000) } finally { reader.release() }
            }
            else -> null
        } ?: return null
        val shrink = minOf(1f, 480f / maxOf(picture.width, picture.height))
        val small = Bitmap.createScaledBitmap(picture, maxOf(1, (picture.width * shrink).toInt()), maxOf(1, (picture.height * shrink).toInt()), true)
        return ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != UPI_REQUEST) return super.onActivityResult(requestCode, resultCode, data)
        // Null when the family backed out, or the app says nothing.
        upiResult?.success(data?.getStringExtra("response"))
        upiResult = null
    }

    // Back on a root screen (sign-in, the first-run steps, Home's "leave") goes to the background, as Android does for an
    // app's first screen since Android 12, instead of finishing the activity: a finished activity whose engine a plugin
    // still held came back as a black screen until the app was closed and opened again.
    override fun popSystemNavigator(): Boolean {
        moveTaskToBack(true)
        return true
    }

    private companion object {
        const val GOOGLE_PAY = "com.google.android.apps.nbu.paisa.user"
        const val UPI_REQUEST = 7401
    }
}
