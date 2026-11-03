package app.notetaker.tablet

import android.app.Activity
import android.os.Bundle
import android.view.MotionEvent
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

/** Private debug-only surface: simulations cannot write into the notebook library. */
class InkSimulationActivity : Activity() {
    lateinit var webView: WebView
    lateinit var ink: InkController
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        setContentView(webView)
        ink = InkController(this, webView)
        val html = """
            <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{margin:0;background:white;font:18px sans-serif}h1{font-size:22px;margin:18px}canvas{position:absolute;left:40px;top:100px;width:calc(100% - 80px);height:500px;outline:1px solid #ccc}</style>
            <h1>Native ink simulation · scratch surface</h1><canvas></canvas>
            <script>
            const canvas=document.querySelector('canvas');
            window.saved=[];window.deferred=[];window.ready=false;
            window.configureTest=(offsetX=0,offsetY=0,width=820)=>{
              const r=canvas.getBoundingClientRect();if(!r.width)return requestAnimationFrame(()=>configureTest(offsetX,offsetY,width));canvas.width=r.width*devicePixelRatio;canvas.height=r.height*devicePixelRatio;
              window.testConfig={surfaces:[{id:'simulation',pageId:'scratch',enabled:true,width,height:500*width/r.width,tool:'pen',
                rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom},clip:{left:r.left,top:r.top,right:r.right,bottom:r.bottom},
                ink:{color:'#2586ed',size:5,opacity:1,nib:'round'},stylus:{pressureEnabled:true,pressureResponse:1.6,minimumPressure:0,offsetX,offsetY}}],
                excluded:[{left:0,top:0,right:innerWidth,bottom:70}],density:devicePixelRatio};
              NotetakerInk.configure(JSON.stringify(testConfig));window.ready=true;
            };
            window.commitTestStroke=detail=>{
              saved.push(detail);
              const c=canvas.getContext('2d'),s=testConfig.surfaces[0],r=canvas.getBoundingClientRect();
              c.setTransform(r.width*devicePixelRatio/s.width,0,0,r.height*devicePixelRatio/s.height,0,0);
              c.fillStyle=detail.stroke.color;c.beginPath();
              for(const ring of detail.outlines){ring.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p));c.closePath()}c.fill();
              NotetakerInk.acknowledge(detail.token);
            };
            window.addEventListener('notetaker-native-ink-finished',e=>{
              if(window.deferCanvas)deferred.push(e.detail);else commitTestStroke(e.detail);
            });
            window.addEventListener('load',()=>configureTest());
            </script>
        """.trimIndent()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? =
                if (request?.isForMainFrame == true) WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(html.toByteArray())) else null
        }
        webView.loadUrl("http://tauri.localhost/")
    }
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (::ink.isInitialized && ink.dispatch(event)) return true
        return super.dispatchTouchEvent(event)
    }
    override fun onDestroy() { webView.destroy(); super.onDestroy() }
}
