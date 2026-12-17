package in.edu.sbrpublicshorapur.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.Uri
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import in.edu.sbrpublicshorapur.BuildConfig
import in.edu.sbrpublicshorapur.R
import in.edu.sbrpublicshorapur.bridge.SbrAndroidBridge
import in.edu.sbrpublicshorapur.ui.theme.SbrAmber
import in.edu.sbrpublicshorapur.ui.theme.SbrNavy
import in.edu.sbrpublicshorapur.ui.theme.SbrSurface

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun SbrSchoolAppScreen(
    isOnline: Boolean,
    androidBridge: SbrAndroidBridge,
    onWebViewReady: (WebView) -> Unit,
    onOpenExternalUrl: (String) -> Unit,
    onShowFileChooser: (
        filePathCallback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams
    ) -> Boolean
) {
    val baseUrl = remember { BuildConfig.APP_BASE_URL }
    val trustedHost = remember(baseUrl) { Uri.parse(baseUrl).host.orEmpty().lowercase() }

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var isInitialLoadComplete by remember { mutableStateOf(false) }
    var loadProgress by remember { mutableIntStateOf(0) }
    var hasLoadError by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }

    // Auto-recover when internet returns after a connection error
    LaunchedEffect(isOnline) {
        if (isOnline && hasLoadError) {
            hasLoadError = false
            errorMessage = ""
            webViewRef?.reload()
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(SbrNavy)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .background(SbrSurface)
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Subtle offline status strip if internet drops after page already loaded
            AnimatedVisibility(visible = !isOnline && isInitialLoadComplete && !hasLoadError) {
                Surface(
                    color = Color(0xFF991B1B),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.WifiOff,
                            contentDescription = "Offline",
                            tint = Color.White,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "No internet connection. Reconnecting automatically...",
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }

            if (loadProgress in 1..99 && isInitialLoadComplete) {
                LinearProgressIndicator(
                    progress = { loadProgress / 100f },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp),
                    color = SbrAmber,
                    trackColor = Color(0xFFE2E8F0)
                )
            }

            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            layoutParams = ViewGroup.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            )
                            isVerticalScrollBarEnabled = true
                            isHorizontalScrollBarEnabled = false
                            overScrollMode = WebView.OVER_SCROLL_NEVER

                            settings.apply {
                                javaScriptEnabled = true
                                domStorageEnabled = true
                                databaseEnabled = true
                                // Disable zoom for clean native mobile layout
                                setSupportZoom(false)
                                builtInZoomControls = false
                                displayZoomControls = false
                                textZoom = 100
                                useWideViewPort = true
                                loadWithOverviewMode = true
                                // Hardened WebView security settings
                                allowFileAccess = false
                                allowContentAccess = true
                                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                mediaPlaybackRequiresUserGesture = false
                                javaScriptCanOpenWindowsAutomatically = true
                                setSupportMultipleWindows(true)
                                cacheMode = WebSettings.LOAD_DEFAULT
                                userAgentString = "$userAgentString SBRPublicSchoolAndroid/${BuildConfig.VERSION_NAME}"
                            }

                            CookieManager.getInstance().setAcceptCookie(true)
                            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)

                            addJavascriptInterface(androidBridge, "SbrAndroidBridge")

                            webChromeClient = object : WebChromeClient() {
                                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                    loadProgress = newProgress
                                }

                                override fun onCreateWindow(
                                    view: WebView?,
                                    isDialog: Boolean,
                                    isUserGesture: Boolean,
                                    resultMsg: android.os.Message?
                                ): Boolean {
                                    // Route OAuth/external popups to system Chrome browser cleanly
                                    val href = view?.hitTestResult?.extra
                                    if (!href.isNullOrBlank() && href.startsWith("https://")) {
                                        onOpenExternalUrl(href)
                                    } else {
                                        onOpenExternalUrl(baseUrl)
                                    }
                                    return false
                                }

                                override fun onShowFileChooser(
                                    webView: WebView?,
                                    filePathCallback: ValueCallback<Array<Uri>>?,
                                    fileChooserParams: FileChooserParams?
                                ): Boolean {
                                    if (filePathCallback == null || fileChooserParams == null) {
                                        return false
                                    }
                                    return onShowFileChooser(filePathCallback, fileChooserParams)
                                }
                            }

                            webViewClient = object : WebViewClient() {
                                private fun isTrustedAppUrl(uri: Uri?): Boolean {
                                    if (uri == null) return false
                                    val scheme = uri.scheme?.lowercase() ?: return false
                                    val host = uri.host?.lowercase() ?: return false
                                    return scheme == "https" && host == trustedHost
                                }

                                override fun shouldOverrideUrlLoading(
                                    view: WebView?,
                                    request: WebResourceRequest?
                                ): Boolean {
                                    val uri = request?.url ?: return true
                                    val urlStr = uri.toString()
                                    val scheme = uri.scheme?.lowercase().orEmpty()

                                    // Block dangerous schemes inside WebView
                                    if (scheme in setOf("javascript", "file", "content", "data", "intent")) {
                                        return true
                                    }

                                    // Keep trusted SBR Public School app routes inside the app
                                    if (isTrustedAppUrl(uri)) {
                                        // Direct file downloads (e.g. Android zip or PDF links) open cleanly
                                        if (uri.path?.startsWith("/api/download/") == true) {
                                            onOpenExternalUrl(urlStr)
                                            return true
                                        }
                                        return false
                                    }

                                    // Route WhatsApp, phone dialer, email, and external links to native Android apps
                                    onOpenExternalUrl(urlStr)
                                    return true
                                }

                                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                    val trusted = isTrustedAppUrl(url?.let { Uri.parse(it) })
                                    androidBridge.setTrustedOriginActive(trusted)
                                    hasLoadError = false
                                }

                                override fun onPageFinished(view: WebView?, url: String?) {
                                    val trusted = isTrustedAppUrl(url?.let { Uri.parse(it) })
                                    androidBridge.setTrustedOriginActive(trusted)
                                    if (!hasLoadError) {
                                        isInitialLoadComplete = true
                                    }
                                    // Prevent pinch-zoom & horizontal overflow on all screens
                                    view?.evaluateJavascript(
                                        """
                                        (function() {
                                            var meta = document.querySelector('meta[name="viewport"]');
                                            if (meta) {
                                                meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
                                            }
                                        })();
                                        """.trimIndent(),
                                        null
                                    )
                                }

                                override fun onReceivedError(
                                    view: WebView?,
                                    request: WebResourceRequest?,
                                    error: WebResourceError?
                                ) {
                                    if (request?.isForMainFrame == true) {
                                        hasLoadError = true
                                        isInitialLoadComplete = true
                                        errorMessage = error?.description?.toString()
                                            ?: "Unable to reach SBR Public School server."
                                    }
                                }
                            }

                            setDownloadListener { url, _, _, _, _ ->
                                if (url.startsWith("https://")) {
                                    onOpenExternalUrl(url)
                                }
                            }

                            androidBridge.setTrustedOriginActive(true)
                            loadUrl(baseUrl)
                            webViewRef = this
                            onWebViewReady(this)
                        }
                    }
                )

                // Native Offline / Server Error Overlay
                if (hasLoadError || (!isOnline && !isInitialLoadComplete)) {
                    OfflineErrorOverlay(
                        isOnline = isOnline,
                        detailMessage = errorMessage,
                        onRetry = {
                            hasLoadError = false
                            errorMessage = ""
                            val currentUrl = webViewRef?.url
                            if (currentUrl.isNullOrBlank() || currentUrl == "about:blank") {
                                webViewRef?.loadUrl(baseUrl)
                            } else {
                                webViewRef?.reload()
                            }
                        }
                    )
                }

                // Branded Native Splash Screen Overlay while initial portal loads
                AnimatedVisibility(
                    visible = !isInitialLoadComplete && isOnline && !hasLoadError,
                    enter = fadeIn(),
                    exit = fadeOut()
                ) {
                    BrandSplashOverlay()
                }
            }
        }
    }
}

