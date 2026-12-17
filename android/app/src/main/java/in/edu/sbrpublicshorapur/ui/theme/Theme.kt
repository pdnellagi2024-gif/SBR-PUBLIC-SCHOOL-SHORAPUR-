package in.edu.sbrpublicshorapur.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val SbrNavy = Color(0xFF1E3A8A)
val SbrNavyDark = Color(0xFF172554)
val SbrAmber = Color(0xFFD97706)
val SbrSurface = Color(0xFFF8FAFC)
val SbrCard = Color(0xFFFFFFFF)
val SbrTextPrimary = Color(0xFF0F172A)
val SbrTextMuted = Color(0xFF475569)
val SbrErrorRed = Color(0xFFB91C1C)

private val SbrLightColorScheme = lightColorScheme(
    primary = SbrNavy,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDBEAFE),
    onPrimaryContainer = SbrNavyDark,
    secondary = SbrAmber,
    onSecondary = Color.White,
    background = SbrSurface,
    onBackground = SbrTextPrimary,
    surface = SbrCard,
    onSurface = SbrTextPrimary,
    surfaceVariant = Color(0xFFE2E8F0),
    onSurfaceVariant = SbrTextMuted,
    error = SbrErrorRed,
    onError = Color.White
)

@Composable
fun SbrPublicSchoolTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SbrLightColorScheme,
        content = content
    )
}
