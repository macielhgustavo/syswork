import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
const require=createRequire(import.meta.url);
test("Expo/xcode simple-plist remains compatible with patched plist 5.x",()=>{
  const wrapper=require("simple-plist"),plist=require("plist");
  const example={CFBundleIdentifier:"com.example.synthetic",CFBundleVersion:"1",UIBackgroundModes:["fetch"],enabled:true,count:3};
  assert.deepEqual(wrapper.parse(wrapper.stringify(example)),example);
  assert.deepEqual(plist.parse(plist.build(example)),example);
  assert.equal(require("xcode").project("test.pbxproj").filepath,resolve("test.pbxproj"));
});
