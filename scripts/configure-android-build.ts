import fs from 'node:fs';
import path from 'node:path';

export type AndroidFlavorTarget = 'both' | 'user' | 'dev';

export interface ConfigureAndroidBuildOptions {
  androidDir: string;
  versionCode?: number;
  versionName?: string;
  adiRegistrationProperties?: string;
  flavor?: AndroidFlavorTarget;
}

export interface ConfigureAndroidBuildResult {
  appBuildGradleUpdated: boolean;
  appBuildGradleKtsWritten: boolean;
  rootBuildGradleUpdated: boolean;
  stringsXmlUpdated: boolean;
  kotlinSourcesWritten: boolean;
  manifestUpdated: boolean;
  adiRegistrationWritten: boolean;
  versionCode: number;
  versionName: string;
}

const KOTLIN_PLUGIN_VERSION = '2.0.21';
const APP_NAMESPACE = 'id.sch.guruadminpro.app';
const DEV_APPLICATION_ID = 'id.sch.guruadminpro.dev';

export interface AppBuildGradleKtsOptions {
  builtInKotlin?: boolean;
}

export function detectBuiltInKotlin(
  rootBuildGradleContent: string,
  gradleWrapperPropertiesContent = '',
): boolean {
  const agpMatch = rootBuildGradleContent.match(
    /com\.android\.tools\.build:gradle:(\d+)\./,
  );
  if (agpMatch && agpMatch[1]) {
    return Number(agpMatch[1]) >= 9;
  }

  const gradleMatch = gradleWrapperPropertiesContent.match(/gradle-(\d+)\./);
  if (gradleMatch && gradleMatch[1]) {
    return Number(gradleMatch[1]) >= 9;
  }

  // Capacitor 9+ (@capacitor/android ^9.2.0) ships AGP 9 + Gradle 9 with built-in Kotlin enabled by default.
  return true;
}

