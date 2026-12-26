beforeAll(() => expect(require('react-native').Platform.OS).toBe('ios'));
require('./shared/manual-wallet');
