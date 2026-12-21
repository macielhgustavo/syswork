import {defineConfig} from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({...base,testDir:"tests/critical-browser",timeout:90000});
