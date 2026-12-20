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
  // A fila cifrada e o material local de autenticação não devem ser copiados
  // automaticamente para backups da conta Android. O loopback é exclusivo do teste USB.
  config.android.allowBackup = false;
  config.android.blockedPermissions = Array.from(new Set([
    ...(config.android.blockedPermissions || []), "android.permission.RECORD_AUDIO",
  ]));
  if (process.env.EXPO_PUBLIC_API_URL !== "http://127.0.0.1:3000/api/v1")
    return withAndroidManifest(config, (c) => {
      c.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = "false";
      return c;
    });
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
