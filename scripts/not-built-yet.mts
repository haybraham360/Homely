// Stands in for commands that belong to a later phase, so they fail clearly instead of silently.
const [command, phase] = process.argv.slice(2);
console.error(`\`npm run ${command}\` is not built yet. It arrives in Phase ${phase} (see BUILD_PLAN.md).`);
process.exit(1);
