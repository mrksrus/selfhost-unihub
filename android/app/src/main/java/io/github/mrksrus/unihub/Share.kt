package io.github.mrksrus.unihub

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * What another app shared to UniHub (SEND, SEND_MULTIPLE, or VIEW of a
 * calendar or contact file), kept until the page's /share has read it through
 * the bridge. Only the other app's own content:// addresses are read, with the
 * permission Android granted with the intent; the app copies, uploads and
 * stores nothing itself. `refused` names addresses it will not read.
 */
class Share(val title: String, val text: String, val files: List<Uri>, val refused: List<String>) {
    /** This share and one that came before the page had taken this one: nothing of either is lost. */
    operator fun plus(next: Share): Share {
        val all = (files + next.files).distinct()
        val nextTitle = next.title.takeIf { title.isNotBlank() && it != title }.orEmpty()
        return Share(title.ifBlank { next.title }, listOf(text, nextTitle, next.text).filter { it.isNotBlank() }.joinToString("\n").take(MAX_TEXT),
            all.take(MAX_FILES), refused + next.refused + all.drop(MAX_FILES).map(::nameOf))
    }

    fun save(state: Bundle) {
        state.putString(STATE_TITLE, title)
        state.putString(STATE_TEXT, text)
        state.putParcelableArrayList(STATE_FILES, ArrayList(files))
        state.putStringArrayList(STATE_REFUSED, ArrayList(refused))
    }

    companion object {
        /** The page that offers it (src/pages/SharePage.tsx). */
        const val PATH = "/share"
        private const val MAX_FILES = 20
        private const val MAX_TEXT = 100_000
        private const val MAX_TITLE = 1_000
        /** The page's bound (platform.ts SHARE_MAX_BYTES): nothing past it is read. */
        const val MAX_BYTES = 64L * 1024 * 1024
        private const val CHUNK_BYTES = 1536 * 1024
        private const val STATE_TITLE = "shareTitle"
        private const val STATE_TEXT = "shareText"
        private const val STATE_FILES = "shareFiles"
        private const val STATE_REFUSED = "shareRefused"

        fun from(intent: Intent?, ownAuthority: String): Share? {
            val action = intent?.action
            val addresses = mutableListOf<Uri>()
            when (action) {
                Intent.ACTION_VIEW -> addresses += intent.data?.takeIf { it.scheme == "content" } ?: return null
                Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> {
                    intent.data?.let(addresses::add)
                    addresses += streams(intent)
                    intent.clipData?.let { clip -> for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let(addresses::add) }
                }
                else -> return null
            }
            val (files, others) = addresses.distinct().partition { PickedFiles.readable(it.scheme, it.authority, it.path, ownAuthority) }
            val text = if (action == Intent.ACTION_VIEW) "" else intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty().take(MAX_TEXT)
            val title = if (action == Intent.ACTION_VIEW) "" else intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString().orEmpty().take(MAX_TITLE)
            if (files.isEmpty() && others.isEmpty() && text.isBlank() && title.isBlank()) return null
            return Share(title, text, files.take(MAX_FILES), (files.drop(MAX_FILES) + others).map(::nameOf))
        }

        private fun nameOf(address: Uri) = SharedFiles.safeFileName(address.lastPathSegment ?: "file")

        fun restore(state: Bundle?): Share? {
            val files = state?.let {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) it.getParcelableArrayList(STATE_FILES, Uri::class.java)
                else @Suppress("DEPRECATION") it.getParcelableArrayList(STATE_FILES)
            } ?: return null
            return Share(state.getString(STATE_TITLE).orEmpty(), state.getString(STATE_TEXT).orEmpty(), files, state.getStringArrayList(STATE_REFUSED).orEmpty())
        }

        private fun streams(intent: Intent): List<Uri> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            listOfNotNull(intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)) +
                (intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java).orEmpty())
        } else {
            @Suppress("DEPRECATION")
            val single = try { intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) } catch (_: ClassCastException) { null }
            @Suppress("DEPRECATION")
            val many = try { intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) } catch (_: ClassCastException) { null }
            listOfNotNull(single) + many.orEmpty()
        }
    }

    /**
     * Answers the page's `shared` messages (WebBridge) on a worker thread:
     * `list` names the text and files, `read` hands one file over in pieces
     * from `offset`, which the page asks for one after another.
     */
    class Reader(context: Context) {
        private val app = context.applicationContext
        private val worker = Executors.newSingleThreadExecutor()
        private class Open(val uri: Uri, val stream: InputStream, var position: Long)
        // Worker only.
        private var open: Open? = null

        fun answer(share: Share?, data: JSONObject, reply: (JSONObject) -> Unit) = later {
            reply(try {
                when (data.optString("action")) {
                    "list" -> list(share)
                    "read" -> read(share?.files?.getOrNull(data.optInt("index", -1)) ?: throw IOException("No such file"), data.optLong("offset", -1))
                    else -> throw IOException("Unknown action")
                }
            } catch (_: Exception) {
                closeOpen()
                JSONObject().put("ok", false)
            })
        }

        /** Drops a stream still open: the share was taken or replaced. */
        fun release() = later { closeOpen() }

        fun close() {
            release()
            worker.shutdown()
        }

        private fun later(task: () -> Unit) {
            try {
                worker.execute(task)
            } catch (_: RejectedExecutionException) {
                // Closed with the activity.
            }
        }

        private fun list(share: Share?): JSONObject {
            if (share == null) return JSONObject().put("ok", true).put("empty", true)
            val files = JSONArray()
            for (uri in share.files) {
                val name = SharedFiles.safeFileName(FileActions.displayName(app, uri))
                val byExtension = SharedFiles.extension(name)?.let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }
                val type = SharedFiles.mimeType(null, try { app.contentResolver.getType(uri) } catch (_: Exception) { null }, byExtension)
                files.put(JSONObject().put("name", name).put("type", type).apply { FileActions.declaredSize(app, uri)?.let { put("size", it) } })
            }
            return JSONObject().put("ok", true).put("title", share.title).put("text", share.text).put("files", files).put("refused", JSONArray(share.refused))
        }

        private fun read(uri: Uri, offset: Long): JSONObject {
            if (offset < 0 || offset > MAX_BYTES) throw IOException("Out of bounds")
            val current = open?.takeIf { it.uri == uri && it.position == offset } ?: reopen(uri, offset)
            val buffer = ByteArray(CHUNK_BYTES)
            var filled = 0
            var done = false
            while (filled < buffer.size) {
                val read = current.stream.read(buffer, filled, buffer.size - filled)
                if (read < 0) { done = true; break }
                filled += read
            }
            current.position += filled
            if (done) closeOpen()
            return JSONObject().put("ok", true).put("data", Base64.encodeToString(buffer, 0, filled, Base64.NO_WRAP)).put("done", done)
        }

        private fun reopen(uri: Uri, offset: Long): Open {
            closeOpen()
            val stream = app.contentResolver.openInputStream(uri) ?: throw IOException("Unreadable")
            var skipped = 0L
            val discard = ByteArray(64 * 1024)
            while (skipped < offset) {
                val read = stream.read(discard, 0, minOf(discard.size.toLong(), offset - skipped).toInt())
                if (read < 0) break
                skipped += read
            }
            return Open(uri, stream, skipped).also { open = it }
        }

        private fun closeOpen() {
            try { open?.stream?.close() } catch (_: IOException) { }
            open = null
        }
    }
}
