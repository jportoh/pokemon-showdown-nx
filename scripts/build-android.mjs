// The phone app's debug APK: Capacitor's Android project (android/) built with its Gradle wrapper,
// after `ng build -c production,mobile` and `cap sync android` (npm run build:android). Needs JAVA_HOME
// (Android Studio's jbr) and android/local.properties with the SDK's path. The APK is copied to
// dist/android/showdown-mobile.apk.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const android = join(import.meta.dirname, '..', 'android');
const windows = process.platform === 'win32';
const gradle = spawnSync(join(android, windows ? 'gradlew.bat' : 'gradlew'), ['assembleDebug'], { cwd: android, stdio: 'inherit', shell: windows });
if (gradle.status !== 0) process.exit(gradle.status ?? 1);

const out = join(import.meta.dirname, '..', 'dist', 'android');
mkdirSync(out, { recursive: true });
copyFileSync(join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'), join(out, 'showdown-mobile.apk'));
console.log(`APK: ${join(out, 'showdown-mobile.apk')}`);
