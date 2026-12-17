// RN no longer uses the method ID cache. Drop the obsolete argument in
// react-native-svg 15.16's pre-generated Android bridge until it is regenerated upstream.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const resolve = createRequire(import.meta.url).resolve;
const root = dirname(resolve("react-native-svg/package.json"));
const file = join(root, "android/src/main/jni/rnsvg.cpp");
const source = readFileSync(file, "utf8");
if (source.includes("cachedMethodId")) {
  const result = source
    .replaceAll("  static jmethodID cachedMethodId = nullptr;\n", "")
    .replaceAll("args, count, cachedMethodId);", "args, count);");
  if (
    result.includes("cachedMethodId") ||
    result.split("invokeJavaMethod(").length !== 11
  )
    throw Error("Revisar a compatibilidade do JNI de react-native-svg.");
  writeFileSync(file, result);
}
