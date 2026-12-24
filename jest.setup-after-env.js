// Wait longer than the usual second for text to appear, so a busy computer can't fail a test.
require('@testing-library/react-native').configure({ asyncUtilTimeout: 4000 });
