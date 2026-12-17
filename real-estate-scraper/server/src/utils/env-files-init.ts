// Side-effect import: load .env, then write the files passed as env values
// (see env-files.ts). Import it first, before modules that read those files.
import "dotenv/config";
import { writeEnvFiles } from "./env-files";

writeEnvFiles();
