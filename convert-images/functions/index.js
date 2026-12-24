/**
 * Copyright 2016 Google Inc. All Rights Reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
"use strict";

const functions = require("firebase-functions/v1");
const {initializeApp} = require("firebase-admin/app");
const {getStorage} = require("firebase-admin/storage");
const {execFile} = require("node:child_process");
const {promisify} = require("node:util");
const runFile = promisify(execFile);
const path = require("path");
const os = require("os");
const fs = require("fs");

initializeApp();

// File extension for the created JPEG files.
const JPEG_EXTENSION = ".jpg";

/**
 * When an image is uploaded in the Storage bucket it is converted to JPEG automatically using
 * ImageMagick.
 */
exports.imageToJPG = functions.storage.object().onFinalize(async (object) => {
  if (typeof object.name !== "string" ||
      typeof object.contentType !== "string" ||
      !object.contentType.startsWith("image/") ||
      object.contentType.startsWith("image/jpeg")) {
    functions.logger.log("Image conversion skipped.");
    return null;
  }
  const filePath = object.name;
  const parsed = path.posix.parse(filePath);
  // Storage object keys are flat names. Do not normalize away their literal prefix.
  const JPEGFilePath = path.posix.format({dir: parsed.dir, name: parsed.name, ext: JPEG_EXTENSION});
  const extension = /^\.[a-zA-Z0-9]{1,10}$/.test(parsed.ext) ? parsed.ext : "";
  const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), "firebase-convert-"));
  const tempLocalFile = path.join(temporary, "input" + extension);
  const tempLocalJPEGFile = path.join(temporary, "output.jpg");
  let stage = "download";
  try {
    const bucket = getStorage().bucket(object.bucket);
    await bucket.file(filePath).download({destination: tempLocalFile});
    stage = "conversion";
    await runFile("convert", [tempLocalFile, tempLocalJPEGFile], {shell: false});
    stage = "upload";
    await bucket.upload(tempLocalJPEGFile, {destination: JPEGFilePath});
    functions.logger.log("Converted image saved.");
    return null;
  } catch {
    // Child-process output and storage errors can contain private image details.
    throw new Error("Image conversion failed at " + stage + ".");
  } finally {
    await fs.promises.rm(temporary, {recursive: true, force: true});
  }
});
