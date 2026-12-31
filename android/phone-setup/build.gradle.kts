plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val defaultServer: String = (project.findProperty("SERVER_URL") as String?) ?: "https://boardly-4468.onrender.com"

android {
    namespace = "com.boardly.setup"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.boardly.setup"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "DEFAULT_SERVER", "\"$defaultServer\"")
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        getByName("debug") {
            storeFile = file("../app/debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
