package com.tangent.app

import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    // Back on a root screen (sign-in, the first-run steps, Home's "leave") goes to the background, as Android does for an
    // app's first screen since Android 12, instead of finishing the activity: a finished activity whose engine a plugin
    // still held came back as a black screen until the app was closed and opened again.
    override fun popSystemNavigator(): Boolean {
        moveTaskToBack(true)
        return true
    }
}
