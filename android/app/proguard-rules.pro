# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.

# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# ============================================================
# Capacitor WebView Rules
# ============================================================
-keep class com.getcapacitor.** { *; }
-keep class org.apache.cordova.** { *; }
-dontwarn org.apache.cordova.**
-dontwarn com.getcapacitor.**

# Keep JavaScript interfaces for WebView
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# ============================================================
# Google Auth Plugin
# ============================================================
-keep class com.codetrixstudio.capacitor.GoogleAuth.** { *; }
-dontwarn com.codetrixstudio.capacitor.GoogleAuth.**

# ============================================================
# AdMob Plugin
# ============================================================
-dontwarn com.google.android.gms.ads.**
-keep class com.getcapacitor.community.admob.** { *; }
-keep class app.vercel.rizzmaster.AdConsentStatePlugin { *; }
-keep class app.vercel.rizzmaster.RizzCardExportPlugin { *; }

# ============================================================
# Meta Audience Network
# ============================================================
-keep class com.facebook.** { *; }
-dontwarn com.facebook.**

# OkHttp from the mediation SDKs references optional JVM TLS providers.
# Android uses its platform TLS implementation; these providers are not bundled.
-dontwarn org.bouncycastle.jsse.BCSSLParameters
-dontwarn org.bouncycastle.jsse.BCSSLSocket
-dontwarn org.bouncycastle.jsse.provider.BouncyCastleJsseProvider
-dontwarn org.conscrypt.Conscrypt$Version
-dontwarn org.conscrypt.Conscrypt
-dontwarn org.conscrypt.ConscryptHostnameVerifier
-dontwarn org.openjsse.javax.net.ssl.SSLParameters
-dontwarn org.openjsse.javax.net.ssl.SSLSocket
-dontwarn org.openjsse.net.ssl.OpenJSSE

# ============================================================
# In-App Purchases
# ============================================================
-keep class com.android.vending.billing.** { *; }
-keep class com.google.android.play.core.** { *; }

# Google Play Services and AndroidX publish their own consumer rules. Avoiding
# blanket keep rules here lets R8 remove unused classes while preserving the
# APIs used by the plugins above.
-dontwarn com.google.android.gms.**
-dontwarn androidx.**

# ============================================================
# OneSignal & Dependencies (Jackson / AutoValue)
# ============================================================
-keep class com.onesignal.** { *; }
-dontwarn com.onesignal.**
-dontwarn com.fasterxml.jackson.core.JsonFactory
-dontwarn com.fasterxml.jackson.core.JsonGenerator
-dontwarn com.google.auto.value.AutoValue$CopyAnnotations

# Preserve line number information for debugging stack traces.
-keepattributes SourceFile,LineNumberTable

# Hide the original source file name.
-renamesourcefileattribute SourceFile

# Keep Enum values
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}

# Keep Parcelable classes
-keepclassmembers class * implements android.os.Parcelable {
    public static final ** CREATOR;
}

# Keep Serializable classes
-keepclassmembers class * implements java.io.Serializable {
    static final long serialVersionUID;
    private static final java.io.ObjectStreamField[] serialPersistentFields;
    !static !transient <fields>;
    private void writeObject(java.io.ObjectOutputStream);
    private void readObject(java.io.ObjectInputStream);
    java.lang.Object writeReplace();
    java.lang.Object readResolve();
}
