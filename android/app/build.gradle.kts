plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Where the app goes first: PLAYER_URL in gradle.properties (the online Boardly), or per build:
//   gradle assembleRelease -PPLAYER_URL=https://menus.yourcompany.com/player
val playerUrl: String = (project.findProperty("PLAYER_URL") as String?) ?: "https://CHANGE-ME.example.com/player"

android {
    namespace = "com.boardly.player"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.boardly.player"
        // 28 = Android 9 / Fire OS 7: the oldest TV WebView that reliably runs a modern web app.
        // Fire TV Stick 4K / 4K Max / Lite (2020+), Fire TV Cube 2nd gen+, onn 4K / onn 4K Pro all qualify.
        minSdk = 28
        targetSdk = 34
        versionCode = 10
        versionName = "0.9.0"
        buildConfigField("String", "PLAYER_URL", "\"$playerUrl\"")
    }

    buildFeatures { buildConfig = true }

    // A fixed debug key (the standard public "android" debug keystore, like React Native ships) so every
    // build has the same signature and `adb install -r` updates a TV in place, keeping its pairing.
    signingConfigs {
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Sideloaded kiosk app: sign release with the same key so either build installs over the other.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
