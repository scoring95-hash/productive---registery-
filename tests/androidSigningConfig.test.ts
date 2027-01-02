import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const buildGradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');

test('Android version env fallback cannot trigger Groovy Value is null evaluation failure', () => {
  assert.match(
    buildGradle,
    /versionCode = Integer\.parseInt\(System\.getenv\("ANDROID_VERSION_CODE"\) \?: "1"\)/,
  );
  assert.match(buildGradle, /versionName = System\.getenv\("ANDROID_VERSION_NAME"\) \?: "1\.0"/);
  assert.doesNotMatch(buildGradle, /versionCode \(System\.getenv\("ANDROID_VERSION_CODE"\)/);
});

test('Android debug evaluation does not require release signing secrets', () => {
  assert.match(buildGradle, /def signingValue = \{ String envName, String propertyName ->/);
  assert.match(buildGradle, /envValue\?\.trim\(\)/);
  assert.match(buildGradle, /propertyValue\?\.trim\(\) \? propertyValue : null/);
  assert.match(buildGradle, /\]\.every \{ it != null \}/);
  assert.doesNotMatch(
    buildGradle,
    /def hasReleaseSigning = releaseStoreFile && releaseStorePassword && releaseKeyAlias && releaseKeyPassword/,
  );
});

test('release signing is created and assigned only when complete', () => {
  assert.match(
    buildGradle,
    /signingConfigs \{\s*if \(hasReleaseSigning\) \{\s*create\("release"\) \{/,
  );
  assert.match(buildGradle, /storeFile = file\(releaseStoreFile\)/);
  assert.match(
    buildGradle,
    /buildTypes \{[\s\S]*?release \{[\s\S]*?if \(hasReleaseSigning\) \{\s*signingConfig = signingConfigs\.getByName\("release"\)/,
  );
});