@Composable
private fun BrandSplashOverlay() {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(SbrNavy),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 32.dp)
        ) {
            Surface(
                shape = CircleShape,
                color = Color.White,
                shadowElevation = 8.dp,
                modifier = Modifier.size(116.dp)
            ) {
                Image(
                    painter = painterResource(id = R.drawable.ic_school_logo),
                    contentDescription = stringResource(id = R.string.app_name),
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(6.dp)
                        .clip(CircleShape)
                )
            }
            Spacer(modifier = Modifier.height(20.dp))
            Text(
                text = stringResource(id = R.string.school_full_name),
                color = Color.White,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
                lineHeight = 24.sp
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = stringResource(id = R.string.school_motto),
                color = Color(0xFFFDE68A),
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(28.dp))
            CircularProgressIndicator(
                color = SbrAmber,
                trackColor = Color.White.copy(alpha = 0.25f),
                strokeWidth = 3.dp,
                modifier = Modifier.size(34.dp)
            )
            Spacer(modifier = Modifier.height(12.dp))
            Text(
                text = "Loading School Portal...",
                color = Color.White.copy(alpha = 0.85f),
                fontSize = 13.sp
            )
        }
    }
}

@Composable
private fun OfflineErrorOverlay(
    isOnline: Boolean,
    detailMessage: String,
    onRetry: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(SbrSurface)
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Card(
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = Color.White),
            elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Image(
                    painter = painterResource(id = R.drawable.ic_school_logo),
                    contentDescription = stringResource(id = R.string.app_name),
                    modifier = Modifier
                        .size(72.dp)
                        .clip(CircleShape)
                )
                Spacer(modifier = Modifier.height(16.dp))
                Icon(
                    imageVector = Icons.Rounded.CloudOff,
                    contentDescription = "Connection unavailable",
                    tint = SbrNavy,
                    modifier = Modifier.size(40.dp)
                )
                Spacer(modifier = Modifier.height(12.dp))
                Text(
                    text = if (!isOnline) "No Internet Connection" else "Unable to Connect",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF0F172A)
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = if (!isOnline) {
                        "Please turn on Mobile Data or Wi-Fi to access SBR Public School records, attendance, results, and notices."
                    } else {
                        detailMessage.ifBlank {
                            "The SBR Public School portal could not be loaded right now. Please check your connection and try again."
                        }
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = Color(0xFF475569),
                    textAlign = TextAlign.Center
                )
                Spacer(modifier = Modifier.height(20.dp))
                Button(
                    onClick = onRetry,
                    colors = ButtonDefaults.buttonColors(containerColor = SbrNavy),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(text = "Retry Connection", fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
