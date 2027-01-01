plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

// The screens are the web app itself: copied from the repository's root into the APK at every build.
val web = tasks.register<Sync>("web") {
    from(rootDir.parentFile) { include("index.html", "app.css", "app.js", "geo.js", "trip.js", "map.js", "manifest.webmanifest", "*.png", "lib/**") }
    into(layout.buildDirectory.dir("web/www"))
}

android {
    namespace = "app.bosla"
    compileSdk = 35
    defaultConfig { applicationId = "app.bosla"; minSdk = 26; targetSdk = 35; versionCode = 4; versionName = "4" }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web"))
    signingConfigs {
        create("own") {   // made for each build by tools/signing_key.py from the SIGN_PASSWORD secret; never stored
            storeFile = rootProject.file("signing.p12"); storeType = "pkcs12"; keyAlias = "bosla"
            storePassword = System.getenv("SIGN_PASSWORD"); keyPassword = storePassword
        }
    }
    buildTypes { release { isMinifyEnabled = false; if (System.getenv("SIGN_PASSWORD") != null) signingConfig = signingConfigs["own"] } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.all { it.systemProperty("robolectric.dependency.repo.url", "https://maven-central.storage-download.googleapis.com/maven2/"); it.systemProperty("robolectric.dependency.repo.id", "mirror") }   // Maven Central itself turns busy servers away
    }
    lint { disable += listOf("SetJavaScriptEnabled", "OldTargetApi") }
}
tasks.named("preBuild") { dependsOn(web) }

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}
