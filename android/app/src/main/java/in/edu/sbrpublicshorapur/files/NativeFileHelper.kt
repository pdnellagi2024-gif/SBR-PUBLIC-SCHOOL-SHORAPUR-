package in.edu.sbrpublicshorapur.files

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream

/**
 * Safely saves marks sheets, hall tickets, fee receipts, and CSV exports to Android Downloads
 * and opens/shares them via a confined FileProvider URI.
 */
object NativeFileHelper {

    private const val MAX_FILE_BYTES = 25 * 1024 * 1024 // 25 MB safety cap
    private val ALLOWED_EXTENSIONS = setOf("pdf", "csv", "png", "jpg", "jpeg", "txt", "xlsx", "zip")

    data class SaveResult(
        val success: Boolean,
        val fileName: String,
        val cacheFile: File? = null,
        val mimeType: String = "application/pdf",
        val error: String? = null
    )

    fun sanitizeFilename(rawName: String, mimeType: String): String {
        val base = rawName
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .replace(Regex("\\.{2,}"), ".")
            .trim('.', '_', ' ')
            .take(100)

        val defaultExt = when {
            mimeType.contains("pdf", ignoreCase = true) -> "pdf"
            mimeType.contains("csv", ignoreCase = true) -> "csv"
            mimeType.contains("png", ignoreCase = true) -> "png"
            mimeType.contains("jpeg", ignoreCase = true) || mimeType.contains("jpg", ignoreCase = true) -> "jpg"
            else -> "pdf"
        }

        val name = if (base.isEmpty()) "SBR_Document.$defaultExt" else base
        val ext = name.substringAfterLast('.', "").lowercase()
        return if (ext in ALLOWED_EXTENSIONS) name else "$name.$defaultExt"
    }

    fun saveBase64Download(
        context: Context,
        base64Data: String,
        rawFilename: String,
        rawMimeType: String
    ): SaveResult {
        val mimeType = rawMimeType.trim().ifEmpty { "application/pdf" }
        val safeName = sanitizeFilename(rawFilename, mimeType)
        val cleanBase64 = base64Data.substringAfter("base64,", base64Data).trim()

        val bytes = try {
            Base64.decode(cleanBase64, Base64.DEFAULT)
        } catch (_: Exception) {
            return SaveResult(false, safeName, error = "Invalid file encoding.")
        }

        if (bytes.isEmpty() || bytes.size > MAX_FILE_BYTES) {
            return SaveResult(false, safeName, error = "File is empty or exceeds size limit.")
        }

        return try {
            // 1. Write to confined cache folder for immediate FileProvider viewing/sharing
            val exportDir = File(context.cacheDir, "sbr_exports").apply { mkdirs() }
            val cacheFile = File(exportDir, safeName)
            FileOutputStream(cacheFile).use { it.write(bytes) }

            // 2. Also save into user-visible Android Downloads/SBRPublicSchool
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(
                        MediaStore.Downloads.RELATIVE_PATH,
                        "${Environment.DIRECTORY_DOWNLOADS}/SBRPublicSchool"
                    )
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    resolver.openOutputStream(uri)?.use { out ->
                        out.write(bytes)
                    }
                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                }
            } else {
                val appDownloads = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                if (appDownloads != null) {
                    appDownloads.mkdirs()
                    FileOutputStream(File(appDownloads, safeName)).use { it.write(bytes) }
                }
            }

            SaveResult(
                success = true,
                fileName = safeName,
                cacheFile = cacheFile,
                mimeType = mimeType
            )
        } catch (e: Exception) {
            SaveResult(false, safeName, error = e.message ?: "Unable to save file.")
        }
    }

    fun openFileWithSystemViewer(context: Context, file: File, mimeType: String) {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(viewIntent)
        } catch (_: Exception) {
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = mimeType
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(shareIntent, "Open or Share ${file.name}").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(chooser)
            } catch (_: Exception) {
                // No viewer or share handler available
            }
        }
    }
}
