package in.edu.sbrpublicshorapur.notifications

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import in.edu.sbrpublicshorapur.BuildConfig
import in.edu.sbrpublicshorapur.MainActivity
import in.edu.sbrpublicshorapur.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Manages native Android notification channels and checks the live SBR Public School backend
 * for new official announcements to surface as system notifications.
 */
class NotificationHelper(private val context: Context) {

    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build()

    fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                appContext.getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = appContext.getString(R.string.notification_channel_desc)
            }
            val manager = appContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun showNotification(title: String, body: String, notificationId: Int = DEFAULT_NOTIFICATION_ID) {
        if (!hasNotificationPermission()) return
        ensureChannel()

        val safeTitle = title.trim().take(120).ifEmpty {
            appContext.getString(R.string.app_name)
        }
        val safeBody = body.trim().take(400)
        if (safeBody.isEmpty()) return

        val launchIntent = Intent(appContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            appContext,
            notificationId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sbr)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(NotificationCompat.BigTextStyle().bigText(safeBody))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        try {
            NotificationManagerCompat.from(appContext).notify(notificationId, notification)
        } catch (_: SecurityException) {
            // Permission revoked at runtime
        }
    }

    /**
     * Fetches the latest public announcements from /api/public/home and notifies the user
     * only when a brand-new announcement ID appears.
     */
    suspend fun syncLatestSchoolAnnouncement() = withContext(Dispatchers.IO) {
        if (!hasNotificationPermission()) return@withContext
        try {
            val request = Request.Builder()
                .url("${BuildConfig.APP_BASE_URL}/api/public/home")
                .header("Accept", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@withContext
                val payload = response.body?.string() ?: return@withContext
                val json = JSONObject(payload)
                val announcements = json.optJSONArray("announcements") ?: return@withContext
                if (announcements.length() == 0) return@withContext

                val latest = announcements.optJSONObject(0) ?: return@withContext
                val latestId = latest.optInt("id", -1)
                val title = latest.optString("title", "").trim()
                val message = latest.optString("message", "").trim()
                if (latestId <= 0 || title.isEmpty()) return@withContext

                val lastSeenId = prefs.getInt(KEY_LAST_SEEN_ANNOUNCEMENT_ID, -1)
                if (lastSeenId == -1) {
                    // First launch baseline: record current latest without spamming old notices
                    prefs.edit().putInt(KEY_LAST_SEEN_ANNOUNCEMENT_ID, latestId).apply()
                } else if (latestId > lastSeenId) {
                    prefs.edit().putInt(KEY_LAST_SEEN_ANNOUNCEMENT_ID, latestId).apply()
                    showNotification(
                        title = "SBR Public School: $title",
                        body = message.ifEmpty { title },
                        notificationId = 2000 + (latestId % 1000)
                    )
                }
            }
        } catch (_: Exception) {
            // Silent fail when offline or server temporarily unreachable
        }
    }

    companion object {
        private const val CHANNEL_ID = "sbr_school_announcements"
        private const val PREFS_NAME = "sbr_notifications_state"
        private const val KEY_LAST_SEEN_ANNOUNCEMENT_ID = "last_seen_announcement_id"
        private const val DEFAULT_NOTIFICATION_ID = 1001
    }
}
