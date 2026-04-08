# APK Build Fix TODO

## Steps:
- [x] Create android/gradle.properties with newArchEnabled=true
- [x] Update .github/workflows/build.yml to use cloud EAS build (optimized with expo-github-action, caching)
- [ ] User configures EXPO_TOKEN in GitHub repo secrets
- [ ] Test: Trigger GH workflow on master push or run `npm run eas:build:apk` locally
- [ ] Verify APK build succeeds and artifact uploads

## Next:
User: Add EXPO_TOKEN secret to GitHub repo → push to master → check Actions tab for APK download.
