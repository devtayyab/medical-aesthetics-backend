const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, async (config) => {
    const androidManifest = config.modResults.manifest;
    const mainApplication = androidManifest.application[0];
    // The app only loads the https site: unencrypted http stays off.
    mainApplication.$['android:usesCleartextTraffic'] = 'false';
    return config;
  });
};
