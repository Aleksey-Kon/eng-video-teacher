package com.engvideoteacher

import android.app.Activity
import android.content.ActivityNotFoundException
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
    private data class DocumentRequest(
        val code: Int,
        val promise: Promise,
        val deck: String? = null,
        val persistVideo: Boolean = false,
    )
    @Volatile private var pending: DocumentRequest? = null
    private var speech: TextToSpeech? = null
    @Volatile private var voiceReady = false

    private val listener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            val request = pending?.takeIf { it.code == requestCode } ?: return
            pending = null
            val promise = request.promise
            val deck = request.deck
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                promise.resolve(if (deck == null) null else false)
                return
            }
            if (deck != null) {
                run(promise) {
                    val stream = context.contentResolver.openOutputStream(uri, "wt")
                        ?: error("Не удалось открыть файл для записи")
                    stream.use { AnkiDeck.write(context, deck, it) }
                    true
                }
                return
            }
            run(promise) {
                val resolver = context.contentResolver
                // Only the original video is needed after the current import.
                if (request.persistVideo) resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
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
                val engine = speech ?: return@TextToSpeech
                voiceReady = runCatching {
                    val local = engine.voices.orEmpty()
                        .filter { it.locale.language == Locale.ENGLISH.language &&
                            !it.isNetworkConnectionRequired &&
                            TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty() }
                        .maxWithOrNull(compareBy({ it.locale == Locale.US }, { it.quality }))
                    local != null && engine.setVoice(local) == TextToSpeech.SUCCESS
                }.getOrDefault(false)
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
            val request = DocumentRequest(6841, promise, persistVideo = type == "video/*")
            pending = request
            activity.startActivityForResult(picker, request.code)
        } catch (e: Exception) {
            pending = null
            promise.reject("PICK", e)
        }
    }

    @ReactMethod
    fun exportAnki(notes: String, openInAnki: Boolean, promise: Promise) {
        val activity = context.currentActivity
        if (pending != null || activity == null) return promise.reject("ANKI", "Окно экспорта недоступно")
        if (openInAnki) {
            run(promise) {
                val intent = AnkiDeck.viewIntent(context, notes)
                try {
                    activity.startActivity(intent)
                } catch (_: ActivityNotFoundException) {
                    error("AnkiDroid не найден. Установите его или сохраните файл .apkg.")
                }
                true
            }
            return
        }
        val request = DocumentRequest(6842, promise, deck = notes)
        pending = request
        try {
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = AnkiDeck.MIME
                putExtra(Intent.EXTRA_TITLE, "eng-video-teacher.apkg")
            }
            activity.startActivityForResult(intent, request.code)
        } catch (e: Exception) {
            pending = null
            promise.reject("ANKI", "Не удалось открыть выбор папки", e)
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
        } else promise.reject("VOICE", "Установите английский офлайн-голос в настройках синтеза речи Android")
    }

    override fun invalidate() {
        context.removeActivityEventListener(listener)
        speech?.shutdown()
        worker.shutdown()
        super.invalidate()
    }
}

