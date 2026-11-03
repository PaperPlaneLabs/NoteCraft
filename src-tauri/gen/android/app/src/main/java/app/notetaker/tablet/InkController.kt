package app.notetaker.tablet

import android.app.Activity
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Path
import android.graphics.RectF
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.authoring.InProgressStrokesFinishedListener
import androidx.ink.authoring.InProgressStrokesView
import androidx.ink.brush.Brush
import androidx.ink.brush.StockBrushes
import androidx.ink.geometry.MutableVec
import androidx.ink.strokes.Stroke
import androidx.ink.strokes.StrokeInput
import androidx.input.motionprediction.MotionEventPredictor
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.pow

/** Live pen input stays on Android; only completed vectors cross the WebView bridge. */
class InkController(private val activity: Activity, private val webView: WebView) {
    private data class Surface(val id: String, val pageId: String, val rect: RectF, val clip: RectF,
        val width: Float, val height: Float, val size: Float, val color: String,
        val pressure: Boolean, val response: Float, val minimum: Float, val offsetX: Float, val offsetY: Float)
    private data class Pending(val token: String, val surface: Surface, val layer: Layer)
    private class Layer(val view: InProgressStrokesView, var surface: Surface) {
        val pending = mutableMapOf<InProgressStrokeId, Pending>()
        var left = 0f
        var top = 0f
    }
    private data class Active(val layer: Layer, val id: InProgressStrokeId, val pointerId: Int,
        val predictor: MotionEventPredictor, var last: MotionEvent)

    private val root = FrameLayout(activity).apply { isClickable = false; isFocusable = false }
    private val layers = mutableMapOf<String, Layer>()
    private var surfaces = emptyList<Surface>()
    private var excluded = emptyList<RectF>()
    private var density = activity.resources.displayMetrics.density
    private var active: Active? = null
    private var awaitingIdle = false
    private var packets = 0
    private var completed = 0
    private var cancelled = 0
    private var nativeWorkNs = 0L
    private var inputAgeMs = 0L
    @Volatile private var diagnostics = "{}"

    init {
        webView.addJavascriptInterface(this, "NotetakerInk")
        // Wry invokes onWebViewCreate before setContentView attaches the WebView.
        webView.post { attachRoot() }
    }
    private fun attachRoot() {
        if (root.parent == null) (webView.parent as? ViewGroup)?.addView(root, ViewGroup.LayoutParams(-1, -1))
    }

    @JavascriptInterface fun configure(json: String) {
        if (json.length > 256_000) return
        activity.runOnUiThread {
            if (!trustedPage()) return@runOnUiThread
            try {
                attachRoot()
                val data = JSONObject(json)
                density = data.getDouble("density").toFloat().coerceIn(0.5f, 8f)
                excluded = data.getJSONArray("excluded").let { a -> (0 until a.length()).map { rect(a.getJSONObject(it)) } }
                surfaces = data.getJSONArray("surfaces").let { a -> (0 until a.length()).map { index ->
                    val item = a.getJSONObject(index)
                    val ink = item.getJSONObject("ink")
                    val stylus = item.getJSONObject("stylus")
                    require(item.getString("tool") == "pen" && ink.getString("nib") == "round" && ink.getDouble("opacity") == 1.0)
                    Surface(item.getString("id"), item.getString("pageId"), rect(item.getJSONObject("rect")), rect(item.getJSONObject("clip")),
                        positive(item, "width"), positive(item, "height"), positive(ink, "size").coerceAtMost(100f), ink.getString("color"),
                        stylus.getBoolean("pressureEnabled"), positive(stylus, "pressureResponse").coerceIn(.5f, 2f),
                        stylus.getDouble("minimumPressure").toFloat().coerceIn(0f, .1f),
                        stylus.getDouble("offsetX").toFloat().coerceIn(-20f, 20f), stylus.getDouble("offsetY").toFloat().coerceIn(-20f, 20f))
                } }
                // A tool/page/viewport change finishes the current stroke using its original settings.
                active?.let { if (surfaces.find { s -> s.id == it.layer.surface.id } != it.layer.surface) finishActive() }
                for ((id, layer) in layers.toMap()) {
                    val surface = surfaces.find { it.id == id }
                    if (layer.pending.isEmpty()) {
                        if (surface == null) { root.removeView(layer.view); layers.remove(id) }
                        else layout(layer, surface)
                    }
                }
                for (surface in surfaces) if (!layers.containsKey(surface.id)) createLayer(surface)
                publishDiagnostics()
            } catch (error: Exception) {
                surfaces = emptyList()
                cancelActive()
                Log.e("NotetakerInk", "Cannot configure native ink", error)
            }
        }
    }

