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
'use strict';

const functions = require('firebase-functions');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const os = require('os');

const admin = require('firebase-admin');
admin.initializeApp();
const gcs = require('@google-cloud/storage')();
const {promisify} = require('util');
const execFile = promisify(require('child_process').execFile);

/**
 * When an image is uploaded in the Storage bucket the information and metadata of the image (the
 * output of ImageMagick's `identify -verbose`) is saved in the Realtime Database.
 */
exports.metadata = functions.storage.object().onFinalize(async (object) => {
  const filePath = object.name;

  // Create random filename with same extension as uploaded file.
  const randomFileName = crypto.randomBytes(20).toString('hex') + path.extname(filePath);
  const tempLocalFile = path.join(os.tmpdir(), randomFileName);

  // Exit if this is triggered on a file that is not an image.
  if (typeof object.contentType !== 'string' || !object.contentType.startsWith('image/')) {
    console.log('This is not an image.');
    return null;
  }

  try {
    const bucket = gcs.bucket(object.bucket);
    await bucket.file(filePath).download({destination: tempLocalFile});
    const result = await execFile('identify', ['-verbose', tempLocalFile],
        {shell: false, maxBuffer: 4 * 1024 * 1024, timeout: 30000});
    const metadata = imageMagickOutputToObject(result.stdout);
    await admin.database().ref(makeKeyFirebaseCompatible(filePath)).set(metadata);
    console.log('Image metadata saved.');
    return null;
  } catch (error) {
    throw new Error('Image metadata processing failed.');
  } finally {
    try {
      fs.unlinkSync(tempLocalFile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Image metadata cleanup failed.');
    }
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
    if (line.endsWith(':')) {
      lines[index] = JSON.stringify(makeKeyFirebaseCompatible(line.slice(0, -1))) + ':{';
    } else {
      const separator = line.indexOf(': ');
      if (separator < 1) throw new Error('Invalid metadata entry');
      const key = makeKeyFirebaseCompatible(line.slice(0, separator));
      const value = line.slice(separator + 2);
      lines[index] = JSON.stringify(key) + ':' + JSON.stringify(value) + ',';
    }
    if (currentIdent < previousLineIndent) {
      lines[index - 1] = lines[index - 1].substring(0, lines[index - 1].length - 1);
      lines[index] = new Array(1 + (previousLineIndent - currentIdent) / 2).join('}') + ',' + lines[index];
    }
    previousLineIndent = currentIdent;
  });
  output = lines.join('');
  output = '{' + output.substring(0, output.length - 1) + '}'; // remove trailing comma.
  output = JSON.parse(output);
  console.log('Image metadata extracted.');
  return output;
}

/**
 * Makes sure the given string does not contain characters that can't be used as Firebase
 * Realtime Database keys such as '.' and replaces them by '*'.
 */
function makeKeyFirebaseCompatible(key) {
  return key.replace(/\./g, '*');
}