export function generateAppBuildGradleKts(
  versionCode: number,
  versionName: string,
  options: AppBuildGradleKtsOptions = {},
): string {
  const builtInKotlin = options.builtInKotlin ?? true;
  const pluginsBlock = builtInKotlin
    ? `plugins {
    id("com.android.application")
}`
    : `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}`;
  const kotlinOptionsBlock = builtInKotlin
    ? ''
    : `
    kotlinOptions {
        jvmTarget = "21"
    }`;

  return `${pluginsBlock}

fun extraInt(name: String, default: Int): Int =
    (rootProject.extensions.extraProperties.takeIf { it.has(name) }?.get(name) as? Number)?.toInt() ?: default

fun extraStr(name: String, default: String): String =
    rootProject.extensions.extraProperties.takeIf { it.has(name) }?.get(name)?.toString() ?: default

android {
    namespace = "${APP_NAMESPACE}"
    compileSdk = extraInt("compileSdkVersion", 37)

    defaultConfig {
        applicationId = "${APP_NAMESPACE}"
        minSdk = extraInt("minSdkVersion", 26)
        targetSdk = extraInt("targetSdkVersion", 37)
        versionCode = ${versionCode}
        versionName = "${versionName}"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    androidResources {
        // Files and dirs to omit from the packaged assets dir, modified to accommodate modern web apps.
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
    }

    buildFeatures {
        buildConfig = true
        resValues = true
    }

    flavorDimensions += "environment"

    productFlavors {
        create("user") {
            dimension = "environment"
            applicationId = "${APP_NAMESPACE}"
            resValue("string", "app_name", "GURU ADMIN PRO")
            resValue("string", "title_activity_main", "GURU ADMIN PRO")
            buildConfigField("String", "APP_FLAVOR", "\\"user\\"")
            buildConfigField("boolean", "IS_DEVELOPER_MODE", "false")
        }
        create("dev") {
            dimension = "environment"
            applicationId = "${DEV_APPLICATION_ID}"
            resValue("string", "app_name", "GURU ADMIN PRO DEV")
            resValue("string", "title_activity_main", "GURU ADMIN PRO DEV")
            buildConfigField("String", "APP_FLAVOR", "\\"dev\\"")
            buildConfigField("boolean", "IS_DEVELOPER_MODE", "true")
        }
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
                ?: project.findProperty("ANDROID_KEYSTORE_PATH")?.toString()
            val ksPass = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                ?: project.findProperty("ANDROID_KEYSTORE_PASSWORD")?.toString()
            val ksAlias = System.getenv("ANDROID_KEY_ALIAS")
                ?: project.findProperty("ANDROID_KEY_ALIAS")?.toString()
            val keyPass = System.getenv("ANDROID_KEY_PASSWORD")
                ?: project.findProperty("ANDROID_KEY_PASSWORD")?.toString()
                ?: ksPass

            if (!ksPath.isNullOrBlank() && !ksPass.isNullOrBlank() && !ksAlias.isNullOrBlank()) {
                storeFile = file(ksPath)
                storePassword = ksPass
                keyAlias = ksAlias
                keyPassword = keyPass
            }
        }
    }

    buildTypes {
        getByName("debug") {
            isDebuggable = true
        }
        getByName("release") {
            isDebuggable = false
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            val releaseSigning = signingConfigs.getByName("release")
            if (releaseSigning.storeFile != null) {
                signingConfig = releaseSigning
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }${kotlinOptionsBlock}
}

dependencies {
    implementation(fileTree(mapOf("dir" to "libs", "include" to listOf("*.jar"))))
    implementation("androidx.appcompat:appcompat:\${extraStr("androidxAppCompatVersion", "1.8.0")}")
    implementation("androidx.coordinatorlayout:coordinatorlayout:\${extraStr("androidxCoordinatorLayoutVersion", "1.3.0")}")
    implementation("androidx.core:core-splashscreen:\${extraStr("coreSplashScreenVersion", "1.2.0")}")
    implementation(project(":capacitor-android"))
    testImplementation("junit:junit:\${extraStr("junitVersion", "4.13.2")}")
    androidTestImplementation("androidx.test.ext:junit:\${extraStr("androidxJunitVersion", "1.3.0")}")
    androidTestImplementation("androidx.test.espresso:espresso-core:\${extraStr("androidxEspressoCoreVersion", "3.7.0")}")
}

apply(from = "capacitor.build.gradle")

try {
    val servicesJSON = file("google-services.json")
    if (servicesJSON.exists() && servicesJSON.readText().isNotEmpty()) {
        apply(plugin = "com.google.gms.google-services")
    }
} catch (_: Exception) {
    logger.info("google-services.json not found, google-services plugin not applied. Push Notifications won't work")
}
`;
}

export function generateMainActivityKt(isDeveloperMode = false): string {
  if (isDeveloperMode) {
    return `package ${APP_NAMESPACE}

import android.os.Bundle
import android.webkit.WebView
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AppFlavorPlugin::class.java)
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(true)
    }
}
`;
  }

  return `package ${APP_NAMESPACE}

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AppFlavorPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
`;
}

export const NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

export function generateAppFlavorPluginKt(): string {
  return `package ${APP_NAMESPACE}

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "AppFlavor")
class AppFlavorPlugin : Plugin() {
    @PluginMethod
    fun getVariantInfo(call: PluginCall) {
        val ret = JSObject()
        ret.put("flavor", BuildConfig.APP_FLAVOR)
        ret.put("applicationId", BuildConfig.APPLICATION_ID)
        ret.put("appName", context.getString(R.string.app_name))
        ret.put("versionName", BuildConfig.VERSION_NAME)
        ret.put("versionCode", BuildConfig.VERSION_CODE)
        ret.put("isDeveloperMode", BuildConfig.IS_DEVELOPER_MODE)
        call.resolve(ret)
    }
}
`;
}

