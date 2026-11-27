package app.notetaker.tablet

import android.os.Bundle
import android.net.Uri
import java.util.concurrent.ConcurrentLinkedQueue
import androidx.activity.enableEdgeToEdge
import android.view.KeyEvent
import android.view.MotionEvent
import android.webkit.WebView
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.util.Log

class MainActivity : TauriActivity() {
  private var stylusWebView: WebView? = null
  private var inkController: InkController? = null
  private val incomingPdfs = ConcurrentLinkedQueue<Uri>()
  private var penReceiverRegistered = false
  private val penReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == "com.oplus.ipemanager.action.PENCIL_DOUBLE_CLICK") {
        Log.i("NotetakerStylus", "OnePlus double-tap received")
        stylusShortcut()
      }
    }
  }

  private fun stylusShortcut() {
    inkController?.finishActive()
    stylusWebView?.evaluateJavascript("window.dispatchEvent(new Event('notetaker-stylus-shortcut'))", null)
  }

  override fun onResume() {
    super.onResume()
    val filter = IntentFilter("com.oplus.ipemanager.action.PENCIL_DOUBLE_CLICK")
    // Restrict delivery to OnePlus system components that hold this sender permission.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(penReceiver, filter, "com.oplus.permission.safe.IOT", null, Context.RECEIVER_EXPORTED)
    } else {
      registerReceiver(penReceiver, filter, "com.oplus.permission.safe.IOT", null)
    }
    penReceiverRegistered = true
  }

  override fun onPause() {
    inkController?.pause()
    if (penReceiverRegistered) { unregisterReceiver(penReceiver); penReceiverRegistered = false }
    super.onPause()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    stylusWebView = webView
    inkController = InkController(this, webView)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (inkController?.dispatch(event) == true) return true
    return super.dispatchTouchEvent(event)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.keyCode == KeyEvent.KEYCODE_STYLUS_BUTTON_PRIMARY || event.keyCode == KeyEvent.KEYCODE_STYLUS_BUTTON_SECONDARY) {
      if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
        stylusShortcut()
      }
      return true
    }
    return super.dispatchKeyEvent(event)
  }
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    receivePdf(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    receivePdf(intent)
  }

  internal fun takePdfUri(): Uri? = incomingPdfs.poll()

  private fun receivePdf(incoming: Intent?) {
    if (incoming?.action != Intent.ACTION_VIEW || incoming.type?.let { it != "application/pdf" } == true) return
    val uri = incoming.data ?: return
    if (uri.scheme != "content") return
    incomingPdfs.offer(uri)
    stylusWebView?.evaluateJavascript("window.dispatchEvent(new Event('notetaker-open-pdf'))", null)
  }
}
