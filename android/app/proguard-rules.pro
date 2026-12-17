# Keep JavascriptInterface bridge methods intact in minified release builds
-keepattributes *Annotation*
-keepclassmembers class in.edu.sbrpublicshorapur.bridge.SbrAndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class in.edu.sbrpublicshorapur.bridge.SbrAndroidBridge { *; }

# Keep OkHttp optional platform annotations clean
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
