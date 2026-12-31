package com.engvideoteacher

import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import androidx.core.content.FileProvider
import org.json.JSONArray
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Anki v11 deck package. The empty collection comes from tools/build_anki_template.py. */
internal object AnkiDeck {
    const val MIME = "application/apkg"
    private const val DECK = 1756023401001L
    private const val MODEL = 1756023401002L
    private const val INSERT_NOTE =
        "INSERT INTO notes (id,guid,mid,mod,usn,tags,flds,sfld,csum,flags,data) VALUES (?,?,?,?,-1,?,?,?,?,0,'')"
    private const val INSERT_CARD =
        "INSERT INTO cards (id,nid,did,ord,mod,usn,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data) " +
            "VALUES (?,?,?,0,?,-1,0,0,?,0,0,0,0,0,0,0,0,'')"

    // Anki interprets field contents as HTML and supports special [sound:...] markup.
    private val controls = Regex("[\\x00-\\x1f]")
    private fun field(text: String) = text.replace(controls, " ")
        .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        .replace("[", "&#91;").replace("]", "&#93;")

    private fun populate(file: File, notes: JSONArray) {
        require(notes.length() > 0) { "Нет слов для экспорта" }
        val now = System.currentTimeMillis()
        val seconds = now / 1000
        val sha1 = MessageDigest.getInstance("SHA-1")
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE or
            SQLiteDatabase.NO_LOCALIZED_COLLATORS).use { db ->
            db.disableWriteAheadLogging()
            db.beginTransaction()
            try {
                for (i in 0 until notes.length()) {
                    val note = notes.getJSONObject(i)
                    val id = now + i
                    val word = note.getString("word")
                    val guid = UUID.nameUUIDFromBytes("eng-video-teacher/$word".toByteArray()).toString()
                    val fields = listOf(word, note.getString("translation"), note.getString("example"),
                        note.getString("exampleRu")).joinToString("\u001f") { field(it) }
                    val status = when (note.optString("status")) {
                        "known" -> "известно"
                        "hard" -> "сложно"
                        "new" -> "неизвестно"
                        else -> ""
                    }
                    val tags = if (status.isEmpty()) "" else " $status "
                    // Anki's first-field checksum is the first four SHA-1 bytes, unsigned.
                    val checksum = ByteBuffer.wrap(sha1.digest(word.toByteArray())).int.toLong() and 0xffffffffL
                    db.execSQL(INSERT_NOTE, arrayOf(id, guid, MODEL, seconds, tags, fields, word, checksum))
                    db.execSQL(INSERT_CARD, arrayOf(id, id, DECK, seconds, i + 1L))
                }
                db.execSQL("UPDATE col SET mod = ?", arrayOf(now))
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        }
    }

    fun write(context: Context, json: String, output: OutputStream) {
        val db = File.createTempFile("anki-", ".anki2", context.cacheDir)
        try {
            context.assets.open("anki-template.anki2").use { src ->
                db.outputStream().use { src.copyTo(it) }
            }
            populate(db, JSONArray(json))
            ZipOutputStream(output.buffered()).use { zip ->
                zip.putNextEntry(ZipEntry("collection.anki2"))
                db.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
                zip.putNextEntry(ZipEntry("media"))
                zip.write("{}".toByteArray())
                zip.closeEntry()
            }
        } finally {
            SQLiteDatabase.deleteDatabase(db)
        }
    }

    fun viewIntent(context: Context, json: String): Intent {
        val directory = File(context.cacheDir, "anki-exports").apply { mkdirs() }
        val cutoff = System.currentTimeMillis() - 86400000L
        directory.listFiles()?.filter { it.lastModified() < cutoff }?.forEach { it.delete() }
        val file = File.createTempFile("eng-video-teacher-", ".apkg", directory)
        try {
            file.outputStream().use { write(context, json, it) }
            val uri = FileProvider.getUriForFile(context, context.packageName + ".anki", file)
            return Intent(Intent.ACTION_VIEW).apply {
                setPackage("com.ichi2.anki")
                setDataAndType(uri, MIME)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (e: Exception) {
            file.delete()
            throw e
        }
    }
}
