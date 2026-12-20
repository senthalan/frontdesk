// public/data/config.json — the parsed, defaults-filled config, published by
// the sync so the page knows which subjects, views and groups exist before it
// loads any subject's data (and never needs zod).

import type { DeskConfig } from "./config";

export const CONFIG_FILE_VERSION = 1;

export type PublishedConfig = {
  version: typeof CONFIG_FILE_VERSION;
  generatedAt: string;
  // "owner/name" of the repo hosting this desk (from GITHUB_REPOSITORY in CI),
  // used for "edit the config" links and group requests.
  host: string | null;
  config: DeskConfig;
};
