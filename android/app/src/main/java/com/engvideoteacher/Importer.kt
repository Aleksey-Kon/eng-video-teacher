package com.engvideoteacher

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import com.arthenica.ffmpegkit.*
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** Selected documents are read through SAF. Only derived audio, captions and a poster are stored. */
class Importer(private val context: ReactApplicationContext) {
    private fun input(uri: Uri): String {
        require(uri.scheme == "content")
        return FFmpegKitConfig.getSafParameterForRead(context, uri)
    }

    fun probe(uri: Uri): String {
        val info = FFprobeKit.getMediaInformation(input(uri)).mediaInformation
            ?: error("Не удалось прочитать видео. Выберите локальный MKV или MP4.")
        val tracks = JSONArray()
        for (stream in info.streams) {
            val tags = stream.tags
            tracks.put(JSONObject().apply {
                put("index", stream.index)
                put("type", stream.type)
                put("codec", stream.codec)
                put("lang", tags?.optString("language") ?: "")
                put("title", tags?.optString("title") ?: "")
            })
        }
        check(info.streams.any { it.type == "video" }) { "В файле нет видеодорожки" }
        return JSONObject().put("tracks", tracks)
            .put("duration", ((info.duration?.toDoubleOrNull() ?: 0.0) * 1000).toLong()).toString()
    }

    fun remove(id: String): Boolean {
        require(UUID.fromString(id).toString() == id)
        return File(context.filesDir, id).deleteRecursively()
    }

    fun prepare(settings: String): String {
        val config = JSONObject(settings)
        val video = Uri.parse(config.getString("uri"))
        val id = UUID.randomUUID().toString()
        val folder = File(context.filesDir, id)
        check(folder.mkdir())
        try {
            val args = mutableListOf("-nostdin", "-loglevel", "error", "-protocol_whitelist", "saf,file", "-i", input(video))
            val output = mutableListOf<String>()
            var nextInput = 1
            fun source(key: String, kind: String): String {
                val value = config.get(key)
                if (value is Number) return "0:${value.toInt()}"
                val external = input(Uri.parse((value as JSONObject).getString("uri")))
                args.addAll(listOf("-protocol_whitelist", "saf,file", "-i", external))
                return "${nextInput++}:$kind:0"
            }
            for (lang in listOf("en", "ru")) {
                val audio = source(lang + "Audio", "a")
                val sub = source(lang + "Text", "s")
                output.addAll(listOf("-map", audio, "-map_metadata", "-1", "-ac", "2",
                    "-c:a", "aac", "-aac_coder", "fast", "-b:a", "96k", File(folder, "$lang.m4a").path,
                    "-map", sub, "-c:s", "srt", File(folder, "$lang.srt").path))
            }
            val duration = config.optDouble("duration", 0.0)
            var last = 0
            FFmpegKitConfig.enableStatisticsCallback { stat ->
                if (duration > 0) {
                    val percent = (100 * stat.time / duration).toInt().coerceIn(0, 99)
                    if (percent > last && context.hasActiveReactInstance()) {
                        last = percent
                        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            .emit("importProgress", percent)
                    }
                }
            }
            val result = try {
                FFmpegKit.executeWithArguments((args + output).toTypedArray())
            } finally {
                FFmpegKitConfig.enableStatisticsCallback(null)
            }
            if (!ReturnCode.isSuccess(result.returnCode)) {
                android.util.Log.e("StudyImport", result.output.takeLast(800))
                error("Проверьте дорожки и свободное место. Нужны текстовые субтитры SRT, ASS или VTT.")
            }
            val data = JSONObject().put("id", id)
            for (lang in listOf("en", "ru")) {
                val captions = File(folder, "$lang.srt")
                check(captions.length() in 1..5_000_000) { "Пустые или слишком большие субтитры ($lang)" }
                check(File(folder, "$lang.m4a").length() > 1024) { "Пустое аудио ($lang)" }
                data.put(lang, captions.readText())
                captions.delete()
            }
            val cover = File(folder, "cover.jpg")
            runCatching {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(context, video)
                    val at = (duration * 125).toLong()
                    val bitmap = if (Build.VERSION.SDK_INT >= 27)
                        retriever.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 720, 405)
                    else retriever.getFrameAtTime(at)
                    bitmap?.let {
                        cover.outputStream().use { out -> it.compress(Bitmap.CompressFormat.JPEG, 85, out) }
                        it.recycle()
                        data.put("cover", Uri.fromFile(cover).toString())
                    }
                } finally {
                    retriever.release()
                }
            }
            return data.toString()
        } catch (e: Exception) {
            remove(id)
            throw e
        }
    }
}