export function patchAppBuildGradle(
  content: string,
  versionCode: number,
  versionName: string,
): string {
  let updated = content;

  if (/versionCode\s+\d+/.test(updated)) {
    updated = updated.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  }
  if (/versionName\s+"[^"]*"/.test(updated)) {
    updated = updated.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
  }

  updated = updated.replace(
    /(release\s*\{[\s\S]*?)minifyEnabled\s+true/,
    '$1minifyEnabled false',
  );
  updated = updated.replace(
    /(release\s*\{[\s\S]*?)shrinkResources\s+true/,
    '$1shrinkResources false',
  );

  return updated;
}

export function patchRootBuildGradle(
  content: string,
  options: { builtInKotlin?: boolean } = {},
): string {
  const builtInKotlin = options.builtInKotlin ?? detectBuiltInKotlin(content);
  if (builtInKotlin) {
    // AGP 9+ provides built-in Kotlin; strip any stale kotlin-gradle-plugin classpath to avoid extension conflicts.
    return content
      .replace(/^\s*classpath\s+["']org\.jetbrains\.kotlin:kotlin-gradle-plugin:[^"']+["']\s*\r?\n/gm, '')
      .replace(/^\s*id\s+["']org\.jetbrains\.kotlin\.android["'][^\r\n]*\r?\n/gm, '');
  }

  if (/kotlin-gradle-plugin|org\.jetbrains\.kotlin\.android/.test(content)) {
    return content;
  }

  if (/buildscript\s*\{[\s\S]*?dependencies\s*\{/.test(content)) {
    return content.replace(
      /(buildscript\s*\{[\s\S]*?dependencies\s*\{)/,
      `$1\n        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN_PLUGIN_VERSION}"`,
    );
  }

  if (/plugins\s*\{/.test(content)) {
    return content.replace(
      /(plugins\s*\{)/,
      `$1\n    id 'org.jetbrains.kotlin.android' version '${KOTLIN_PLUGIN_VERSION}' apply false`,
    );
  }

  return content;
}

export function patchStringsXmlForFlavors(content: string): string {
  // Prevent duplicate resource errors when resValue("string", "app_name", ...)
  // and resValue("string", "title_activity_main", ...) are defined per productFlavor.
  return content
    .replace(/\s*<string\s+name="app_name"[^>]*>[\s\S]*?<\/string>/g, '')
    .replace(/\s*<string\s+name="title_activity_main"[^>]*>[\s\S]*?<\/string>/g, '');
}

export function patchAndroidManifest(content: string): string {
  let updated = content;

  // Never allow android:testOnly="true", backup exposure, or cleartext HTTP traffic in release APKs
  updated = updated.replace(/\s+android:testOnly\s*=\s*"(?:true|false)"/g, '');
  updated = updated.replace(/\s+android:allowBackup\s*=\s*"(?:true|false)"/g, '');
  updated = updated.replace(/\s+android:usesCleartextTraffic\s*=\s*"(?:true|false)"/g, '');
  updated = updated.replace(/\s+android:networkSecurityConfig\s*=\s*"[^"]*"/g, '');
  updated = updated.replace(
    /<application\b/,
    '<application\n        android:testOnly="false"\n        android:allowBackup="false"\n        android:usesCleartextTraffic="false"\n        android:networkSecurityConfig="@xml/network_security_config"',
  );

  // Ensure app label uses flavor-provided @string/app_name
  if (/<application\b[^>]*android:label="[^"]*"/.test(updated)) {
    updated = updated.replace(
      /(<application\b[^>]*?)android:label="[^"]*"/,
      '$1android:label="@string/app_name"',
    );
  }

  // Ensure FileProvider authorities isolate User vs Dev APKs on the same device
  updated = updated.replace(
    /android:authorities="[^"]*\.fileprovider"/g,
    'android:authorities="${applicationId}.fileprovider"',
  );

  // Ensure standard network permissions exist
  if (!/android\.permission\.INTERNET/.test(updated)) {
    updated = updated.replace(
      /<\/manifest>/,
      '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>',
    );
  }
  if (!/android\.permission\.ACCESS_NETWORK_STATE/.test(updated)) {
    updated = updated.replace(
      /<\/manifest>/,
      '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n</manifest>',
    );
  }

  return updated;
}

export function resolveAdiRegistrationContent(
  explicitContent?: string,
  cwd: string = process.cwd(),
): string | null {
  if (explicitContent && explicitContent.trim()) {
    return `${explicitContent.trim()}\n`;
  }
  const envContent = process.env['ADI_REGISTRATION_PROPERTIES'];
  if (envContent && envContent.trim()) {
    return `${envContent.trim()}\n`;
  }
  const candidatePaths = [
    path.join(cwd, 'adi-registration.properties'),
    path.join(cwd, 'android-signing', 'adi-registration.properties'),
  ];
  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      const fileContent = fs.readFileSync(candidate, 'utf8').trim();
      if (fileContent) {
        return `${fileContent}\n`;
      }
    }
  }
  return null;
}

export function configureAndroidBuild(
  options: ConfigureAndroidBuildOptions,
): ConfigureAndroidBuildResult {
  const versionCode =
    Number.isFinite(options.versionCode) && (options.versionCode ?? 0) >= 1
      ? Math.floor(options.versionCode!)
      : 1;
  const versionName = (options.versionName || `1.0.${versionCode}`).trim();

  const rootBuildGradlePath = path.join(options.androidDir, 'build.gradle');
  const gradleWrapperPath = path.join(
    options.androidDir,
    'gradle',
    'wrapper',
    'gradle-wrapper.properties',
  );
  const appBuildGradlePath = path.join(options.androidDir, 'app', 'build.gradle');
  const appBuildGradleKtsPath = path.join(options.androidDir, 'app', 'build.gradle.kts');
  const mainDir = path.join(options.androidDir, 'app', 'src', 'main');
  const manifestPath = path.join(mainDir, 'AndroidManifest.xml');
  const stringsXmlPath = path.join(mainDir, 'res', 'values', 'strings.xml');
  const javaPackageDir = path.join(mainDir, 'java', 'id', 'sch', 'guruadminpro', 'app');
  const assetsDir = path.join(mainDir, 'assets');

  const rawRoot = fs.existsSync(rootBuildGradlePath)
    ? fs.readFileSync(rootBuildGradlePath, 'utf8')
    : '';
  const rawWrapper = fs.existsSync(gradleWrapperPath)
    ? fs.readFileSync(gradleWrapperPath, 'utf8')
    : '';
  const builtInKotlin = detectBuiltInKotlin(rawRoot, rawWrapper);

  let rootBuildGradleUpdated = false;
  if (rawRoot) {
    const nextRoot = patchRootBuildGradle(rawRoot, { builtInKotlin });
    if (nextRoot !== rawRoot) {
      fs.writeFileSync(rootBuildGradlePath, nextRoot, 'utf8');
      rootBuildGradleUpdated = true;
    }
  }

  let appBuildGradleUpdated = false;
  let appBuildGradleKtsWritten = false;
  const appDir = path.join(options.androidDir, 'app');
  if (fs.existsSync(appDir)) {
    const ktsContent = generateAppBuildGradleKts(versionCode, versionName, {
      builtInKotlin,
    });
    const prevKts = fs.existsSync(appBuildGradleKtsPath)
      ? fs.readFileSync(appBuildGradleKtsPath, 'utf8')
      : '';
    if (ktsContent !== prevKts) {
      fs.writeFileSync(appBuildGradleKtsPath, ktsContent, 'utf8');
      appBuildGradleKtsWritten = true;
    }
    if (fs.existsSync(appBuildGradlePath)) {
      fs.unlinkSync(appBuildGradlePath);
      appBuildGradleUpdated = true;
    }
  }

  let stringsXmlUpdated = false;
  if (fs.existsSync(stringsXmlPath)) {
    const rawStrings = fs.readFileSync(stringsXmlPath, 'utf8');
    const nextStrings = patchStringsXmlForFlavors(rawStrings);
    if (nextStrings !== rawStrings) {
      fs.writeFileSync(stringsXmlPath, nextStrings, 'utf8');
      stringsXmlUpdated = true;
    }
  }

  let kotlinSourcesWritten = false;
  if (fs.existsSync(mainDir)) {
    fs.mkdirSync(javaPackageDir, { recursive: true });
    const legacyMainJava = path.join(javaPackageDir, 'MainActivity.java');
    const legacyMainKt = path.join(javaPackageDir, 'MainActivity.kt');
    if (fs.existsSync(legacyMainJava)) {
      fs.unlinkSync(legacyMainJava);
    }
    if (fs.existsSync(legacyMainKt)) {
      fs.unlinkSync(legacyMainKt);
    }

    const flavorPluginKtPath = path.join(javaPackageDir, 'AppFlavorPlugin.kt');
    fs.writeFileSync(flavorPluginKtPath, generateAppFlavorPluginKt(), 'utf8');

    const userJavaDir = path.join(appDir, 'src', 'user', 'java', 'id', 'sch', 'guruadminpro', 'app');
    const devJavaDir = path.join(appDir, 'src', 'dev', 'java', 'id', 'sch', 'guruadminpro', 'app');
    fs.mkdirSync(userJavaDir, { recursive: true });
    fs.mkdirSync(devJavaDir, { recursive: true });
    fs.writeFileSync(path.join(userJavaDir, 'MainActivity.kt'), generateMainActivityKt(false), 'utf8');
    fs.writeFileSync(path.join(devJavaDir, 'MainActivity.kt'), generateMainActivityKt(true), 'utf8');

    const xmlResDir = path.join(mainDir, 'res', 'xml');
    fs.mkdirSync(xmlResDir, { recursive: true });
    fs.writeFileSync(
      path.join(xmlResDir, 'network_security_config.xml'),
      NETWORK_SECURITY_CONFIG_XML,
      'utf8',
    );
    kotlinSourcesWritten = true;
  }

  let manifestUpdated = false;
  if (fs.existsSync(manifestPath)) {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const next = patchAndroidManifest(raw);
    if (next !== raw) {
      fs.writeFileSync(manifestPath, next, 'utf8');
      manifestUpdated = true;
    }
  }

  let adiRegistrationWritten = false;
  const adiContent = resolveAdiRegistrationContent(options.adiRegistrationProperties);
  if (adiContent) {
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'adi-registration.properties'), adiContent, 'utf8');
    adiRegistrationWritten = true;
  }

  return {
    appBuildGradleUpdated,
    appBuildGradleKtsWritten,
    rootBuildGradleUpdated,
    stringsXmlUpdated,
    kotlinSourcesWritten,
    manifestUpdated,
    adiRegistrationWritten,
    versionCode,
    versionName,
  };
}

function runCli() {
  const androidDir = path.resolve(process.cwd(), process.argv[2] || 'android');
  if (!fs.existsSync(androidDir)) {
    console.log(
      `Direktori Android belum tersedia (${androidDir}). Lewati konfigurasi APK.`,
    );
    return;
  }

  const runNumber = Number(process.env['GITHUB_RUN_NUMBER'] || '1');
  const versionCode = Number.isFinite(runNumber) && runNumber >= 1 ? Math.floor(runNumber) : 1;
  const versionName = `1.0.${versionCode}`;

  const result = configureAndroidBuild({
    androidDir,
    versionCode,
    versionName,
  });

  console.log(
    `Konfigurasi Gradle Kotlin DSL & varian Android selesai (v${result.versionName} / code ${result.versionCode}, kts=${result.appBuildGradleKtsWritten}, kotlin=${result.kotlinSourcesWritten}, manifest=${result.manifestUpdated}, adi=${result.adiRegistrationWritten}).`,
  );
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]).endsWith('configure-android-build.ts');

if (isMainModule) {
  runCli();
}
