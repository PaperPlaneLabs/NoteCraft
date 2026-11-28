package app.notetaker.tablet

import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.sin
import kotlin.math.cos

/** Exercises the real Tauri editor and SQLite writer, in a newly created simulation notebook. */
@RunWith(AndroidJUnit4::class)
class InkNotebookTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private lateinit var activity: MainActivity
    private lateinit var web: WebView
    private fun findWeb(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) findWeb(view.getChildAt(i))?.let { return it }
        return null
    }
    private fun js(expression: String): String {
        var value = "null"; val latch = CountDownLatch(1)
        instrumentation.runOnMainSync { web.evaluateJavascript(expression) { value = it; latch.countDown() } }
        check(latch.await(5, TimeUnit.SECONDS)); return value
    }
    private fun until(condition: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + 12000
        while (SystemClock.uptimeMillis() < deadline) { if (condition()) return; Thread.sleep(40) }
        fail("Editor simulation timed out: ${js("document.body.innerText.slice(-700)")}")
    }
    private fun click(label: String) = js("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='$label'||b.textContent.trim()==='$label')?.click()")
    private fun input(selector: String, value: String) = js("(()=>{const e=document.querySelector('$selector');e.value='$value';e.dispatchEvent(new Event('input',{bubbles:true}))})()")
    private fun readStore() { js("window.__inkState=null;window.__TAURI_INTERNALS__.invoke('load_library').then(s=>window.__inkState=s)"); until { js("!!window.__inkState") == "true" } }
    @Test fun nativeInkSavesAndUndoesInTheRealNotebook() {
        val scenario = ActivityScenario.launch(MainActivity::class.java)
        var oldPen: String? = null
        try {
            until { var found = false; scenario.onActivity { activity = it; findWeb(it.window.decorView)?.let { w -> web = w; found = true } }; found }
            until { js("document.body.innerText.includes('All notebooks')") == "true" }
            readStore()
            val oldColor = js("JSON.parse(localStorage.getItem('notetaker-preferences')).inks.pen.color")
            val oldWidth = js("JSON.parse(localStorage.getItem('notetaker-preferences')).inks.pen.size")
            oldPen = js("JSON.stringify(JSON.parse(localStorage.getItem('notetaker-preferences')).inks.pen)")
            val existing = js("__inkState.records.some(r=>r.kind==='notebook'&&JSON.parse(r.data).title==='Jetpack Ink trial (simulation)')") == "true"
            js("(()=>{const own=__inkState.records.find(r=>r.kind==='notebook'&&JSON.parse(r.data).title==='Jetpack Ink trial (simulation)');const ids=new Set(own?[own.id]:[]);for(let i=0;i<3;i++)for(const r of __inkState.records)if(ids.has(r.parent))ids.add(r.id);window.__beforeInkRecords=new Map(__inkState.records.filter(r=>!ids.has(r.id)).map(r=>[r.id,r.data]));window.__oldPen=JSON.parse(localStorage.getItem('notetaker-preferences')).inks.pen})()")
            if (existing) click("Open Jetpack Ink trial (simulation)") else {
                click("New notebook")
                until { js("!!document.querySelector('input[placeholder=\"For example, Biology lectures\"]')") == "true" }
                input("input[placeholder=\"For example, Biology lectures\"]", "Jetpack Ink trial (simulation)")
                click("Create notebook")
            }
            until { js("!!document.querySelector('.ink-canvas')") == "true" }
            click("Tool settings")
            until { js("document.body.innerText.includes('Native ink (experimental)')") == "true" }
            js("(()=>{const c=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Native ink (experimental)')).querySelector('input');if(!c.checked)c.click()})()")
            input("input[aria-label=\"Tool colour\"]", "#2586ed")
            input("input[aria-label=\"Tool width\"]", "5")
            click("Done")
            until { js("JSON.parse(NotetakerInk.getDiagnostics()).surfaces>=1") == "true" }
            js("window.__nativeTestEvents=[];window.addEventListener('notetaker-native-ink-finished',e=>__nativeTestEvents.push(e.detail))")
            val down = SystemClock.uptimeMillis()
            for (i in 0..100) {
                instrumentation.runOnMainSync {
                    val density = activity.resources.displayMetrics.density
                    val origin = IntArray(2); web.getLocationInWindow(origin)
                    val props = MotionEvent.PointerProperties().apply { id = 9; toolType = MotionEvent.TOOL_TYPE_STYLUS }
                    val coords = MotionEvent.PointerCoords().apply {
                        val angle = i.coerceAtMost(99) * (Math.PI * 2 / 99)
                        x = (320 + cos(angle).toFloat() * 100) * density + origin[0]; y = (430 + sin(angle).toFloat() * 100) * density + origin[1]
                        pressure = if (i == 100) 0f else .25f + i / 150f; size = .05f
                    }
                    val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), when (i) { 0 -> MotionEvent.ACTION_DOWN; 100 -> MotionEvent.ACTION_UP; else -> MotionEvent.ACTION_MOVE },
                        1, arrayOf(props), arrayOf(coords), 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_STYLUS, 0)
                    activity.dispatchTouchEvent(event); event.recycle()
                }
                Thread.sleep(5)
            }
            until { js("__nativeTestEvents.length===1&&JSON.parse(NotetakerInk.getDiagnostics()).pending===0") == "true" }
            val strokeId = js("__nativeTestEvents[0].stroke.id")
            until { readStore(); js("__inkState.records.some(r=>r.id===$strokeId&&JSON.parse(r.data).inkGeometry?.length>0)") == "true" }
            assertTrue("A closed pen loop must keep its center empty", js("JSON.parse(__inkState.records.find(r=>r.id===$strokeId).data).inkGeometry.some(p=>p.length>1)") == "true")
            assertTrue(js("[...__beforeInkRecords].every(([id,data])=>__inkState.records.find(r=>r.id===id)?.data===data)") == "true")
            click("Undo")
            until { readStore(); js("!__inkState.records.some(r=>r.id===$strokeId)") == "true" }
            click("Redo")
            until { readStore(); js("__inkState.records.some(r=>r.id===$strokeId&&JSON.parse(r.data).inkGeometry?.length>0)") == "true" }
            // Restore the user's pen appearance, keeping the requested native experiment enabled.
            click("Tool settings")
            until { js("!!document.querySelector('input[aria-label=\"Tool colour\"]')") == "true" }
            input("input[aria-label=\"Tool colour\"]", oldColor.trim('"'))
            input("input[aria-label=\"Tool width\"]", oldWidth)
            click("Done")
            until { js("JSON.parse(localStorage.getItem('notetaker-preferences')).inks.pen.color") == oldColor && js("JSON.parse(localStorage.getItem('notetaker-preferences')).inks.pen.size") == oldWidth }
            readStore()
            assertTrue(js("__inkState.records.some(r=>r.id===$strokeId&&JSON.parse(r.data).inkGeometry?.length>0)") == "true")
            assertTrue(js("JSON.parse(localStorage.getItem('notetaker-preferences')).nativeInk===true") == "true")
            if (existing) {
                click("Undo")
                until { readStore(); js("!__inkState.records.some(r=>r.id===$strokeId)") == "true" }
            }
        } finally {
            try {
                oldPen?.let { pen -> js("(()=>{const p=JSON.parse(localStorage.getItem('notetaker-preferences'));p.inks.pen=JSON.parse($pen);localStorage.setItem('notetaker-preferences',JSON.stringify(p))})()") }
            } finally { scenario.close() }
        }
    }
}
