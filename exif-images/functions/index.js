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
 * See the License for t`he specific language governing permissions and
 * limitations under the License.
 */
"use strict";

const functions = require("firebase-functions/v1");
const fs = require("fs");
const path = require("path");
const os = require("os");

const {initializeApp} = require("firebase-admin/app");
const {getDatabase} = require("firebase-admin/database");
initializeApp();
const {Storage} = require("@google-cloud/storage");
const {execFile} = require("node:child_process");
const {promisify} = require("node:util");
const runFile = promisify(execFile);

const gcs = new Storage();

/**
 * When an image is uploaded in the Storage bucket the information and metadata of the image (the
 * output of ImageMagick's `identify -verbose`) is saved in the Realtime Database.
 */
exports.metadata = functions.storage.object().onFinalize(async (object) => {
  if (typeof object.name !== "string" ||
      typeof object.contentType !== "string" ||
      !object.contentType.startsWith("image/")) {
    functions.logger.log("Image metadata extraction skipped.");
    return null;
  }
  const filePath = object.name;
  const suffix = path.posix.extname(filePath);
  const extension = /^\.[a-zA-Z0-9]{1,10}$/.test(suffix) ? suffix : "";
  const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), "firebase-exif-"));
  const tempLocalFile = path.join(temporary, "input" + extension);
  let stage = "download";
  try {
    await gcs.bucket(object.bucket).file(filePath).download({destination: tempLocalFile});
    stage = "extraction";
    const result = await runFile("identify", ["-verbose", tempLocalFile], {shell: false, encoding: "utf8"});
    stage = "parsing";
    const metadata = imageMagickOutputToObject(result.stdout);
    stage = "storage";
    await getDatabase().ref(makeKeyFirebaseCompatible(filePath)).set(metadata);
    functions.logger.log("Image metadata saved.");
    return null;
  } catch {
    throw new Error("Image metadata processing failed at " + stage + ".");
  } finally {
    await fs.promises.rm(temporary, {recursive: true, force: true});
  }
});

/**
 * Convert the output of ImageMagick's `identify -verbose` command to a JavaScript Object.
 */
function imageMagickOutputToObject(output) {
  let previousLineIndent = 0;
  const lines = output.match(/[^\r\n]+/g);
  lines.shift(); // Remove First line
  lines.forEach((line, index) => {
    const currentIdent = line.search(/\S/);
    line = line.trim();
    if (line.endsWith(":")) {
      lines[index] = JSON.stringify(makeKeyFirebaseCompatible(line.slice(0, -1))) + ":{";
    } else {
      const separator = line.indexOf(": ");
      if (separator < 1) {
        throw new Error("Invalid metadata entry");
      }
      const key = makeKeyFirebaseCompatible(line.slice(0, separator));
      const value = line.slice(separator + 2);
      lines[index] = JSON.stringify(key) + ":" + JSON.stringify(value) + ",";
    }
    if (currentIdent < previousLineIndent) {
      lines[index - 1] = lines[index - 1].substring(
        0,
        lines[index - 1].length - 1,
      );
      lines[index] =
        "}".repeat((previousLineIndent - currentIdent) / 2) +
        "," +
        lines[index];
    }
    previousLineIndent = currentIdent;
  });
  output = lines.join("");
  output = "{" + output.substring(0, output.length - 1) + "}"; // remove trailing comma.
  output = JSON.parse(output);
  functions.logger.log("Image metadata extracted.");
  return output;
}

/**
 * Makes sure the given string does not contain characters that can't be used as Firebase
 * Realtime Database keys such as '.' and replaces them by '*'.
 */
function makeKeyFirebaseCompatible(key) {
  return key.replace(/\./g, "*");
}
