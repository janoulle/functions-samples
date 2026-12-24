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

const functions = require("firebase-functions/v1");
const app = require("express")();
const {Canvas} = require("canvas");
const clock = require("./clock");
const spark = require("./sparkline");
const ray = require("./ray");

// Keep parsing with the standard JSON implementation. Bound work before
// native canvas allocation; the service still needs deployment abuse controls.
function numericArray(value) {
  if (typeof value !== "string" || value.length > 65536) {
    return null;
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every(Number.isFinite) ? parsed : null;
  } catch {
    return null;
  }
}

app.get("/api/ray", (req, res) => {
  const tracers = numericArray(req.query.tracers);
  if (!tracers || tracers.length < 1 || tracers.length > 8 ||
      !tracers.every((depth) => Number.isInteger(depth) && depth >= 1 && depth <= 27)) {
    return res.status(422).end();
  }
  const canvas = new Canvas(243 * tracers.length, 243);
  const ctx = canvas.getContext("2d");
  for (let i = 0; i < tracers.length; i++) {
    ray(Math.round(27 / tracers[i]), 81, ctx, {x: 243, y: 0});
  }
  res.set("Cache-Control", "public, max-age=60, s-maxage=31536000");
  res.writeHead(200, {"Content-Type": "image/png"});
  canvas.createPNGStream().pipe(res);
});

app.get("/api/clock", (req, res) => {
  const colorOpts = req.query;
  const canvas = new Canvas(320, 320);
  const ctx = canvas.getContext("2d");
  clock(ctx, colorOpts);
  res.set("Cache-Control", "public, max-age=60, s-maxage=31536000");
  res.writeHead(200, {"Content-Type": "image/png"});
  canvas.createPNGStream().pipe(res);
});

app.get("/api/spark", (req, res) => {
  const dataSeries = numericArray(req.query.series);
  const colorOpts = req.query.colorOpts || {};
  if (!dataSeries || dataSeries.length < 1 || dataSeries.length > 4096 ||
      !dataSeries.every((number) => Math.abs(number) <= 1e12)) {
    return res.status(422).end();
  }
  const canvas = new Canvas(320, 100);
  let ctx = canvas.getContext("2d");
  spark(ctx, dataSeries, colorOpts);
  res.set("Cache-Control", "public, max-age=60, s-maxage=31536000");
  res.writeHead(200, {"Content-Type": "image/png"});
  canvas.createPNGStream().pipe(res);
});

exports.app = functions.https.onRequest(app);
