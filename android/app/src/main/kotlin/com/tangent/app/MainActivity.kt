package com.tangent.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var upiResult: MethodChannel.Result? = null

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
