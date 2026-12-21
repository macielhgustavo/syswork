const {
  withAndroidManifest,
  withDangerousMod,
} = require("expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");
module.exports = ({ config }) => {
  config.plugins.push(["expo-camera",{recordAudioAndroid:false,cameraPermission:"Leia etiquetas de pneus e registre evidências."}],["expo-splash-screen",{image:"./assets/splash.png",imageWidth:152,backgroundColor:"#0B1C31"}]);
  config.plugins.push([
    "expo-image-picker",
    {
      cameraPermission: "Registre a evidência privada da inspeção.",
      microphonePermission: false,
    },
  ]);
  if (process.env.SYSWORK_RC === "live") {
    const api = "https://syswork-git-integration-live-gustavos-projects-99423559.vercel.app/api/v1";
    if (process.env.EXPO_PUBLIC_API_URL !== api ||
        !/^[0-9a-f]{40}$/.test(process.env.EXPO_PUBLIC_REVISION || ""))
      throw Error("Live exige a prévia HTTPS e o SHA completo da revisão.");
    config.name = "Syswork · Live";
    config.version = "0.1.0-live";
    config.android.package = "br.com.syswork.live";
    config.android.versionCode = 4;
    config.android.allowBackup = false;
    config.android.blockedPermissions = ["android.permission.RECORD_AUDIO"];
    config.scheme = "syswork-live";
    config.extra.apiUrl = api;
    config = withDangerousMod(config, ["android", async (c) => {
      const root = path.join(c.modRequest.platformProjectRoot, "app/src/main/java/br/com/syswork/live");
      const main = path.join(root, "MainApplication.kt");
      const source = await fs.readFile(main, "utf8");
      const anchor = "PackageList(this).packages.apply {";
      if (!source.includes(anchor)) throw Error("MainApplication incompatível com Live");
      if (!source.includes("add(LiveAccessPackage())"))
        await fs.writeFile(main, source.replace(anchor, anchor + "\n          add(LiveAccessPackage())"));
      await fs.copyFile(path.join(__dirname, "scripts/LiveAccess.kt"), path.join(root, "LiveAccess.kt"));
      return c;
    }]);
    return withAndroidManifest(config, (c) => {
      const activities = c.modResults.manifest.application[0].activity;
      if (!activities.some(a=>a.$["android:name"] === ".LiveLogin"))
        activities.push({$:{"android:name":".LiveLogin","android:exported":"false","android:theme":"@android:style/Theme.Material.Light.NoActionBar"}});
      c.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = "false";
      return c;
    });
  }
  if (process.env.SYSWORK_RC === "3") {
    const api = "https://syswork-git-integration-bloco-05-4-gustavos-projects-99423559.vercel.app/api/v1";
    if (process.env.EXPO_PUBLIC_API_URL !== api ||
        !/^[0-9a-f]{40}$/.test(process.env.EXPO_PUBLIC_REVISION || ""))
      throw Error("RC.3 exige a prévia HTTPS e o SHA completo da revisão.");
    config.name = "Syswork · RC.3";
    config.version = "0.1.0-rc.3";
    config.android.package = "br.com.syswork.rc3";
    config.android.versionCode = 3;
    config.android.allowBackup = false;
    config.android.blockedPermissions = ["android.permission.RECORD_AUDIO"];
    config.scheme = "syswork-rc3";
    config.extra.apiUrl = api;
    return withAndroidManifest(config, (c) => {
      c.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = "false";
      return c;
    });
  }
  if (process.env.EXPO_PUBLIC_API_URL !== "http://127.0.0.1:3000/api/v1")
    return config;
  config.name = "Syswork · Homologação";
  config.android.package = "br.com.syswork.homolog";
  config.scheme = "syswork-homolog";
  config.extra.apiUrl = process.env.EXPO_PUBLIC_API_URL;
  config = withAndroidManifest(config, (c) => {
    c.modResults.manifest.application[0].$["android:networkSecurityConfig"] =
      "@xml/syswork_local";
    return c;
  });
  return withDangerousMod(config, [
    "android",
    async (c) => {
      const dir = path.join(
        c.modRequest.platformProjectRoot,
        "app/src/main/res/xml",
      );
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, "syswork_local.xml"),
        '<network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain></domain-config></network-security-config>',
      );
      return c;
    },
  ]);
};
