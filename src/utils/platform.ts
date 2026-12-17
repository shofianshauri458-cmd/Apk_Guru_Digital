export type ClientPlatform = 'windows' | 'mac' | 'android' | 'ios' | 'linux';

export function detectClientPlatform(userAgent: string): ClientPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/win/.test(ua)) return 'windows';
  if (/mac/.test(ua)) return 'mac';
  return 'linux';
}

export function isRunningStandalone(
  matchMediaStandalone: boolean,
  navigatorStandalone?: boolean
): boolean {
  return Boolean(matchMediaStandalone || navigatorStandalone === true);
}

export interface LiteModeCheckInput {
  userAgent: string;
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
}

export function shouldUseLiteAndroidMode(input: LiteModeCheckInput): boolean {
  const ua = (input.userAgent || '').toLowerCase();
  const isAndroid = ua.includes('android');
  if (!isAndroid) return false;

  // Android 5/6/7/8/9 WebView devices benefit strongly from reduced blur & simplified shadows
  const legacyAndroidMatch = ua.match(/android\s+(\d+)/);
  if (legacyAndroidMatch && Number(legacyAndroidMatch[1]) <= 9) {
    return true;
  }

  if (input.saveData === true) {
    return true;
  }

  if (typeof input.deviceMemory === 'number' && input.deviceMemory > 0 && input.deviceMemory <= 3) {
    return true;
  }

  if (
    typeof input.hardwareConcurrency === 'number' &&
    input.hardwareConcurrency > 0 &&
    input.hardwareConcurrency <= 4
  ) {
    return true;
  }

  return false;
}

export interface NativeBuildTarget {
  id: 'apk';
  platformLabel: string;
  packageFormat: string;
  runtimeLabel: string;
  configPath: string;
  commands: string[];
  outputHint: string;
}

export const NATIVE_BUILD_TARGETS: NativeBuildTarget[] = [
  {
    id: 'apk',
    platformLabel: 'HP / Tablet Android (8.0+ Universal)',
    packageFormat: '.APK Release',
    runtimeLabel: 'Capacitor Android WebView (Universal Signed Release)',
    configPath: 'capacitor.config.json',
    commands: [
      'npm install && npm run build:user && npm run build:dev',
      'npm install --no-save @capacitor/core @capacitor/cli@^9.2.0 @capacitor/android@^9.2.0',
      'npx cap add android && npx cap sync android',
      'npm run icons:android && npm run android:configure',
      'cd android && ./gradlew assembleUserRelease assembleDevRelease',
    ],
    outputHint: 'release-apk/GURU-ADMIN-PRO.apk & GURU-ADMIN-PRO-DEV.apk (via GitHub Release / Artifacts)',
  },
];
