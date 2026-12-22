plugins {
    id("com.android.application") // Kotlin support is built in
}

android {
    namespace = "com.snapsave"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.snapsave"
        minSdk = 26
        targetSdk = 36 // 37 would ask the user for permission to use the local network
        versionCode = 1
        versionName = "1.0"
    }

    buildFeatures {
        viewBinding = true // ui.store instead of findViewById(R.id.store)
    }
}
