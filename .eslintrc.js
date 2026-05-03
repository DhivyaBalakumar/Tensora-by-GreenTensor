/** @type {import('eslint').Linter.Config} */
module.exports = {
  root: true,
  extends: ["./.eslintrc.base.js"],
  ignorePatterns: [
    "node_modules/",
    "dist/",
    "build/",
    "coverage/",
    "*.js",
    "*.cjs",
    "*.mjs",
  ],
};
