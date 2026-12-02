plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Point the app at your deployment:  ./gradlew assembleRelease -PPLAYER_URL=https://menus.yourcompany.com/player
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
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "PLAYER_URL", "\"$playerUrl\"")
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
