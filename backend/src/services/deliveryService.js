const axios = require("axios");
const { resolveDestinationUrl } = require("../utils/urlSecurity");

async function deliver(destinationUrl, payload) {
  const started = Date.now();
  try {
    const resolved = await resolveDestinationUrl(destinationUrl);
    const resolvedAddress = resolved.addresses[0].address;
    const response = await axios.post(destinationUrl, payload, {
      timeout: Number(process.env.WEBHOOK_TIMEOUT_MS || 10000),
      maxRedirects: 0,
      proxy: false,
      maxContentLength: 1024 * 1024,
      maxBodyLength: 1024 * 1024,
      validateStatus: () => true,
      headers: { "Content-Type": "application/json", "User-Agent": "Distributed-Webhook-Dispatcher/1.0" },
      lookup: (host, options, callback) => {
        if (typeof options === "function") {
          callback = options;
          options = {};
        }
        callback(null, resolvedAddress, netFamily(resolvedAddress));
      }
    });
    return {
      duration: Date.now() - started,
      responseStatusCode: response.status,
      responseBodySummary: summarize(response.data),
      retryAfter: response.headers?.["retry-after"] || null
    };
  } catch (error) {
    return {
      duration: Date.now() - started,
      responseStatusCode: null,
      error
    };
  }
}

function netFamily(address) {
  return address.includes(":") ? 6 : 4;
}

function summarize(value) {
  if (value == null) return null;
  let text = typeof value === "string" ? value : JSON.stringify(value);
  return text.slice(0, 500);
}

module.exports = { deliver };
