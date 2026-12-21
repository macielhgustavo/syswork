import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve,join} from "node:path";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
const require=createRequire(import.meta.url);
test("Expo/xcode simple-plist uses the audited Expo XML implementation, not the vulnerable plist package",()=>{
  const wrapper=require("simple-plist");
  // Resolve from the actual consumer: npm can install the alias nested.
  const consumer=createRequire(require.resolve("simple-plist"));
  const metadata=consumer("plist/package.json");
  assert.equal(metadata.name,"@expo/plist");
  assert.equal(metadata.version,"0.10.2");
  const example={CFBundleIdentifier:"com.example.synthetic",CFBundleVersion:"1",UIBackgroundModes:["fetch"],enabled:true,count:3,_XCCurrentVersionName:"Synthetic.xcdatamodel"};
  const parsed=wrapper.parse(wrapper.stringify(example));
  // The Expo fork uses null-prototype dictionaries; preserve that hardening.
  assert.equal(Object.getPrototypeOf(parsed),null);
  assert.deepEqual({...parsed},example);
  const dir=mkdtempSync(join(tmpdir(),"sw-plist-"));
  try{
    const file=join(dir,".xccurrentversion");
    wrapper.writeFileSync(file,example);
    assert.equal(wrapper.readFileSync(file)._XCCurrentVersionName,example._XCCurrentVersionName);
    assert.equal(require("xcode").project("test.pbxproj").filepath,resolve("test.pbxproj"));
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test("Prisma resolves patched mysql2 without changing its PostgreSQL generation tooling",()=>{
  const consumer=createRequire(require.resolve("prisma/package.json"));
  assert.equal(consumer("mysql2/package.json").version,"3.27.0");
  const mysql=consumer("mysql2");
  assert.equal(typeof mysql.createConnection,"function");
  assert.equal(typeof mysql.createPool,"function");
});
