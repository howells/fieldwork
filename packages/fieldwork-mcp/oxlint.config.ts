import core from "@howells/lint/oxlint/core";
import owners from "@howells/lint/oxlint/owners";

export default {
  env: core.env,
  extends: [core, owners],
};
