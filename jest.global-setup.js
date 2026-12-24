// Run every unit test with the phone in a time zone far from Lagos, so any
// code that leans on the device's time zone for stay dates fails loudly.
module.exports = () => {
  process.env.TZ = process.env.TEST_TZ ?? 'Pacific/Kiritimati';
};
