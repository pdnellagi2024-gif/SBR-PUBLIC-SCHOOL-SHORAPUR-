package in.edu.sbrpublicshorapur.bridge

import android.content.Context
import android.webkit.JavascriptInterface
import android.widget.Toast
import in.edu.sbrpublicshorapur.BuildConfig
import in.edu.sbrpublicshorapur.files.NativeFileHelper
import in.edu.sbrpublicshorapur.notifications.NotificationHelper
import in.edu.sbrpublicshorapur.security.SecureSessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Hardened JavascriptInterface exposed as `window.SbrAndroidBridge` ONLY while the WebView
 * is on the trusted SBR Public School origin.
 */
class SbrAndroidBridge(
    private val context: Context,
    private val sessionStore: SecureSessionStore,
    private val notificationHelper: NotificationHelper,
    private val coroutineScope: CoroutineScope,
    private val onRequestPrint: (jobName: String) -> Unit,
    private val onOpenExternalUrl: (url: String) -> Unit
) {
    private val trustedOriginActive = AtomicBoolean(false)

    fun setTrustedOriginActive(trusted: Boolean) {
        trustedOriginActive.set(trusted)
    }

    @JavascriptInterface
    fun isAndroidApp(): Boolean = true

    @JavascriptInterface
    fun getAppVersion(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun getSessionToken(): String {
        if (!trustedOriginActive.get()) return ""
        return sessionStore.getToken()
    }

    @JavascriptInterface
    fun saveSessionToken(token: String?) {
        if (!trustedOriginActive.get()) return
        if (token.isNullOrBlank()) {
            sessionStore.clearToken()
        } else {
            sessionStore.saveToken(token)
        }
    }

    @JavascriptInterface
    fun clearSessionToken() {
        if (!trustedOriginActive.get()) return
        sessionStore.clearToken()
    }

    @JavascriptInterface
    fun downloadBase64File(base64Data: String?, filename: String?, mimeType: String?) {
        if (!trustedOriginActive.get()) return
        if (base64Data.isNullOrBlank()) return

        coroutineScope.launch(Dispatchers.IO) {
            val result = NativeFileHelper.saveBase64Download(
                context = context,
                base64Data = base64Data,
                rawFilename = filename.orEmpty(),
                rawMimeType = mimeType.orEmpty()
            )
            withContext(Dispatchers.Main) {
                if (result.success && result.cacheFile != null) {
                    Toast.makeText(
                        context,
                        "Saved to Downloads/SBRPublicSchool/${result.fileName}",
                        Toast.LENGTH_LONG
                    ).show()
                    NativeFileHelper.openFileWithSystemViewer(
                        context = context,
                        file = result.cacheFile,
                        mimeType = result.mimeType
                    )
                } else {
                    Toast.makeText(
                        context,
                        result.error ?: "Could not save document.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }
    }

    @JavascriptInterface
    fun printCurrentPage(jobName: String?) {
        if (!trustedOriginActive.get()) return
        val safeTitle = jobName
            ?.replace(Regex("[^a-zA-Z0-9 _-]"), "")
            ?.trim()
            ?.take(80)
            .orEmpty()
            .ifEmpty { "SBR Public School Document" }

        coroutineScope.launch(Dispatchers.Main) {
            onRequestPrint(safeTitle)
        }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String?) {
        if (!trustedOriginActive.get()) return
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return
        coroutineScope.launch(Dispatchers.Main) {
            onOpenExternalUrl(trimmed)
        }
    }

    @JavascriptInterface
    fun notifyUser(title: String?, message: String?) {
        if (!trustedOriginActive.get()) return
        val safeMsg = message?.trim().orEmpty()
        if (safeMsg.isEmpty()) return
        notificationHelper.showNotification(
            title = title?.trim().orEmpty().ifEmpty { "SBR Public School" },
            body = safeMsg
        )
    }
}
