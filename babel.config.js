module.exports = {
  overrides: [
    {
      exclude: /\/node_modules\//,
      presets: [
        // The builder-bob preset keeps ES modules, which Jest cannot load.
        process.env.NODE_ENV === 'test'
          ? 'module:@react-native/babel-preset'
          : 'module:react-native-builder-bob/babel-preset',
      ],
    },
    {
      include: /\/node_modules\//,
      presets: ['module:@react-native/babel-preset'],
    },
  ],
};
