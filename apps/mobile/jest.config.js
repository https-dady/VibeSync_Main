module.exports = {
  preset: 'react-native',
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|@react-native-documents|react-native-webview|react-native-video|react-native-svg|react-native-gesture-handler|react-native-screens|react-native-safe-area-context|react-native-keychain|react-native-qrcode-svg)/)',
  ],
};
