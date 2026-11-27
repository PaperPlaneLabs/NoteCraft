package app.notetaker.tablet

import android.graphics.Bitmap
import android.graphics.Color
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
import kotlin.math.roundToInt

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
    private fun event(action: Int, x: Float, y: Float, pressure: Float = .5f, tool: Int = MotionEvent.TOOL_TYPE_STYLUS, throughActivity: Boolean = false, afterDispatch: (() -> Unit)? = null): Boolean {
        var handled = false
        instrumentation.runOnMainSync {
            if (action == MotionEvent.ACTION_DOWN) down = SystemClock.uptimeMillis()
            val density = activity.resources.displayMetrics.density
            val origin = IntArray(2); activity.webView.getLocationInWindow(origin)
            val props = MotionEvent.PointerProperties().apply { id = if (tool == MotionEvent.TOOL_TYPE_FINGER) 3 else 7; toolType = tool }
            val coords = MotionEvent.PointerCoords().apply { this.x = x * density + origin[0]; this.y = y * density + origin[1]; this.pressure = pressure; size = .05f }
            val motion = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, 1, arrayOf(props), arrayOf(coords), 0, 0,
                1f, 1f, 0, 0, if (tool == MotionEvent.TOOL_TYPE_STYLUS) InputDevice.SOURCE_STYLUS else InputDevice.SOURCE_TOUCHSCREEN, 0)
            handled = if (throughActivity) activity.dispatchTouchEvent(motion) else activity.ink.dispatch(motion); motion.recycle()
            afterDispatch?.invoke()
        }
        return handled
    }
    private fun palmAndPenEvent(action: Int, penFirst: Boolean = false, pressure: Float = .5f, flags: Int = 0): Boolean {
        var handled = false
        instrumentation.runOnMainSync {
            val density = activity.resources.displayMetrics.density
            val origin = IntArray(2); activity.webView.getLocationInWindow(origin)
            val tools = if (penFirst) listOf(MotionEvent.TOOL_TYPE_STYLUS, MotionEvent.TOOL_TYPE_FINGER)
                else listOf(MotionEvent.TOOL_TYPE_FINGER, MotionEvent.TOOL_TYPE_STYLUS)
            val properties = tools.map { tool -> MotionEvent.PointerProperties().apply { id = if (tool == MotionEvent.TOOL_TYPE_STYLUS) 7 else 3; toolType = tool } }.toTypedArray()
            val coords = tools.map { tool -> MotionEvent.PointerCoords().apply {
                x = (if (tool == MotionEvent.TOOL_TYPE_STYLUS) 180f else 20f) * density + origin[0]
                y = (if (tool == MotionEvent.TOOL_TYPE_STYLUS) 220f else 40f) * density + origin[1]
                this.pressure = if (tool == MotionEvent.TOOL_TYPE_STYLUS) pressure else .8f; size = .05f
            } }.toTypedArray()
            val motion = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, 2, properties, coords, 0, 0,
                1f, 1f, 0, 0, InputDevice.SOURCE_STYLUS, flags)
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
    @Test fun stationaryAndLightTapsProduceVisibleDotsAtThinPenWidth() {
        script("testConfig.surfaces[0].ink.size=1;NotetakerInk.configure(JSON.stringify(testConfig))")
        Thread.sleep(100)
        val pressures = listOf(0f, .01f, .1f, .5f)
        for ((i, pressure) in pressures.withIndex()) {
            assertTrue(event(MotionEvent.ACTION_DOWN, 120f + i * 50, 220f, pressure, throughActivity = true))
            Thread.sleep(20)
            assertTrue(event(MotionEvent.ACTION_UP, 120f + i * 50, 220f, 0f, throughActivity = true))
        }
        await { script("saved.length") == "4" && JSONObject(diagnostics()).getInt("pending") == 0 }
        val measurements = script("JSON.stringify(saved.map(s=>{const p=s.outlines.flat();return {points:s.stroke.points,outlines:s.outlines.length,width:p.length?Math.max(...p.map(p=>p[0]))-Math.min(...p.map(p=>p[0])):0,height:p.length?Math.max(...p.map(p=>p[1]))-Math.min(...p.map(p=>p[1])):0}}))")
        File(activity.getExternalFilesDir(null), "ink-dot-measurements.json").writeText(measurements)
        assertEquals("Every accepted tap must have a visible round dot: $measurements", "true",
            script("saved.every(s=>{const p=s.outlines.flat();return p.length>=3&&Math.max(...p.map(p=>p[0]))-Math.min(...p.map(p=>p[0]))>=1.99&&Math.max(...p.map(p=>p[1]))-Math.min(...p.map(p=>p[1]))>=1.99})"))
    }
    @Test fun dotsRespectNibWidthAndJitterWithoutInflatingMovingStrokes() {
        // A stationary contact with subpixel sensor jitter is still a dot.
        script("testConfig.surfaces[0].ink.size=5;NotetakerInk.configure(JSON.stringify(testConfig))")
        Thread.sleep(100)
        event(MotionEvent.ACTION_DOWN, 150f, 250f, .1f, throughActivity = true)
        event(MotionEvent.ACTION_MOVE, 150.2f, 250.1f, .1f, throughActivity = true)
        event(MotionEvent.ACTION_UP, 150.2f, 250.1f, 0f, throughActivity = true)
        await { script("saved.length") == "1" && JSONObject(diagnostics()).getInt("pending") == 0 }
        assertEquals("true", script("(()=>{const p=saved[0].outlines.flat();return Math.max(...p.map(p=>p[0]))-Math.min(...p.map(p=>p[0]))>=4.99&&Math.max(...p.map(p=>p[1]))-Math.min(...p.map(p=>p[1]))>=4.99})()"))
        assertEquals("No synthetic source points may be added", "3", script("saved[0].stroke.points.length"))
        // A short real dash retains the stock pen thickness instead of becoming a round dot.
        script("testConfig.surfaces[0].ink.size=1;NotetakerInk.configure(JSON.stringify(testConfig))")
        Thread.sleep(100)
        event(MotionEvent.ACTION_DOWN, 200f, 300f, .1f, throughActivity = true)
        event(MotionEvent.ACTION_MOVE, 204f, 300f, .1f, throughActivity = true)
        event(MotionEvent.ACTION_UP, 204f, 300f, 0f, throughActivity = true)
        await { script("saved.length") == "2" && JSONObject(diagnostics()).getInt("pending") == 0 }
        assertEquals("Moving strokes must retain their original thin pen profile", "true",
            script("(()=>{const p=saved[1].outlines.flat();return Math.max(...p.map(p=>p[1]))-Math.min(...p.map(p=>p[1]))<1.5})()"))
    }
    @Test fun dotIsVisibleNativelyOnLiftWhileCanvasHandoffIsBlocked() {
        script("configureTest(3,-4,410)")
        script("testConfig.surfaces[0].ink.size=1;NotetakerInk.configure(JSON.stringify(testConfig));window.deferCanvas=true")
        Thread.sleep(100)
        event(MotionEvent.ACTION_DOWN, 160f, 220f, 0f, throughActivity = true)
        var previewsOnLift = -1
        event(MotionEvent.ACTION_UP, 160f, 220f, 0f, throughActivity = true) {
            previewsOnLift = JSONObject(activity.ink.getDiagnostics()).getInt("dotPreviews")
        }
        assertEquals("Dot must be staged in the same UI dispatch as pen lift", 1, previewsOnLift)
        await { script("deferred.length") == "1" }
        assertEquals("Canvas has deliberately not received any ink", "0", script("saved.length"))
        Thread.sleep(60)
        val density = activity.resources.displayMetrics.density
        val origin = IntArray(2); instrumentation.runOnMainSync { activity.webView.getLocationInWindow(origin) }
        val x = (163f * density + origin[0]).roundToInt(); val y = (216f * density + origin[1]).roundToInt()
        val screenshot = instrumentation.uiAutomation.takeScreenshot()
        var blue = 0
        for (dy in -10..10) for (dx in -10..10) {
            val pixel = screenshot.getPixel(x + dx, y + dy)
            if (Color.red(pixel) < 100 && Color.green(pixel) in 80..200 && Color.blue(pixel) > 150) blue++
        }
        File(activity.getExternalFilesDir(null), "ink-dot-before-canvas.png").outputStream().use { screenshot.compress(Bitmap.CompressFormat.PNG, 100, it) }
        screenshot.recycle()
        assertTrue("The full-size native dot must be visible before canvas painting ($blue blue pixels)", blue >= 10)
        assertEquals(1, JSONObject(diagnostics()).getInt("dotPreviews"))
        script("window.deferCanvas=false;deferred.splice(0).forEach(commitTestStroke)")
        await { script("saved.length") == "1" && JSONObject(diagnostics()).getInt("pending") == 0 }
        assertEquals("Native dot survives until the canvas frame is acknowledged, then is removed", 0, JSONObject(diagnostics()).getInt("dotPreviews"))
    }
    @Test fun dotsStartWhilePalmRemainsOnScreen() {
        assertFalse(event(MotionEvent.ACTION_DOWN, 20f, 40f, tool = MotionEvent.TOOL_TYPE_FINGER))
        for (i in 0..4) {
            assertTrue("Pen contact must start even with a palm pointer already down",
                palmAndPenEvent(MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), pressure = 0f))
            assertTrue(palmAndPenEvent(MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), pressure = 0f))
        }
        await { script("saved.length") == "5" && JSONObject(diagnostics()).getInt("pending") == 0 }
        assertEquals("true", script("saved.every(s=>s.outlines.length>0&&s.stroke.points.length>=1&&s.stroke.points.length<=2)"))
        assertEquals("true", script("saved.every(s=>Math.abs(s.stroke.points[0][0]-(180-testConfig.surfaces[0].rect.left)*820/(testConfig.surfaces[0].rect.right-testConfig.surfaces[0].rect.left))<.1)"))
        assertFalse(event(MotionEvent.ACTION_UP, 20f, 40f, tool = MotionEvent.TOOL_TYPE_FINGER))
    }
    @Test fun penSurvivesPointerReorderingAndCancelledPalmLift() {
        assertFalse(event(MotionEvent.ACTION_DOWN, 20f, 40f, tool = MotionEvent.TOOL_TYPE_FINGER))
        assertTrue(palmAndPenEvent(MotionEvent.ACTION_POINTER_DOWN, penFirst = true))
        assertTrue(palmAndPenEvent(MotionEvent.ACTION_MOVE))
        // The cancelled pointer is the palm (index 0), not the active stylus (id 7).
        assertTrue(palmAndPenEvent(MotionEvent.ACTION_POINTER_UP, flags = MotionEvent.FLAG_CANCELED))
        assertTrue(event(MotionEvent.ACTION_UP, 180f, 220f, 0f))
        await { script("saved.length") == "1" && JSONObject(diagnostics()).getInt("pending") == 0 }
        assertEquals(0, JSONObject(diagnostics()).getInt("cancelled"))
        assertEquals("true", script("saved[0].outlines.length>0"))
    }
    @Test fun cancelledPenTapWithPalmIsDiscarded() {
        assertFalse(event(MotionEvent.ACTION_DOWN, 20f, 40f, tool = MotionEvent.TOOL_TYPE_FINGER))
        assertTrue(palmAndPenEvent(MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT)))
        assertTrue(palmAndPenEvent(MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), flags = MotionEvent.FLAG_CANCELED))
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
    @Test fun viewportResizeReleasesGraphicsMemory() {
        fun memory(): android.os.Debug.MemoryInfo = android.os.Debug.MemoryInfo().also { android.os.Debug.getMemoryInfo(it) }
        event(MotionEvent.ACTION_DOWN, 160f, 240f)
        event(MotionEvent.ACTION_MOVE, 180f, 260f)
        event(MotionEvent.ACTION_UP, 200f, 270f, 0f)
        await { script("saved.length") == "1" && JSONObject(diagnostics()).getInt("pending") == 0 }
        lateinit var inkView: androidx.ink.authoring.InProgressStrokesView
        instrumentation.runOnMainSync {
            fun find(view: android.view.View): androidx.ink.authoring.InProgressStrokesView? {
                if (view is androidx.ink.authoring.InProgressStrokesView) return view
                if (view is android.view.ViewGroup) for (i in 0 until view.childCount) find(view.getChildAt(i))?.let { return it }
                return null
            }
            inkView = find(activity.window.decorView)!!
            assertEquals(activity.webView.width, inkView.width)
            assertEquals(activity.webView.height, inkView.height)
        }
        val viewportWidth = inkView.width
        val viewportHeight = inkView.height
        val before = memory()
        val samples = JSONArray()
        var growth = 0
        // Scrolling changes the clipped surface height without changing pages or strokes.
        // 1.0.0 retains old front buffers and can consume GB even while the pen is idle.
        for (i in 1..100) {
            script("testConfig.surfaces[0].clip.bottom=testConfig.surfaces[0].rect.bottom-${i % 2 * 10};NotetakerInk.configure(JSON.stringify(testConfig))")
            Thread.sleep(50)
            assertEquals("Page clipping must not resize the native buffers", viewportWidth, inkView.width)
            assertEquals("Page clipping must not resize the native buffers", viewportHeight, inkView.height)
            if (i % 10 == 0) {
                val current = memory()
                growth = current.totalPss - before.totalPss
                samples.put(JSONObject().put("resizes", i).put("pssKb", current.totalPss)
                    .put("graphicsKb", current.getMemoryStat("summary.graphics").toInt()))
                File(activity.getExternalFilesDir(null), "ink-resize-memory.json").writeText(samples.toString(2))
                if (growth >= 128 * 1024) break
            }
        }
        assertTrue("Viewport changes must release old graphics buffers: $samples", growth < 128 * 1024)
        event(MotionEvent.ACTION_DOWN, 160f, 240f)
        event(MotionEvent.ACTION_MOVE, 180f, 260f)
        event(MotionEvent.ACTION_UP, 200f, 270f, 0f)
        await { script("saved.length") == "2" && JSONObject(diagnostics()).getInt("pending") == 0 }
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
