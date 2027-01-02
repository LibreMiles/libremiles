module.exports = {
  projects: [
    {
      displayName: 'mobile',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/tests/component/**/*.test.cjs'],
    },
    {
      displayName: 'android',
      preset: 'jest-expo/android',
      testMatch: ['<rootDir>/tests/component/android/**/*.test.js'],
    },
  ],
};
