import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Storage } from "@google-cloud/storage";

const publicSearchPath = process.env.PUBLIC_OBJECT_SEARCH_PATHS
  ?.split(",")
  .map((entry) => entry.trim())
  .find(Boolean);

if (!publicSearchPath) {
  throw new Error("PUBLIC_OBJECT_SEARCH_PATHS is not configured.");
}

const [bucketName, ...prefixParts] = publicSearchPath
  .replace(/^\/+/, "")
  .split("/");

if (!bucketName) {
  throw new Error("The first public object search path has no bucket name.");
}

const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: "http://127.0.0.1:1106/token",
    type: "external_account",
    credential_source: {
      url: "http://127.0.0.1:1106/credential",
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

const assetsDir = path.resolve(process.cwd(), "generated-artifacts/color-variants");
const files = (await readdir(assetsDir)).filter((file) => /\.(jpe?g|png|webp)$/i.test(file));
if (!files.length) {
  throw new Error(`No generated product color images found in ${assetsDir}.`);
}

const prefix = [...prefixParts, "tapout-color-variants"].filter(Boolean).join("/");
const bucket = storage.bucket(bucketName);

for (const fileName of files) {
  const contentType = /\.png$/i.test(fileName)
    ? "image/png"
    : /\.webp$/i.test(fileName)
      ? "image/webp"
      : "image/jpeg";
  const objectName = `${prefix}/${fileName}`;
  await bucket.file(objectName).save(await readFile(path.join(assetsDir, fileName)), {
    resumable: false,
    metadata: {
      contentType,
      cacheControl: "public, max-age=31536000, immutable",
    },
  });
}

console.log(`Uploaded ${files.length} TAPOUT color variant images to App Storage.`);
