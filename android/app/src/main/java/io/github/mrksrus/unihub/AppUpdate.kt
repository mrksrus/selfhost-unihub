package io.github.mrksrus.unihub

import android.app.DownloadManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Log
import android.widget.Toast
import androidx.core.content.IntentCompat
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

/**
 * The app update the page downloads (B-24). Opened from the download
 * manager's own "complete" notification, Android's installer counts the
 * download manager as the source of the APK and refuses it ("isn't allowed
 * to install unknown apps from this source"), so the update could only be
 * installed from the Files app. The update is therefore downloaded without
 * that notification, and UniHub starts the installation itself when the download
 * completes: at once while the app is on screen, otherwise when the app is
 * next opened, which its own notification does. Android then asks once to
 * allow UniHub to install apps (REQUEST_INSTALL_PACKAGES).
 *
 * UniHub installs through a session of its own: Android's installer, given the
 * file, turns full-screen call screens off with every update. The session names
 * no permission, so each stays as the person set it.
 *
 * With the permission to install, an unrelated app at the update's address would be
 * installed as well, so the download is copied into the app's cache and the
 * session gets only that copy, once UpdateCheck has found it to be this app
 * by the same signers; anything else is deleted and nothing is installed.
 */
object AppUpdate {
    private const val TAG = "UniHubUpdate"
    private const val PREFS = "app_update"
    private const val KEY_DOWNLOADING = "downloading"
    /** The folder under update/ of the checked copy not yet offered. */
    private const val KEY_READY = "ready"
    private const val EXTRA_FOLDER = "folder"
    private const val FILE = "unihub.apk"
    // Far above the app's size: a bound on the copy in the cache.
    private const val MAX_BYTES = 200L shl 20
    private const val CHANNEL = "app_update"
    private const val NOTIFICATION_TAG = "app_update"

    /** Whether the main screen is in front, so Android's confirmation may be opened at once. */
    @Volatile var inFront = false

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun downloading(context: Context, id: Long) {
        prefs(context).edit().putLong(KEY_DOWNLOADING, id).remove(KEY_READY).apply()
        val app = context.applicationContext
        worker.execute { updateDir(app).deleteRecursively() }
    }

    private val worker = Executors.newSingleThreadExecutor()

    /** Where the checked copies are, each in a folder of its own. */
    private fun updateDir(context: Context) = File(context.cacheDir, "update")

    private fun signers(info: PackageInfo): Set<String> {
        val signing = info.signingInfo ?: return emptySet()
        val certificates = if (signing.hasMultipleSigners()) signing.apkContentsSigners else signing.signingCertificateHistory
        return certificates.orEmpty().map { certificate ->
            MessageDigest.getInstance("SHA-256").digest(certificate.toByteArray()).joinToString("") { "%02x".format(it) }
        }.toSet()
    }

    private fun apk(info: PackageInfo?) = info?.let { UpdateCheck.Apk(it.packageName, it.longVersionCode, signers(it)) }

