# Android OTA releases

Each Play build has an `android-<versionCode>.json` file. Its version code is
the one Google Play installed. Its game version can later change through OTA.
The runtime, save format and native fingerprint determine compatibility.
The server protocol travels with the game.

## Store builds

1. Commit native changes, then build and sync the game into the Android project.
2. Run `bundleRelease` as usual. The Gradle task verifies the signed AAB, checks
   the upload certificate against `mobile/ota/android-support.json`, and records
   its actual build code, game version and OTA compatibility. It uses Node,
   unzip and the JDK. A failed verification fails the task.
3. Include the generated baseline with the store release. Add each distributed
   build to `requiredBuilds` in the same support file. The newest recorded build
   is always checked. Retire a required build only after its replacement is
   available on Play and you have reviewed active players on the old build.
   Keep the old baseline on disk to mark compatibility boundaries.

To recover a missing record, use the archived signed AAB from that release.
Run from the repository root with the matching native sources and dependency
lockfile. The recorded Android fingerprint must match the checkout. Older AABs
must match the original combined fingerprint before gaining an Android hash.

```sh
npm --prefix mobile run ota -- baseline --platform android --aab /absolute/path/to/app-release.aab
```

Never widen the range by hand. iOS still uses the explicit baseline command
with `--platform ios --build N`. Shared plugin dependency changes affect both
platforms. Platform-specific sources and Capacitor settings are hashed separately.

## Monitoring

Run `npm --prefix mobile run ota:check` to test the live website, signed feed,
required build range, download, checksum and ZIP signature against this checkout.
The deploy workflow checks the exact published ID. The independent Android OTA
health workflow runs every 15 minutes. It checks reachability every run and
rechecks the full ZIP after publication, when the artifact changes and at least
daily. Cache eviction causes a fresh verification and may repeat an alert.

Failures appear in GitHub Actions even when the website deploys successfully.
To receive incident and recovery messages in a private Discord channel, set the
repository Actions secret `OTA_DISCORD_WEBHOOK` to that channel's webhook URL.
The workflow sends only the deployment error and run link. Never commit a webhook.

In Developer → Analytics, Android players are grouped by the last report per
account over 24 hours, using existing private connection diagnostics. Restart
means downloaded and waiting. Unknown includes older apps without structured
reports. Phones that never connect cannot report. The dashboard flags three
failed players or two rollbacks on one bundle and more than 10% behind among
players reporting the same target across at least two launches. These counts
stay in the game. No database credentials are needed in Actions.

## Developer rollout

Use the existing `package`, `upload` and `stage` commands for a developer trial.
Android staging preserves the verified live production announcement in
`public/ota/production-android.json` alongside the developer announcement.
Commit both together so automatic publishing stays paused while testing.
Switch a developer phone to the developer channel, test startup, login, combat,
saves and rollback, then use `promote --platform android --id ID --tested-on-device`.
Promotion checks the hosted bytes again. Remove the production pin when resuming
automatic publishing. An intentional signed rollback also pins the feed.
