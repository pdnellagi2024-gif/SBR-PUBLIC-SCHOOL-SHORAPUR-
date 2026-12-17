package in.edu.sbrpublicshorapur

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import in.edu.sbrpublicshorapur.bridge.SbrAndroidBridge
import in.edu.sbrpublicshorapur.network.NetworkMonitor
import in.edu.sbrpublicshorapur.notifications.NotificationHelper
import in.edu.sbrpublicshorapur.security.SecureSessionStore
import in.edu.sbrpublicshorapur.ui.SbrSchoolAppScreen
import in.edu.sbrpublicshorapur.ui.theme.SbrPublicSchoolTheme
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var sessionStore: SecureSessionStore
    private lateinit var networkMonitor: NetworkMonitor
    private lateinit var notificationHelper: NotificationHelper
    private lateinit var androidBridge: SbrAndroidBridge

    private var webView: WebView? = null
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var lastBackPressedAt: Long = 0L

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            lifecycleScope.launch {
                notificationHelper.syncLatestSchoolAnnouncement()
            }
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = pendingFileCallback
        pendingFileCallback = null
        if (callback == null) return@registerForActivityResult

        val uris: Array<Uri>? = if (result.resultCode == RESULT_OK) {
            val data = result.data
            when {
                data?.clipData != null -> {
                    val count = data.clipData!!.itemCount
                    Array(count) { idx -> data.clipData!!.getItemAt(idx).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
        } else {
            null
        }
        callback.onReceiveValue(uris)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)

        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.parseColor("#1E3A8A")),
            navigationBarStyle = SystemBarStyle.light(
                android.graphics.Color.parseColor("#F8FAFC"),
                android.graphics.Color.parseColor("#E2E8F0")
            )
        )

        sessionStore = SecureSessionStore(this)
        networkMonitor = NetworkMonitor(this)
        notificationHelper = NotificationHelper(this).apply { ensureChannel() }

        androidBridge = SbrAndroidBridge(
            context = this,
            sessionStore = sessionStore,
            notificationHelper = notificationHelper,
            coroutineScope = lifecycleScope,
            onRequestPrint = { jobName -> printWebView(jobName) },
            onOpenExternalUrl = { url -> openExternalUrl(url) }
        )

        setupBackNavigation()
        requestNotificationPermissionIfNeeded()

        setContent {
            SbrPublicSchoolTheme {
                val isOnline by networkMonitor.isOnline.collectAsState()
                SbrSchoolAppScreen(
                    isOnline = isOnline,
                    androidBridge = androidBridge,
                    onWebViewReady = { created -> webView = created },
                    onOpenExternalUrl = { url -> openExternalUrl(url) },
                    onShowFileChooser = { callback, params ->
                        launchFileChooser(callback, params)
                    }
                )
            }
        }
    }

    override fun onStart() {
        super.onStart()
        networkMonitor.start()
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
        lifecycleScope.launch {
            notificationHelper.syncLatestSchoolAnnouncement()
        }
    }

    override fun onPause() {
        webView?.onPause()
        super.onPause()
    }

    override fun onStop() {
        networkMonitor.stop()
        super.onStop()
    }

    override fun onDestroy() {
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        webView?.apply {
            stopLoading()
            removeJavascriptInterface("SbrAndroidBridge")
            destroy()
        }
        webView = null
        super.onDestroy()
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = webView
                if (wv != null && wv.canGoBack()) {
                    wv.goBack()
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressedAt < 2000L) {
                    finish()
                } else {
                    lastBackPressedAt = now
                    Toast.makeText(
                        this@MainActivity,
                        "Press back again to exit SBR Public School",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        })
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun launchFileChooser(
        callback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams
    ): Boolean {
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = callback

        return try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                val acceptTypes = params.acceptTypes
                    ?.filter { it.isNotBlank() }
                    ?.toTypedArray()
                    ?: emptyArray()
                type = if (acceptTypes.size == 1) acceptTypes[0] else "*/*"
                if (acceptTypes.size > 1) {
                    putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes)
                }
                putExtra(
                    Intent.EXTRA_ALLOW_MULTIPLE,
                    params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
                )
            }
            fileChooserLauncher.launch(intent)
            true
        } catch (_: Exception) {
            pendingFileCallback = null
            false
        }
    }

    private fun printWebView(jobName: String) {
        val wv = webView ?: return
        try {
            val printManager = getSystemService(Context.PRINT_SERVICE) as PrintManager
            val adapter = wv.createPrintDocumentAdapter(jobName)
            val attributes = PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                .build()
            printManager.print(jobName, adapter, attributes)
        } catch (_: Exception) {
            Toast.makeText(this, "Unable to start Android print dialog.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openExternalUrl(rawUrl: String) {
        val uri = try {
            Uri.parse(rawUrl)
        } catch (_: Exception) {
            return
        }
        val scheme = uri.scheme?.lowercase().orEmpty()
        if (scheme !in setOf("https", "tel", "mailto", "sms", "whatsapp")) {
            return
        }
        // Use Chrome Custom Tabs for HTTPS URLs (including Google OAuth & Cloud Storage Sign-In)
        // so Google Sign-In works smoothly without embedded WebView disallowed_useragent blocks.
        if (scheme == "https") {
            try {
                val colorScheme = CustomTabColorSchemeParams.Builder()
                    .setToolbarColor(android.graphics.Color.parseColor("#1E3A8A"))
                    .build()
                val customTabsIntent = CustomTabsIntent.Builder()
                    .setDefaultColorSchemeParams(colorScheme)
                    .setShowTitle(true)
                    .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                    .build()
                customTabsIntent.launchUrl(this, uri)
                return
            } catch (_: Exception) {
                // Fall back to default browser intent below
            }
        }
        val action = when (scheme) {
            "tel" -> Intent.ACTION_DIAL
            "mailto" -> Intent.ACTION_SENDTO
            else -> Intent.ACTION_VIEW
        }
        val intent = Intent(action, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(
                this,
                "No app installed to open this link.",
                Toast.LENGTH_SHORT
            ).show()
        }
    }
}