    /** Whether the copy at [file] may be installed: null if so. */
    private fun check(context: Context, file: File): UpdateCheck.Refusal? {
        val packages = context.packageManager
        val flags = PackageManager.GET_SIGNING_CERTIFICATES
        val (installed, update) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val of = PackageManager.PackageInfoFlags.of(flags.toLong())
            packages.getPackageInfo(context.packageName, of) to packages.getPackageArchiveInfo(file.path, of)
        } else {
            @Suppress("DEPRECATION")
            packages.getPackageInfo(context.packageName, flags) to packages.getPackageArchiveInfo(file.path, flags)
        }
        return UpdateCheck.refusal(apk(installed)!!, apk(update))
    }

    /** Copies the finished download [id] into the cache; null if it did not finish or cannot be read. */
    private fun copy(context: Context, manager: DownloadManager, id: Long): File? {
        val done = manager.query(DownloadManager.Query().setFilterById(id)).use { row ->
            row.moveToFirst() && row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
        }
        if (!done) return null
        val folder = File(updateDir(context), UUID.randomUUID().toString())
        if (!folder.mkdirs()) return null
        val file = File(folder, FILE)
        try {
            ParcelFileDescriptor.AutoCloseInputStream(manager.openDownloadedFile(id)).use { input ->
                file.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        if (total > MAX_BYTES) throw IllegalStateException("too large")
                        output.write(buffer, 0, read)
                    }
                }
            }
        } catch (error: Exception) {
            folder.deleteRecursively()
            throw error
        }
        return file
    }

    /** Hands the checked copy to Android, which answers [Result], first with its confirmation. Runs on the worker. */
    private fun install(context: Context, file: File) {
        val folder = file.parentFile!!
        val installer = context.packageManager.packageInstaller
        var id = -1
        try {
            installer.mySessions.forEach { abandon(installer, it.sessionId) }
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(context.packageName)
            id = installer.createSession(params)
            installer.openSession(id).use { session ->
                session.openWrite(FILE, 0, file.length()).use { output ->
                    file.inputStream().use { it.copyTo(output) }
                    session.fsync(output)
                }
                // Mutable: Android fills in its answer.
                val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                val result = Intent(context, Result::class.java).putExtra(EXTRA_FOLDER, folder.name)
                session.commit(PendingIntent.getBroadcast(context, id, result, mutable or PendingIntent.FLAG_UPDATE_CURRENT).intentSender)
            }
        } catch (error: Exception) {
            Log.w(TAG, "The update could not be handed to Android: ${error.javaClass.simpleName}")
            if (id >= 0) abandon(installer, id)
            folder.deleteRecursively()
            refused(context, R.string.update_refused_failed)
        }
    }

    private fun abandon(installer: PackageInstaller, id: Int) =
        try { installer.abandonSession(id) } catch (_: SecurityException) { /* It ended meanwhile. */ }

    /**
     * Ends sessions nobody can finish: one the app was killed while writing, and one waiting while UniHub may not
     * install apps, which older Android versions leave behind when the person cancels that question. Any other may
     * be installing right now. Runs on the worker, so none is being written meanwhile.
     */
    private fun abandonDead(context: Context) {
        val packages = context.packageManager
        val installer = packages.packageInstaller
        installer.mySessions.filter { !it.isSealed || !packages.canRequestPackageInstalls() }.forEach { abandon(installer, it.sessionId) }
    }

    /** Android's answer to [install]: its confirmation to open, then how it ended. */
    private fun answered(context: Context, answer: Intent) {
        val folder = answer.getStringExtra(EXTRA_FOLDER) ?: return
        val status = answer.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = answer.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            // Left meanwhile: Android opens no screen for an app in the background.
            if (!inFront) return later(context, folder)
            try {
                val confirm = IntentCompat.getParcelableExtra(answer, Intent.EXTRA_INTENT, Intent::class.java)!!
                // The confirmation is no time away for the app lock.
                AppLock.handOff()
                // Cleared: with an earlier confirmation's task still there, Android would only show that (often its Settings page).
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
            } catch (error: Exception) {
                Log.w(TAG, "Android's confirmation could not be opened: ${error.javaClass.simpleName}")
                val installer = context.packageManager.packageInstaller
                abandon(installer, answer.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1))
                refused(context, R.string.update_refused_failed)
            }
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED && !message.startsWith("INSTALL_FAILED_VERIFICATION")) {
            // The person's Cancel, or a session UniHub ended itself; Android's check of the app blocking it is neither.
            return
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            Log.w(TAG, "Android did not install the update: $status $message")
            refused(context, R.string.update_refused_failed)
        }
        // The session holds the app now, or it is over.
        worker.execute { File(updateDir(context), folder).deleteRecursively() }
    }

    /** A download of the app finished: checked, the update is offered for installing. Runs on the worker. */
    private fun completed(context: Context, id: Long) {
        val prefs = prefs(context)
        if (id < 0 || prefs.getLong(KEY_DOWNLOADING, -1) != id) return
        prefs.edit().remove(KEY_DOWNLOADING).apply()
        val manager = context.getSystemService(DownloadManager::class.java)
        var file: File? = null
        val refusal = try {
            file = copy(context, manager, id) ?: return
            check(context, file)
        } catch (error: Exception) {
            Log.w(TAG, "The downloaded update could not be checked: ${error.javaClass.simpleName}")
            UpdateCheck.Refusal.UNREADABLE
        }
        if (refusal != null) {
            Log.w(TAG, "The downloaded update was refused: $refusal")
            file?.parentFile?.deleteRecursively()
            // Also deletes the downloaded file in Downloads, so it is not opened from Files either.
            try { manager.remove(id) } catch (_: Exception) { }
            refused(context, when (refusal) {
                UpdateCheck.Refusal.NOT_UNIHUB -> R.string.update_refused_not_unihub
                UpdateCheck.Refusal.OLDER -> R.string.update_refused_older
                UpdateCheck.Refusal.UNREADABLE -> R.string.update_refused_unreadable
            })
            return
        }
        val checked = file ?: return
        if (inFront) install(context, checked) else later(context, checked.parentFile!!.name)
    }

    /** Keeps the checked update for when the app is next opened. */
    private fun later(context: Context, folder: String) {
        prefs(context).edit().putString(KEY_READY, folder).apply()
        notifyReady(context)
    }

    /** The app came to the front: a checked update not yet offered is installed. */
    fun offerReady(context: Context) {
        val app = context.applicationContext
        worker.execute { abandonDead(app) }
        val prefs = prefs(context)
        val folder = prefs.getString(KEY_READY, null) ?: return
        prefs.edit().remove(KEY_READY).apply()
        AppNotifications.remove(context, NOTIFICATION_TAG)
        val file = File(File(updateDir(context), folder), FILE)
        worker.execute { if (file.isFile) install(app, file) }
    }

    /** Says plainly that nothing was installed: on screen, or in a notification. */
    private fun refused(context: Context, reason: Int) {
        val text = context.getString(reason)
        if (inFront) {
            Handler(Looper.getMainLooper()).post { Toast.makeText(context, text, Toast.LENGTH_LONG).show() }
            return
        }
        notify(context, context.getString(R.string.update_refused_title), text)
    }

    // Tapping it opens the app, which installs it (offerReady).
    private fun notifyReady(context: Context) =
        notify(context, context.getString(R.string.update_ready_title), context.getString(R.string.update_ready_text))

    private fun notify(context: Context, title: String, text: String) {
        val app = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(MainActivity.EXTRA_TAG, NOTIFICATION_TAG)
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.channel_app_update), NotificationManager.IMPORTANCE_DEFAULT))
        val notification = android.app.Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.accent))
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(android.app.Notification.BigTextStyle().bigText(text))
            .setContentIntent(PendingIntent.getActivity(context, 1, app, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .setAutoCancel(true)
            .setGroup(AppNotifications.GROUP)
            .build()
        try {
            AppNotifications.post(context, NOTIFICATION_TAG, notification)
        } catch (_: SecurityException) {
            // Notifications are not allowed: a checked update opens when the app is next opened.
        }
    }

    /** Android's "download complete" broadcast, sent only by the download manager. */
    class Downloaded : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
            val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
            val app = context.applicationContext
            // Copying and checking the APK takes longer than a receiver may block.
            val pending = goAsync()
            worker.execute {
                try {
                    completed(app, id)
                } finally {
                    pending.finish()
                }
            }
        }
    }

    /** What Android answers to a session of [install]; only the app's own PendingIntent reaches it. */
    class Result : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = answered(context.applicationContext, intent)
    }
}
