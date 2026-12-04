package com.memorypalace.lab

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

@InvokeArg
class InstallArgs {
  lateinit var url: String
  lateinit var onProgress: Channel
}

/**
 * Downloads a release's APK and hands it to Android's installer, which installs it over this
 * app and keeps its data. Android itself refuses an APK that is not this app, is older, or is
 * signed with another key.
 */
@TauriPlugin
class ApkUpdaterPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun install(invoke: Invoke) {
    val args = invoke.parseArgs(InstallArgs::class.java)
    thread {
      val installer = activity.packageManager.packageInstaller
      var sessionId = -1
      try {
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(activity.packageName)
        // Android 12+ could skip its question (USER_ACTION_NOT_REQUIRED), but Xiaomi then refuses the install.
        sessionId = installer.createSession(params)
        installer.openSession(sessionId).use { session ->
          download(args, session)
          session.commit(statusReceiver(invoke, sessionId))
        }
      } catch (error: Exception) {
        if (sessionId != -1) runCatching { installer.abandonSession(sessionId) }
        invoke.reject(error.message ?: "The update could not be installed.")
      }
    }
  }

  private fun download(args: InstallArgs, session: PackageInstaller.Session) {
    val connection = URL(args.url).openConnection() as HttpURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    try {
      if (connection.responseCode != HttpURLConnection.HTTP_OK) {
        throw IOException("The download failed (${connection.responseCode}).")
      }
      val total = connection.contentLengthLong
      session.openWrite("update.apk", 0, total).use { out ->
        connection.inputStream.use { input ->
          val buffer = ByteArray(64 * 1024)
          var received = 0L
          var shown = -1L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            out.write(buffer, 0, count)
            received += count
            val percent = if (total > 0) received * 100 / total else -1
            if (percent > shown) {
              shown = percent
              args.onProgress.send(JSObject().put("percent", percent))
            }
          }
          if (total > 0 && received != total) throw IOException("The download stopped early.")
        }
        session.fsync(out)
      }
    } finally {
      connection.disconnect()
    }
  }

  /** Where Android reports on the install: first, usually, that the user has to confirm it. */
  private fun statusReceiver(invoke: Invoke, sessionId: Int) = run {
    val action = "${activity.packageName}.INSTALL_STATUS.$sessionId"
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
          IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)?.let(activity::startActivity)
          return
        }
        activity.unregisterReceiver(this)
        when (status) {
          // Android closes the app to replace it, so this is rarely seen.
          PackageInstaller.STATUS_SUCCESS -> invoke.resolve()
          PackageInstaller.STATUS_FAILURE_ABORTED -> invoke.reject("The update was cancelled.")
          else -> invoke.reject(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android refused the update.")
        }
      }
    }
    ContextCompat.registerReceiver(activity, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
    // Mutable, because Android fills in the status.
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    PendingIntent.getBroadcast(
      activity,
      sessionId,
      Intent(action).setPackage(activity.packageName),
      PendingIntent.FLAG_UPDATE_CURRENT or mutable,
    ).intentSender
  }
}
