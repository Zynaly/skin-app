const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// the on-device model (ExecuTorch .pte) ships as a bundled asset
config.resolver.assetExts.push('pte', 'kbj'); // model program + bundled medical library

module.exports = config;
