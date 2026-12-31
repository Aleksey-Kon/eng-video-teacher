package com.engvideoteacher

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.speech.tts.TextToSpeech
import android.util.AtomicFile
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

class StudyPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext) = listOf(StudyModule(context))
    override fun createViewManagers(context: ReactApplicationContext) = listOf(PlaybackManager())
}

class StudyModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "Study"
    private val worker = Executors.newSingleThreadExecutor()
    private val state = AtomicFile(File(context.filesDir, "library.json"))
    private val importer = Importer(context)
    private var pending: Promise? = null
    private var speech: TextToSpeech? = null
    private var voiceReady = false

    private val listener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != 6841) return
            val promise = pending ?: return
            pending = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                promise.resolve(null)
                return
            }
            run(promise) {
                val resolver = context.contentResolver
                // Only the original video is needed after the current import.
                if (persistVideo) resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                val label = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                }
                Arguments.createMap().apply {
                    putString("uri", uri.toString())
                    putString("name", label ?: uri.lastPathSegment)
                }
            }
        }
    }

    init {
        context.addActivityEventListener(listener)
        speech = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                voiceReady = (speech?.setLanguage(Locale.US) ?: -1) >= 0
            }
        }
    }

    private fun run(promise: Promise, block: () -> Any?) {
        worker.execute {
            try {
                promise.resolve(block())
            } catch (e: Exception) {
                promise.reject("STUDY", e.message ?: "Не удалось открыть файл", e)
            }
        }
    }

    @Volatile private var persistVideo = false

    @ReactMethod
    fun pick(type: String, promise: Promise) {
        val activity = context.currentActivity
        if (pending != null || activity == null) return promise.reject("PICK", "Окно выбора недоступно")
        val picker = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            this.type = type
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        try {
            persistVideo = type == "video/*"
            pending = promise
            activity.startActivityForResult(picker, 6841)
        } catch (e: Exception) {
            pending = null
            promise.reject("PICK", e)
        }
    }

    @ReactMethod
    fun probe(uri: String, promise: Promise) = run(promise) { importer.probe(Uri.parse(uri)) }

    @ReactMethod
    fun prepare(settings: String, promise: Promise) = run(promise) {
        val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        val activity = context.currentActivity
        activity?.runOnUiThread { activity.window.addFlags(flag) }
        try {
            importer.prepare(settings)
        } finally {
            activity?.runOnUiThread { activity.window.clearFlags(flag) }
        }
    }

    @ReactMethod
    fun remove(id: String, promise: Promise) = run(promise) { importer.remove(id) }

    @ReactMethod
    fun dictionary(promise: Promise) = run(promise) {
        context.assets.open("words.json").bufferedReader().use { it.readText() }
    }

    @ReactMethod
    fun read(promise: Promise) = run(promise) {
        if (state.baseFile.exists()) state.readFully().toString(Charsets.UTF_8) else null
    }

    @ReactMethod
    fun write(data: String, promise: Promise) = run(promise) {
        val stream = state.startWrite()
        try {
            stream.write(data.toByteArray())
            state.finishWrite(stream)
        } catch (e: Exception) {
            state.failWrite(stream)
            throw e
        }
        true
    }

    @ReactMethod
    fun say(word: String, promise: Promise) {
        if (voiceReady && speech?.speak(word, TextToSpeech.QUEUE_FLUSH, null, "word") == TextToSpeech.SUCCESS) {
            promise.resolve(true)
        } else promise.reject("VOICE", "Установите английский голос в настройках синтеза речи Android")
    }

    override fun invalidate() {
        context.removeActivityEventListener(listener)
        speech?.shutdown()
        worker.shutdown()
        super.invalidate()
    }
}

