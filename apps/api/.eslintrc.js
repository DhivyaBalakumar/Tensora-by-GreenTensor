/** @type {import('eslint').Linter.Config} */
module.exports = {
  root: true,
  extends: ["../../.eslintrc.base.js"],
  parserOptions: {
    project: "./tsconfig.json",
    tsconfigRootDir: __dirname,
  },
  env: {
    node: true,
    es2022: true,
  },
};
