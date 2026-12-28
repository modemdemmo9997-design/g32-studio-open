// ปรับโปรเจกต์ Android ที่ Capacitor สร้าง (รันหลัง npx cap add android)
const fs = require('fs');
const app = 'android/app';
const edit = (file, from, to) => {
  const text = fs.readFileSync(file, 'utf8');
  if (!from.test(text)) throw new Error(`ไม่พบจุดที่จะแก้ใน ${file}: ${from}`);
  fs.writeFileSync(file, text.replace(from, to));
};
for (const name of fs.readdirSync('native/android')) fs.copyFileSync(`native/android/${name}`, `${app}/src/main/java/com/g32/studio/${name}`);
edit(`${app}/src/main/AndroidManifest.xml`, /<application\b/, '<application android:extractNativeLibs="true" android:usesCleartextTraffic="true"'); // ให้ต่อคอมในวง Wi-Fi ผ่าน http ได้
edit('android/variables.gradle', /minSdkVersion = \d+/, 'minSdkVersion = 24');
const abis = process.env.G32_X86 ? '"x86_64"' : '"arm64-v8a"';
fs.appendFileSync(`${app}/build.gradle`, `
android {
    defaultConfig {
        versionCode ${Number(process.env.GITHUB_RUN_NUMBER || 1) + 100}
        versionName "0.2"
        ndk { abiFilters ${abis} }
    }
    packagingOptions { jniLibs { useLegacyPackaging = true } }
    if (System.getenv("G32_KEYSTORE")) {
        signingConfigs {
            g32 {
                storeFile file(System.getenv("G32_KEYSTORE"))
                storePassword System.getenv("G32_KEYSTORE_PASSWORD")
                keyPassword System.getenv("G32_KEYSTORE_PASSWORD")
                keyAlias "g32"
            }
        }
        buildTypes { release { signingConfig signingConfigs.g32 } }
    }
}
dependencies {
    implementation "io.github.junkfood02.youtubedl-android:library:0.18.1"
    implementation "io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1"
}
`);
require('./icon.js');
