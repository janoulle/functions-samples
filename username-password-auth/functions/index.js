/**
 * Copyright 2017 Google Inc. All Rights Reserved.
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

// CORS Express middleware to enable CORS Requests.
const cors = require("cors")({origin: true});

// Firebase Setup
const {initializeApp, cert} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
// @ts-ignore
const serviceAccount = require("./service-account.json");
initializeApp({
  credential: cert(serviceAccount),
  databaseURL: `https://${process.env.GCLOUD_PROJECT}.firebaseio.com`,
});

/**
 * Authenticate the provided credentials returning a Firebase custom auth token.
 * `username` and `password` values are expected in the body of the request.
 * If authentication fails return a 401 response.
 * If the request is badly formed return a 400 response.
 * If the request method is unsupported (not POST) return a 403 response.
 * If an error occurs log the details and return a 500 response.
 */
exports.auth = functions.https.onRequest((req, res) => {
  const handleError = () => {
    functions.logger.error("Authentication failed unexpectedly.");
    return res.sendStatus(500);
  };
  const handleResponse = (status, body) => {
    functions.logger.log({Response: {Status: status}});
    if (body) {
      return res.status(200).json(body);
    }
    return res.sendStatus(status);
  };
  return cors(req, res, async () => {
    try {
      if (req.method !== "POST") {
        return handleResponse(403);
      }
      const username = req.body?.username;
      const password = req.body?.password;
      if (typeof username !== "string" || !username ||
          typeof password !== "string" || !password) {
        return handleResponse(400);
      }
      // This remains a demonstration credential system, not production auth.
      const valid = await authenticate(username, password);
      if (!valid) {
        return handleResponse(401);
      }
      const firebaseToken = await getAuth().createCustomToken(username);
      return handleResponse(200, {token: firebaseToken});
    } catch {
      return handleError();
    }
  });
});

/**
 * Authenticate the provided credentials.
 * TODO(DEVELOPER): In production you'll need to update this function so that it authenticates with your own credentials system.
 * @returns {Promise<boolean>} success or failure.
 */
async function authenticate(username, password) {
  // For the purpose of this example use httpbin (https://httpbin.org) and send a basic authentication request.
  // (Only a password of `Testing123` will succeed)
  const authEndpoint = `https://httpbin.org/basic-auth/${encodeURIComponent(username)}/Testing123`;
  const response = await fetch(authEndpoint, {
    redirect: "error",
    headers: {
      Authorization:
        "Basic " + Buffer.from(username + ":" + password).toString("base64"),
    },
  });

  if (response.status === 200) {
    return true;
  } else if (response.status === 401) {
    return false;
  } else {
    throw new Error(
      `invalid response returned from ${authEndpoint} status code ${response.status}`,
    );
  }
}
