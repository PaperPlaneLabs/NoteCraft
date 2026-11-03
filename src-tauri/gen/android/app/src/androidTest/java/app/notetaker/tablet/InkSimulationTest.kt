package app.notetaker.tablet

import android.graphics.Bitmap
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.sin

@RunWith(AndroidJUnit4::class)
class InkSimulationTest {
    private lateinit var scenario: ActivityScenario<InkSimulationActivity>
    private lateinit var activity: InkSimulationActivity
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private var down = 0L

    @Before fun setup() {
        scenario = ActivityScenario.launch(InkSimulationActivity::class.java)
        scenario.onActivity { activity = it }
        await { script("window.ready===true") == "true" }
        var url: String? = null
        instrumentation.runOnMainSync { url = activity.webView.url }
        assertEquals("http://tauri.localhost/", url)
        script("configureTest()")
        await { JSONObject(diagnostics()).optInt("surfaces", 0) == 1 }
    }
    @After fun teardown() { scenario.close() }
    private fun script(expression: String): String {
        var value = "null"; val latch = CountDownLatch(1)
        instrumentation.runOnMainSync { activity.webView.evaluateJavascript(expression) { value = it; latch.countDown() } }
        check(latch.await(5, TimeUnit.SECONDS)) { "WebView evaluation timed out" }; return value
    }
    private fun diagnostics(): String {
        var result = "{}"; instrumentation.runOnMainSync { result = activity.ink.getDiagnostics() }; return result
    }
    private fun await(condition: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + 8000
        while (SystemClock.uptimeMillis() < deadline) { if (condition()) return; Thread.sleep(30) }
        fail("Condition timed out. Native diagnostics: ${diagnostics()}")
    }
    private fun event(action: Int, x: Float, y: Float, pressure: Float = .5f, tool: Int = MotionEvent.TOOL_TYPE_STYLUS): Boolean {
        var handled = false
        instrumentation.runOnMainSync {
            if (action == MotionEvent.ACTION_DOWN) down = SystemClock.uptimeMillis()
            val density = activity.resources.displayMetrics.density
            val origin = IntArray(2); activity.webView.getLocationInWindow(origin)
            val props = MotionEvent.PointerProperties().apply { id = 7; toolType = tool }
            val coords = MotionEvent.PointerCoords().apply { this.x = x * density + origin[0]; this.y = y * density + origin[1]; this.pressure = pressure; size = .05f }
            val motion = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, 1, arrayOf(props), arrayOf(coords), 0, 0,
                1f, 1f, 0, 0, if (tool == MotionEvent.TOOL_TYPE_STYLUS) InputDevice.SOURCE_STYLUS else InputDevice.SOURCE_TOUCHSCREEN, 0)
            handled = activity.ink.dispatch(motion); motion.recycle()
        }
        return handled
    }
    @Test fun liveStrokeHandsOffRealPointsAndVectorsWithoutNotebookWrites() {
        assertTrue(event(MotionEvent.ACTION_DOWN, 100f, 240f, .2f))
        for (i in 1..180) { event(MotionEvent.ACTION_MOVE, 100f + i * 2, 240f + sin(i / 12f) * 45, .2f + i / 250f); Thread.sleep(4) }
        val directory = activity.getExternalFilesDir(null)!!
        instrumentation.uiAutomation.takeScreenshot().also { bitmap -> File(directory, "ink-live.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }; bitmap.recycle() }
        assertTrue(event(MotionEvent.ACTION_UP, 460f, 240f + sin(15f) * 45, 0f))
        await { script("saved.length") == "1" && JSONObject(diagnostics()).getInt("pending") == 0 }
        val saved = JSONObject(script("JSON.stringify(saved[0])").let { JSONArray("[$it]").getString(0) })
        assertEquals(182, saved.getJSONObject("stroke").getJSONArray("points").length())
        assertTrue(saved.getJSONArray("outlines").length() > 0)
        assertEquals(1, JSONObject(diagnostics()).getInt("completed"))
        assertTrue(script("(()=>{let d=document.querySelector('canvas').getContext('2d').getImageData(0,0,document.querySelector('canvas').width,document.querySelector('canvas').height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n>100})()") == "true")
        instrumentation.uiAutomation.takeScreenshot().also { bitmap -> File(directory, "ink-saved.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }; bitmap.recycle() }
        File(directory, "ink-diagnostics.json").writeText(diagnostics())
    }
    @Test fun cancellationDiscardsTheStroke() {
        event(MotionEvent.ACTION_DOWN, 120f, 180f)
        event(MotionEvent.ACTION_MOVE, 200f, 220f)
        event(MotionEvent.ACTION_CANCEL, 200f, 220f)
        await { JSONObject(diagnostics()).getInt("cancelled") == 1 }
        assertEquals("0", script("saved.length"))
        assertEquals(0, JSONObject(diagnostics()).getInt("pending"))
    }
    @Test fun rapidStrokesAreDeliveredOnceAndReleaseTheNativeLayer() {
        for (i in 0..4) {
            event(MotionEvent.ACTION_DOWN, 100f + i * 40, 350f)
            event(MotionEvent.ACTION_MOVE, 120f + i * 40, 390f)
            event(MotionEvent.ACTION_UP, 130f + i * 40, 400f, 0f)
        }
        await { script("saved.length") == "5" && JSONObject(diagnostics()).getInt("pending") == 0 }
        assertEquals("5", script("new Set(saved.map(s=>s.token)).size"))
        assertEquals(5, JSONObject(diagnostics()).getInt("completed"))
    }
    @Test fun fingerToolbarAndDisabledModeRemainInWebView() {
        assertFalse(event(MotionEvent.ACTION_DOWN, 120f, 180f, tool = MotionEvent.TOOL_TYPE_FINGER))
        assertFalse(event(MotionEvent.ACTION_DOWN, 120f, 40f))
        script("NotetakerInk.configure(JSON.stringify({...testConfig,surfaces:[]}))")
        await { JSONObject(diagnostics()).getInt("surfaces") == 0 }
        assertFalse(event(MotionEvent.ACTION_DOWN, 120f, 180f))
    }
    @Test fun screenOffsetIsAppliedBeforePageScaling() {
        script("configureTest(3,-4,410)")
        Thread.sleep(100)
        event(MotionEvent.ACTION_DOWN, 140f, 200f)
        event(MotionEvent.ACTION_MOVE, 160f, 220f)
        event(MotionEvent.ACTION_UP, 160f, 220f, 0f)
        await { script("saved.length") == "1" }
        assertTrue(script("Math.abs(saved[0].stroke.points[0][0]-(140-testConfig.surfaces[0].rect.left+3)*410/(testConfig.surfaces[0].rect.right-testConfig.surfaces[0].rect.left))<.1") == "true")
        assertTrue(script("Math.abs(saved[0].stroke.points[0][1]-(200-testConfig.surfaces[0].rect.top-4)*testConfig.surfaces[0].height/(testConfig.surfaces[0].rect.bottom-testConfig.surfaces[0].rect.top))<.1") == "true")
    }
}