    @JavascriptInterface fun acknowledge(token: String) {
        activity.runOnUiThread {
            // The WebView confirms its new canvas frame before the opaque native copy disappears.
            webView.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    for ((id, layer) in layers.toMap()) {
                        val ids = layer.pending.filterValues { it.token == token }.keys.toSet()
                        if (ids.isEmpty()) continue
                        layer.view.removeFinishedStrokes(ids)
                        for (strokeId in ids) layer.pending.remove(strokeId)
                        if (layer.pending.isEmpty()) {
                            if (Build.VERSION.SDK_INT >= 35) layer.view.requestedFrameRate = 0f
                            val surface = surfaces.find { it.id == id }
                            if (surface == null) { root.removeView(layer.view); layers.remove(id) }
                            else layout(layer, surface)
                        }
                    }
                    publishDiagnostics()
                    idleIfReady()
                }
            })
            webView.invalidate()
        }
    }

    @JavascriptInterface fun finish() { activity.runOnUiThread { awaitingIdle = true; finishActive(); idleIfReady() } }
    @JavascriptInterface fun getDiagnostics(): String = diagnostics

    private fun trustedPage() = webView.url?.let { it == "http://tauri.localhost/" || it == "https://tauri.localhost/" } == true
    private fun rect(data: JSONObject): RectF {
        val values = listOf("left", "top", "right", "bottom").map { data.getDouble(it).toFloat().also { n -> require(n.isFinite()) } }
        return RectF(values[0], values[1], values[2], values[3])
    }
    private fun positive(data: JSONObject, key: String) = data.getDouble(key).toFloat().also { require(it.isFinite() && it > 0) }
    private fun windowOrigin(view: android.view.View): IntArray = IntArray(2).also { view.getLocationInWindow(it) }
    private fun createLayer(surface: Surface) {
        val view = InProgressStrokesView(activity)
        val layer = Layer(view, surface)
        layers[surface.id] = layer
        root.addView(view)
        view.addFinishedStrokesListener(object : InProgressStrokesFinishedListener {
            override fun onStrokesFinished(strokes: Map<InProgressStrokeId, Stroke>) {
                for ((id, stroke) in strokes) {
                    val pending = layer.pending[id] ?: continue
                    completed++
                    val input = StrokeInput()
                    val points = JSONArray()
                    for (i in 0 until stroke.inputs.size) {
                        stroke.inputs.populate(i, input)
                        points.put(JSONArray().put(input.x).put(input.y).put(if (input.hasPressure) input.pressure else .5f))
                    }
                    val outlines = JSONArray()
                    val vector = MutableVec()
                    for (group in 0 until stroke.shape.getRenderGroupCount()) {
                        for (outline in 0 until stroke.shape.getOutlineCount(group)) {
                            val ring = JSONArray()
                            for (vertex in 0 until stroke.shape.getOutlineVertexCount(group, outline)) {
                                stroke.shape.populateOutlinePosition(group, outline, vertex, vector)
                                ring.put(JSONArray().put(vector.x).put(vector.y))
                            }
                            if (ring.length() >= 3) outlines.put(ring)
                        }
                    }
                    val source = pending.surface
                    val saved = JSONObject().put("id", pending.token).put("tool", "pen").put("color", source.color)
                        .put("size", source.size).put("opacity", 1).put("pressure", source.pressure).put("nib", "round")
                        .put("streamline", 0).put("constantWidth", !source.pressure).put("points", points)
                    emit("notetaker-native-ink-finished", JSONObject().put("surfaceId", source.id).put("pageId", source.pageId)
                        .put("token", pending.token).put("stroke", saved).put("outlines", outlines))
                    Log.i("NotetakerInk", "Finished ${pending.token}: ${points.length()} real points, ${outlines.length()} outlines")
                }
                publishDiagnostics()
            }
        })
        layout(layer, surface)
        view.post { if (view.isAttachedToWindow) view.eagerInit() }
    }

    private fun layout(layer: Layer, surface: Surface) {
        layer.surface = surface
        val web = windowOrigin(webView)
        val parent = windowOrigin(root)
        val left = floor(surface.clip.left * density + web[0] - parent[0])
        val top = floor(surface.clip.top * density + web[1] - parent[1])
        val width = ceil(surface.clip.right * density + web[0] - parent[0] - left).toInt().coerceAtLeast(1)
        val height = ceil(surface.clip.bottom * density + web[1] - parent[1] - top).toInt().coerceAtLeast(1)
        layer.left = left + parent[0]; layer.top = top + parent[1]
        layer.view.layoutParams = FrameLayout.LayoutParams(width, height).apply { leftMargin = left.toInt(); topMargin = top.toInt() }
        val mask = Path()
        for (box in excluded) mask.addRect(box.left * density + web[0] - layer.left, box.top * density + web[1] - layer.top,
            box.right * density + web[0] - layer.left, box.bottom * density + web[1] - layer.top, Path.Direction.CW)
        layer.view.maskPath = mask
    }

    /** Called before WebView dispatch, so pen movement never waits for JavaScript. */
    fun dispatch(event: MotionEvent): Boolean {
        val start = SystemClock.elapsedRealtimeNanos()
        var handled = false
        try {
            if (active == null) {
                if (event.actionMasked != MotionEvent.ACTION_DOWN || event.pointerCount != 1 ||
                    event.getToolType(0) != MotionEvent.TOOL_TYPE_STYLUS || event.buttonState and
                    (MotionEvent.BUTTON_STYLUS_PRIMARY or MotionEvent.BUTTON_STYLUS_SECONDARY) != 0) return false
                val web = windowOrigin(webView)
                val x = (event.x - web[0]) / density; val y = (event.y - web[1]) / density
                if (excluded.any { it.contains(x, y) }) return false
                val surface = surfaces.lastOrNull { it.clip.contains(x, y) } ?: return false
                // ACTION_DOWN itself is contact; some pens report zero pressure on that first packet.
                if (surface.minimum > 0f && event.pressure <= surface.minimum) return false
                val layer = layers[surface.id] ?: return false
                if (layer.surface != surface) return false
                handled = true
                val corrected = inputEvent(event, layer)
                val scaleX = surface.rect.width() * density / surface.width
                val scaleY = surface.rect.height() * density / surface.height
                val transform = Matrix().apply { setValues(floatArrayOf(1f / scaleX, 0f,
                    (layer.left - web[0] - surface.rect.left * density) / scaleX, 0f, 1f / scaleY,
                    (layer.top - web[1] - surface.rect.top * density) / scaleY, 0f, 0f, 1f)) }
                val brush = Brush.createWithColorIntArgb(
                    family = if (surface.pressure) StockBrushes.pressurePen(StockBrushes.PressurePenVersion.V1) else StockBrushes.marker(StockBrushes.MarkerVersion.V1),
                    colorIntArgb = Color.parseColor(surface.color), size = surface.size, epsilon = .1f)
                webView.requestUnbufferedDispatch(event)
                val id = layer.view.startStroke(corrected, corrected.getPointerId(0), brush, transform)
                layer.pending[id] = Pending(UUID.randomUUID().toString(), surface, layer)
                val predictor = MotionEventPredictor.newInstance(layer.view)
                predictor.record(corrected)
                active = Active(layer, id, corrected.getPointerId(0), predictor, corrected)
                if (Build.VERSION.SDK_INT >= 35) layer.view.requestedFrameRate = 120f
                emit("notetaker-native-ink-started", JSONObject().put("surfaceId", surface.id))
            } else {
                handled = true
                val current = active!!
                if (event.actionMasked == MotionEvent.ACTION_CANCEL || event.findPointerIndex(current.pointerId) < 0) {
                    cancelActive(); return true
                }
                val corrected = inputEvent(event, current.layer, current.pointerId)
                current.predictor.record(corrected)
                if ((event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_POINTER_UP) &&
                    event.getPointerId(event.actionIndex) == current.pointerId) {
                    if (Build.VERSION.SDK_INT >= 33 && event.flags and MotionEvent.FLAG_CANCELED != 0) cancelActive()
                    else { current.layer.view.finishStroke(corrected, current.pointerId); current.last.recycle(); active = null }
                } else {
                    val prediction = current.predictor.predict()
                    current.layer.view.addToStroke(corrected, current.pointerId, prediction)
                    prediction?.recycle()
                    current.last.recycle(); current.last = MotionEvent.obtain(corrected)
                }
                corrected.recycle()
            }
            packets++; inputAgeMs += (SystemClock.uptimeMillis() - event.eventTime).coerceAtLeast(0)
            return true
        } catch (error: Exception) {
            Log.e("NotetakerInk", "Native stroke failed", error); cancelActive(); return true
        } finally { if (handled) nativeWorkNs += SystemClock.elapsedRealtimeNanos() - start }
    }

    // Isolate the pen from palm pointers and apply the same screen-space offset/pressure response.
    private fun inputEvent(event: MotionEvent, layer: Layer, pointerId: Int = event.getPointerId(0)): MotionEvent {
        val index = event.findPointerIndex(pointerId)
        val properties = MotionEvent.PointerProperties().also { event.getPointerProperties(index, it) }
        val coords = MotionEvent.PointerCoords()
        val source = layer.surface
        fun populate(history: Int) {
            if (history < 0) event.getPointerCoords(index, coords) else event.getHistoricalPointerCoords(index, history, coords)
            coords.x += -layer.left + source.offsetX * density
            coords.y += -layer.top + source.offsetY * density
            coords.pressure = coords.pressure.coerceIn(0f, 1f).toDouble().pow(1.0 / source.response).toFloat().coerceAtLeast(.05f)
        }
        val first = if (event.historySize > 0) 0 else -1
        populate(first)
        val result = MotionEvent.obtain(event.downTime, if (first >= 0) event.getHistoricalEventTime(0) else event.eventTime,
            when (event.actionMasked) { MotionEvent.ACTION_DOWN -> MotionEvent.ACTION_DOWN; MotionEvent.ACTION_UP -> MotionEvent.ACTION_UP; else -> MotionEvent.ACTION_MOVE },
            1, arrayOf(properties), arrayOf(coords), event.metaState, event.buttonState, event.xPrecision, event.yPrecision, event.deviceId, event.edgeFlags, event.source, event.flags)
        for (i in 1 until event.historySize) { populate(i); result.addBatch(event.getHistoricalEventTime(i), arrayOf(coords), event.metaState) }
        if (event.historySize > 0) { populate(-1); result.addBatch(event.eventTime, arrayOf(coords), event.metaState) }
        return result
    }

    fun finishActive() {
        val current = active ?: return
        current.layer.view.finishStroke(current.last, current.pointerId)
        current.last.recycle(); active = null
    }
    fun cancelActive() {
        val current = active ?: return
        current.layer.view.cancelStroke(current.id)
        current.layer.pending.remove(current.id)
        current.last.recycle(); active = null; cancelled++
        if (Build.VERSION.SDK_INT >= 35 && current.layer.pending.isEmpty()) current.layer.view.requestedFrameRate = 0f
        emit("notetaker-native-ink-cancelled", JSONObject().put("surfaceId", current.layer.surface.id))
        publishDiagnostics(); idleIfReady()
    }
    fun pause() { finishActive() }
    private fun idleIfReady() {
        if (awaitingIdle && active == null && layers.values.all { it.pending.isEmpty() }) {
            awaitingIdle = false; emit("notetaker-native-ink-idle", JSONObject())
        }
    }
    private fun publishDiagnostics() {
        diagnostics = JSONObject().put("surfaces", surfaces.size).put("layers", layers.size).put("packets", packets)
            .put("completed", completed).put("cancelled", cancelled).put("active", active != null)
            .put("pending", layers.values.sumOf { it.pending.size }).put("meanInputAgeMs", if (packets == 0) 0 else inputAgeMs.toDouble() / packets)
            .put("meanNativeWorkMs", if (packets == 0) 0 else nativeWorkNs.toDouble() / packets / 1_000_000).toString()
    }
    private fun emit(name: String, detail: JSONObject) {
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent(${JSONObject.quote(name)},{detail:$detail}))", null)
    }
}
