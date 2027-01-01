plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

// The screens are the web app itself: copied from the repository's root into the APK at every build.
val web = tasks.register<Sync>("web") {
    from(rootDir.parentFile) { include("index.html", "app.css", "app.js", "geo.js", "map.js", "manifest.webmanifest", "*.png", "lib/**") }
    into(layout.buildDirectory.dir("web/www"))
}

android {
    namespace = "app.bosla"
    compileSdk = 35
    defaultConfig { applicationId = "app.bosla"; minSdk = 26; targetSdk = 35; versionCode = 3; versionName = "3" }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web"))
    signingConfigs {
        create("own") {   // made once by the release workflow; its password lives only in the repository's secrets
            storeFile = rootProject.file("signing.p12"); storeType = "pkcs12"; keyAlias = "bosla"
            storePassword = System.getenv("SIGN_PASSWORD"); keyPassword = storePassword
        }
    }
    buildTypes { release { isMinifyEnabled = false; if (System.getenv("SIGN_PASSWORD") != null) signingConfig = signingConfigs["own"] } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.isIncludeAndroidResources = true }
    lint { disable += listOf("SetJavaScriptEnabled", "OldTargetApi") }
}
tasks.named("preBuild") { dependsOn(web) }

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}
