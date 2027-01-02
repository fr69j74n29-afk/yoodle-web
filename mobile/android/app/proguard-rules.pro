# What shrinking (R8, minifyEnabled in build.gradle) must leave alone. Capacitor, the sign-in plugin and the Google and
# Firebase libraries bring rules of their own. These are extra, to be safe (2 Jan 2027): code looked up by name can break when its
# name is shortened, and nothing fails at build time, only on the phone. The app is 5.4 MB of code with them, 4.6 MB without.
# After a plugin update: build a release, then test it on a real phone (sign-in, push with the app closed, purchase, live update).

# Live updates (@capgo/capacitor-updater). Its own rules file isn't passed on to the app (no consumerProguardFiles), so here
# they are. androidx.webkit: called by name, to tell which page reported that an update started fine.
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class androidx.webkit.WebViewFeature { public *; }
-keep class androidx.webkit.WebViewCompat { public *; }
-keep class com.getcapacitor.** { *; }

# Google sign-in (@capgo/capacitor-social-login) checks by name that this class exists. Its own rules keep the others it checks.
# It also worked without this line, and Android signs in through the browser for now (js/auth.js).
-keep class com.google.android.gms.common.api.ApiException { *; }

# ID verification purchase (@capgo/native-purchases, Google Play Billing) and notifications (OneSignal): kept whole, to be safe
-keep class ee.forgr.nativepurchases.** { *; }
-keep class com.android.billingclient.** { *; }
-keep class com.onesignal.** { *; }

# Readable line numbers in crash reports (Play Console gets the mapping file with the .aab)
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
