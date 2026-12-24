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
'use strict';

const functions = require('firebase-functions');

// CORS Express middleware to enable CORS Requests.
const cors = require('cors')({origin: true});

// Firebase Setup
const admin = require('firebase-admin');
const serviceAccount = require('./service-account.json');
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: `https://${process.env.GCLOUD_PROJECT}.firebaseio.com`,
});

// We use Request to make the basic authentication request in our example.
const basicAuthRequest = require('request');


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
    console.error('Authentication failed.');
    return res.sendStatus(500);
  };
  const handleResponse = (status, body) => {
    console.log({event: 'demo-auth-response', status: status});
    return body ? res.status(status).json(body) : res.sendStatus(status);
  };
  try {
    return cors(req, res, async () => {
      try {
        if (req.method !== 'POST') return handleResponse(403);
        const username = req.body && req.body.username;
        const password = req.body && req.body.password;
        if (typeof username !== 'string' || !username ||
            typeof password !== 'string' || !password) return handleResponse(400);
        const valid = await authenticate(username, password);
        if (!valid) return handleResponse(401);
        const firebaseToken = await admin.auth().createCustomToken(username);
        return handleResponse(200, {token: firebaseToken});
      } catch (error) {
        return handleError();
      }
    });
  } catch (error) {
    return handleError();
  }
});

/**
 * Authenticate the provided credentials.
 * TODO(DEVELOPER): In production you'll need to update this function so that it authenticates with your own credentials system.
 * @returns {Promise<boolean>} success or failure.
 */
function authenticate(username, password) {
  // For the purpose of this example use httpbin (https://httpbin.org) and send a basic authentication request.
  // (Only a password of `Testing123` will succeed)
  const authEndpoint = 'https://httpbin.org/basic-auth/' +
      encodeURIComponent(username) + '/Testing123';
  const creds = {
    auth: {user: username, pass: password},
    followRedirect: false,
    followAllRedirects: false,
    maxRedirects: 0,
  };
  return new Promise((resolve, reject) => {
    basicAuthRequest(authEndpoint, creds, (error, response, body) => {
      if (error) {
        return reject(error);
      }
      const statusCode = response ? response.statusCode : 0;
      if (statusCode === 401) { // Invalid username/password
        return resolve(false);
      }
      if (statusCode !== 200) {
        return reject(Error('invalid response returned from ', authEndpoint, ' status code ', statusCode));
      }
      return resolve(true);
    });
  });
}
