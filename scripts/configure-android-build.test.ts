import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  configureAndroidBuild,
  detectBuiltInKotlin,
  generateAppBuildGradleKts,
  patchAndroidManifest,
  patchAppBuildGradle,
  patchRootBuildGradle,
  patchStringsXmlForFlavors,
} from './configure-android-build';

test('patchAppBuildGradle sets versionCode/versionName and disables minifyEnabled in release', () => {
  const sampleGradle = `android {
    defaultConfig {
        applicationId "id.sch.guruadminpro.app"
        minSdkVersion rootProject.ext.minSdkVersion
        versionCode 1
        versionName "1.0"
    }
    buildTypes {
        release {
            minifyEnabled true
            shrinkResources true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }
}`;

  const patched = patchAppBuildGradle(sampleGradle, 14, '1.0.14');
  assert.match(patched, /versionCode 14/);
  assert.match(patched, /versionName "1\.0\.14"/);
  assert.match(patched, /minifyEnabled false/);
  assert.match(patched, /shrinkResources false/);
});

test('detectBuiltInKotlin distinguishes AGP 9+ from AGP 8', () => {
  assert.equal(
    detectBuiltInKotlin(`classpath 'com.android.tools.build:gradle:9.0.1'`),
    true,
  );
  assert.equal(
    detectBuiltInKotlin(`classpath 'com.android.tools.build:gradle:8.7.2'`),
    false,
  );
  assert.equal(
    detectBuiltInKotlin('', 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.8.2-all.zip'),
    true,
  );
});

test('generateAppBuildGradleKts configures user and dev productFlavors cleanly for AGP 9 built-in Kotlin and AGP 8', () => {
  const ktsAgp9 = generateAppBuildGradleKts(12, '1.0.12', { builtInKotlin: true });
  assert.match(ktsAgp9, /id\("com\.android\.application"\)/);
  assert.doesNotMatch(ktsAgp9, /org\.jetbrains\.kotlin\.android/);
  assert.doesNotMatch(ktsAgp9, /kotlinOptions/);
  assert.doesNotMatch(ktsAgp9, /capacitor-cordova-android-plugins/);
  assert.match(ktsAgp9, /androidResources \{/);
  assert.match(ktsAgp9, /resValues = true/);
  assert.match(ktsAgp9, /flavorDimensions \+= "environment"/);
  assert.match(ktsAgp9, /create\("user"\)/);
  assert.match(ktsAgp9, /applicationId = "id\.sch\.guruadminpro\.app"/);
  assert.match(ktsAgp9, /resValue\("string", "app_name", "GURU ADMIN PRO"\)/);
  assert.match(ktsAgp9, /buildConfigField\("boolean", "IS_DEVELOPER_MODE", "false"\)/);
  assert.match(ktsAgp9, /create\("dev"\)/);
  assert.match(ktsAgp9, /applicationId = "id\.sch\.guruadminpro\.dev"/);
  assert.match(ktsAgp9, /resValue\("string", "app_name", "GURU ADMIN PRO DEV"\)/);
  assert.match(ktsAgp9, /buildConfigField\("boolean", "IS_DEVELOPER_MODE", "true"\)/);
  assert.match(ktsAgp9, /versionCode = 12/);
  assert.match(ktsAgp9, /versionName = "1\.0\.12"/);

  const ktsAgp8 = generateAppBuildGradleKts(12, '1.0.12', { builtInKotlin: false });
  assert.match(ktsAgp8, /id\("org\.jetbrains\.kotlin\.android"\)/);
  assert.match(ktsAgp8, /kotlinOptions/);
});

test('patchRootBuildGradle adds kotlin-gradle-plugin for AGP 8 and omits/strips it for AGP 9+', () => {
  const sampleAgp8 = `buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath 'com.android.tools.build:gradle:8.7.2'
    }
}`;
  const patched8 = patchRootBuildGradle(sampleAgp8);
  assert.match(patched8, /org\.jetbrains\.kotlin:kotlin-gradle-plugin:/);
  assert.equal(patchRootBuildGradle(patched8), patched8);

  const sampleAgp9 = `buildscript {
    dependencies {
        classpath 'com.android.tools.build:gradle:9.0.0'
        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:2.0.21"
    }
}`;
  const patched9 = patchRootBuildGradle(sampleAgp9);
  assert.doesNotMatch(patched9, /kotlin-gradle-plugin/);
});

test('patchStringsXmlForFlavors strips app_name and title_activity_main to avoid resValue conflicts', () => {
  const xml = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">GURU ADMIN PRO</string>
    <string name="title_activity_main">GURU ADMIN PRO</string>
    <string name="custom_url_scheme">id.sch.guruadminpro.app</string>
</resources>`;
  const patched = patchStringsXmlForFlavors(xml);
  assert.doesNotMatch(patched, /name="app_name"/);
  assert.doesNotMatch(patched, /name="title_activity_main"/);
  assert.match(patched, /name="custom_url_scheme"/);
});

test('patchAndroidManifest enforces security hardening (testOnly=false, allowBackup=false, usesCleartextTraffic=false, networkSecurityConfig, flavor label, fileprovider, permissions)', () => {
  const sampleManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:testOnly="true"
        android:allowBackup="true"
        android:usesCleartextTraffic="true"
        android:label="Hardcoded App">
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="id.sch.guruadminpro.app.fileprovider" />
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>`;

  const patched = patchAndroidManifest(sampleManifest);
  assert.doesNotMatch(patched, /android:testOnly="true"/);
  assert.doesNotMatch(patched, /android:allowBackup="true"/);
  assert.doesNotMatch(patched, /android:usesCleartextTraffic="true"/);
  assert.match(patched, /android:testOnly="false"/);
  assert.match(patched, /android:allowBackup="false"/);
  assert.match(patched, /android:usesCleartextTraffic="false"/);
  assert.match(patched, /android:networkSecurityConfig="@xml\/network_security_config"/);
  assert.match(patched, /android:label="@string\/app_name"/);
  assert.match(patched, /android:authorities="\$\{applicationId\}\.fileprovider"/);
  assert.match(patched, /android\.permission\.INTERNET/);
  assert.match(patched, /android\.permission\.ACCESS_NETWORK_STATE/);
});

test('configureAndroidBuild writes AGP 9 compatible app/build.gradle.kts, Kotlin MainActivity + AppFlavorPlugin, and strips MainActivity.java', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'android-cfg-'));
  try {
    const appDir = path.join(tmpDir, 'app');
    const mainDir = path.join(appDir, 'src', 'main');
    const valuesDir = path.join(mainDir, 'res', 'values');
    const javaDir = path.join(mainDir, 'java', 'id', 'sch', 'guruadminpro', 'app');
    fs.mkdirSync(valuesDir, { recursive: true });
    fs.mkdirSync(javaDir, { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, 'build.gradle'),
      `buildscript {\n  dependencies {\n    classpath 'com.android.tools.build:gradle:9.0.1'\n  }\n}\n`,
    );
    fs.writeFileSync(
      path.join(appDir, 'build.gradle'),
      `defaultConfig {\n  versionCode 1\n  versionName "1.0"\n}\n`,
    );
    fs.writeFileSync(
      path.join(valuesDir, 'strings.xml'),
      `<resources>\n  <string name="app_name">GURU ADMIN PRO</string>\n  <string name="custom_url_scheme">id.sch.guruadminpro.app</string>\n</resources>\n`,
    );
    fs.writeFileSync(
      path.join(javaDir, 'MainActivity.java'),
      `package id.sch.guruadminpro.app;\npublic class MainActivity {}\n`,
    );
    fs.writeFileSync(
      path.join(mainDir, 'AndroidManifest.xml'),
      `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <application android:label="App"></application>\n</manifest>\n`,
    );

    const res = configureAndroidBuild({
      androidDir: tmpDir,
      versionCode: 5,
      versionName: '1.0.5',
      adiRegistrationProperties: 'token=TEST-ADI-VERIFY-123',
    });

    assert.equal(res.rootBuildGradleUpdated, false);
    assert.equal(res.appBuildGradleUpdated, true);
    assert.equal(res.appBuildGradleKtsWritten, true);
    assert.equal(res.stringsXmlUpdated, true);
    assert.equal(res.kotlinSourcesWritten, true);
    assert.equal(res.manifestUpdated, true);
    assert.equal(res.adiRegistrationWritten, true);
    assert.equal(res.versionCode, 5);
    assert.equal(res.versionName, '1.0.5');

    assert.equal(fs.existsSync(path.join(appDir, 'build.gradle')), false);
    assert.equal(fs.existsSync(path.join(appDir, 'build.gradle.kts')), true);
    assert.equal(fs.existsSync(path.join(javaDir, 'MainActivity.java')), false);
    assert.equal(fs.existsSync(path.join(javaDir, 'MainActivity.kt')), false);
    assert.equal(fs.existsSync(path.join(javaDir, 'AppFlavorPlugin.kt')), true);

    const userMainKtPath = path.join(appDir, 'src', 'user', 'java', 'id', 'sch', 'guruadminpro', 'app', 'MainActivity.kt');
    const devMainKtPath = path.join(appDir, 'src', 'dev', 'java', 'id', 'sch', 'guruadminpro', 'app', 'MainActivity.kt');
    assert.equal(fs.existsSync(userMainKtPath), true);
    assert.equal(fs.existsSync(devMainKtPath), true);

    const appKts = fs.readFileSync(path.join(appDir, 'build.gradle.kts'), 'utf8');
    assert.doesNotMatch(appKts, /org\.jetbrains\.kotlin\.android/);
    assert.match(appKts, /isDebuggable = false/);

    const userMainKt = fs.readFileSync(userMainKtPath, 'utf8');
    assert.doesNotMatch(userMainKt, /setWebContentsDebuggingEnabled/);
    assert.match(userMainKt, /registerPlugin\(AppFlavorPlugin::class\.java\)/);

    const devMainKt = fs.readFileSync(devMainKtPath, 'utf8');
    assert.match(devMainKt, /WebView\.setWebContentsDebuggingEnabled\(true\)/);

    const netSecPath = path.join(mainDir, 'res', 'xml', 'network_security_config.xml');
    assert.equal(fs.existsSync(netSecPath), true);
    assert.match(fs.readFileSync(netSecPath, 'utf8'), /cleartextTrafficPermitted="false"/);

    assert.equal(
      fs.readFileSync(path.join(mainDir, 'assets', 'adi-registration.properties'), 'utf8'),
      'token=TEST-ADI-VERIFY-123\n',
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
