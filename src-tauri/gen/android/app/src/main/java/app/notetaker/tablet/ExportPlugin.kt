package app.notetaker.tablet

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.provider.OpenableColumns
import android.view.WindowManager
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import app.tauri.plugin.Invoke
import java.io.File

@InvokeArg
class ExportArgs {
    lateinit var path: String
    lateinit var mime: String
}

@InvokeArg
class KeepScreenOnArgs {
    var enabled: Boolean = false
}

@TauriPlugin
class ExportPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun setKeepScreenOn(invoke: Invoke) {
        val enabled = invoke.parseArgs(KeepScreenOnArgs::class.java).enabled
        activity.runOnUiThread {
            val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            if (enabled) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
            invoke.resolve(JSObject())
        }
    }

    @Command
    fun takePdf(invoke: Invoke) {
        val uri = (activity as? MainActivity)?.takePdfUri()
        if (uri == null) {
            invoke.resolve(JSObject())
            return
        }
        Thread {
            var staged: File? = null
            try {
                val resolver = activity.contentResolver
                val displayName = runCatching {
                    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                        ?.use { if (it.moveToFirst()) it.getString(0) else null }
                }.getOrNull()
                val name = displayName?.substringAfterLast('/')?.trim()?.take(240)
                    ?.takeIf { it.isNotEmpty() } ?: "Document.pdf"
                val directory = File(activity.cacheDir, "notetaker-pdf-imports").apply { mkdirs() }
                val file = File.createTempFile("incoming-", ".pdf", directory)
                staged = file
                val limit = 30 * 1024 * 1024
                val source = resolver.openInputStream(uri) ?: error("The file is unavailable.")
                source.use { input ->
                    file.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var total = 0
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            total += count
                            if (total > limit) error("Choose a PDF smaller than 30 MB.")
                            output.write(buffer, 0, count)
                        }
                    }
                }
                invoke.resolve(JSObject().put("file", file.name).put("name", name))
            } catch (error: Exception) {
                staged?.delete()
                invoke.reject("Couldn't open the PDF: ${error.message}")
            }
        }.start()
    }

    @Command
    fun shareFile(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ExportArgs::class.java)
            val file = File(args.path)
            val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = args.mime
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newRawUri("Notebook export", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            activity.startActivity(Intent.createChooser(intent, "Export notebook"))
            invoke.resolve(JSObject())
        } catch (error: Exception) {
            invoke.reject("Unable to open the export sheet: ${error.message}")
        }
    }
}
