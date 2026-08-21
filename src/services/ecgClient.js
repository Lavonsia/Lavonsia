/**
 * Thin proxy client for the standalone ECG inference microservice
 * (ecg-api/, a FastAPI app -- see ecg-api/main.py). Kept dependency-free
 * (uses Node's built-in http/https) to match the rest of this backend's
 * "no npm dependencies" design.
 *
 * The frontend calls the Node backend at POST /api/ecg/analyze; the
 * Node backend forwards to ecg-api's POST /predict-image. This keeps
 * "the existing frontend/backend architecture" intact -- the frontend
 * never needs to know the ECG model is served from a second process.
 */

const http = require("http");
const https = require("https");
const { URL } = require("url");

const { config } = require("../config");

function isEcgApiConfigured() {
  return Boolean(config.ecgApiUrl);
}

function requestJson(urlString, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(urlString);
    } catch (error) {
      reject(new Error(`Invalid ECG_API_URL: ${urlString}`));
      return;
    }

    const client = target.protocol === "https:" ? https : http;
    const payload = JSON.stringify(body);

    const req = client.request(
      target,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload)
        },
        timeout: timeoutMs
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          let parsed;
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch (error) {
            reject(new Error(`ECG API returned invalid JSON (status ${res.statusCode}): ${raw.slice(0, 200)}`));
            return;
          }

          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const detail = parsed && parsed.detail ? parsed.detail : `HTTP ${res.statusCode}`;
            reject(new Error(`ECG API error: ${detail}`));
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("ECG API request timed out"));
    });

    req.on("error", (error) => {
      reject(error);
    });

    req.write(payload);
    req.end();
  });
}

/**
 * Analyze a base64-encoded ECG image via the ecg-api microservice.
 *
 * @param {string} imageBase64 - raw base64 or a `data:image/...;base64,` URL
 * @param {boolean} includeVisualization - also request a rendered PNG comparison chart
 */
async function analyzeEcgImage(imageBase64, includeVisualization = false) {
  const url = `${config.ecgApiUrl.replace(/\/$/, "")}/predict-image`;
  return requestJson(
    url,
    { image_base64: imageBase64, include_visualization: includeVisualization },
    config.ecgApiTimeoutMs
  );
}

/** Lightweight reachability check, used by /api/ai-status. */
async function isEcgApiReachable() {
  if (!isEcgApiConfigured()) return false;
  return new Promise((resolve) => {
    let target;
    try {
      target = new URL(`${config.ecgApiUrl.replace(/\/$/, "")}/health`);
    } catch (error) {
      resolve(false);
      return;
    }
    const client = target.protocol === "https:" ? https : http;
    const req = client.request(target, { method: "GET", timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 300);
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
    req.end();
  });
}

module.exports = {
  isEcgApiConfigured,
  analyzeEcgImage,
  isEcgApiReachable
};
